import { and, asc, eq, gt, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type {
  GoogleConflictList,
  GoogleErrorCode,
  GoogleSyncResult,
  LimitQuery,
} from '@cupula/contracts';
import { openSecret } from '@cupula/crypto';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarOauthStates,
  calendarOutbox,
  calendarSyncConflicts,
  calendars,
  events,
  newId,
  notifications,
  scoped,
  touch,
} from '@cupula/db';
import type { CalendarAccount, CalendarAccountCalendar } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { ConflictError, RateLimitedError } from '../errors.ts';
import type { GoogleCalendarClient } from '../google/client.ts';
import { GOOGLE_ENDPOINTS } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError, googleRetryDelayMs } from '../google/errors.ts';
import { refreshAccessToken } from '../google/oauth.ts';
import { createRedactingLogger, redactErrorText } from '../google/redact.ts';
import type { JobHandler } from '../scheduler.ts';
import { createGoogleConflictsService } from './google-conflicts.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';
import { createGoogleMirrorService } from './google-mirror.ts';
import type { GoogleMirrorService } from './google-mirror.ts';
import { createGoogleSyncPullService } from './google-sync-pull.ts';
import type { GoogleSyncPullService, PullConflictInput } from './google-sync-pull.ts';
import { createGooglePushService } from './google-sync-push.ts';
import type { GooglePushService, PushOutcome } from './google-sync-push.ts';
import { accessTokenStore } from './google-token-store.ts';

/**
 * Orquestração, jobs e integração do motor do Google (contrato da fase 3, seções 2.5, 2.6,
 * 2.14, 4.3, 4.5, 6.4, 6.7 e 6.8; tarefa B6).
 *
 * Este arquivo é o único lugar que conhece as três metades do motor ao mesmo tempo:
 *
 * - **Puxar** (B3, `google-sync-pull.ts`), **empurrar** (B4, `google-sync-push.ts`) e
 *   **espelho** (B5, `google-mirror.ts`), ligados aqui pelo cache de access token (2.3 e 4.3)
 *   e pelo resolvedor de conflito (2.6).
 * - **A ordem por rodada** (4.3): `reconcile` → `pushOutbox` → `pullCalendar` →
 *   `refreshMirrors` (quando o job diário pede). O envio vem antes da puxada para o `etag`
 *   mandado ser o mais novo possível.
 * - **A rede de segurança** (2.5): a varredura de hash por `scan_watermark` é o que cobre o
 *   desfazer, a restauração de backup e qualquer escrita que não passou pelo serviço.
 * - **Os quatro jobs** (4.5): `google.sync_poll`, `google.token_refresh`,
 *   `google.mirror_refresh` e `google.outbox_prune`, idempotentes e com trava por conta.
 * - **O aviso no sino** (I14): erro de sincronização e `reconnect_required` viram **uma**
 *   notificação por código, com `link = /configuracoes/integracoes`. Nenhum texto do Google
 *   entra nela, nem token em `last_error_code`, log, notificação ou `activity_log` (6.4).
 *
 * Escritas: evento, conta e série são dado do usuário e vão por `core.mutate` com ator `sync`
 * e `undoable: false` (2.10). O que é estado interno do motor — `last_sync_*`,
 * `consecutive_failures`, `next_attempt_at`, `scan_watermark` e a poda da fila/`state` — usa
 * `Core.transaction`, como `calendar_outbox` e `calendar_oauth_states` (3.4).
 */

// ---------------------------------------------------------------------------------------
// Nomes das tarefas (contrato 4.5)
// ---------------------------------------------------------------------------------------

export const GOOGLE_SYNC_POLL_JOB_KIND = 'google.sync_poll';
export const GOOGLE_TOKEN_REFRESH_JOB_KIND = 'google.token_refresh';
export const GOOGLE_MIRROR_REFRESH_JOB_KIND = 'google.mirror_refresh';
export const GOOGLE_OUTBOX_PRUNE_JOB_KIND = 'google.outbox_prune';

/** Intervalos dos jobs: 5 min (polling), 1 h (token), 1 dia (espelho e poda). */
const TOKEN_REFRESH_INTERVAL_MS = 60 * 60_000;
const DAILY_INTERVAL_MS = 24 * 60 * 60_000;
/** Falhas seguidas a partir das quais o poll passa a 1 h até um sucesso (6.7). */
const BREAKER_FAILURES = 10;
const BREAKER_INTERVAL_MS = 60 * 60_000;
/** Rodada parcial reencadeia em 30 s, sem perder o trabalho que sobrou (4.3 e REV-3-12). */
const PARTIAL_RECHAIN_MS = 30_000;
/** Margem para renovar o access token antes de ele vencer (4.3). */
const ACCESS_TOKEN_MARGIN_MS = 60_000;
/** Campo do AAD do refresh token (2.3). */
const ACCESS_TOKEN_FIELD = 'refresh_token';
/** Poda do histórico do motor (4.5): fila resolvida, conflitos antigos e `state` vencido. */
const OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60_000;
const CONFLICT_RETENTION_MS = 180 * 24 * 60 * 60_000;
/** Ator das escritas do motor (2.10). */
const SYNC_ACTOR_ID = 'google';
/** Destino do sino para erro de sincronização (I14). */
export const GOOGLE_SETTINGS_LINK = '/configuracoes/integracoes';
/** Título único do aviso de falha; o corpo diz o código, nunca o texto do Google. */
export const GOOGLE_SYNC_NOTIFICATION_TITLE = 'Falha ao sincronizar com o Google';

/**
 * Texto de cada código fechado que merece aviso (I14). Não é a mensagem do Google: é a
 * tradução do código, a mesma que a tela de Integrações usa. Código fora do mapa não notifica.
 */
const ERROR_BODIES: Readonly<Partial<Record<GoogleErrorCode, string>>> = Object.freeze({
  not_configured: 'O Google não está configurado neste computador.',
  unauthorized: 'O acesso ao Google precisa ser renovado. Conecte de novo.',
  revoked: 'O acesso foi revogado no Google. Conecte de novo.',
  insufficient_permissions: 'A conta não deu as permissões necessárias ao Google.',
  rate_limited: 'O Google pediu para esperar um pouco.',
  quota: 'A cota do Google acabou por hoje.',
  network: 'Sem conexão com o Google.',
  timeout: 'O Google demorou demais para responder.',
  server_error: 'O Google respondeu com erro.',
  invalid_request: 'O Google recusou um item da sincronização.',
  full_sync_incomplete: 'A sincronização completa não terminou.',
});

/** Códigos em que a conta precisa reconectar (2.3, 4.3 e 6.1). */
function needsReconnect(code: GoogleErrorCode): boolean {
  return (
    code === 'unauthorized' ||
    code === 'revoked' ||
    code === 'insufficient_permissions' ||
    code === 'not_configured'
  );
}

function syncContext(ctx: Ctx): Ctx {
  return {
    userId: ctx.userId,
    actor: { type: 'sync', id: SYNC_ACTOR_ID },
    requestId: ctx.requestId,
    now: () => ctx.now(),
  };
}

function emptyResult(): GoogleSyncResult {
  return { pulled: 0, pushed: 0, conflicts: 0, skipped: 0, errors: 0 };
}

function addResult(target: GoogleSyncResult, source: GoogleSyncResult): GoogleSyncResult {
  return {
    pulled: target.pulled + source.pulled,
    pushed: target.pushed + source.pushed,
    conflicts: target.conflicts + source.conflicts,
    skipped: target.skipped + source.skipped,
    errors: target.errors + source.errors,
  };
}

function pushCounters(outcome: PushOutcome): GoogleSyncResult {
  return {
    pulled: 0,
    pushed: outcome.pushed,
    conflicts: outcome.conflicts,
    skipped: outcome.skipped,
    errors: outcome.errors,
  };
}

// ---------------------------------------------------------------------------------------
// Opções e interface
// ---------------------------------------------------------------------------------------

export interface GoogleMotorOptions {
  /** Subchave `tokens` da chave mestra; só ela abre o refresh token (2.3). */
  readonly tokensKey: Buffer;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  /** `fetch` injetável; produção usa o global do Node (2.4). */
  readonly fetch?: typeof fetch | undefined;
  /** Cliente pronto: o teste de integração usa o cliente real contra o servidor falso. */
  readonly client?: GoogleCalendarClient | undefined;
  /** Log do app. Recebe só código e status — nunca token, regra ou texto do evento (6.4). */
  readonly logger?: Logger | undefined;
  /** Jitter determinístico no recuo do envio (6.7). */
  readonly random?: (() => number) | undefined;
}

export interface GoogleRunOptions {
  readonly trigger?: 'poll' | 'manual' | 'focus' | undefined;
  /** Conta específica; sem ele, a conta Google do usuário. */
  readonly accountId?: string | undefined;
  /** Inclui a renovação das séries espelho na rodada (job diário, 4.5). */
  readonly mirrors?: boolean | undefined;
  /** Desligamento do processo: a rodada para no próximo passo (6.5). */
  readonly signal?: AbortSignal | undefined;
}

/**
 * O motor como a B6 o entrega. `runOnce` é a rodada completa; `syncNow` é a porta do botão e
 * do foco da janela, com a trava de 10 s (2.5).
 */
export interface GoogleMotorService {
  runOnce(ctx: Ctx, options?: GoogleRunOptions): Promise<GoogleSyncResult>;
  syncNow(ctx: Ctx): Promise<GoogleSyncResult>;
  /** Renova o token do poll seguinte; `forceRefresh` descarta o cache (4.3). */
  accessToken(ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string>;
  /** Renova a janela das séries espelho da conta (job diário e fim de rodada). */
  refreshMirrors(
    ctx: Ctx,
    accountId: string,
    options?: { readonly deadline?: number | undefined },
  ): Promise<void>;
  /** Registra falha de conta fora de uma rodada (job de token): recuo ou reconexão + aviso. */
  reportAccountError(ctx: Ctx, accountId: string, code: GoogleErrorCode): void;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
  /** Zera o cache de access token; o `Vault.close()` chama (2.3 e 4.4). */
  dispose(): void;
  readonly conflictsService: GoogleConflictsService;
  readonly mirrorService: GoogleMirrorService;
  readonly pullService: GoogleSyncPullService;
  readonly pushService: GooglePushService;
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGoogleMotor(core: Core, options: GoogleMotorOptions): GoogleMotorService {
  const { db } = core;
  // SEG-3-07: a rede de baixo do 6.4 — mensagem e campos de texto passam pela redação.
  const logger = createRedactingLogger(options.logger ?? core.logger);
  const endpoints = options.endpoints ?? GOOGLE_ENDPOINTS;
  const random = options.random ?? Math.random;
  const clientCredentials = ((): { clientId: string; clientSecret: string } | null => {
    const clientId = options.clientId?.trim() ?? '';
    const clientSecret /* scan-secrets: allow (identificador, não é valor) */ =
      options.clientSecret?.trim() ?? '';
    return clientId.length > 0 && clientSecret.length > 0 ? { clientId, clientSecret } : null;
  })();

  /**
   * `accountId → { token, expiresAt }`, só na memória; some no `dispose()` (2.3). É o **mesmo**
   * cache do serviço de contas (REV-3-02): um token, uma invalidação.
   */
  const accessTokens = accessTokenStore(core);
  /** Renovações em andamento por conta: uma por vez, as demais esperam a mesma (4.3). */
  const refreshing = new Map<string, Promise<string>>();
  /** Trava por conta: nunca duas rodadas sobrepostas (4.3). */
  const running = new Set<string>();
  /** Trava de 10 s do "sincronizar agora" (2.5). */
  const manualAt = new Map<string, number>();

  const conflictsService = createGoogleConflictsService(core);
  const tokenSource = {
    accessToken: (ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string> =>
      accessToken(ctx, accountId, forceRefresh ?? false),
  };
  /** Erro de conta já engatilhado pelo gancho do envio nesta rodada (evita contar duas vezes). */
  const reportedAccountErrors = new Map<string, GoogleErrorCode>();
  const pushService = createGooglePushService(core, {
    accessToken: (ctx, accountId) => tokenSource.accessToken(ctx, accountId, false),
    conflicts: conflictsService,
    endpoints,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.client === undefined ? {} : { client: options.client }),
    logger,
    random,
    // REV-3-03: `auth`/`insufficient_permissions` no envio viram `reconnect_required` + sino.
    onAccountError: (ctx, accountId, code) => {
      reportedAccountErrors.set(accountId, code);
      reportAccountError(ctx, accountId, code);
    },
    // REV-3-11: item com erro permanente avisa no sino uma vez por código.
    onItemError: (ctx, code) => {
      notifyError(ctx, code);
    },
  });
  const mirrorService = createGoogleMirrorService(core, {
    tokens: tokenSource,
    outbox: pushService,
    endpoints,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.client === undefined ? {} : { client: options.client }),
    logger,
  });
  const pullService = createGoogleSyncPullService(core, {
    tokens: tokenSource,
    mirror: mirrorService,
    endpoints,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.client === undefined ? {} : { client: options.client }),
    logger,
    conflicts: {
      resolveConflict(ctx: Ctx, input: PullConflictInput): 'local' | 'remote' {
        // O conflito da puxada fala `localCalendarId`; o serviço de conflitos, `calendarId`.
        return conflictsService.resolve(ctx, {
          accountId: input.accountId,
          calendarId: input.localCalendarId,
          eventId: input.eventId,
          googleEventId: input.googleEventId,
          localUpdatedAt: input.localUpdatedAt,
          remoteUpdatedAt: input.remoteUpdatedAt,
          remote: input.remote,
          reason: input.reason,
        });
      },
    },
  });

  // -------------------------------------------------------------------------------------
  // Leituras escopadas
  // -------------------------------------------------------------------------------------

  function findAccount(userId: string, accountId?: string): CalendarAccount | undefined {
    const where =
      accountId === undefined
        ? and(scoped(calendarAccounts, userId), eq(calendarAccounts.provider, 'google'))
        : and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, accountId));
    return db.select().from(calendarAccounts).where(where).get();
  }

  function selectedCalendars(userId: string, accountId: string): CalendarAccountCalendar[] {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.isSelected, true),
        ),
      )
      .orderBy(asc(calendarAccountCalendars.createdAt), asc(calendarAccountCalendars.id))
      .all();
  }

  /** Código da conta desconectada: a rodada não começa (5.1, `409`). */
  function requireConnectedAccount(ctx: Ctx, accountId?: string): CalendarAccount {
    const account = findAccount(ctx.userId, accountId);
    if (
      account === undefined ||
      account.status !== 'connected' ||
      account.refreshTokenCipher === null
    ) {
      throw new ConflictError('Conecte o Google antes de sincronizar.');
    }
    return account;
  }

  // -------------------------------------------------------------------------------------
  // Estado da conta (Core.transaction, contrato 3.4) e aviso no sino (I14)
  // -------------------------------------------------------------------------------------

  function writeAccountState(
    ctx: Ctx,
    accountId: string,
    patch: {
      readonly status?: 'connected' | 'reconnect_required' | 'disconnected';
      readonly lastSyncAt?: number | null;
      readonly lastSyncResult?: 'ok' | 'partial' | 'error' | null;
      readonly lastErrorCode?: GoogleErrorCode | null;
      readonly lastErrorAt?: number | null;
      readonly consecutiveFailures?: number;
      readonly nextAttemptAt?: number | null;
      readonly scanWatermark?: number;
      readonly refreshTokenCipher?: string | null;
      readonly tokenScopes?: string | null;
    },
  ): void {
    const now = ctx.now();
    core.transaction(() => {
      db.update(calendarAccounts)
        .set({ ...patch, ...touch(now) })
        .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, accountId)))
        .run();
    });
  }

  /**
   * Um aviso por código, não um por rodada: se já existe notificação **não lida** com o mesmo
   * destino e o mesmo texto, nada é inserido. É o que faz o sino não virar uma lista de 288
   * "sem conexão" por dia.
   */
  function notifyError(ctx: Ctx, code: GoogleErrorCode): void {
    const body = ERROR_BODIES[code];
    if (body === undefined) {
      return;
    }
    const existing = db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          scoped(notifications, ctx.userId),
          isNull(notifications.readAt),
          eq(notifications.link, GOOGLE_SETTINGS_LINK),
          eq(notifications.body, body),
        ),
      )
      .get();
    if (existing !== undefined) {
      return;
    }
    const id = newId();
    const now = ctx.now();
    core.mutate(
      syncContext(ctx),
      {
        action: 'create',
        entityType: 'notification',
        entityId: id,
        summary: 'Aviso de falha na sincronização do Google',
        undoable: false,
      },
      () => {
        db.insert(notifications)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            reminderId: null,
            title: GOOGLE_SYNC_NOTIFICATION_TITLE,
            body,
            link: GOOGLE_SETTINGS_LINK,
          })
          .run();
      },
    );
  }

  /** Falha de conta ou de item: estado no banco, aviso no sino, rodada termina. */
  function recordFailure(ctx: Ctx, account: CalendarAccount, code: GoogleErrorCode): void {
    const failures = account.consecutiveFailures + 1;
    writeAccountState(ctx, account.id, {
      lastErrorCode: code,
      lastErrorAt: ctx.now(),
      lastSyncResult: 'error',
      consecutiveFailures: failures,
      nextAttemptAt:
        ctx.now() +
        (failures >= BREAKER_FAILURES ? BREAKER_INTERVAL_MS : googleRetryDelayMs(failures, random)),
    });
    notifyError(ctx, code);
    logger.warn('Sincronização com o Google falhou.', {
      code,
      attempts: failures,
      requestId: ctx.requestId,
    });
  }

  /** `reconnect_required`: o token não vale mais ou a permissão foi retirada (2.3 e 6.1). */
  function markReconnect(
    ctx: Ctx,
    accountId: string,
    code: GoogleErrorCode,
    clearCipher: boolean,
  ): void {
    const account = findAccount(ctx.userId, accountId);
    writeAccountState(ctx, accountId, {
      status: 'reconnect_required',
      // O cipher é descartado (não só marcado) quando a falha é de decifra (2.3).
      ...(clearCipher ? { refreshTokenCipher: null, tokenScopes: null } : {}),
      lastErrorCode: code,
      lastErrorAt: ctx.now(),
      lastSyncResult: 'error',
      consecutiveFailures: (account?.consecutiveFailures ?? 0) + 1,
      nextAttemptAt: null,
    });
    accessTokens.delete(accountId);
    notifyError(ctx, code);
    logger.warn('Conta do Google precisa reconectar.', { code, requestId: ctx.requestId });
  }

  function recordSuccess(ctx: Ctx, accountId: string, result: 'ok' | 'partial'): void {
    // REV-3-12: rodada parcial (orçamento, página retomável) reencadeia em 30 s; rodada
    // completa espera o intervalo do polling (4.3).
    const delay = result === 'partial' ? PARTIAL_RECHAIN_MS : GOOGLE_LIMITS.pollIntervalMs;
    writeAccountState(ctx, accountId, {
      lastSyncAt: ctx.now(),
      lastSyncResult: result,
      lastErrorCode: null,
      lastErrorAt: null,
      consecutiveFailures: 0,
      nextAttemptAt: ctx.now() + delay,
    });
  }

  // -------------------------------------------------------------------------------------
  // Access token (memória) e renovação
  // -------------------------------------------------------------------------------------

  function unusableAccount(): ConflictError {
    return new ConflictError('Conecte o Google antes de sincronizar.');
  }

  async function accessToken(ctx: Ctx, accountId: string, forceRefresh: boolean): Promise<string> {
    if (forceRefresh) {
      accessTokens.delete(accountId);
    }
    const cached = accessTokens.get(accountId);
    if (cached !== undefined && cached.expiresAt - ctx.now() > ACCESS_TOKEN_MARGIN_MS) {
      return cached.token;
    }
    // Uma renovação por conta por vez (4.3): duas chamadas simultâneas esperam a mesma.
    const pending = refreshing.get(accountId);
    if (pending !== undefined) {
      return await pending;
    }
    const promise = refreshAuthToken(ctx, accountId).finally(() => {
      refreshing.delete(accountId);
    });
    refreshing.set(accountId, promise);
    return await promise;
  }

  async function refreshAuthToken(ctx: Ctx, accountId: string): Promise<string> {
    const account = findAccount(ctx.userId, accountId);
    if (account === undefined || account.refreshTokenCipher === null) {
      throw unusableAccount();
    }
    if (clientCredentials === null) {
      // Credencial sumiu do `.env` com a conta ainda conectada: é erro de configuração da
      // instalação, tratado como conta (a tela mostra `configured: false` e pede reconectar).
      throw new GoogleApiError('not_configured');
    }
    let refreshToken: string;
    try {
      refreshToken = openSecret(
        options.tokensKey,
        { rowId: account.id, field: ACCESS_TOKEN_FIELD },
        account.refreshTokenCipher,
      );
    } catch {
      // Cipher que não abre (chave de outra máquina, blob corrompido) é "precisa reconectar":
      // o cipher inútil é descartado e o aviso sai com código fechado (2.3).
      markReconnect(ctx, account.id, 'unauthorized', true);
      throw new GoogleApiError('unauthorized');
    }
    const refreshed = await refreshAccessToken({
      refreshToken,
      clientId: clientCredentials.clientId,
      clientSecret: clientCredentials.clientSecret, // scan-secrets: allow (identificador, não é valor)
      endpoints,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      now: () => ctx.now(),
    });
    accessTokens.set(account.id, {
      token: refreshed.accessToken,
      expiresAt: refreshed.expiresAt,
    });
    return refreshed.accessToken;
  }

  // -------------------------------------------------------------------------------------
  // Rede de segurança: varredura de hash por marca d'água (2.5)
  // -------------------------------------------------------------------------------------

  function mirrorCalendarIds(userId: string, accountId: string): string[] {
    return selectedCalendars(userId, accountId)
      .map((row) => row.localCalendarId)
      .filter((id): id is string => id !== null);
  }

  function reconcile(
    ctx: Ctx,
    account: CalendarAccount,
  ): { readonly enqueued: number; readonly scanned: number } {
    const calendarIds = mirrorCalendarIds(ctx.userId, account.id);
    if (calendarIds.length === 0) {
      return { enqueued: 0, scanned: 0 };
    }
    const rows = db
      .select()
      .from(events)
      .where(
        and(
          scoped(events, ctx.userId),
          inArray(events.calendarId, calendarIds),
          gt(events.updatedAt, account.scanWatermark),
        ),
      )
      .orderBy(asc(events.updatedAt), asc(events.id))
      .limit(GOOGLE_LIMITS.scanBatch)
      .all();
    if (rows.length === 0) {
      // Nada novo desde a última marca: anda a marca para o agora (nada fica para trás).
      writeAccountState(ctx, account.id, { scanWatermark: ctx.now() });
      return { enqueued: 0, scanned: 0 };
    }
    let enqueued = 0;
    for (const row of rows) {
      // `enqueue` devolve `false` quando o hash atual já é o guardado: é o que impede o motor
      // de se alimentar. Ele também cobre o tombstone (`delete`, 2.5).
      const changed = pushService.enqueue(ctx, {
        accountId: account.id,
        calendarId: row.calendarId,
        eventId: row.id,
        operation: row.deletedAt === null ? 'upsert' : 'delete',
      });
      if (changed) {
        enqueued += 1;
      }
    }
    const last = rows.at(-1);
    const exhausted = rows.length >= GOOGLE_LIMITS.scanBatch;
    // Lote cheio: a próxima rodada continua de onde esta parou (o `-1` reabre os empates de
    // milissegundo; reenfileirar não custa requisição porque o hash já bate).
    writeAccountState(ctx, account.id, {
      scanWatermark: exhausted && last !== undefined ? Math.max(0, last.updatedAt - 1) : ctx.now(),
    });
    return { enqueued, scanned: rows.length };
  }

  // -------------------------------------------------------------------------------------
  // Rodada completa (4.3)
  // -------------------------------------------------------------------------------------

  function summarize(
    ctx: Ctx,
    accountId: string,
    result: GoogleSyncResult,
    aborted: boolean,
  ): void {
    recordSuccess(ctx, accountId, result.errors === 0 && !aborted ? 'ok' : 'partial');
  }

  /** Estado de falha de conta: `reconnect_required` quando o código exige, recuo nos demais. */
  function reportAccountError(ctx: Ctx, accountId: string, code: GoogleErrorCode): void {
    if (needsReconnect(code)) {
      markReconnect(ctx, accountId, code, false);
      return;
    }
    const account = findAccount(ctx.userId, accountId);
    if (account !== undefined) {
      recordFailure(ctx, account, code);
    }
  }

  async function runOnce(ctx: Ctx, runOptions: GoogleRunOptions = {}): Promise<GoogleSyncResult> {
    const account = requireConnectedAccount(ctx, runOptions.accountId);
    if (running.has(account.id)) {
      // Duas rodadas sobrepostas na mesma conta: a segunda não faz nada (4.3).
      return emptyResult();
    }
    running.add(account.id);
    const deadline = ctx.now() + GOOGLE_LIMITS.runBudgetMs;
    const stopped = (): boolean => runOptions.signal?.aborted === true || ctx.now() >= deadline;
    let result = emptyResult();
    /** Rodada que não terminou o trabalho (orçamento, páginas, desligamento): `partial`. */
    let partial = false;
    try {
      // 1) O que mudou localmente (desfazer, backup, caminho futuro) entra na fila.
      if (stopped()) {
        partial = true;
      } else {
        reconcile(ctx, account);
      }
      // 2) Enviar antes de receber: o `etag` do envio é o mais novo possível.
      if (!stopped()) {
        const push = await pushService.pushOutbox(ctx, account.id, {
          maxOperations: GOOGLE_LIMITS.outboxBatch,
          maxMs: 20_000,
        });
        result = addResult(result, pushCounters(push));
        // Sobrou linha vencida (orçamento de 25/20 s): a rodada é parcial e reencadeia em 30 s
        // (4.3 e REV-3-12), mesmo que o laço tenha terminado cheio sem marcar `exhausted`.
        partial = partial || push.exhausted || push.busy || push.accountError !== null;
        if (!partial) {
          const remaining = db
            .select({ id: calendarOutbox.id })
            .from(calendarOutbox)
            .where(
              and(
                scoped(calendarOutbox, ctx.userId),
                eq(calendarOutbox.accountId, account.id),
                isNull(calendarOutbox.doneAt),
                lte(calendarOutbox.nextAttemptAt, ctx.now()),
              ),
            )
            .get();
          partial = remaining !== undefined;
        }
        // Cinto do REV-3-03: o gancho cobre o caminho normal; o retorno cobre um chamador
        // direto do serviço de envio. O mapa evita contar a mesma falha duas vezes.
        const reported = reportedAccountErrors.get(account.id);
        reportedAccountErrors.delete(account.id);
        if (push.accountError !== null && reported !== push.accountError) {
          reportAccountError(ctx, account.id, push.accountError);
        }
        if (push.accountError !== null) {
          // A conta parou (reconectar/recuo): a puxada não tem por que continuar com o mesmo
          // token e o `summarize` não pode apagar o estado de erro recém-gravado.
          return result;
        }
      }
      // 3) Puxar cada calendário escolhido, com o mesmo prazo da rodada.
      let discoveredMirrors = 0;
      for (const calendar of selectedCalendars(ctx.userId, account.id)) {
        if (stopped()) {
          partial = true;
          break;
        }
        const outcome = await pullService.pullCalendar(ctx, account.id, calendar, { deadline });
        result = addResult(result, {
          pulled: outcome.pulled,
          pushed: 0,
          conflicts: outcome.conflicts,
          skipped: outcome.skipped,
          errors: outcome.errors,
        });
        discoveredMirrors += outcome.mirrors;
        partial = partial || outcome.resumable;
      }
      // 4) Espelho: o job diário pede; uma série recém-descoberta entra na agenda na **mesma**
      // rodada (REV-3-14), sem esperar o `google.mirror_refresh`.
      if (!stopped() && (runOptions.mirrors === true || discoveredMirrors > 0)) {
        await mirrorService.refreshMirrors(ctx, account.id, { deadline });
      }
      summarize(ctx, account.id, result, partial);
      return result;
    } catch (error) {
      if (error instanceof GoogleApiError) {
        // Erro de conta interrompe a rodada; erro transitório também (recuo no estado da
        // conta, 2.5 e 6.7). O item que falhou já registrou o código no calendário.
        reportAccountError(ctx, account.id, error.code);
        // Rodada parcial: os contadores do que deu certo continuam valendo (4.2).
        return result;
      }
      throw error;
    } finally {
      running.delete(account.id);
    }
  }

  async function syncNow(ctx: Ctx): Promise<GoogleSyncResult> {
    const now = ctx.now();
    const last = manualAt.get(ctx.userId);
    if (last !== undefined) {
      const elapsed = now - last;
      if (elapsed < GOOGLE_LIMITS.manualSyncGapMs) {
        // Dois cliques (ou o foco chegando junto) viram `429` com o tempo que falta (2.5).
        throw new RateLimitedError(GOOGLE_LIMITS.manualSyncGapMs - elapsed);
      }
    }
    manualAt.set(ctx.userId, now);
    return await runOnce(ctx, { trigger: 'manual' });
  }

  async function refreshMirrors(
    ctx: Ctx,
    accountId: string,
    mirrorOptions: { readonly deadline?: number | undefined } = {},
  ): Promise<void> {
    try {
      await mirrorService.refreshMirrors(ctx, accountId, mirrorOptions);
    } catch (error) {
      if (error instanceof GoogleApiError) {
        reportAccountError(ctx, accountId, error.code);
        return;
      }
      throw error;
    }
  }

  return {
    runOnce,
    syncNow,
    accessToken,
    refreshMirrors,
    reportAccountError,
    conflicts: (ctx, query) => conflictsService.conflicts(ctx, query),
    dispose() {
      accessTokens.clear();
      refreshing.clear();
      manualAt.clear();
    },
    conflictsService,
    mirrorService,
    pullService,
    pushService,
  };
}

// ---------------------------------------------------------------------------------------
// Jobs (4.5)
// ---------------------------------------------------------------------------------------

/** Contas `connected` do usuário, opcionalmente só as que já venceram (`next_attempt_at`). */
function connectedAccounts(
  core: Core,
  userId: string,
  dueOnly: boolean,
  now: number,
): CalendarAccount[] {
  return core.db
    .select()
    .from(calendarAccounts)
    .where(
      and(
        scoped(calendarAccounts, userId),
        eq(calendarAccounts.status, 'connected'),
        ...(dueOnly
          ? [or(isNull(calendarAccounts.nextAttemptAt), lte(calendarAccounts.nextAttemptAt, now))]
          : []),
      ),
    )
    .orderBy(asc(calendarAccounts.createdAt), asc(calendarAccounts.id))
    .all();
}

/**
 * `google.sync_poll` (4.5): uma rodada por conta `connected` cujo `next_attempt_at` venceu.
 * Falha de uma conta não impede a outra; nada de texto do Google no `jobs.last_error` — o erro
 * de conta vira estado e aviso, e a tarefa segue agendada.
 */
export function createGoogleSyncPollJob(core: Core, motor: GoogleMotorService): JobHandler {
  return async (_job, ctx) => {
    const due = connectedAccounts(core, ctx.userId, true, ctx.now());
    for (const account of due) {
      if (account.refreshTokenCipher === null) {
        continue;
      }
      try {
        await motor.runOnce(ctx, { trigger: 'poll', accountId: account.id });
      } catch (error) {
        // Erro inesperado (banco, bug) não pode parar as outras contas: a tarefa registra e
        // segue; o recuo da conta já foi gravado quando o erro era do Google. O texto da
        // exceção passa pela redação do contrato 6.4 (SEG-3-07).
        core.logger.warn('Rodada do Google falhou na tarefa de polling.', {
          code: error instanceof GoogleApiError ? error.code : 'internal',
          detail: redactErrorText(error),
          requestId: ctx.requestId,
        });
      }
    }
    // REV-3-12: rodada parcial deixa `next_attempt_at` em +30 s; o job acompanha o vencimento
    // mais próximo em vez de empurrar tudo para +5 min. Conta sem cipher não entra (ficaria
    // vencida para sempre e o job viraria laço).
    const now = ctx.now();
    const scheduled = connectedAccounts(core, ctx.userId, false, now)
      .filter((account) => account.refreshTokenCipher !== null)
      .map((account) => account.nextAttemptAt)
      .filter((value): value is number => value !== null && value > now);
    const earliest = scheduled.length === 0 ? null : Math.min(...scheduled);
    const nextRunAt =
      earliest === null
        ? now + GOOGLE_LIMITS.pollIntervalMs
        : Math.min(earliest, now + GOOGLE_LIMITS.pollIntervalMs);
    return { nextRunAt };
  };
}

/**
 * `google.token_refresh` (4.5): renova o access token das contas `connected` para o poll
 * seguinte já achar um token válido. `invalid_grant` vira `reconnect_required` + aviso.
 */
export function createGoogleTokenRefreshJob(core: Core, motor: GoogleMotorService): JobHandler {
  return async (_job, ctx) => {
    for (const account of connectedAccounts(core, ctx.userId, false, ctx.now())) {
      try {
        await motor.accessToken(ctx, account.id, true);
      } catch (error) {
        if (error instanceof GoogleApiError) {
          core.logger.warn('Renovação do token do Google falhou.', {
            code: error.code,
            requestId: ctx.requestId,
          });
          // O motor grava o recuo ou o `reconnect_required` e avisa no sino (4.5 e I14).
          motor.reportAccountError(ctx, account.id, error.code);
        }
      }
    }
    return { nextRunAt: ctx.now() + TOKEN_REFRESH_INTERVAL_MS };
  };
}

/**
 * `google.mirror_refresh` (4.5): atualiza as instâncias das séries em modo espelho. Erro fica
 * por série (`last_error_code`) e a rodada segue com as outras.
 */
export function createGoogleMirrorRefreshJob(core: Core, motor: GoogleMotorService): JobHandler {
  return async (_job, ctx) => {
    for (const account of connectedAccounts(core, ctx.userId, false, ctx.now())) {
      await motor.refreshMirrors(ctx, account.id);
    }
    return { nextRunAt: ctx.now() + DAILY_INTERVAL_MS };
  };
}

/**
 * `google.outbox_prune` (4.5): poda o histórico do motor — fila resolvida há mais de 30 dias,
 * conflitos com mais de 180 dias e `state`/PKCE vencido ou consumido. Nada do usuário é
 * apagado: são as três tabelas de estado interno (3.4).
 */
export function createGoogleOutboxPruneJob(core: Core): JobHandler {
  return (_job, ctx) => {
    const now = ctx.now();
    core.transaction(() => {
      core.db
        .delete(calendarOutbox)
        .where(
          and(
            scoped(calendarOutbox, ctx.userId),
            lt(calendarOutbox.doneAt, now - OUTBOX_RETENTION_MS),
          ),
        )
        .run();
      core.db
        .delete(calendarSyncConflicts)
        .where(
          and(
            scoped(calendarSyncConflicts, ctx.userId),
            lt(calendarSyncConflicts.resolvedAt, now - CONFLICT_RETENTION_MS),
          ),
        )
        .run();
      core.db
        .delete(calendarOauthStates)
        .where(
          and(
            scoped(calendarOauthStates, ctx.userId),
            or(lt(calendarOauthStates.expiresAt, now), lt(calendarOauthStates.consumedAt, now)),
          ),
        )
        .run();
    });
    return { nextRunAt: ctx.now() + DAILY_INTERVAL_MS };
  };
}

// ---------------------------------------------------------------------------------------
// Gancho do serviço de eventos (caminho rápido da fila, 2.5)
// ---------------------------------------------------------------------------------------

export interface GoogleMirrorLookup {
  /** Calendário-espelho e conta de uma linha local; nulo quando a linha não é do Google. */
  readonly findMirror: (
    userId: string,
    calendarId: string,
  ) => { readonly accountId: string; readonly calendarId: string } | null;
}

/**
 * Resolve o espelho de um calendário pela escolha viva da conta (2.9): desmarcado deixa de
 * sincronizar e não enfileira nada. O serviço de eventos recebe isto pronto para não conhecer
 * as tabelas do motor.
 */
export function createMirrorLookup(core: Core): GoogleMirrorLookup {
  return {
    findMirror(userId, calendarId) {
      const calendar = core.db
        .select()
        .from(calendars)
        .where(and(scoped(calendars, userId), eq(calendars.id, calendarId)))
        .get();
      if (
        calendar === undefined ||
        calendar.origin !== 'google' ||
        calendar.googleCalendarId === null
      ) {
        return null;
      }
      const remote = core.db
        .select()
        .from(calendarAccountCalendars)
        .where(
          and(
            scoped(calendarAccountCalendars, userId),
            eq(calendarAccountCalendars.googleCalendarId, calendar.googleCalendarId),
            eq(calendarAccountCalendars.isSelected, true),
          ),
        )
        .orderBy(asc(calendarAccountCalendars.createdAt), asc(calendarAccountCalendars.id))
        .get();
      if (remote === undefined) {
        return null;
      }
      // SEG-3-06: sem conta conectada nada é enfileirado. A linha pendente criada aqui ficaria
      // fantasma (o envio recusa com 409) e apareceria em `pendingPushes` até reconectar. A
      // varredura de hash reenfileira se o dono reconectar e editar de novo.
      const account = core.db
        .select({ status: calendarAccounts.status, cipher: calendarAccounts.refreshTokenCipher })
        .from(calendarAccounts)
        .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, remote.accountId)))
        .get();
      if (account === undefined || account.status !== 'connected' || account.cipher === null) {
        return null;
      }
      return { accountId: remote.accountId, calendarId: calendar.id };
    },
  };
}
