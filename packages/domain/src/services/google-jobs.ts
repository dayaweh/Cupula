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

export const GOOGLE_SYNC_POLL_JOB_KIND = 'google.sync_poll';
export const GOOGLE_TOKEN_REFRESH_JOB_KIND = 'google.token_refresh';
export const GOOGLE_MIRROR_REFRESH_JOB_KIND = 'google.mirror_refresh';
export const GOOGLE_OUTBOX_PRUNE_JOB_KIND = 'google.outbox_prune';

const TOKEN_REFRESH_INTERVAL_MS = 60 * 60_000;
const DAILY_INTERVAL_MS = 24 * 60 * 60_000;
const BREAKER_FAILURES = 10;
const BREAKER_INTERVAL_MS = 60 * 60_000;
const PARTIAL_RECHAIN_MS = 30_000;
const ACCESS_TOKEN_MARGIN_MS = 60_000;
const ACCESS_TOKEN_FIELD = 'refresh_token';
const OUTBOX_RETENTION_MS = 30 * 24 * 60 * 60_000;
const CONFLICT_RETENTION_MS = 180 * 24 * 60 * 60_000;
const SYNC_ACTOR_ID = 'google';
export const GOOGLE_SETTINGS_LINK = '/configuracoes/integracoes';
export const GOOGLE_SYNC_NOTIFICATION_TITLE = 'Falha ao sincronizar com o Google';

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

export interface GoogleMotorOptions {
  readonly tokensKey: Buffer;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly client?: GoogleCalendarClient | undefined;
  readonly logger?: Logger | undefined;
  readonly random?: (() => number) | undefined;
}

export interface GoogleRunOptions {
  readonly trigger?: 'poll' | 'manual' | 'focus' | undefined;
  readonly accountId?: string | undefined;
  readonly mirrors?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface GoogleMotorService {
  runOnce(ctx: Ctx, options?: GoogleRunOptions): Promise<GoogleSyncResult>;
  syncNow(ctx: Ctx): Promise<GoogleSyncResult>;
  accessToken(ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string>;
  refreshMirrors(
    ctx: Ctx,
    accountId: string,
    options?: { readonly deadline?: number | undefined },
  ): Promise<void>;
  reportAccountError(ctx: Ctx, accountId: string, code: GoogleErrorCode): void;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
  dispose(): void;
  readonly conflictsService: GoogleConflictsService;
  readonly mirrorService: GoogleMirrorService;
  readonly pullService: GoogleSyncPullService;
  readonly pushService: GooglePushService;
}

export function createGoogleMotor(core: Core, options: GoogleMotorOptions): GoogleMotorService {
  const { db } = core;
  const logger = createRedactingLogger(options.logger ?? core.logger);
  const endpoints = options.endpoints ?? GOOGLE_ENDPOINTS;
  const random = options.random ?? Math.random;
  const clientCredentials = ((): { clientId: string; clientSecret: string } | null => {
    const clientId = options.clientId?.trim() ?? '';
    const clientSecret /* scan-secrets: allow (identificador, não é valor) */ =
      options.clientSecret?.trim() ?? '';
    return clientId.length > 0 && clientSecret.length > 0 ? { clientId, clientSecret } : null;
  })();

  const accessTokens = accessTokenStore(core);
  const refreshing = new Map<string, Promise<string>>();
  const running = new Set<string>();
  const manualAt = new Map<string, number>();

  const conflictsService = createGoogleConflictsService(core);
  const tokenSource = {
    accessToken: (ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string> =>
      accessToken(ctx, accountId, forceRefresh ?? false),
  };
  const reportedAccountErrors = new Map<string, GoogleErrorCode>();
  const pushService = createGooglePushService(core, {
    accessToken: (ctx, accountId) => tokenSource.accessToken(ctx, accountId, false),
    conflicts: conflictsService,
    endpoints,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.client === undefined ? {} : { client: options.client }),
    logger,
    random,
    onAccountError: (ctx, accountId, code) => {
      reportedAccountErrors.set(accountId, code);
      reportAccountError(ctx, accountId, code);
    },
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

  function markReconnect(
    ctx: Ctx,
    accountId: string,
    code: GoogleErrorCode,
    clearCipher: boolean,
  ): void {
    const account = findAccount(ctx.userId, accountId);
    writeAccountState(ctx, accountId, {
      status: 'reconnect_required',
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
      writeAccountState(ctx, account.id, { scanWatermark: ctx.now() });
      return { enqueued: 0, scanned: 0 };
    }
    let enqueued = 0;
    for (const row of rows) {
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
    writeAccountState(ctx, account.id, {
      scanWatermark: exhausted && last !== undefined ? Math.max(0, last.updatedAt - 1) : ctx.now(),
    });
    return { enqueued, scanned: rows.length };
  }

  function summarize(
    ctx: Ctx,
    accountId: string,
    result: GoogleSyncResult,
    aborted: boolean,
  ): void {
    recordSuccess(ctx, accountId, result.errors === 0 && !aborted ? 'ok' : 'partial');
  }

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
      return emptyResult();
    }
    running.add(account.id);
    const deadline = ctx.now() + GOOGLE_LIMITS.runBudgetMs;
    const stopped = (): boolean => runOptions.signal?.aborted === true || ctx.now() >= deadline;
    let result = emptyResult();
    let partial = false;
    try {
      if (stopped()) {
        partial = true;
      } else {
        reconcile(ctx, account);
      }
      if (!stopped()) {
        const push = await pushService.pushOutbox(ctx, account.id, {
          maxOperations: GOOGLE_LIMITS.outboxBatch,
          maxMs: 20_000,
        });
        result = addResult(result, pushCounters(push));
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
        const reported = reportedAccountErrors.get(account.id);
        reportedAccountErrors.delete(account.id);
        if (push.accountError !== null && reported !== push.accountError) {
          reportAccountError(ctx, account.id, push.accountError);
        }
        if (push.accountError !== null) {
          return result;
        }
      }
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
      if (!stopped() && (runOptions.mirrors === true || discoveredMirrors > 0)) {
        await mirrorService.refreshMirrors(ctx, account.id, { deadline });
      }
      summarize(ctx, account.id, result, partial);
      return result;
    } catch (error) {
      if (error instanceof GoogleApiError) {
        reportAccountError(ctx, account.id, error.code);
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
        core.logger.warn('Rodada do Google falhou na tarefa de polling.', {
          code: error instanceof GoogleApiError ? error.code : 'internal',
          detail: redactErrorText(error),
          requestId: ctx.requestId,
        });
      }
    }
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
          motor.reportAccountError(ctx, account.id, error.code);
        }
      }
    }
    return { nextRunAt: ctx.now() + TOKEN_REFRESH_INTERVAL_MS };
  };
}

export function createGoogleMirrorRefreshJob(core: Core, motor: GoogleMotorService): JobHandler {
  return async (_job, ctx) => {
    for (const account of connectedAccounts(core, ctx.userId, false, ctx.now())) {
      await motor.refreshMirrors(ctx, account.id);
    }
    return { nextRunAt: ctx.now() + DAILY_INTERVAL_MS };
  };
}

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

export interface GoogleMirrorLookup {
  readonly findMirror: (
    userId: string,
    calendarId: string,
  ) => { readonly accountId: string; readonly calendarId: string } | null;
}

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
