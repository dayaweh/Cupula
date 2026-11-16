import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type { GoogleErrorCode } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarOutbox,
  calendars,
  eventExceptions,
  events,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CalendarAccount,
  CalendarEvent,
  CalendarOutboxOperation,
  CalendarOutboxRow,
  EventException,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { addDays, daysBetween, formatDay } from '../calendar-time.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent, RemoteEventBody } from '../google/client.ts';
import { GOOGLE_ENDPOINTS } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError, googleRetryDelayMs, isTransientGoogleError } from '../google/errors.ts';
import { mapRemoteEvent, toRemoteEventBody } from '../google/map.ts';
import type { LocalEventInput, MappedException } from '../google/map.ts';
import {
  bodyOfContent,
  bodySyncHash,
  contentOfEvent,
  contentSyncHash,
  createGoogleConflictsService,
  eventBody,
  remoteUpdatedOf,
} from './google-conflicts.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';

/**
 * Empurrar a Cúpula para o Google (contrato da fase 3, seções 2.5, 2.6, 2.7, 2.8, 2.10,
 * 3.1, 3.4, 4.3, 6.7 e 6.8 — S24, S25 (parte) e S31).
 *
 * A fila `calendar_outbox` guarda **estado, não operação**: a linha diz "este evento, no seu
 * estado atual, precisa ir". Duas edições seguidas viram uma linha (índice único parcial por
 * `event_id` enquanto `done_at is null`) e a operação (`upsert`/`delete`) é derivada do estado
 * da linha local na hora do envio. O corpo é montado na hora; o hash do conteúdo enviável
 * (`events.google_sync_hash`) decide "precisa enviar?" e é o que impede o laço push ↔ pull.
 *
 * Regras que este arquivo sustenta:
 *
 * - **Idempotência (S31)**: o `insert` manda `iCalUID = "<id local>@cupula.local"` e
 *   `extendedProperties.private.cupula_event_id`. Se o processo caiu entre o `POST` e o
 *   commit, a repetição recebe `409 duplicate`; a fila lista por `iCalUID` e **adota** o id
 *   existente em vez de duplicar.
 * - **`PATCH`, nunca `PUT`** (2.5): só os campos que modelamos vão no corpo; `attendees`,
 *   `conferenceData` e `attachments` nunca aparecem e o Google os preserva.
 * - **`If-Match` com o `etag` guardado**; `412` vira conflito resolvido pelo mais recente
 *   (`google-conflicts.ts`), no máximo uma vez por item por rodada.
 * - **`404`/`410` no envio**: o evento sumiu no Google; o remoto vence e a linha local é
 *   excluída logicamente, com registro (2.5 e 2.6).
 * - **Recuo e disjuntor (2.5 e 6.7)**: transitórios (`429`, `403 rateLimitExceeded`,
 *   `5xx`, rede, timeout) recuam `5 s × 2^(tentativas−1)` com teto de 15 min e jitter;
 *   dois `429` na mesma rodada abrem o disjuntor e a rodada termina. `400` e
 *   `403 insufficientPermissions` de item são permanentes: a linha fica `failed` (com
 *   `done_at` e `last_error_code`) e não é retentada.
 * - **Série e exceções (2.8)**: cancelar ocorrência reescreve a `recurrence` da série com um
 *   `EXDATE` a mais; editar ocorrência faz `PATCH` na instância
 *   (`"<masterId>_<originalStart em UTC>"`) e, se ela não existir (`404`), cai no **modo
 *   autônomo**: `EXDATE` na série **mais** um `POST` de evento próprio com
 *   `cupula_exception_of`.
 * - **Orçamento**: 25 operações (requisições) e 20 s de relógio por rodada; nunca duas
 *   rodadas sobrepostas na mesma conta (trava em memória, 4.3).
 * - **Nenhum token em log**: o cliente loga só `{status, code, attempt}` (6.4).
 */

// ---------------------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------------------

/** Orçamento de uma rodada de envio (2.5 e 6.7). */
export interface PushBudget {
  /** Requisições por rodada; padrão `GOOGLE_LIMITS.outboxBatch` (25). */
  readonly maxOperations?: number | undefined;
  /** Relógio da rodada em ms; padrão 20 000 (2.5 e 6.7). */
  readonly maxMs?: number | undefined;
}

/** Contadores de uma rodada de envio; a sincronização mapeia para `GoogleSyncResult`. */
export interface PushOutcome {
  /** Linhas de fila visitadas. */
  readonly attempted: number;
  /** Linhas resolvidas depois de pelo menos uma escrita bem-sucedida. */
  readonly pushed: number;
  /** Linhas resolvidas sem precisar de requisição (hash igual, calendário desmarcado…). */
  readonly skipped: number;
  /** Conflitos resolvidos na rodada (local ou remoto venceu). */
  readonly conflicts: number;
  /** Itens com erro permanente (`400`, permissão de item): linha `failed`, sem retentativa. */
  readonly errors: number;
  /** Itens que ficaram para a próxima rodada (recuo, orçamento, conflito local vencendo). */
  readonly deferred: number;
  /** Requisições HTTP feitas nesta rodada. */
  readonly requests: number;
  /** Dois `429` na rodada: a rodada terminou (2.5 e 6.7). */
  readonly breakerOpen: boolean;
  /** Outra rodada da mesma conta estava em andamento (4.3). */
  readonly busy: boolean;
  /** Código de conta que interrompeu a rodada (`unauthorized`, `insufficient_permissions`…). */
  readonly accountError: GoogleErrorCode | null;
  /** A rodada parou por orçamento de tempo/requisições antes de esvaziar a fila. */
  readonly exhausted: boolean;
}

/** O que o serviço de eventos enfileira (2.5, caminho rápido). */
export interface OutboxEnqueueInput {
  readonly accountId: string;
  /** Calendário local (o espelho); o id do Google vem de `calendars`. */
  readonly calendarId: string;
  readonly eventId: string;
  /** Intenção no momento da escrita; o envio deriva do estado atual da linha. */
  readonly operation: CalendarOutboxOperation;
}

export interface GooglePushOptions {
  /**
   * Access token da conta, fornecido pelo dono do cache (4.3, `GoogleSyncService`). O envio
   * nunca guarda token no disco (2.3).
   */
  readonly accessToken: (ctx: Ctx, accountId: string) => Promise<string>;
  /** Serviço de conflitos; o padrão cria um para o mesmo `Core`. */
  readonly conflicts?: GoogleConflictsService | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly client?: GoogleCalendarClient | undefined;
  readonly logger?: Logger | undefined;
  /** Jitter determinístico no teste do recuo (6.7). */
  readonly random?: (() => number) | undefined;
  /**
   * `instance` (padrão): `PATCH` na instância da série, como manda a 2.8. `autonomous`: já
   * nasce no modo autônomo (`EXDATE` + evento próprio) quando o spike P0 reprovar o formato
   * do id de instância.
   */
  readonly exceptionMode?: 'instance' | 'autonomous' | undefined;
  /** Chamado uma vez quando a conta precisa reconectar (B6 liga em `markAccountError`). */
  readonly onAccountError?:
    ((ctx: Ctx, accountId: string, code: GoogleErrorCode) => void) | undefined;
  /**
   * Chamado para cada código distinto que virou erro permanente de item nesta rodada
   * (REV-3-11). O motor liga no aviso único do sino; a linha já fica `failed`.
   */
  readonly onItemError?: ((ctx: Ctx, code: GoogleErrorCode) => void) | undefined;
}

export interface GooglePushService {
  /**
   * Enfileira o estado atual do evento, com coalescência (uma linha pendente por evento).
   * Devolve `false` quando não há nada a enviar (hash igual e nenhuma exceção pendente).
   */
  enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean;
  /** Uma rodada de envio da conta, respeitando orçamento e disjuntor. */
  pushOutbox(ctx: Ctx, accountId: string, budget?: PushBudget): Promise<PushOutcome>;
}

// ---------------------------------------------------------------------------------------
// Constantes locais
// ---------------------------------------------------------------------------------------

const DEFAULT_RUN_MS = 20_000;
/** Códigos que são da **conta** e interrompem a rodada (6.7). */
const ACCOUNT_ERROR_CODES: ReadonlySet<GoogleErrorCode> = new Set([
  'unauthorized',
  'insufficient_permissions',
  'revoked',
  'not_configured',
]);
const COMPACT_INSTANCE_SUFFIX = /^(?:\d{8}|\d{8}T\d{6}Z)$/u;

function emptyOutcome(overrides: Partial<PushOutcome> = {}): PushOutcome {
  return {
    attempted: 0,
    pushed: 0,
    skipped: 0,
    conflicts: 0,
    errors: 0,
    deferred: 0,
    requests: 0,
    breakerOpen: false,
    busy: false,
    accountError: null,
    exhausted: false,
    ...overrides,
  };
}

function padded(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** `AAAAMMDDTHHMMSSZ` em UTC — o sufixo do id de instância de evento com hora (2.8). */
function compactUtc(instant: number): string {
  const date = new Date(instant);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}${padded(date.getUTCMonth() + 1)}${padded(
    date.getUTCDate(),
  )}T${padded(date.getUTCHours())}${padded(date.getUTCMinutes())}${padded(date.getUTCSeconds())}Z`;
}

/** Sufixo do id de instância: compacto em UTC (com hora) ou `AAAAMMDD` (dia inteiro). */
function instanceSuffix(instant: number, allDay: boolean, timeZone: string): string {
  return allDay ? formatDay(instant, timeZone).replaceAll('-', '') : compactUtc(instant);
}

/** O Google nomeia a instância como `"<masterId>_<originalStart>"` (2.8). */
function instanceIdOf(seriesId: string, instant: number, allDay: boolean, zone: string): string {
  return `${seriesId}_${instanceSuffix(instant, allDay, zone)}`;
}

function isInstanceOf(seriesId: string | null, eventId: string | null): boolean {
  if (seriesId === null || eventId === null || !eventId.startsWith(`${seriesId}_`)) {
    return false;
  }
  return COMPACT_INSTANCE_SUFFIX.test(eventId.slice(seriesId.length + 1));
}

function uniqueSorted(values: readonly number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

/**
 * Hash do conteúdo enviável de uma série, incluindo as exceções que viram `EXDATE`: as
 * canceladas e as autônomas (ocorrência publicada como evento próprio, 2.8).
 *
 * Exportada porque a **puxada** (B3) precisa gravar exatamente este número em
 * `events.google_sync_hash`: era só o `EXDATE` das canceladas, e o envio inclui também o das
 * autônomas — a diferença faria o motor reenviar sem mudança. Uma convenção, um lugar.
 */
export function seriesSyncHash(
  row: CalendarEvent,
  exceptions: readonly EventException[],
): string | null {
  const cancelled = exceptions
    .filter((exception) => exception.kind === 'cancelled')
    .map((exception) => exception.recurrenceAt);
  const autonomous = exceptions
    .filter(
      (exception) =>
        exception.kind === 'override' &&
        exception.googleEventId !== null &&
        !isInstanceOf(row.googleEventId, exception.googleEventId),
    )
    .map((exception) => exception.recurrenceAt);
  try {
    return contentSyncHash(contentOfEvent(row), uniqueSorted([...cancelled, ...autonomous]));
  } catch {
    // Linha inconsistente (data de dia inteiro ausente, por exemplo): o envio vai tentar e
    // marcar o item como erro permanente com código fechado.
    return null;
  }
}

/**
 * Início e fim da ocorrência como a regra a gera, antes de qualquer exceção. É a base que a
 * exceção herda quando não sobrescreve o horário: a linha da série guarda só a **primeira**
 * ocorrência, e herdar dela mandava ao Google uma edição "só este" de título com a data da
 * primeira ocorrência, o que movia a instância (achado do spike P0 na conta real).
 */
function occurrenceBase(
  series: CalendarEvent,
  recurrenceAt: number,
): Pick<LocalEventInput, 'startAt' | 'endAt' | 'startDate' | 'endDate'> {
  const startAt = recurrenceAt;
  const endAt = recurrenceAt + (series.endAt - series.startAt);
  if (!series.allDay || series.startDate === null || series.endDate === null) {
    return { startAt, endAt, startDate: series.startDate, endDate: series.endDate };
  }
  const startDate = formatDay(recurrenceAt, series.timeZone);
  return {
    startAt,
    endAt,
    startDate,
    endDate: addDays(startDate, daysBetween(series.startDate, series.endDate)),
  };
}

/** Conteúdo de uma exceção para o Google, herdando da ocorrência o que ela não sobrescreve (2.1). */
function exceptionContent(series: CalendarEvent, exception: EventException): LocalEventInput {
  const allDay = exception.allDay ?? series.allDay;
  const timeZone = exception.timeZone ?? series.timeZone;
  const base = occurrenceBase(series, exception.recurrenceAt);
  return {
    title: exception.title ?? series.title,
    description: exception.description ?? series.description,
    location: exception.location ?? series.location,
    allDay,
    startAt: exception.startAt ?? base.startAt,
    endAt: exception.endAt ?? base.endAt,
    startDate: allDay ? (exception.startDate ?? base.startDate) : null,
    endDate: allDay ? (exception.endDate ?? base.endDate) : null,
    timeZone,
    rrule: null,
    status: exception.status ?? 'confirmed',
    // Lembrete do evento vale para todas as ocorrências; a exceção não envia o campo e o
    // Google herda o que já está lá (2.7).
    reminderMinutes: null,
  };
}

/** Conteúdo de uma instância remota aplicada sobre a exceção local (2.6, REV-3-05). */
function instanceContent(series: CalendarEvent, mapped: MappedException): LocalEventInput {
  const allDay = mapped.allDay ?? series.allDay;
  const base = occurrenceBase(series, mapped.recurrenceAt);
  return {
    title: mapped.title ?? series.title,
    description: mapped.description ?? series.description,
    location: mapped.location ?? series.location,
    allDay,
    startAt: mapped.startAt ?? base.startAt,
    endAt: mapped.endAt ?? base.endAt,
    startDate: allDay ? (mapped.startDate ?? base.startDate) : null,
    endDate: allDay ? (mapped.endDate ?? base.endDate) : null,
    timeZone: mapped.timeZone ?? series.timeZone,
    rrule: null,
    status: mapped.status ?? 'confirmed',
    reminderMinutes: null,
  };
}

/** Nomes dos campos da ocorrência que divergiram — nunca o valor (3.1). */
function instanceDivergentFields(
  series: CalendarEvent,
  exception: EventException,
  mapped: MappedException,
): string[] {
  const local = exceptionContent(series, exception);
  const remote = instanceContent(series, mapped);
  const names: string[] = [];
  const add = (name: string, different: boolean): void => {
    if (different && names.length < 24) {
      names.push(name);
    }
  };
  add('title', local.title !== remote.title);
  add('description', (local.description ?? null) !== (remote.description ?? null));
  add('location', (local.location ?? null) !== (remote.location ?? null));
  add('all_day', local.allDay !== remote.allDay);
  add('start_at', local.startAt !== remote.startAt);
  add('end_at', local.endAt !== remote.endAt);
  add('time_zone', local.timeZone !== remote.timeZone);
  add('status', local.status !== remote.status);
  return names;
}

// ---------------------------------------------------------------------------------------
// Estado da rodada
// ---------------------------------------------------------------------------------------

type RowStatus =
  | 'done'
  | 'skipped'
  | 'deferred'
  | 'failed'
  | 'conflict'
  /** Conflito resolvido com vitória local: conta como conflito e a linha fica para a próxima. */
  | 'conflict_deferred'
  | 'account';

interface RoundState {
  readonly accountId: string;
  readonly maxRequests: number;
  readonly deadline: number;
  requests: number;
  rateLimited: number;
  breakerOpen: boolean;
  token: string | null;
  accountError: GoogleErrorCode | null;
  /** Conflitos de **ocorrência** resolvidos na rodada (a linha da série não muda de estado). */
  conflicts: number;
  /** Códigos de erro permanente de item, para o aviso único do fim da rodada (REV-3-11). */
  readonly itemErrors: Set<GoogleErrorCode>;
}

function hasBudget(state: RoundState, ctx: Ctx): boolean {
  return !state.breakerOpen && state.requests < state.maxRequests && ctx.now() < state.deadline;
}

function noteRateLimit(state: RoundState): void {
  state.rateLimited += 1;
  // Dois `429` (ou `403 rateLimitExceeded`) na mesma rodada abrem o disjuntor (2.5 e 6.7).
  if (state.rateLimited >= 2) {
    state.breakerOpen = true;
  }
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGooglePushService(core: Core, options: GooglePushOptions): GooglePushService {
  const { db } = core;
  const random = options.random ?? Math.random;
  const conflicts = options.conflicts ?? createGoogleConflictsService(core);
  const endpoints = options.endpoints ?? GOOGLE_ENDPOINTS;
  const logger = options.logger;
  const exceptionMode = options.exceptionMode ?? 'instance';
  const client =
    options.client ??
    createGoogleCalendarClient({
      endpoints,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  /** Trava por conta: nunca duas rodadas sobrepostas (4.3). */
  const inFlight = new Set<string>();

  // -------------------------------------------------------------------------------------
  // Leituras escopadas
  // -------------------------------------------------------------------------------------

  function findAccount(ctx: Ctx, accountId: string): CalendarAccount {
    const account = db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    return account;
  }

  /** Linha do evento em qualquer estado: a fila aponta para o tombstone também (3.1). */
  function findEventAnyState(userId: string, eventId: string): CalendarEvent | undefined {
    return db
      .select()
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.id, eventId)))
      .get();
  }

  function findCalendar(userId: string, calendarId: string) {
    return db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, userId), eq(calendars.id, calendarId)))
      .get();
  }

  function findAccountCalendar(userId: string, accountId: string, googleCalendarId: string) {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.googleCalendarId, googleCalendarId),
        ),
      )
      .get();
  }

  function liveExceptions(userId: string, eventId: string): EventException[] {
    return db
      .select()
      .from(eventExceptions)
      .where(and(scoped(eventExceptions, userId), eq(eventExceptions.eventId, eventId)))
      .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
      .all();
  }

  // -------------------------------------------------------------------------------------
  // Escrita de estado interno (Core.transaction, contrato 3.4)
  // -------------------------------------------------------------------------------------

  function markDone(row: CalendarOutboxRow, now: number, code: GoogleErrorCode | null): void {
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({ doneAt: now, lastErrorCode: code, ...touch(now) })
        .where(
          and(
            eq(calendarOutbox.userId, row.userId),
            eq(calendarOutbox.id, row.id),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .run();
    });
  }

  function defer(row: CalendarOutboxRow, now: number, code: GoogleErrorCode | null): void {
    const attempts = row.attempts + 1;
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({
          attempts,
          nextAttemptAt: now + googleRetryDelayMs(attempts, random),
          lastErrorCode: code,
          ...touch(now),
        })
        .where(and(eq(calendarOutbox.userId, row.userId), eq(calendarOutbox.id, row.id)))
        .run();
    });
  }

  /** Conflito com vitória local: o `etag` já é novo; tenta de novo na próxima rodada. */
  function retryNextRound(row: CalendarOutboxRow, now: number): void {
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({ nextAttemptAt: now, lastErrorCode: null, ...touch(now) })
        .where(and(eq(calendarOutbox.userId, row.userId), eq(calendarOutbox.id, row.id)))
        .run();
    });
  }

  function saveEventMeta(userId: string, eventId: string, remote: RemoteEvent, hash: string): void {
    core.transaction(() => {
      db.update(events)
        .set({
          googleEventId: remote.id,
          googleEtag: remote.etag,
          externalUpdatedAt: remoteUpdatedOf(remote),
          googleSyncHash: hash,
        })
        .where(and(eq(events.userId, userId), eq(events.id, eventId)))
        .run();
    });
  }

  function saveExceptionMeta(
    userId: string,
    exceptionId: string,
    remote: RemoteEvent,
    hash: string,
    now: number,
  ): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          googleEventId: remote.id,
          googleEtag: remote.etag,
          googleSyncHash: hash,
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  /** Só o `etag` mudou (o remoto mexeu na ocorrência): adota e tenta de novo na próxima. */
  function saveExceptionEtag(userId: string, exceptionId: string, etag: string | null): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({ googleEtag: etag })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  function clearExceptionRemote(userId: string, exceptionId: string, now: number): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          googleEventId: null,
          googleEtag: null,
          googleSyncHash: null,
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  /** Remoto venceu o conflito da ocorrência: grava a instância remota sobre a exceção (2.6). */
  function applyRemoteInstance(
    userId: string,
    exceptionId: string,
    mapped: MappedException,
    hash: string | null,
    now: number,
  ): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          kind: mapped.kind,
          startAt: mapped.startAt,
          endAt: mapped.endAt,
          allDay: mapped.allDay,
          startDate: mapped.startDate,
          endDate: mapped.endDate,
          title: mapped.title,
          description: mapped.description,
          location: mapped.location,
          linkUrl: mapped.linkUrl,
          timeZone: mapped.timeZone,
          status: mapped.status,
          googleEventId: mapped.googleEventId,
          googleEtag: mapped.etag,
          googleSyncHash: hash,
          origin: 'google',
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  // -------------------------------------------------------------------------------------
  // Enfileirar (coalescência, 2.5)
  // -------------------------------------------------------------------------------------

  /** Exceção que ainda precisa ir ao Google (identidade ausente ou hash diferente). */
  function exceptionNeedsPush(series: CalendarEvent, exception: EventException): boolean {
    if (exception.kind === 'cancelled') {
      // Cancelamento é uma linha de `recurrence` da série; só há trabalho próprio se um envio
      // anterior criou um evento no Google que agora precisa sumir.
      return exception.googleEventId !== null;
    }
    if (exception.googleEventId === null) {
      return true;
    }
    return exception.googleSyncHash !== contentSyncHash(exceptionContent(series, exception));
  }

  /**
   * Hash do conteúdo enviável de uma linha com as exceções vivas — **a mesma convenção** da
   * puxada (B3) e da resolução de conflito (B4). É a função que fecha o R4: importar não faz a
   * fila enxergar mudança, porque o número que o pull grava é o que o push calcula.
   */
  function eventNeedsPush(row: CalendarEvent, exceptions: readonly EventException[]): boolean {
    if (row.deletedAt !== null) {
      return row.googleEventId !== null;
    }
    if (row.googleEventId === null) {
      return true;
    }
    const hash = seriesSyncHash(row, exceptions);
    if (hash === null || row.googleSyncHash !== hash) {
      return true;
    }
    return exceptions.some((exception) => exceptionNeedsPush(row, exception));
  }

  function enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean {
    findAccount(ctx, input.accountId);
    const event = findEventAnyState(ctx.userId, input.eventId);
    if (event === undefined) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const exceptions = liveExceptions(ctx.userId, event.id);
    if (!eventNeedsPush(event, exceptions)) {
      return false;
    }
    const now = ctx.now();
    core.transaction(() => {
      const pending = db
        .select()
        .from(calendarOutbox)
        .where(
          and(
            eq(calendarOutbox.userId, ctx.userId),
            eq(calendarOutbox.eventId, event.id),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .get();
      if (pending === undefined) {
        db.insert(calendarOutbox)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: input.calendarId,
            eventId: event.id,
            operation: input.operation,
            attempts: 0,
            nextAttemptAt: now,
          })
          .run();
      } else {
        // Coalescência: a linha diz "este evento, no estado atual, precisa ir". O conteúdo
        // mudou, então o histórico de tentativas da versão anterior não vale mais.
        db.update(calendarOutbox)
          .set({
            accountId: input.accountId,
            calendarId: input.calendarId,
            operation: input.operation,
            attempts: 0,
            nextAttemptAt: now,
            lastErrorCode: null,
            deletedAt: null,
            ...touch(now),
          })
          .where(and(eq(calendarOutbox.userId, ctx.userId), eq(calendarOutbox.id, pending.id)))
          .run();
      }
    });
    return true;
  }

  // -------------------------------------------------------------------------------------
  // Erros da requisição
  // -------------------------------------------------------------------------------------

  function handleGoogleError(
    state: RoundState,
    row: CalendarOutboxRow,
    error: GoogleApiError,
    now: number,
  ): RowStatus {
    if (ACCOUNT_ERROR_CODES.has(error.code)) {
      state.accountError = error.code;
      return 'account';
    }
    if (error.code === 'rate_limited') {
      noteRateLimit(state);
    }
    if (isTransientGoogleError(error.code) || error.code === 'quota') {
      defer(row, now, error.code);
      return 'deferred';
    }
    // Erro de item, permanente: a linha vira `failed` (done_at + last_error_code), sem
    // retentativa; o código entra na lista do aviso único do fim da rodada (REV-3-11).
    logger?.warn('Envio de evento ao Google falhou de forma permanente.', {
      code: error.code,
      status: error.status ?? 0,
    });
    state.itemErrors.add(error.code);
    markDone(row, now, error.code);
    return 'failed';
  }

  async function accessTokenFor(ctx: Ctx, state: RoundState): Promise<string> {
    if (state.token !== null) {
      return state.token;
    }
    const token = await options.accessToken(ctx, state.accountId);
    state.token = token;
    return token;
  }

  // -------------------------------------------------------------------------------------
  // Envio: uma linha da fila
  // -------------------------------------------------------------------------------------

  type AdoptedEvent =
    | { readonly ok: true; readonly remote: RemoteEvent }
    | { readonly ok: false; readonly reason: 'exhausted' | 'missing' };

  async function adoptByICalUid(
    ctx: Ctx,
    state: RoundState,
    calendarId: string,
    iCalUid: string,
  ): Promise<AdoptedEvent> {
    if (!hasBudget(state, ctx)) {
      return { ok: false, reason: 'exhausted' };
    }
    state.requests += 1;
    const page = await client.listEvents({
      calendarId,
      accessToken: await accessTokenFor(ctx, state),
      iCalUid,
      maxResults: 10,
    });
    // REV-3-13: adota **só** o evento com o mesmo `iCalUID`. Cair no primeiro item da página
    // ligaria o id local ao evento errado e o `PATCH` de convergência sobrescreveria um evento
    // de terceiro. Sem a correspondência, o chamador trata como item inválido (sem `PATCH`).
    const remote = page.items.find((item) => item.iCalUID === iCalUid) ?? null;
    return remote === null ? { ok: false, reason: 'missing' } : { ok: true, remote };
  }

  /** Resolve conflito de `412`: refaz o `GET`, decide e registra (2.6). */
  async function resolvePrecondition(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    reason: 'precondition_failed' | 'both_changed',
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    const remote = await client.getEvent(
      remoteCalendarId,
      event.googleEventId ?? '',
      await accessTokenFor(ctx, state),
    );
    const winner = conflicts.resolve(ctx, {
      accountId: state.accountId,
      calendarId: event.calendarId,
      eventId: event.id,
      googleEventId: event.googleEventId,
      localUpdatedAt: event.updatedAt,
      remoteUpdatedAt: remote === null ? null : remoteUpdatedOf(remote),
      remote,
      reason: remote === null ? 'remote_deleted' : reason,
    });
    if (winner === 'remote') {
      markDone(row, now, null);
      return 'conflict';
    }
    // Local venceu: o serviço de conflitos já adotou o `etag` do remoto; o envio seguinte
    // passa sem novo `412` (S24).
    retryNextRound(row, now);
    return 'conflict_deferred';
  }

  /** Cria a série (ou adota o id existente no `409 duplicate`, S31). */
  async function insertSeries(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    body: RemoteEventBody,
    hash: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    const accessToken = await accessTokenFor(ctx, state);
    try {
      const remote = await client.insertEvent(remoteCalendarId, body, accessToken);
      saveEventMeta(ctx.userId, event.id, remote, hash);
      return 'done';
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 409) {
        // Queda entre o `POST` e o commit: o evento já está no Google com o mesmo `iCalUID`.
        // Adota o id existente e converge o conteúdo local num `PATCH` (sem duplicar, S31).
        const iCalUid = `${event.id}@cupula.local`;
        const adopted = await adoptByICalUid(ctx, state, remoteCalendarId, iCalUid);
        if (!adopted.ok) {
          if (adopted.reason === 'exhausted') {
            return 'deferred';
          }
          markDone(row, now, 'invalid_request');
          return 'failed';
        }
        // Grava a identidade antes de convergir: se o `PATCH` falhar, a próxima rodada usa
        // o caminho de `PATCH`/conflito em vez de tentar inserir de novo.
        saveEventMeta(ctx.userId, event.id, adopted.remote, '');
        if (!hasBudget(state, ctx)) {
          return 'deferred';
        }
        state.requests += 1;
        try {
          const patched = await client.patchEvent({
            calendarId: remoteCalendarId,
            eventId: adopted.remote.id,
            body,
            accessToken: await accessTokenFor(ctx, state),
            etag: adopted.remote.etag,
          });
          saveEventMeta(ctx.userId, event.id, patched, hash);
          return 'done';
        } catch (patchError) {
          if (!(patchError instanceof GoogleApiError)) {
            throw patchError;
          }
          if (patchError.status === 412) {
            return resolvePrecondition(
              ctx,
              state,
              row,
              { ...event, googleEventId: adopted.remote.id, googleEtag: adopted.remote.etag },
              remoteCalendarId,
              'precondition_failed',
            );
          }
          return handleGoogleError(state, row, patchError, now);
        }
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  /** `PATCH` da série com `If-Match` (2.5). */
  async function patchSeries(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    body: RemoteEventBody,
    hash: string,
    clearExceptions = false,
  ): Promise<RowStatus | null> {
    const now = ctx.now();
    if (event.googleEventId === null) {
      return insertSeries(ctx, state, row, event, remoteCalendarId, body, hash);
    }
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      const remote = await client.patchEvent({
        calendarId: remoteCalendarId,
        eventId: event.googleEventId,
        body,
        accessToken: await accessTokenFor(ctx, state),
        etag: event.googleEtag,
      });
      if (clearExceptions) {
        // Série que virou evento único (REV-3-01): as exceções locais deixam de existir junto
        // com a `recurrence` limpa, na mesma transação da escrita.
        core.transaction(() => {
          db.update(events)
            .set({
              googleEventId: remote.id,
              googleEtag: remote.etag,
              externalUpdatedAt: remoteUpdatedOf(remote),
              googleSyncHash: hash,
            })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, event.id)))
            .run();
          db.update(eventExceptions)
            .set(softDelete(now))
            .where(
              and(eq(eventExceptions.userId, ctx.userId), eq(eventExceptions.eventId, event.id)),
            )
            .run();
        });
      } else {
        saveEventMeta(ctx.userId, event.id, remote, hash);
      }
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 412) {
        return resolvePrecondition(ctx, state, row, event, remoteCalendarId, 'precondition_failed');
      }
      if (error.status === 404 || error.status === 410) {
        // Sumiu no Google: o remoto vence e a linha local é excluída logicamente (2.5).
        const winner = conflicts.resolve(ctx, {
          accountId: state.accountId,
          calendarId: event.calendarId,
          eventId: event.id,
          googleEventId: event.googleEventId,
          localUpdatedAt: event.updatedAt,
          remoteUpdatedAt: null,
          remote: null,
          reason: 'remote_deleted',
        });
        if (winner === 'remote') {
          markDone(row, now, null);
          return 'conflict';
        }
        retryNextRound(row, now);
        return 'deferred';
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  /** Apaga no Google um evento que era a identidade remota de uma exceção (2.8). */
  async function deleteExceptionRemote(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    exception: EventException,
    remoteCalendarId: string,
  ): Promise<RowStatus | null> {
    if (exception.googleEventId === null) {
      return null;
    }
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      await client.deleteEvent({
        calendarId: remoteCalendarId,
        eventId: exception.googleEventId,
        accessToken: await accessTokenFor(ctx, state),
        etag: exception.googleEtag,
      });
      clearExceptionRemote(ctx.userId, exception.id, now);
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410) {
        clearExceptionRemote(ctx.userId, exception.id, now);
        return null;
      }
      if (error.status === 412) {
        // Ocorrência mudou no Google: adota o `etag` novo e tenta de novo na próxima rodada.
        if (hasBudget(state, ctx)) {
          state.requests += 1;
          const remote = await client.getEvent(
            remoteCalendarId,
            exception.googleEventId,
            await accessTokenFor(ctx, state),
          );
          if (remote !== null) {
            saveExceptionEtag(ctx.userId, exception.id, remote.etag);
          } else {
            clearExceptionRemote(ctx.userId, exception.id, now);
            return null;
          }
        }
        defer(row, now, null);
        return 'deferred';
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  /** `EXDATE` na série para uma ocorrência que vira evento autônomo (2.8). */
  async function writeAutonomousExdate(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
    exdate: number,
  ): Promise<RowStatus | null> {
    if (series.googleEventId === null) {
      return 'deferred';
    }
    const exceptions = liveExceptions(ctx.userId, series.id);
    const cancelled = exceptions
      .filter((exception) => exception.kind === 'cancelled')
      .map((exception) => exception.recurrenceAt);
    const autonomous = exceptions
      .filter(
        (exception) =>
          exception.kind === 'override' &&
          exception.googleEventId !== null &&
          !isInstanceOf(series.googleEventId, exception.googleEventId),
      )
      .map((exception) => exception.recurrenceAt);
    const all = uniqueSorted([...cancelled, ...autonomous, exdate]);
    const body = bodyOfContent(contentOfEvent(series), { cancelled: all });
    const hash = bodySyncHash(body);
    if (series.googleSyncHash === hash) {
      return null;
    }
    return patchSeries(ctx, state, row, series, remoteCalendarId, body, hash);
  }

  /** Envia uma ocorrência alterada: instância (padrão) ou modo autônomo (`404`, 2.8). */
  async function pushOverride(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
    exception: EventException,
  ): Promise<RowStatus | null> {
    const now = ctx.now();
    const content = exceptionContent(series, exception);
    let body: RemoteEventBody;
    let hash: string;
    try {
      body = toRemoteEventBody(content);
      hash = contentSyncHash(content);
    } catch {
      markDone(row, now, 'invalid_request');
      return 'failed';
    }
    if (exception.googleEventId !== null && exception.googleSyncHash === hash) {
      return null;
    }

    const autonomous = async (): Promise<RowStatus | null> => {
      const status = await writeAutonomousExdate(
        ctx,
        state,
        row,
        series,
        remoteCalendarId,
        exception.recurrenceAt,
      );
      if (status !== null) {
        return status;
      }
      if (series.googleEventId === null || !hasBudget(state, ctx)) {
        return 'deferred';
      }
      state.requests += 1;
      const standalone = toRemoteEventBody(content, {
        iCalUID: `${exception.id}@cupula.local`,
        extendedProperties: {
          cupula_exception_of: series.googleEventId,
          cupula_original_start: String(exception.recurrenceAt),
        },
      });
      try {
        const remote = await client.insertEvent(
          remoteCalendarId,
          standalone,
          await accessTokenFor(ctx, state),
        );
        saveExceptionMeta(ctx.userId, exception.id, remote, hash, now);
        return null;
      } catch (error) {
        if (!(error instanceof GoogleApiError)) {
          throw error;
        }
        if (error.status === 409) {
          const adopted = await adoptByICalUid(
            ctx,
            state,
            remoteCalendarId,
            `${exception.id}@cupula.local`,
          );
          if (!adopted.ok) {
            if (adopted.reason === 'exhausted') {
              return 'deferred';
            }
            markDone(row, now, 'invalid_request');
            return 'failed';
          }
          saveExceptionMeta(ctx.userId, exception.id, adopted.remote, hash, now);
          return null;
        }
        return handleGoogleError(state, row, error, now);
      }
    };

    if (exceptionMode === 'autonomous') {
      return autonomous();
    }
    if (series.googleEventId === null) {
      return 'deferred';
    }
    const synthesized = exception.googleEventId === null;
    const targetId =
      exception.googleEventId ??
      instanceIdOf(
        series.googleEventId,
        exception.recurrenceAt,
        exception.allDay ?? series.allDay,
        exception.timeZone ?? series.timeZone,
      );
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      const remote = await client.patchEvent({
        calendarId: remoteCalendarId,
        eventId: targetId,
        body,
        accessToken: await accessTokenFor(ctx, state),
        etag: exception.googleEtag,
      });
      saveExceptionMeta(ctx.userId, exception.id, remote, hash, now);
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410 || (synthesized && error.status === 400)) {
        // A instância nunca existiu, o Google apagou a ocorrência (`404`/`410`) ou o formato do
        // id reprovou no spike P0: modo autônomo (2.8). O `410` de item é "não existe mais",
        // não "syncToken expirou" (REV-3-04).
        return autonomous();
      }
      if (error.status === 412) {
        if (!hasBudget(state, ctx)) {
          defer(row, now, null);
          return 'deferred';
        }
        state.requests += 1;
        const remote = await client.getEvent(
          remoteCalendarId,
          targetId,
          await accessTokenFor(ctx, state),
        );
        if (remote === null) {
          return autonomous();
        }
        // 2.6 e REV-3-05: a ocorrência segue a mesma regra de "vence o mais recente" do evento,
        // com registro em `calendar_sync_conflicts` e `activity_log` — nada de "local sempre
        // vence" em silêncio.
        const mapped = mapRemoteEvent(remote, { now, fallbackTimeZone: series.timeZone });
        const mappedFields =
          mapped.ok && mapped.mapped.type === 'instance' ? mapped.mapped.exception : null;
        const winner = conflicts.resolveOccurrence(ctx, {
          accountId: state.accountId,
          calendarId: series.calendarId,
          eventId: series.id,
          googleEventId: targetId,
          localUpdatedAt: exception.updatedAt,
          remoteUpdatedAt: remoteUpdatedOf(remote),
          reason: 'precondition_failed',
          fields:
            mappedFields === null ? [] : instanceDivergentFields(series, exception, mappedFields),
        });
        state.conflicts += 1;
        if (winner === 'remote') {
          if (mappedFields === null) {
            // Instância sem forma aplicável: adota só o `etag`; a puxada traz o conteúdo.
            saveExceptionEtag(ctx.userId, exception.id, remote.etag);
            return null;
          }
          let remoteHash: string | null;
          try {
            remoteHash = contentSyncHash(instanceContent(series, mappedFields));
          } catch {
            remoteHash = null;
          }
          applyRemoteInstance(ctx.userId, exception.id, mappedFields, remoteHash, now);
          return null;
        }
        // Local venceu: adota o `etag` novo e reenvia nesta mesma operação (um `412` por item
        // por rodada, S24).
        if (!hasBudget(state, ctx)) {
          defer(row, now, null);
          return 'deferred';
        }
        state.requests += 1;
        try {
          const patched = await client.patchEvent({
            calendarId: remoteCalendarId,
            eventId: targetId,
            body,
            accessToken: await accessTokenFor(ctx, state),
            etag: remote.etag,
          });
          saveExceptionMeta(ctx.userId, exception.id, patched, hash, now);
          return null;
        } catch (retryError) {
          if (!(retryError instanceof GoogleApiError)) {
            throw retryError;
          }
          return handleGoogleError(state, row, retryError, now);
        }
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function pushExceptions(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus | null> {
    if (series.rrule === null) {
      return null;
    }
    const exceptions = liveExceptions(ctx.userId, series.id);
    for (const exception of exceptions) {
      // Uma exceção anterior pode ter mudado `etag`/hash da série (modo autônomo); relê.
      const current = findEventAnyState(ctx.userId, series.id) ?? series;
      if (exception.kind === 'cancelled') {
        const status = await deleteExceptionRemote(ctx, state, row, exception, remoteCalendarId);
        if (status !== null) {
          return status;
        }
        continue;
      }
      const status = await pushOverride(ctx, state, row, current, remoteCalendarId, exception);
      if (status !== null) {
        return status;
      }
    }
    return null;
  }

  async function processUpsert(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    const exceptions = liveExceptions(ctx.userId, event.id);
    const cancelled = exceptions
      .filter((exception) => exception.kind === 'cancelled')
      .map((exception) => exception.recurrenceAt);
    // Ocorrência autônoma já publicada: a série precisa do `EXDATE` dela, senão o próximo
    // envio o retiraria e o Google voltaria a mostrar a ocorrência original (2.8).
    const autonomous = exceptions
      .filter(
        (exception) =>
          exception.kind === 'override' &&
          exception.googleEventId !== null &&
          !isInstanceOf(event.googleEventId, exception.googleEventId),
      )
      .map((exception) => exception.recurrenceAt);
    const seriesCancelled = uniqueSorted([...cancelled, ...autonomous]);
    // Série importada que o dono editou para "não repetir" (REV-3-01): o `PATCH` sem
    // `recurrence` mescla e o Google preserva a regra, e a puxada seguinte a traria de volta.
    const becameSingle = event.googleEventId !== null && event.rrule === null;
    let body: RemoteEventBody;
    let hash: string;
    try {
      body = eventBody(event, {
        cancelled: becameSingle ? [] : seriesCancelled,
        ...(event.googleEventId === null
          ? {
              iCalUID: `${event.id}@cupula.local`,
              extendedProperties: { cupula_event_id: event.id },
            }
          : {}),
        ...(becameSingle ? { clearRecurrence: true } : {}),
      });
      hash = bodySyncHash(body);
    } catch {
      markDone(row, now, 'invalid_request');
      return 'failed';
    }

    let series = event;
    if (series.googleEventId === null) {
      const status = await insertSeries(ctx, state, row, series, remoteCalendarId, body, hash);
      if (status !== 'done') {
        return status;
      }
      const inserted = findEventAnyState(ctx.userId, series.id);
      if (inserted !== undefined) {
        series = inserted;
      }
    } else if (series.googleSyncHash !== hash) {
      const status = await patchSeries(
        ctx,
        state,
        row,
        series,
        remoteCalendarId,
        body,
        hash,
        becameSingle,
      );
      if (status !== null) {
        return status;
      }
      const patched = findEventAnyState(ctx.userId, series.id);
      if (patched !== undefined) {
        series = patched;
      }
    }

    const status = await pushExceptions(ctx, state, row, series, remoteCalendarId);
    if (status !== null) {
      return status;
    }
    markDone(row, now, null);
    return 'done';
  }

  async function processDelete(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (event.googleEventId === null) {
      // Nunca existiu no Google: apagar aqui é só apagar localmente.
      markDone(row, now, null);
      return 'skipped';
    }
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      await client.deleteEvent({
        calendarId: remoteCalendarId,
        eventId: event.googleEventId,
        accessToken: await accessTokenFor(ctx, state),
        etag: event.googleEtag,
      });
      markDone(row, now, null);
      return 'done';
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410) {
        // Já não existe no Google: o objetivo da linha foi alcançado.
        markDone(row, now, null);
        return 'skipped';
      }
      if (error.status === 412) {
        return resolvePrecondition(ctx, state, row, event, remoteCalendarId, 'precondition_failed');
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function processRow(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
  ): Promise<RowStatus> {
    const before = state.requests;
    const event = findEventAnyState(ctx.userId, row.eventId);
    if (event === undefined) {
      markDone(row, ctx.now(), null);
      return 'skipped';
    }
    const calendar = findCalendar(ctx.userId, row.calendarId);
    if (calendar === undefined || calendar.googleCalendarId === null) {
      // Calendário local: nada sai da máquina (2.12 e decisão 12).
      markDone(row, ctx.now(), null);
      return 'skipped';
    }
    const accountCalendar = findAccountCalendar(
      ctx.userId,
      state.accountId,
      calendar.googleCalendarId,
    );
    if (accountCalendar === undefined || !accountCalendar.isSelected) {
      // Calendário desmarcado para de sincronizar (2.9). A varredura reenfileira ao remarcar.
      markDone(row, ctx.now(), null);
      return 'skipped';
    }

    const status =
      event.deletedAt === null
        ? await processUpsert(ctx, state, row, event, calendar.googleCalendarId)
        : await processDelete(ctx, state, row, event, calendar.googleCalendarId);
    if (status === 'done' && state.requests === before) {
      return 'skipped';
    }
    return status;
  }

  // -------------------------------------------------------------------------------------
  // Rodada
  // -------------------------------------------------------------------------------------

  async function pushOutbox(
    ctx: Ctx,
    accountId: string,
    budget: PushBudget = {},
  ): Promise<PushOutcome> {
    if (inFlight.has(accountId)) {
      return emptyOutcome({ busy: true });
    }
    const account = findAccount(ctx, accountId);
    if (account.status !== 'connected' || account.refreshTokenCipher === null) {
      throw new ConflictError('Conecte o Google antes de sincronizar.');
    }
    inFlight.add(accountId);
    const now = ctx.now();
    const state: RoundState = {
      accountId,
      maxRequests: Math.max(1, budget.maxOperations ?? GOOGLE_LIMITS.outboxBatch),
      deadline: now + Math.max(1, budget.maxMs ?? DEFAULT_RUN_MS),
      requests: 0,
      rateLimited: 0,
      breakerOpen: false,
      token: null,
      accountError: null,
      conflicts: 0,
      itemErrors: new Set<GoogleErrorCode>(),
    };

    let attempted = 0;
    let pushed = 0;
    let skipped = 0;
    let conflictsCount = 0;
    let errors = 0;
    let deferred = 0;
    let exhausted = false;

    try {
      const due = db
        .select()
        .from(calendarOutbox)
        .where(
          and(
            scoped(calendarOutbox, ctx.userId),
            eq(calendarOutbox.accountId, accountId),
            isNull(calendarOutbox.doneAt),
            lte(calendarOutbox.nextAttemptAt, now),
          ),
        )
        .orderBy(asc(calendarOutbox.nextAttemptAt), asc(calendarOutbox.id))
        .limit(state.maxRequests)
        .all();

      for (const row of due) {
        if (!hasBudget(state, ctx)) {
          exhausted = true;
          break;
        }
        attempted += 1;
        const status = await processRow(ctx, state, row);
        switch (status) {
          case 'done':
            pushed += 1;
            break;
          case 'skipped':
            skipped += 1;
            break;
          case 'conflict':
            conflictsCount += 1;
            break;
          case 'conflict_deferred':
            conflictsCount += 1;
            deferred += 1;
            break;
          case 'failed':
            errors += 1;
            break;
          case 'account':
            deferred += 1;
            break;
          case 'deferred':
            deferred += 1;
            break;
        }
        if (status === 'account' || state.breakerOpen) {
          break;
        }
      }
    } finally {
      inFlight.delete(accountId);
    }

    if (state.accountError !== null) {
      options.onAccountError?.(ctx, accountId, state.accountError);
    }
    // REV-3-11: um aviso por código distinto de erro permanente de item, uma vez por rodada.
    for (const code of state.itemErrors) {
      options.onItemError?.(ctx, code);
    }
    return emptyOutcome({
      attempted,
      pushed,
      skipped,
      conflicts: conflictsCount + state.conflicts,
      errors,
      deferred,
      requests: state.requests,
      breakerOpen: state.breakerOpen,
      accountError: state.accountError,
      exhausted,
    });
  }

  return { enqueue, pushOutbox };
}
