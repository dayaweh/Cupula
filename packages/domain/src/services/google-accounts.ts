import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import {
  CALENDAR_PALETTES,
  GOOGLE_LIMITS,
  LIMITS,
  googleAccessRoleSchema,
  googleCalendarIdSchema,
  googleErrorCodeSchema,
} from '@cupula/contracts';
import type {
  CalendarPalette,
  GoogleCalendar,
  GoogleCalendarList,
  GoogleCalendarsInput,
  GoogleDisconnectInput,
  GoogleDisconnectResult,
  GoogleErrorCode,
  GoogleStatus,
} from '@cupula/contracts';
import { openSecret, sealSecret } from '@cupula/crypto';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarOauthStates,
  calendarOutbox,
  calendars,
  eventExceptions,
  events,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type { Calendar as CalendarRow, CalendarAccount } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Clock, Ctx, Logger } from '../ctx.ts';
import { userCtx } from '../ctx.ts';
import { ConflictError, InvalidStateError, ValidationError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, GoogleClientLogger, RemoteCalendar } from '../google/client.ts';
import { GOOGLE_ENDPOINTS } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError } from '../google/errors.ts';
import {
  buildAuthorizationUrl,
  exchangeCode,
  refreshAccessToken,
  revokeToken,
} from '../google/oauth.ts';
import type { TokenSet } from '../google/oauth.ts';
import { paletteFromGoogleColor } from '../google/palette.ts';
import { createPkcePair, newState } from '../google/pkce.ts';
import type { RandomBytes } from '../google/pkce.ts';
import { createRemindersService } from './reminders.ts';
import { accessTokenStore } from './google-token-store.ts';
import { GOOGLE_SCOPES } from '../google/scopes.ts';

/**
 * `GoogleAccountsService` (contrato da fase 3, seções 2.1–2.4, 2.9, 2.11, 4.2, 6.1–6.4 e B2).
 *
 * O serviço é a porta entre o app e a conta Google: começa e conclui o fluxo OAuth com PKCE,
 * lista e escolhe calendários, mostra o status e desconecta. O motor de sincronização
 * (`GoogleSyncService`, pistas B3/B4) é outra peça: `syncNow`, `conflicts` e o cache de
 * access token dele não são desta tarefa.
 *
 * Regras que este arquivo sustenta, uma a uma:
 *
 * - **`state` de uso único**: o banco guarda só o SHA-256, com validade de 10 min; a troca
 *   consome a linha antes de falar com o Google (S16). `code_verifier` vai cifrado com a
 *   subchave `tokens` e AAD `"<id da linha>:code_verifier"` (2.3).
 * - **Sem sessão HTTP**: `completeConnect` acha o dono pelo `state` e monta o próprio `Ctx`
 *   (`userCtx`) — o cookie `__Host-` não chega em `127.0.0.1` (2.2, passo 4).
 * - **Token nunca em claro**: só o refresh token em repouso, cifrado; o access token vive
 *   num `Map` deste processo e some com ele. `status` não tem campo de token (2.3 e S19).
 * - **Escopo mínimo**: só calendários com `accessRole = 'owner'` podem ser escolhidos; os
 *   compartilhados aparecem desabilitados (2.1).
 * - **Desconectar é seguro**: revoga no Google (best effort), zera o cipher e mantém os
 *   eventos como cópia local por padrão (`keepEvents`, decisão 12 do dono, 2.11 e S27).
 */

// ---------------------------------------------------------------------------------------
// Resultado do callback (2.2, passo 5)
// ---------------------------------------------------------------------------------------

/**
 * Códigos fechados que o callback devolve à tela. `fechado` (cofre selado) é decidido pelo
 * servidor antes de chegar aqui; o domínio só produz estes quatro.
 */
export const GOOGLE_CONNECT_OUTCOMES = ['conectado', 'recusado', 'expirado', 'erro'] as const;
export type GoogleConnectOutcome = (typeof GOOGLE_CONNECT_OUTCOMES)[number];

/** O que o callback recebe da query do Google (`code`/`state` ou `error`). */
export interface GoogleConnectCallbackInput {
  readonly code?: string | undefined;
  readonly state?: string | undefined;
  readonly error?: string | undefined;
}

/** Devolvido por `beginConnect`: para onde navegar e até quando o `state` vale. */
export interface GoogleConnectStart {
  readonly authorizationUrl: string;
  readonly expiresAt: number;
}

// ---------------------------------------------------------------------------------------
// Constantes locais
// ---------------------------------------------------------------------------------------

/** Margem para renovar o access token antes de ele vencer (4.3). */
const ACCESS_TOKEN_MARGIN_MS = 60_000;
/** Teto do e-mail da conta (3.1). */
const MAX_ACCOUNT_EMAIL = 320;
/** Teto do nome do calendário remoto (3.1 e 6.3). */
const MAX_REMOTE_SUMMARY = 200;
/** Teto da coluna `token_scopes` (3.1). */
const MAX_TOKEN_SCOPES = 1_000;
const MAX_SCOPES = 5;
const MAX_SCOPE_LENGTH = 200;
/** Nome do calendário-espelho: o mesmo teto do calendário local (fase 2, 6.4). */
const MAX_MIRROR_NAME = LIMITS.calendarName;
/** Nome usado quando o Google devolve um calendário sem nome. */
const FALLBACK_MIRROR_NAME = 'Calendário do Google';
const ACCESS_TOKEN_FIELD = 'refresh_token';
const CODE_VERIFIER_FIELD = 'code_verifier';
/** Marcas de direção que nunca entram em texto do Google (SEG-2-04). */
const BIDI_MARKS = /[\u202a-\u202e\u2066-\u2069]/gu;
const CONTROL_CHARS = /\p{Cc}/gu;
const WHITESPACE = /\s+/gu;

// ---------------------------------------------------------------------------------------
// Dependências e interface
// ---------------------------------------------------------------------------------------

export interface GoogleAccountsOptions {
  /**
   * Subchave `tokens` derivada da chave mestra (`packages/crypto`). Só ela abre o refresh
   * token e o `code_verifier`; a exportação em claro leva apenas ciphertext inútil (2.3).
   */
  readonly tokensKey: Buffer;
  /** `redirect_uri` do loopback do app, montado pelo servidor a partir da porta (2.2). */
  readonly redirectUri: string;
  /** `GOOGLE_CLIENT_ID` do `.env`; ausente = app sem conexão configurada (2.2). */
  readonly clientId?: string | null | undefined;
  /** `GOOGLE_CLIENT_SECRET` do `.env`; ausente = app sem conexão configurada (2.2). */
  readonly clientSecret?: string | null | undefined;
  /** Endpoints (o servidor falso entra aqui nos testes, 6.9). */
  readonly endpoints?: GoogleEndpoints | undefined;
  /** `fetch` injetável para os testes; produção usa o global do Node (2.4). */
  readonly fetch?: typeof fetch | undefined;
  /** Log do app. Recebe só código e status — nunca token, corpo ou cabeçalho (6.4). */
  readonly logger?: Logger | undefined;
  /** Relógio: `completeConnect` não tem `Ctx`, então usa este (produção: `Date.now`). */
  readonly now?: Clock | undefined;
  /** Fonte de aleatoriedade do `state`/PKCE; o teste injeta uma determinística (6.2). */
  readonly random?: RandomBytes | undefined;
  /** Cliente pronto (testes de integração); o padrão é a fábrica com os endpoints. */
  readonly client?: GoogleCalendarClient | undefined;
}

/**
 * O que a B2 entrega (4.2). `syncNow` e `conflicts` pertencem ao motor (B3/B4) e serão
 * acrescentados na fiação do serviço (B6), junto com o cache de token compartilhado (4.3).
 */
export interface GoogleAccountsService {
  /** Nunca devolve token; `configured` reflete o `.env` (4.2 e 5.2). */
  status(ctx: Ctx): GoogleStatus;
  /** Gera `state`/PKCE, grava a linha pendente e monta a URL do Google (2.2, passo 1–2). */
  beginConnect(ctx: Ctx): GoogleConnectStart;
  /** Sem `ctx` de sessão: resolve o usuário pelo `state` e conclui o fluxo (2.2, passo 4). */
  completeConnect(input: GoogleConnectCallbackInput): Promise<GoogleConnectOutcome>;
  /** Chama o `calendarList` ao vivo, persiste o resultado e devolve ≤ 250 (2.9). */
  listCalendars(ctx: Ctx): Promise<GoogleCalendarList>;
  /** Lista completa: cria/religa o calendário-espelho e limpa o token de quem foi remarcado. */
  setSelection(ctx: Ctx, input: GoogleCalendarsInput): GoogleCalendarList;
  /**
   * Revoga no Google, zera o cipher, fecha a fila e limpa os tokens de sincronização.
   * `keepEvents` verdadeiro (padrão da tela) mantém os eventos como cópia local (2.11).
   */
  disconnect(ctx: Ctx, input: GoogleDisconnectInput): Promise<GoogleDisconnectResult>;
}

// ---------------------------------------------------------------------------------------
// Auxiliares puros
// ---------------------------------------------------------------------------------------

interface GoogleClientCredentials {
  readonly clientId: string;
  readonly clientSecret: string;
}

function readCredentials(options: GoogleAccountsOptions): GoogleClientCredentials | null {
  const clientId = options.clientId?.trim() ?? '';
  const clientSecret = options.clientSecret?.trim() ?? ''; // scan-secrets: allow (identificador, não é valor)
  return clientId.length > 0 && clientSecret.length > 0 ? { clientId, clientSecret } : null;
}

function hashState(state: string): string {
  return createHash('sha256').update(state, 'utf8').digest('hex');
}

/**
 * Texto de fora vira texto puro de uma linha: marcas de direção e caracteres de controle
 * saem, espaços colapsam e o teto é aplicado (2.7, 6.3 e SEG-2-04).
 */
function cleanSingleLine(value: string, max: number): string {
  const withoutBidi = value.replace(BIDI_MARKS, '');
  const collapsed = withoutBidi.replace(WHITESPACE, ' ').replace(CONTROL_CHARS, ' ').trim();
  return collapsed.slice(0, max);
}

function cleanAccountEmail(value: string): string {
  return cleanSingleLine(value, MAX_ACCOUNT_EMAIL);
}

function mirrorName(summary: string): string {
  const clean = cleanSingleLine(summary, MAX_MIRROR_NAME);
  return clean.length === 0 ? FALLBACK_MIRROR_NAME : clean;
}

function paletteKey(accountId: string, googleCalendarId: string): string {
  return `${accountId}:${googleCalendarId}`;
}

/**
 * Códigos em que a conta precisa ser reconectada (6.1 e 6.7): o token não vale mais ou a
 * permissão foi retirada. Transitórios (`rate_limited`, `network`…) não mudam o estado.
 */
function needsReconnect(code: GoogleErrorCode): boolean {
  return (
    code === 'unauthorized' ||
    code === 'revoked' ||
    code === 'insufficient_permissions' ||
    code === 'not_configured'
  );
}

function readScopes(tokenScopes: string | null): string[] {
  if (tokenScopes === null) {
    return [];
  }
  return tokenScopes
    .split(' ')
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0 && scope.length <= MAX_SCOPE_LENGTH)
    .slice(0, MAX_SCOPES);
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGoogleAccountsService(
  core: Core,
  options: GoogleAccountsOptions,
): GoogleAccountsService {
  const { db } = core;
  const tokensKey = options.tokensKey;
  const endpoints = options.endpoints ?? GOOGLE_ENDPOINTS;
  const logger = options.logger;
  const credentials = readCredentials(options);
  const clock = options.now ?? Date.now;
  const reminders = createRemindersService(core);

  const clientLogger: GoogleClientLogger | undefined =
    logger === undefined
      ? undefined
      : {
          warn(entry) {
            logger.warn('Chamada ao Google falhou.', {
              status: entry.status ?? 0,
              code: entry.code,
              attempt: entry.attempt,
            });
          },
        };
  const client =
    options.client ??
    createGoogleCalendarClient({
      endpoints,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(clientLogger === undefined ? {} : { logger: clientLogger }),
    });

  /**
   * `accountId → token`, só na memória; reiniciar custa um `refresh` (2.3). O mesmo `Map` é do
   * motor (REV-3-02): desconectar ou fechar o cofre esquece o token dos dois de uma vez.
   */
  const accessTokens = accessTokenStore(core);
  /**
   * Paleta derivada do `backgroundColor` do último `calendarList` (2.9). O esquema não
   * guarda a cor do Google — só a nossa paleta, e só no calendário-espelho —, então este
   * mapa serve ao diálogo de escolha, que sempre abre depois de um `listCalendars`.
   */
  const derivedPalettes = new Map<string, CalendarPalette>();

  // -------------------------------------------------------------------------------------
  // Leituras escopadas
  // -------------------------------------------------------------------------------------

  function findAccount(userId: string): CalendarAccount | undefined {
    return db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.provider, 'google')))
      .get();
  }

  function accountCalendars(userId: string, accountId: string) {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
        ),
      )
      .orderBy(asc(calendarAccountCalendars.createdAt), asc(calendarAccountCalendars.id))
      .all();
  }

  /** Espelho local do calendário remoto, procurado pelo id do Google (2.9 e 2.11). */
  function findMirror(userId: string, googleCalendarId: string): CalendarRow | undefined {
    return db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, userId), eq(calendars.googleCalendarId, googleCalendarId)))
      .orderBy(asc(calendars.createdAt), asc(calendars.id))
      .get();
  }

  function liveLocalCalendars(userId: string): CalendarRow[] {
    return db.select().from(calendars).where(scoped(calendars, userId)).all();
  }

  function pendingPushes(userId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(calendarOutbox)
      .where(and(scoped(calendarOutbox, userId), isNull(calendarOutbox.doneAt)))
      .get();
    return row?.n ?? 0;
  }

  function mirrorSeriesCount(userId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(calendarMirrorSeries)
      .where(scoped(calendarMirrorSeries, userId))
      .get();
    return row?.n ?? 0;
  }

  function unusableAccountError(account: CalendarAccount | undefined): ConflictError {
    if (
      account === undefined ||
      account.status === 'disconnected' ||
      account.refreshTokenCipher === null
    ) {
      return new ConflictError('Conecte o Google antes de continuar.');
    }
    return new ConflictError('O acesso ao Google precisa ser renovado. Conecte de novo.');
  }

  function requireConnectedAccount(ctx: Ctx): CalendarAccount {
    const account = findAccount(ctx.userId);
    if (
      account === undefined ||
      account.status !== 'connected' ||
      account.refreshTokenCipher === null
    ) {
      throw unusableAccountError(account);
    }
    return account;
  }

  // -------------------------------------------------------------------------------------
  // Estado da conta
  // -------------------------------------------------------------------------------------

  /**
   * Marca o erro na conta (4.3). `reconnect_required` é transição de estado da conta, então
   * passa por `mutate` com resumo genérico e sem retrato — o token nunca entra no histórico
   * (2.3 e 2.10). Erro transitório também fica registrado no status (`last_error_code`).
   */
  function markAccountError(
    ctx: Ctx,
    accountId: string,
    code: GoogleErrorCode,
    choices: { readonly reconnect: boolean; readonly clearCipher: boolean },
  ): void {
    const now = ctx.now();
    core.mutate(
      ctx,
      {
        action: 'custom',
        entityType: 'calendar_account',
        entityId: accountId,
        summary: choices.reconnect
          ? 'Conta do Google precisa reconectar'
          : 'Falha ao falar com o Google',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarAccounts)
          .set({
            lastErrorCode: code,
            lastErrorAt: now,
            ...(choices.reconnect ? { status: 'reconnect_required' as const } : {}),
            ...(choices.clearCipher ? { refreshTokenCipher: null, tokenScopes: null } : {}),
            ...touch(now),
          })
          .where(eq(calendarAccounts.id, accountId))
          .run();
      },
    );
    if (choices.clearCipher) {
      accessTokens.delete(accountId);
    }
  }

  /** Linhas de `state` pendentes do usuário somem quando a conexão termina (2.2). */
  function discardStates(userId: string, now: number): void {
    core.transaction(() => {
      db.update(calendarOauthStates)
        .set(softDelete(now))
        .where(and(scoped(calendarOauthStates, userId)))
        .run();
    });
  }

  function credentialsOrThrow(): GoogleClientCredentials {
    if (credentials === null) {
      throw new InvalidStateError(
        'O Google ainda não está configurado neste computador. Veja o passo a passo no README.',
      );
    }
    return credentials;
  }

  // -------------------------------------------------------------------------------------
  // CalendarList: persistência e leitura
  // -------------------------------------------------------------------------------------

  /**
   * Grava o `calendarList` recebido (2.9 e 4.2): texto puro com teto, `accessRole` da lista
   * fechada, no máximo 250 linhas e religação do espelho existente pelo `google_calendar_id`
   * (2.11, passo 4). Item com id ou papel inválido é pulado, não derruba a lista.
   */
  /**
   * Grava o `calendarList` recebido (2.9 e 4.2): texto puro com teto, `accessRole` da lista
   * fechada, no máximo 250 linhas e religação do espelho existente pelo `google_calendar_id`
   * (2.11, passo 4). Item com id ou papel inválido é pulado, não derruba a lista.
   *
   * `apply = false` é o ensaio: devolve se algo mudaria, sem tocar no banco. O `listCalendars`
   * usa isso para só registrar a alteração quando o Google realmente mudou a lista.
   */
  function syncRemoteCalendars(
    userId: string,
    accountId: string,
    now: number,
    remotes: readonly RemoteCalendar[],
    apply: boolean,
  ): boolean {
    const known = new Map(
      accountCalendars(userId, accountId).map((row) => [row.googleCalendarId, row]),
    );
    const seen = new Set<string>();
    let changed = false;
    for (const remote of remotes) {
      if (seen.size >= GOOGLE_LIMITS.calendarsPerAccount) {
        break;
      }
      if (seen.has(remote.id)) {
        continue;
      }
      const id = googleCalendarIdSchema.safeParse(remote.id);
      const role = googleAccessRoleSchema.safeParse(remote.accessRole);
      if (!id.success || !role.success) {
        continue;
      }
      seen.add(remote.id);
      derivedPalettes.set(
        paletteKey(accountId, remote.id),
        paletteFromGoogleColor(remote.backgroundColor ?? ''),
      );
      const summary = cleanSingleLine(remote.summary, MAX_REMOTE_SUMMARY);
      const row = known.get(remote.id);
      if (row === undefined) {
        changed = true;
        if (apply) {
          db.insert(calendarAccountCalendars)
            .values({
              id: newId(),
              userId,
              accountId,
              createdAt: now,
              updatedAt: now,
              googleCalendarId: remote.id,
              summary,
              accessRole: role.data,
              isPrimary: remote.primary,
              isSelected: false,
            })
            .run();
        }
      } else {
        // Só a religação perdida volta: um calendário desmarcado de propósito continua
        // desmarcado (ele mantém `localCalendarId`, então cai fora desta condição).
        const relink = row.localCalendarId === null ? findMirror(userId, remote.id) : undefined;
        const differs =
          row.summary !== summary ||
          row.accessRole !== role.data ||
          row.isPrimary !== remote.primary ||
          relink !== undefined;
        if (differs) {
          changed = true;
          if (apply) {
            db.update(calendarAccountCalendars)
              .set({
                summary,
                accessRole: role.data,
                isPrimary: remote.primary,
                ...(relink === undefined ? {} : { localCalendarId: relink.id, isSelected: true }),
                ...touch(now),
              })
              .where(
                and(
                  scoped(calendarAccountCalendars, userId),
                  eq(calendarAccountCalendars.id, row.id),
                ),
              )
              .run();
          }
        }
      }
    }
    return changed;
  }

  function listFromStored(userId: string, accountId: string): GoogleCalendarList {
    const localById = new Map(liveLocalCalendars(userId).map((row) => [row.id, row]));
    const items: GoogleCalendar[] = [];
    for (const row of accountCalendars(userId, accountId)) {
      if (items.length >= GOOGLE_LIMITS.calendarsPerAccount) {
        break;
      }
      const linked = row.localCalendarId === null ? undefined : localById.get(row.localCalendarId);
      const selectable = row.accessRole === 'owner';
      const derived = derivedPalettes.get(paletteKey(accountId, row.googleCalendarId));
      items.push({
        googleCalendarId: row.googleCalendarId,
        summary: row.summary,
        accessRole: row.accessRole,
        isPrimary: row.isPrimary,
        selectable,
        isSelected: row.isSelected && selectable && linked !== undefined,
        palette: linked?.palette ?? derived ?? 'blue',
        localCalendarId: linked?.id ?? null,
      });
    }
    return { items };
  }

  // -------------------------------------------------------------------------------------
  // Access token (memória) e refresh
  // -------------------------------------------------------------------------------------

  async function accessTokenFor(ctx: Ctx, account: CalendarAccount): Promise<string> {
    const now = ctx.now();
    const cached = accessTokens.get(account.id);
    if (cached !== undefined && cached.expiresAt - now > ACCESS_TOKEN_MARGIN_MS) {
      return cached.token;
    }
    if (account.refreshTokenCipher === null) {
      throw unusableAccountError(account);
    }
    const active = credentialsOrThrow();
    let refreshToken: string;
    try {
      refreshToken = openSecret(
        tokensKey,
        { rowId: account.id, field: ACCESS_TOKEN_FIELD },
        account.refreshTokenCipher,
      );
    } catch {
      // Cipher que não abre (chave de outra máquina, blob corrompido) é "precisa
      // reconectar", nunca erro fatal (2.3): o cipher inútil é descartado.
      markAccountError(ctx, account.id, 'unauthorized', { reconnect: true, clearCipher: true });
      throw new ConflictError('Não foi possível abrir o acesso ao Google. Conecte de novo.');
    }
    try {
      const refreshed = await refreshAccessToken({
        refreshToken,
        clientId: active.clientId,
        clientSecret: active.clientSecret, // scan-secrets: allow (identificador, não é valor)
        endpoints,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        now: () => ctx.now(),
      });
      accessTokens.set(account.id, {
        token: refreshed.accessToken,
        expiresAt: refreshed.expiresAt,
      });
      return refreshed.accessToken;
    } catch (error) {
      if (error instanceof GoogleApiError) {
        markAccountError(ctx, account.id, error.code, {
          reconnect: needsReconnect(error.code),
          clearCipher: false,
        });
      }
      throw error;
    }
  }

  // -------------------------------------------------------------------------------------
  // Status
  // -------------------------------------------------------------------------------------

  function status(ctx: Ctx): GoogleStatus {
    const account = findAccount(ctx.userId);
    if (account === undefined) {
      return {
        configured: credentials !== null,
        connected: false,
        status: 'disconnected',
        accountEmail: null,
        connectedAt: null,
        scopes: [],
        lastSyncAt: null,
        lastSyncResult: null,
        error: null,
        calendars: { total: 0, selected: 0, readOnly: 0 },
        pendingPushes: 0,
        unsupportedSeries: 0,
        nextPollAt: null,
      };
    }
    const rows = accountCalendars(ctx.userId, account.id);
    const parsedError =
      account.lastErrorCode === null
        ? null
        : googleErrorCodeSchema.safeParse(account.lastErrorCode);
    return {
      configured: credentials !== null,
      connected: account.status === 'connected' && account.refreshTokenCipher !== null,
      status: account.status,
      accountEmail: account.accountEmail === null ? null : cleanAccountEmail(account.accountEmail),
      connectedAt: account.connectedAt,
      scopes: readScopes(account.tokenScopes),
      lastSyncAt: account.lastSyncAt,
      lastSyncResult: account.lastSyncResult,
      error:
        parsedError !== null && parsedError.success && account.lastErrorAt !== null
          ? { code: parsedError.data, at: account.lastErrorAt }
          : null,
      calendars: {
        total: Math.min(rows.length, GOOGLE_LIMITS.calendarsPerAccount),
        selected: Math.min(
          rows.filter((row) => row.isSelected).length,
          GOOGLE_LIMITS.calendarsSelected,
        ),
        readOnly: Math.min(
          rows.filter((row) => row.accessRole !== 'owner').length,
          GOOGLE_LIMITS.calendarsPerAccount,
        ),
      },
      pendingPushes: pendingPushes(ctx.userId),
      unsupportedSeries: Math.min(mirrorSeriesCount(ctx.userId), GOOGLE_LIMITS.unsupportedSeries),
      nextPollAt: account.nextAttemptAt,
    };
  }

  // -------------------------------------------------------------------------------------
  // beginConnect
  // -------------------------------------------------------------------------------------

  function beginConnect(ctx: Ctx): GoogleConnectStart {
    const active = credentialsOrThrow();
    const now = ctx.now();
    const state = newState(options.random);
    const pkce = createPkcePair(options.random);
    const expiresAt = now + GOOGLE_LIMITS.oauthStateTtlMs;
    const rowId = newId();
    const sealedVerifier = sealSecret(
      tokensKey,
      { rowId, field: CODE_VERIFIER_FIELD },
      pkce.verifier,
    );
    core.transaction(() => {
      db.insert(calendarOauthStates)
        .values({
          id: rowId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          // O `state` cru nunca vai ao banco (2.2, passo 1 e 6.2).
          stateHash: hashState(state),
          codeVerifierCipher: sealedVerifier,
          redirectUri: options.redirectUri,
          expiresAt,
        })
        .run();
    });
    return {
      authorizationUrl: buildAuthorizationUrl({
        clientId: active.clientId,
        redirectUri: options.redirectUri,
        state,
        codeChallenge: pkce.challenge,
        endpoints,
      }),
      expiresAt,
    };
  }

  // -------------------------------------------------------------------------------------
  // completeConnect (sem sessão)
  // -------------------------------------------------------------------------------------

  async function completeConnect(input: GoogleConnectCallbackInput): Promise<GoogleConnectOutcome> {
    const state = input.state?.trim() ?? '';
    if (state.length === 0) {
      return 'expirado';
    }
    const now = clock();
    const row = db
      .select()
      .from(calendarOauthStates)
      .where(
        and(
          eq(calendarOauthStates.stateHash, hashState(state)),
          isNull(calendarOauthStates.consumedAt),
          isNull(calendarOauthStates.deletedAt),
        ),
      )
      .orderBy(asc(calendarOauthStates.createdAt))
      .get();
    // Desconhecido, consumido ou já apagado: nada de Google, nada de token (S16).
    if (row === undefined || row.expiresAt <= now) {
      return 'expirado';
    }
    // Uso único de verdade: consome antes de falar com o Google. Se outra chamada chegou
    // primeiro, esta não troca código nenhum.
    const consumed = core.transaction(() => {
      const outcome = db
        .update(calendarOauthStates)
        .set({ consumedAt: now, ...touch(now) })
        .where(
          and(
            eq(calendarOauthStates.id, row.id),
            isNull(calendarOauthStates.consumedAt),
            isNull(calendarOauthStates.deletedAt),
          ),
        )
        .run();
      return outcome.changes === 1;
    });
    if (!consumed) {
      return 'expirado';
    }
    const userId = row.userId;

    // `error=access_denied` (ou qualquer erro do Google): o `state` já foi consumido e a
    // conta fica exatamente como estava (S17). O `error_description` nem chega aqui. As
    // outras tentativas em andamento continuam valendo.
    if (input.error !== undefined && input.error.length > 0) {
      return 'recusado';
    }
    const code = input.code?.trim() ?? '';
    if (code.length === 0 || credentials === null) {
      return 'erro';
    }
    let verifier: string;
    try {
      verifier = openSecret(
        tokensKey,
        { rowId: row.id, field: CODE_VERIFIER_FIELD },
        row.codeVerifierCipher,
      );
    } catch {
      // Cipher que não abre é tratado como fluxo expirado: sem chamada ao Google (2.3).
      return 'expirado';
    }

    let tokens: TokenSet;
    try {
      tokens = await exchangeCode({
        code,
        codeVerifier: verifier,
        // O `redirect_uri` usado na autorização vem da linha, não do cliente (2.2).
        redirectUri: row.redirectUri,
        clientId: credentials.clientId,
        clientSecret: credentials.clientSecret, // scan-secrets: allow (identificador, não é valor)
        endpoints,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        now: clock,
      });
    } catch (error) {
      if (error instanceof GoogleApiError && logger !== undefined) {
        logger.warn('Troca do código do Google falhou.', {
          code: error.code,
          status: error.status ?? 0,
        });
      }
      return 'erro';
    }
    if (tokens.refreshToken === null) {
      // Sem `refresh_token` não há conexão durável — e nunca guardamos access token (2.3).
      return 'erro';
    }

    let remotes: RemoteCalendar[] | null = null;
    try {
      remotes = await client.listCalendars(
        tokens.accessToken,
        AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs),
      );
    } catch (error) {
      // A conexão vale mesmo sem a lista: o diálogo de escolha a busca de novo (2.9).
      if (error instanceof GoogleApiError && logger !== undefined) {
        logger.warn('Lista de calendários do Google falhou depois da conexão.', {
          code: error.code,
          status: error.status ?? 0,
        });
      }
      remotes = null;
    }

    const granted = tokens.scopes.slice(0, MAX_SCOPES);
    // Escopo que o dono desmarcou na tela do Google deixa a conta em `reconnect_required`
    // em vez de falhar em cada chamada (6.1).
    const missingScopes = GOOGLE_SCOPES.some((scope) => !granted.includes(scope));
    const nextStatus = missingScopes ? 'reconnect_required' : 'connected';
    const existing = findAccount(userId);
    const accountId = existing?.id ?? newId();
    const seal = sealSecret(
      tokensKey,
      { rowId: accountId, field: ACCESS_TOKEN_FIELD },
      tokens.refreshToken,
    );
    const primary = remotes?.find((remote) => remote.primary);
    const accountEmail =
      primary === undefined ? (existing?.accountEmail ?? null) : cleanAccountEmail(primary.id);
    const tokenScopes = granted.join(' ').slice(0, MAX_TOKEN_SCOPES);
    const callbackCtx = userCtx(userId, 'google-callback', clock);

    core.mutate(
      callbackCtx,
      {
        action: existing === undefined ? 'create' : 'update',
        entityType: 'calendar_account',
        entityId: accountId,
        summary:
          existing === undefined ? 'Conta do Google conectada' : 'Conta do Google reconectada',
        // O retrato da conta teria o cipher no histórico; token nunca entra em
        // `activity_log` (2.3 e S19).
        snapshot: () => null,
        undoable: false,
      },
      () => {
        if (existing === undefined) {
          db.insert(calendarAccounts)
            .values({
              id: accountId,
              userId,
              createdAt: now,
              updatedAt: now,
              provider: 'google',
              accountEmail,
              status: nextStatus,
              refreshTokenCipher: seal,
              tokenScopes,
              connectedAt: now,
              nextAttemptAt: now,
              consecutiveFailures: 0,
              ...(missingScopes
                ? { lastErrorCode: 'insufficient_permissions', lastErrorAt: now }
                : {}),
            })
            .run();
        } else {
          db.update(calendarAccounts)
            .set({
              status: nextStatus,
              accountEmail,
              refreshTokenCipher: seal,
              tokenScopes,
              connectedAt: now,
              lastErrorCode: missingScopes ? 'insufficient_permissions' : null,
              lastErrorAt: missingScopes ? now : null,
              consecutiveFailures: 0,
              nextAttemptAt: now,
              revocationPending: false,
              ...touch(now),
            })
            .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, accountId)))
            .run();
        }
        if (remotes !== null) {
          syncRemoteCalendars(userId, accountId, now, remotes, true);
        }
      },
    );

    accessTokens.set(accountId, {
      token: tokens.accessToken,
      expiresAt: tokens.expiresAt,
    });
    // A conexão deu certo: as outras linhas de `state` do usuário saem (2.2, passo 4).
    discardStates(userId, now);
    return missingScopes ? 'erro' : 'conectado';
  }

  // -------------------------------------------------------------------------------------
  // listCalendars
  // -------------------------------------------------------------------------------------

  async function listCalendars(ctx: Ctx): Promise<GoogleCalendarList> {
    const account = requireConnectedAccount(ctx);
    const attempt = async (): Promise<RemoteCalendar[]> => {
      const accessToken = await accessTokenFor(ctx, account);
      return client.listCalendars(accessToken, AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs));
    };
    let remotes: RemoteCalendar[];
    try {
      remotes = await attempt();
    } catch (error) {
      if (!(error instanceof GoogleApiError) || error.code !== 'unauthorized') {
        if (error instanceof GoogleApiError) {
          markAccountError(ctx, account.id, error.code, {
            reconnect: needsReconnect(error.code),
            clearCipher: false,
          });
        }
        throw error;
      }
      // Token em cache que o Google já não aceita: descarta e renova uma vez. Um segundo
      // `401` é de conta e vira `reconnect_required` (4.3 e 6.7).
      accessTokens.delete(account.id);
      try {
        remotes = await attempt();
      } catch (retryError) {
        if (retryError instanceof GoogleApiError) {
          markAccountError(ctx, account.id, retryError.code, {
            reconnect: needsReconnect(retryError.code),
            clearCipher: false,
          });
        }
        throw retryError;
      }
    }
    const now = ctx.now();
    // A lista só é gravada quando o Google realmente mudou algo: abrir a tela de
    // Integrações não vira uma entrada de atividade em cada visita.
    if (syncRemoteCalendars(ctx.userId, account.id, now, remotes, false)) {
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'calendar_account',
          entityId: account.id,
          summary: 'Calendários do Google atualizados',
          snapshot: () => null,
          undoable: false,
        },
        () => {
          syncRemoteCalendars(ctx.userId, account.id, now, remotes, true);
        },
      );
    }
    return listFromStored(ctx.userId, account.id);
  }

  // -------------------------------------------------------------------------------------
  // setSelection
  // -------------------------------------------------------------------------------------

  function createMirror(
    ctx: Ctx,
    googleCalendarId: string,
    summary: string,
    palette: CalendarPalette,
    now: number,
  ): string {
    const last = db
      .select({ value: max(calendars.position) })
      .from(calendars)
      .where(scoped(calendars, ctx.userId))
      .get();
    const id = newId();
    db.insert(calendars)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: mirrorName(summary),
        palette,
        position: (last?.value ?? -1) + 1,
        isVisible: true,
        isDefault: false,
        origin: 'google',
        googleCalendarId,
      })
      .run();
    return id;
  }

  function setSelection(ctx: Ctx, input: GoogleCalendarsInput): GoogleCalendarList {
    const account = requireConnectedAccount(ctx);
    const now = ctx.now();
    const rows = accountCalendars(ctx.userId, account.id);
    const byGoogleId = new Map(rows.map((row) => [row.googleCalendarId, row]));
    const given = new Set(input.items.map((item) => item.googleCalendarId));

    // Lista completa, como `PUT /calendars/order` (2.9): o conjunto precisa ser o mesmo,
    // cada calendário uma vez. Nada é aplicado pela metade.
    if (
      given.size !== input.items.length ||
      given.size !== byGoogleId.size ||
      input.items.some((item) => !byGoogleId.has(item.googleCalendarId))
    ) {
      throw new ValidationError(
        'A lista precisa conter todos os calendários do Google, cada um uma vez.',
      );
    }
    const chosen = input.items.filter((item) => item.isSelected);
    if (chosen.length > GOOGLE_LIMITS.calendarsSelected) {
      throw new ValidationError(
        `Dá para sincronizar no máximo ${String(GOOGLE_LIMITS.calendarsSelected)} calendários.`,
      );
    }
    for (const item of input.items) {
      if (item.palette !== undefined && !CALENDAR_PALETTES.includes(item.palette)) {
        throw new ValidationError('Paleta de calendário inválida.');
      }
      if (item.isSelected && byGoogleId.get(item.googleCalendarId)?.accessRole !== 'owner') {
        // Escopo mínimo (2.1): calendário compartilhado aparece, mas não sincroniza.
        throw new ValidationError(
          'Este calendário é compartilhado: o escopo mínimo do Google não permite sincronizá-lo.',
        );
      }
    }

    for (const item of input.items) {
      const remote = byGoogleId.get(item.googleCalendarId);
      if (remote === undefined) {
        continue;
      }
      const wantSelected = item.isSelected && remote.accessRole === 'owner';
      const mirror = findMirror(ctx.userId, remote.googleCalendarId);
      const paletteChanged =
        item.palette !== undefined && mirror !== undefined && mirror.palette !== item.palette;
      if (remote.isSelected === wantSelected && !paletteChanged) {
        continue;
      }

      if (remote.isSelected === wantSelected) {
        // Só a cor mudou: é alteração de calendário comum, desfazível como na fase 2 (2.10).
        if (item.palette !== undefined && mirror !== undefined) {
          const palette = item.palette;
          core.mutate(
            ctx,
            {
              action: 'update',
              entityType: 'calendar',
              entityId: mirror.id,
              summary: 'Cor do calendário alterada',
            },
            () => {
              db.update(calendars)
                .set({ palette, ...touch(now) })
                .where(and(scoped(calendars, ctx.userId), eq(calendars.id, mirror.id)))
                .run();
            },
          );
        }
        continue;
      }

      if (wantSelected) {
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'calendar_account_calendar',
            entityId: remote.id,
            summary: 'Calendário do Google selecionado',
            undoable: false,
          },
          () => {
            const localCalendarId =
              mirror === undefined
                ? createMirror(
                    ctx,
                    remote.googleCalendarId,
                    remote.summary,
                    item.palette ??
                      derivedPalettes.get(paletteKey(account.id, remote.googleCalendarId)) ??
                      'blue',
                    now,
                  )
                : mirror.id;
            if (mirror !== undefined) {
              db.update(calendars)
                .set({
                  // O nome é do dono desde a fase 2: religar não desfaz um renomeio local.
                  isVisible: true,
                  origin: 'google',
                  googleCalendarId: remote.googleCalendarId,
                  ...(item.palette === undefined ? {} : { palette: item.palette }),
                  ...touch(now),
                })
                .where(and(scoped(calendars, ctx.userId), eq(calendars.id, mirror.id)))
                .run();
            }
            db.update(calendarAccountCalendars)
              .set({
                isSelected: true,
                localCalendarId,
                // Remarcar limpa o `syncToken` e força a sincronização completa (2.9).
                syncToken: null,
                syncTokenAt: null,
                fullSyncPageToken: null,
                fullSyncStartedAt: null,
                ...touch(now),
              })
              .where(
                and(
                  scoped(calendarAccountCalendars, ctx.userId),
                  eq(calendarAccountCalendars.id, remote.id),
                ),
              )
              .run();
          },
        );
      } else {
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'calendar_account_calendar',
            entityId: remote.id,
            summary: 'Calendário do Google desmarcado',
            undoable: false,
          },
          () => {
            db.update(calendarAccountCalendars)
              .set({
                isSelected: false,
                syncToken: null,
                syncTokenAt: null,
                fullSyncPageToken: null,
                fullSyncStartedAt: null,
                ...touch(now),
              })
              .where(
                and(
                  scoped(calendarAccountCalendars, ctx.userId),
                  eq(calendarAccountCalendars.id, remote.id),
                ),
              )
              .run();
            if (mirror !== undefined) {
              // Desmarcar para de sincronizar e esconde o espelho, sem apagar evento (2.9).
              db.update(calendars)
                .set({ isVisible: false, ...touch(now) })
                .where(and(scoped(calendars, ctx.userId), eq(calendars.id, mirror.id)))
                .run();
            }
          },
        );
      }
    }

    return listFromStored(ctx.userId, account.id);
  }

  // -------------------------------------------------------------------------------------
  // disconnect
  // -------------------------------------------------------------------------------------

  /** Calendários locais ligados aos remotos desta conta (2.11, passo 4 e 5). */
  function mirrorCalendarIds(userId: string, accountId: string): string[] {
    const ids = new Set<string>();
    for (const remote of accountCalendars(userId, accountId)) {
      if (remote.localCalendarId !== null) {
        ids.add(remote.localCalendarId);
      }
      for (const local of db
        .select({ id: calendars.id })
        .from(calendars)
        .where(
          and(scoped(calendars, userId), eq(calendars.googleCalendarId, remote.googleCalendarId)),
        )
        .all()) {
        ids.add(local.id);
      }
    }
    return [...ids];
  }

  async function disconnect(
    ctx: Ctx,
    input: GoogleDisconnectInput,
  ): Promise<GoogleDisconnectResult> {
    const account = findAccount(ctx.userId);
    if (account === undefined || account.status === 'disconnected') {
      throw new ConflictError('O Google já está desconectado.');
    }
    const now = ctx.now();

    // 1) Revogação best effort no Google (2.11, passo 1). Falha não impede a limpeza local.
    let revoked = false;
    if (account.refreshTokenCipher !== null && credentials !== null) {
      try {
        const refreshToken = openSecret(
          tokensKey,
          { rowId: account.id, field: ACCESS_TOKEN_FIELD },
          account.refreshTokenCipher,
        );
        revoked = await revokeToken({
          token: refreshToken,
          endpoints,
          ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
        });
      } catch {
        revoked = false;
      }
    }
    if (!revoked && logger !== undefined) {
      logger.warn('Revogação do Google não confirmada; o token local foi apagado.');
    }
    accessTokens.delete(account.id);

    // 2) Estado interno: fila pendente e tokens de sincronização (2.11, passo 2).
    const mirrorIds = mirrorCalendarIds(ctx.userId, account.id);
    // Só eventos vivos: a mensagem "apagar N eventos importados" fala do que será apagado ou
    // ficará — o tombstone não conta (REV-3-19).
    const imported =
      mirrorIds.length === 0
        ? []
        : db
            .select({ id: events.id })
            .from(events)
            .where(
              and(
                scoped(events, ctx.userId),
                inArray(events.calendarId, mirrorIds),
                eq(events.origin, 'google'),
                isNull(events.deletedAt),
              ),
            )
            .all();
    core.transaction(() => {
      // A linha pendente também recebe `done_at`: o índice único parcial da fila olha só
      // `done_at is null`, e uma linha "apagada" ainda pendente travaria o próximo envio.
      // `calendar_outbox` é estado interno do motor e escreve por `Core.transaction` (3.4).
      db.update(calendarOutbox)
        .set({ doneAt: now, ...softDelete(now) })
        .where(
          and(
            scoped(calendarOutbox, ctx.userId),
            eq(calendarOutbox.accountId, account.id),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .run();
    });
    discardStates(ctx.userId, now);

    // 3) `keepEvents = false` apaga só o que veio do Google (2.11, passo 5). O padrão da
    // tela é manter: desconectar não pode parecer "destruir meu calendário".
    if (!input.keepEvents) {
      for (const event of imported) {
        core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: 'event',
            entityId: event.id,
            summary: 'Evento importado apagado ao desconectar o Google',
            undoable: false,
          },
          () => {
            db.update(events)
              .set(softDelete(now))
              .where(and(scoped(events, ctx.userId), eq(events.id, event.id)))
              .run();
            db.update(eventExceptions)
              .set(softDelete(now))
              .where(
                and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.eventId, event.id)),
              )
              .run();
            // Apagar o evento apaga as pendentes na mesma transação (fase 2, 2.11).
            reminders.clearPendingForItem(ctx, 'event', event.id);
          },
        );
      }
    }

    // 4) A conta fica `disconnected` (não é excluída) e o cipher é descartado (2.11, 3).
    core.mutate(
      ctx,
      {
        action: 'custom',
        entityType: 'calendar_account',
        entityId: account.id,
        summary: 'Google desconectado',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarAccounts)
          .set({
            status: 'disconnected',
            refreshTokenCipher: null,
            tokenScopes: null,
            accountEmail: null,
            revocationPending: account.refreshTokenCipher !== null && !revoked,
            consecutiveFailures: 0,
            nextAttemptAt: null,
            ...touch(now),
          })
          .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, account.id)))
          .run();
        // Sem conta, o `syncToken` antigo não vale mais (2.11, passo 2).
        db.update(calendarAccountCalendars)
          .set({
            syncToken: null,
            syncTokenAt: null,
            fullSyncPageToken: null,
            fullSyncStartedAt: null,
            ...touch(now),
          })
          .where(
            and(
              scoped(calendarAccountCalendars, ctx.userId),
              eq(calendarAccountCalendars.accountId, account.id),
            ),
          )
          .run();
      },
    );

    return { revoked, events: imported.length, kept: input.keepEvents };
  }

  return {
    status,
    beginConnect,
    completeConnect,
    listCalendars,
    setSelection,
    disconnect,
  };
}
