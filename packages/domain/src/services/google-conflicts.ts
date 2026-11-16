import { and, desc, eq, isNull } from 'drizzle-orm';
import { GOOGLE_LIMITS, googleEventIdSchema } from '@cupula/contracts';
import type {
  GoogleConflict,
  GoogleConflictList,
  GoogleConflictReason,
  GoogleConflictWinner,
  LimitQuery,
} from '@cupula/contracts';
import {
  calendarAccounts,
  calendarOutbox,
  calendarSyncConflicts,
  calendars,
  eventExceptions,
  events,
  newId,
  scoped,
  softDelete,
  touch,
  users,
} from '@cupula/db';
import type { CalendarEvent, EventException } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import type { RemoteEvent, RemoteEventBody, RemoteEventTime } from '../google/client.ts';
import { syncHash } from '../google/hash.ts';
import { mapRemoteEvent, toRemoteEventBody } from '../google/map.ts';
import type { LocalEventFields, LocalEventInput, MappedException } from '../google/map.ts';

/**
 * Conflitos da sincronização com o Google (contrato da fase 3, seções 2.6, 2.10, 2.7, 3.1,
 * 3.4, 4.3 e 6.8 — S24).
 *
 * Conflito é o caso em que **os dois lados mudaram** desde a última sincronização. A regra é
 * uma só, e este módulo é o único lugar que a decide:
 *
 * ```
 * remotoMaisRecente = Date.parse(remote.updated) > local.updated_at + margem
 * margem            = 2 000 ms (relógio do Google × relógio local)
 * ganhador          = remotoMaisRecente ? 'remote' : 'local'
 * ```
 *
 * Empate (dentro da margem) é do **local**: o dono acabou de digitar na Cúpula e perder o que
 * ele digitou é o pior desfecho. `remote` sem `updated` legível também não participa do "mais
 * recente" (2.7 e 6.3). `404`/`410` no envio é evento que sumiu no Google: o remoto vence, com
 * `reason='remote_deleted'`.
 *
 * O registro tem duas camadas, com papéis diferentes (2.6):
 *
 * - `calendar_sync_conflicts`: **só metadados** — `local_updated_at`, `remote_updated_at`,
 *   `winner`, `reason`, a lista de **nomes** dos campos que divergiram e `resolved_at`. Nunca o
 *   valor de um campo.
 * - `activity_log` com `actor_type='sync'`, `undoable: false`: é o que aparece em Atividades,
 *   com o retrato antes/depois da linha local (o banco é cifrado; 2.10).
 *
 * O arquivo também expõe a conversão "linha local → corpo de escrita" e o hash canônico do
 * conteúdo enviável (`eventBody`, `bodySyncHash`), porque o envio e a resolução de conflito
 * precisam do mesmo número: é ele que decide "precisa enviar?" e impede o laço push ↔ pull
 * (2.5, 2.7 e R4). Os dois módulos são meus (B4); a divisão evita importação circular.
 */

// ---------------------------------------------------------------------------------------
// Constantes da decisão (2.6)
// ---------------------------------------------------------------------------------------

/** Margem entre o relógio do Google e o relógio local (2.6). */
export const CONFLICT_MARGIN_MS = 2_000;
/** Resumos genéricos: nunca levam título, descrição ou qualquer texto do evento (2.6). */
const REMOTE_WON_SUMMARY = 'Conflito de sincronização resolvido: versão do Google';
const LOCAL_WON_SUMMARY = 'Conflito de sincronização resolvido: versão da Cúpula';
/** Teto de nomes de campo por registro e de cada nome (3.1). */
const MAX_CONFLICT_FIELDS = 24;
const MAX_FIELD_NAME_LENGTH = 40;
const MAX_ETAG_LENGTH = 128;
const PRINTABLE_ETAG = /^[\x20-\x7e]{1,128}$/u;
const MAX_REMOTE_UPDATED_LENGTH = 64;

// ---------------------------------------------------------------------------------------
// Decisão pura
// ---------------------------------------------------------------------------------------

export interface ConflictDecisionInput {
  /** `events.updated_at` da linha local no momento da resolução. */
  readonly localUpdatedAt: number;
  /** `remote.updated` em ms; nulo quando o Google não mandou data legível. */
  readonly remoteUpdatedAt: number | null;
  /** Motivo que o chamador viu (412, remoto sumiu, "os dois mudaram"). */
  readonly reason: GoogleConflictReason;
  /** O evento sumiu no Google (`404`/`410`): o remoto vence. */
  readonly remoteDeleted?: boolean | undefined;
}

export interface ConflictDecision {
  readonly winner: GoogleConflictWinner;
  readonly reason: GoogleConflictReason;
}

/**
 * Decide o vencedor de um conflito (2.6). Pura e determinística: o teste da regra não precisa
 * de banco nem de servidor.
 */
export function decideConflict(input: ConflictDecisionInput): ConflictDecision {
  if (input.remoteDeleted === true || input.reason === 'remote_deleted') {
    return { winner: 'remote', reason: 'remote_deleted' };
  }
  const remote = input.remoteUpdatedAt;
  if (remote === null) {
    // Sem data remota legível, o remoto não participa do "mais recente": o local vence.
    return { winner: 'local', reason: input.reason };
  }
  if (remote > input.localUpdatedAt + CONFLICT_MARGIN_MS) {
    return { winner: 'remote', reason: input.reason };
  }
  if (Math.abs(remote - input.localUpdatedAt) <= CONFLICT_MARGIN_MS) {
    return { winner: 'local', reason: 'tie' };
  }
  return { winner: 'local', reason: input.reason };
}

/** `remote.updated` (RFC 3339) em milissegundos, ou nulo quando não dá para confiar (6.3). */
export function remoteUpdatedOf(remote: RemoteEvent): number | null {
  const value = remote.updated;
  if (value === null || value.length > MAX_REMOTE_UPDATED_LENGTH) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** `etag` só entra no banco se for ASCII imprimível com teto (6.3). */
function safeEtag(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return PRINTABLE_ETAG.test(value) ? value.slice(0, MAX_ETAG_LENGTH) : null;
}

// ---------------------------------------------------------------------------------------
// Corpo de escrita e hash do conteúdo (2.5 e 2.7)
// ---------------------------------------------------------------------------------------

/** O que a linha local manda ao Google, no vocabulário do adaptador. */
export function contentOfEvent(row: CalendarEvent): LocalEventInput {
  return {
    title: row.title,
    description: row.description,
    location: row.location,
    allDay: row.allDay,
    startAt: row.startAt,
    endAt: row.endAt,
    startDate: row.startDate,
    endDate: row.endDate,
    timeZone: row.timeZone,
    rrule: row.rrule,
    status: row.status,
    reminderMinutes: row.reminderMinutes === null ? null : [...row.reminderMinutes],
  };
}

export interface EventBodyOptions {
  /** `recurrence_at` das exceções `cancelled`, que viram `EXDATE` da série (2.8). */
  readonly cancelled?: readonly number[] | undefined;
  /** `iCalUID` determinístico, só na criação (2.5). */
  readonly iCalUID?: string | undefined;
  /** Propriedades nossas, só na criação. */
  readonly extendedProperties?: Readonly<Record<string, string>> | undefined;
  /** Série que virou evento único: limpa a `recurrence` no Google. */
  readonly clearRecurrence?: boolean | undefined;
}

/**
 * Corpo do `POST`/`PATCH` (2.7): só os campos que modelamos. `attendees`, `conferenceData` e
 * `attachments` nunca aparecem — o `PATCH` do Google os preserva (2.5).
 */
export function bodyOfContent(
  content: LocalEventInput,
  options: EventBodyOptions = {},
): RemoteEventBody {
  return toRemoteEventBody(content, {
    ...(options.cancelled === undefined ? {} : { cancelledExceptions: options.cancelled }),
    ...(options.iCalUID === undefined ? {} : { iCalUID: options.iCalUID }),
    ...(options.extendedProperties === undefined
      ? {}
      : { extendedProperties: options.extendedProperties }),
    ...(options.clearRecurrence === undefined ? {} : { clearRecurrence: options.clearRecurrence }),
  });
}

/** Corpo de escrita da linha local, com as exceções canceladas da série. */
export function eventBody(row: CalendarEvent, options: EventBodyOptions = {}): RemoteEventBody {
  return bodyOfContent(contentOfEvent(row), options);
}

function hashTime(time: RemoteEventTime): {
  readonly date: string | null;
  readonly dateTime: string | null;
  readonly timeZone: string | null;
} {
  return {
    date: time.date ?? null,
    dateTime: time.dateTime ?? null,
    timeZone: time.timeZone ?? null,
  };
}

/**
 * Hash do conteúdo enviável, calculado **a partir do corpo** que será enviado: é assim que o
 * envio e a importação chegam ao mesmo número (2.7). `reminders` nulo não entra no hash.
 */
export function bodySyncHash(body: RemoteEventBody): string {
  const overrides = body.reminders?.overrides ?? [];
  const minutes =
    body.reminders === undefined || overrides.length === 0
      ? null
      : overrides.map((override) => override.minutes);
  return syncHash({
    summary: body.summary,
    description: body.description,
    location: body.location,
    start: hashTime(body.start),
    end: hashTime(body.end),
    status: body.status,
    recurrence: body.recurrence ?? [],
    reminders: minutes,
  });
}

/** Hash do conteúdo de uma linha local com as exceções canceladas informadas. */
export function contentSyncHash(
  content: LocalEventInput,
  cancelled: readonly number[] = [],
): string {
  return bodySyncHash(bodyOfContent(content, { cancelled }));
}

// ---------------------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------------------

/** Entrada da resolução: o que o envio (ou a puxada) viu do outro lado. */
export interface ConflictResolutionInput {
  readonly accountId: string;
  /** Calendário local (o espelho), não o id do Google. */
  readonly calendarId: string;
  readonly eventId: string;
  readonly googleEventId: string | null;
  /** `events.updated_at` da linha local no momento em que o conflito apareceu. */
  readonly localUpdatedAt: number;
  /** `remote.updated` em ms, ou nulo para "sem data remota legível". */
  readonly remoteUpdatedAt: number | null;
  /** Evento remoto atual; nulo quando sumiu no Google (`404`/`410`). */
  readonly remote: RemoteEvent | null;
  readonly reason: GoogleConflictReason;
}

/** Conflito de uma ocorrência de série (o evento local é a série-mãe, 2.6 e REV-3-05). */
export interface OccurrenceConflictInput {
  readonly accountId: string;
  /** Calendário local (o espelho). */
  readonly calendarId: string;
  /** Id local da série, dona das exceções. */
  readonly eventId: string;
  /** Id remoto da instância ou do evento autônomo. */
  readonly googleEventId: string | null;
  /** `event_exceptions.updated_at` da ocorrência no momento da resolução. */
  readonly localUpdatedAt: number;
  readonly remoteUpdatedAt: number | null;
  readonly reason: GoogleConflictReason;
  /** Nomes dos campos que divergiram (nunca o valor). */
  readonly fields: readonly string[];
}

export interface GoogleConflictsService {
  /**
   * Resolve um conflito uma vez, gravando `calendar_sync_conflicts` e `activity_log`, e
   * devolve o vencedor. No empate e no "sem data remota", vence o local (2.6).
   */
  resolve(ctx: Ctx, input: ConflictResolutionInput): GoogleConflictWinner;
  /**
   * Conflito de uma **ocorrência** de série (2.6, REV-3-05). Registra nas duas camadas e
   * devolve o vencedor; quem aplica a instância remota (ou mantém a local) é o envio, porque
   * a ocorrência não é uma linha de `events`.
   */
  resolveOccurrence(ctx: Ctx, input: OccurrenceConflictInput): GoogleConflictWinner;
  /** `GET …/conflicts`: lista curta, no máximo 50 (5.1). Escopada pelo usuário. */
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
}

// ---------------------------------------------------------------------------------------
// Auxiliares de linha
// ---------------------------------------------------------------------------------------

function findEventRow(core: Core, userId: string, eventId: string): CalendarEvent | undefined {
  return core.db
    .select()
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.id, eventId)))
    .get();
}

function fallbackTimeZone(core: Core, userId: string): string {
  const row = core.db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row?.timezone ?? 'America/Sao_Paulo';
}

function liveCancelledExceptions(core: Core, userId: string, eventId: string): EventException[] {
  return core.db
    .select()
    .from(eventExceptions)
    .where(
      and(
        scoped(eventExceptions, userId),
        eq(eventExceptions.eventId, eventId),
        eq(eventExceptions.kind, 'cancelled'),
      ),
    )
    .all();
}

/** Nomes dos campos que divergiram — nunca o valor (3.1). */
function divergedFields(row: CalendarEvent, fields: LocalEventFields): string[] {
  const names: string[] = [];
  const add = (name: string): void => {
    if (names.length < MAX_CONFLICT_FIELDS && name.length <= MAX_FIELD_NAME_LENGTH) {
      names.push(name);
    }
  };
  if (row.title !== fields.title) add('title');
  if ((row.description ?? null) !== (fields.description ?? null)) add('description');
  if ((row.location ?? null) !== (fields.location ?? null)) add('location');
  if ((row.linkUrl ?? null) !== (fields.linkUrl ?? null)) add('link_url');
  if (row.allDay !== fields.allDay) add('all_day');
  if (row.startAt !== fields.startAt) add('start_at');
  if (row.endAt !== fields.endAt) add('end_at');
  if (row.timeZone !== fields.timeZone) add('time_zone');
  if ((row.rrule ?? null) !== (fields.rrule ?? null)) add('rrule');
  if (row.status !== fields.status) add('status');
  const localReminders = row.reminderMinutes === null ? null : JSON.stringify(row.reminderMinutes);
  const remoteReminders =
    fields.reminderMinutes === null ? null : JSON.stringify(fields.reminderMinutes);
  if (localReminders !== remoteReminders) add('reminder_minutes');
  return names;
}

/** Exceções canceladas do remoto que a série local deve espelhar como `EXDATE` (2.8). */
function cancelledOfExceptions(exceptions: readonly MappedException[]): number[] {
  return exceptions
    .filter((exception) => exception.kind === 'cancelled')
    .map((exception) => exception.recurrenceAt)
    .sort((left, right) => left - right);
}

/** Corpo/`hash` de uma linha com os campos remotos aplicados — igual ao que o envio montaria. */
function hashAfterRemote(
  row: CalendarEvent,
  fields: LocalEventFields,
  cancelled: readonly number[],
): string {
  // Tipos do adaptador já vêm validados; o corpo é montado a partir deles, nunca do remoto cru.
  const content: LocalEventInput = {
    title: fields.title,
    description: fields.description,
    location: fields.location,
    allDay: fields.allDay,
    startAt: fields.startAt,
    endAt: fields.endAt,
    startDate: fields.startDate,
    endDate: fields.endDate,
    timeZone: fields.timeZone,
    rrule: fields.rrule,
    status: fields.status,
    reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
  };
  try {
    return contentSyncHash(content, cancelled);
  } catch {
    // Linha remota sem datas coerentes para o nosso modelo: não inventa hash; o próximo
    // envio recalcula e a puxada corrige o conteúdo.
    return row.googleSyncHash ?? '';
  }
}

function markOutboxDone(core: Core, userId: string, eventId: string, now: number): void {
  core.db
    .update(calendarOutbox)
    .set({ doneAt: now, ...touch(now) })
    .where(
      and(
        eq(calendarOutbox.userId, userId),
        eq(calendarOutbox.eventId, eventId),
        isNull(calendarOutbox.doneAt),
      ),
    )
    .run();
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGoogleConflictsService(core: Core): GoogleConflictsService {
  const { db } = core;

  /** Aplica o lado remoto sobre a linha local: só os campos que o Google manda (2.7). */
  function applyRemoteWin(
    ctx: Ctx,
    row: CalendarEvent,
    input: ConflictResolutionInput,
    mapped: ReturnType<typeof mapRemoteEvent> | null,
    now: number,
  ): void {
    const remote = input.remote;
    if (remote === null || (mapped !== null && mapped.ok && mapped.mapped.type === 'deleted')) {
      db.update(events)
        .set(softDelete(now))
        .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
        .run();
      db.update(eventExceptions)
        .set(softDelete(now))
        .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.eventId, row.id)))
        .run();
      markOutboxDone(core, ctx.userId, row.id, now);
      return;
    }
    if (mapped === null || !mapped.ok || mapped.mapped.type !== 'event') {
      // Série do Google que virou espelho/instância: a puxada (B3) aplica o conteúdo. Aqui só
      // registramos a identidade remota para o envio não insistir com o `etag` velho.
      db.update(events)
        .set({
          googleEtag: safeEtag(remote.etag) ?? row.googleEtag,
          externalUpdatedAt: remoteUpdatedOf(remote) ?? row.externalUpdatedAt,
        })
        .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
        .run();
      markOutboxDone(core, ctx.userId, row.id, now);
      return;
    }

    const event = mapped.mapped;
    const fields = event.fields;
    const cancelled = cancelledOfExceptions(event.exceptions);
    const hash = hashAfterRemote(row, fields, cancelled);
    db.update(events)
      .set({
        title: fields.title,
        description: fields.description,
        location: fields.location,
        linkUrl: fields.linkUrl,
        allDay: fields.allDay,
        startAt: fields.startAt,
        endAt: fields.endAt,
        startDate: fields.startDate,
        endDate: fields.endDate,
        timeZone: fields.timeZone,
        rrule: fields.rrule,
        reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
        status: fields.status,
        // A revisão sobe para as telas recarregarem o evento (4.3). `updated_at` fica como
        // está: ele é a hora da última edição **do dono**, base do "mais recente" (2.6), e
        // escrita vinda do Google não é edição local.
        revision: row.revision + 1,
        googleEtag: event.etag,
        externalUpdatedAt: event.updatedAt,
        googleSyncHash: hash,
        // Evento que o dono tinha apagado e o Google mudou depois: o remoto vence e volta.
        ...(row.deletedAt === null ? {} : { deletedAt: null }),
      })
      .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
      .run();

    // `EXDATE` manda na série: as exceções canceladas locais passam a ser as do remoto (2.8).
    const existing = liveCancelledExceptions(core, ctx.userId, row.id);
    const wanted = new Set(cancelled);
    for (const exception of existing) {
      if (!wanted.has(exception.recurrenceAt)) {
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.id, exception.id)))
          .run();
      }
    }
    const byInstant = new Map(existing.map((exception) => [exception.recurrenceAt, exception]));
    for (const exception of event.exceptions) {
      if (exception.kind !== 'cancelled') {
        continue;
      }
      const current = byInstant.get(exception.recurrenceAt);
      if (current === undefined) {
        db.insert(eventExceptions)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            eventId: row.id,
            recurrenceAt: exception.recurrenceAt,
            kind: 'cancelled',
            googleEventId: exception.googleEventId,
            googleEtag: exception.etag,
            origin: 'google',
          })
          .run();
      } else {
        db.update(eventExceptions)
          .set({
            googleEventId: exception.googleEventId,
            googleEtag: exception.etag,
            origin: 'google',
            ...touch(now),
          })
          .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.id, current.id)))
          .run();
      }
    }
    markOutboxDone(core, ctx.userId, row.id, now);
  }

  /** Local venceu: mantém o conteúdo, adota o `etag` do remoto e deixa a fila para o envio. */
  function applyLocalWin(ctx: Ctx, row: CalendarEvent, input: ConflictResolutionInput): void {
    const remote = input.remote;
    db.update(events)
      .set({
        ...(remote === null ? {} : { googleEtag: safeEtag(remote.etag) ?? row.googleEtag }),
        externalUpdatedAt: input.remoteUpdatedAt ?? row.externalUpdatedAt,
      })
      .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
      .run();
  }

  function resolve(ctx: Ctx, input: ConflictResolutionInput): GoogleConflictWinner {
    const row = findEventRow(core, ctx.userId, input.eventId);
    if (row === undefined) {
      // Sem linha local não há o que resolver; o remoto é a verdade.
      return 'remote';
    }
    const calendar = db
      .select({ id: calendars.id })
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, row.calendarId)))
      .get();
    if (calendar === undefined || calendar.id !== input.calendarId) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const account = db
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, input.accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }

    const now = ctx.now();
    const mapped =
      input.remote === null
        ? null
        : mapRemoteEvent(input.remote, {
            now,
            fallbackTimeZone: fallbackTimeZone(core, ctx.userId),
          });
    const remoteDeleted = input.remote === null;
    const decision = decideConflict({
      localUpdatedAt: row.updatedAt,
      remoteUpdatedAt: input.remoteUpdatedAt,
      reason: input.reason,
      remoteDeleted,
    });
    const fields =
      mapped !== null && mapped.ok && mapped.mapped.type === 'event'
        ? divergedFields(row, mapped.mapped.fields)
        : [];
    const remoteStamp = input.remoteUpdatedAt ?? row.externalUpdatedAt ?? row.updatedAt;
    const conflictId = newId();
    const winner = decision.winner;
    // Quem escreve é o motor: `actor_type='sync'` e `undoable: false` valem mesmo quando a
    // chamada veio de um `ctx` de sessão (2.6 e 2.10).
    const syncCtx: Ctx = { ...ctx, actor: { type: 'sync' } };

    core.mutate(
      syncCtx,
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: winner === 'remote' ? REMOTE_WON_SUMMARY : LOCAL_WON_SUMMARY,
        // O retrato do antes/depois é o da linha local (2.6); o local venceu sem mudar
        // conteúdo, então não há retrato de conteúdo para guardar.
        ...(winner === 'remote' ? {} : { snapshot: () => null }),
        undoable: false,
      },
      () => {
        db.insert(calendarSyncConflicts)
          .values({
            id: conflictId,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: row.calendarId,
            eventId: row.id,
            googleEventId: input.googleEventId ?? row.googleEventId,
            localUpdatedAt: row.updatedAt,
            remoteUpdatedAt: remoteStamp,
            winner,
            reason: decision.reason,
            fields,
            resolvedAt: now,
          })
          .run();
        if (winner === 'remote') {
          applyRemoteWin(ctx, row, input, mapped, now);
        } else {
          applyLocalWin(ctx, row, input);
        }
      },
    );
    return winner;
  }

  /**
   * Conflito de ocorrência (REV-3-05): registra `calendar_sync_conflicts` + `activity_log` e
   * devolve o vencedor, sem aplicar nada. Quem aplica é o envio, que conhece a instância.
   */
  function resolveOccurrence(ctx: Ctx, input: OccurrenceConflictInput): GoogleConflictWinner {
    const row = findEventRow(core, ctx.userId, input.eventId);
    if (row === undefined) {
      return 'remote';
    }
    const calendar = db
      .select({ id: calendars.id })
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, row.calendarId)))
      .get();
    if (calendar === undefined || calendar.id !== input.calendarId) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const account = db
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, input.accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    const now = ctx.now();
    const decision = decideConflict({
      localUpdatedAt: input.localUpdatedAt,
      remoteUpdatedAt: input.remoteUpdatedAt,
      reason: input.reason,
    });
    const fields = input.fields
      .filter((name) => name.length > 0 && name.length <= MAX_FIELD_NAME_LENGTH)
      .slice(0, MAX_CONFLICT_FIELDS);
    const remoteStamp = input.remoteUpdatedAt ?? row.externalUpdatedAt ?? row.updatedAt;
    const winner = decision.winner;
    core.mutate(
      { ...ctx, actor: { type: 'sync' } },
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: winner === 'remote' ? REMOTE_WON_SUMMARY : LOCAL_WON_SUMMARY,
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.insert(calendarSyncConflicts)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: row.calendarId,
            eventId: row.id,
            googleEventId: input.googleEventId,
            localUpdatedAt: input.localUpdatedAt,
            remoteUpdatedAt: remoteStamp,
            winner,
            reason: decision.reason,
            fields,
            resolvedAt: now,
          })
          .run();
      },
    );
    return winner;
  }

  function conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList {
    const limit = Math.min(Math.max(query.limit, 1), GOOGLE_LIMITS.conflictsKept, 50);
    const rows = db
      .select()
      .from(calendarSyncConflicts)
      .where(scoped(calendarSyncConflicts, ctx.userId))
      .orderBy(desc(calendarSyncConflicts.resolvedAt), desc(calendarSyncConflicts.id))
      .limit(limit)
      .all();
    const items: GoogleConflict[] = rows.map((row) => {
      const googleEventId = row.googleEventId;
      const validRemoteId =
        googleEventId !== null && googleEventIdSchema.safeParse(googleEventId).success;
      return {
        id: row.id,
        calendarId: row.calendarId,
        eventId: row.eventId,
        googleEventId: validRemoteId ? googleEventId : null,
        localUpdatedAt: row.localUpdatedAt,
        remoteUpdatedAt: row.remoteUpdatedAt,
        winner: row.winner,
        reason: row.reason,
        fields: row.fields
          .filter((name) => name.length > 0 && name.length <= MAX_FIELD_NAME_LENGTH)
          .slice(0, MAX_CONFLICT_FIELDS),
        resolvedAt: row.resolvedAt,
      };
    });
    return { items };
  }

  return { resolve, resolveOccurrence, conflicts };
}
