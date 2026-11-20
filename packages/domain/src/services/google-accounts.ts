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

export const GOOGLE_CONNECT_OUTCOMES = ['conectado', 'recusado', 'expirado', 'erro'] as const;
export type GoogleConnectOutcome = (typeof GOOGLE_CONNECT_OUTCOMES)[number];

export interface GoogleConnectCallbackInput {
  readonly code?: string | undefined;
  readonly state?: string | undefined;
  readonly error?: string | undefined;
}

export interface GoogleConnectStart {
  readonly authorizationUrl: string;
  readonly expiresAt: number;
}

const ACCESS_TOKEN_MARGIN_MS = 60_000;
const MAX_ACCOUNT_EMAIL = 320;
const MAX_REMOTE_SUMMARY = 200;
const MAX_TOKEN_SCOPES = 1_000;
const MAX_SCOPES = 5;
const MAX_SCOPE_LENGTH = 200;
const MAX_MIRROR_NAME = LIMITS.calendarName;
const FALLBACK_MIRROR_NAME = 'Calendário do Google';
const ACCESS_TOKEN_FIELD = 'refresh_token';
const CODE_VERIFIER_FIELD = 'code_verifier';
const BIDI_MARKS = /[\u202a-\u202e\u2066-\u2069]/gu;
const CONTROL_CHARS = /\p{Cc}/gu;
const WHITESPACE = /\s+/gu;

export interface GoogleAccountsOptions {
  readonly tokensKey: Buffer;
  readonly redirectUri: string;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly logger?: Logger | undefined;
  readonly now?: Clock | undefined;
  readonly random?: RandomBytes | undefined;
  readonly client?: GoogleCalendarClient | undefined;
}

export interface GoogleAccountsService {
  status(ctx: Ctx): GoogleStatus;
  beginConnect(ctx: Ctx): GoogleConnectStart;
  completeConnect(input: GoogleConnectCallbackInput): Promise<GoogleConnectOutcome>;
  listCalendars(ctx: Ctx): Promise<GoogleCalendarList>;
  setSelection(ctx: Ctx, input: GoogleCalendarsInput): GoogleCalendarList;
  disconnect(ctx: Ctx, input: GoogleDisconnectInput): Promise<GoogleDisconnectResult>;
}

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

  const accessTokens = accessTokenStore(core);
  const derivedPalettes = new Map<string, CalendarPalette>();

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
    if (row === undefined || row.expiresAt <= now) {
      return 'expirado';
    }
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
      return 'expirado';
    }

    let tokens: TokenSet;
    try {
      tokens = await exchangeCode({
        code,
        codeVerifier: verifier,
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
      return 'erro';
    }

    let remotes: RemoteCalendar[] | null = null;
    try {
      remotes = await client.listCalendars(
        tokens.accessToken,
        AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs),
      );
    } catch (error) {
      if (error instanceof GoogleApiError && logger !== undefined) {
        logger.warn('Lista de calendários do Google falhou depois da conexão.', {
          code: error.code,
          status: error.status ?? 0,
        });
      }
      remotes = null;
    }

    const granted = tokens.scopes.slice(0, MAX_SCOPES);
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
    discardStates(userId, now);
    return missingScopes ? 'erro' : 'conectado';
  }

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

    const mirrorIds = mirrorCalendarIds(ctx.userId, account.id);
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
            reminders.clearPendingForItem(ctx, 'event', event.id);
          },
        );
      }
    }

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
