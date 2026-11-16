import { and, asc, eq, isNull } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type { EventScope, GoogleErrorCode } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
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
  CalendarAccountCalendar,
  CalendarEvent as EventRow,
  CalendarMirrorSeries,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent } from '../google/client.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError } from '../google/errors.ts';
import { mapRemoteOccurrence } from '../google/map.ts';
import type { LocalEventFields, MapContext, MappedRemote } from '../google/map.ts';
import { contentSyncHash } from './google-conflicts.ts';
import type { OutboxEnqueueInput } from './google-sync-push.ts';
import type {
  SupportedSeriesInput,
  UnsupportedSeriesInput,
  UnsupportedSeriesSink,
} from './google-sync-pull.ts';
import { userTimeZone } from './settings.ts';

/**
 * Espelho das séries do Google com regra fora da gramática fechada (contrato da fase 3, 2.8,
 * 2.10, 3.1, 3.4, 4.3, 4.5 e tarefa B5).
 *
 * A regra que não cabe em `packages/contracts/src/rrule.ts` **não** abre a gramática nem é
 * aproximada (2.8). Ela vira uma linha em `calendar_mirror_series` com o motivo fechado e as
 * ocorrências são materializadas como **eventos locais independentes** (`origin='google'`,
 * `rrule = NULL`, `google_recurring_event_id` = id da série-mãe), numa janela curta:
 * de 7 dias atrás a 120 dias à frente, no máximo 50 ocorrências por série e 20 séries por
 * conta. Esses tetos são o orçamento do SEG-2-01: nada aqui expande uma regra ou varre uma
 * série infinita; o trabalho é proporcional a 20 requisições de `instances` por rodada.
 *
 * O que a ocorrência permite e o que não permite:
 *
 * - **Editar e apagar a ocorrência**: sim. Ela tem id próprio no Google (`<série>_<início>`)
 *   e a alteração local vai pela fila de saída do B4 (`enqueueOccurrence`). O espelho nunca
 *   sobrescreve alteração local com linha pendente na fila, e nunca apaga cópia local com
 *   envio pendente.
 * - **Editar a regra**: não. `assertScopeEditable` recusa `following` e `all` com `409`; numa
 *   série espelho o único escopo válido é `this` (a ocorrência). A tela mostra o aviso de 2.8
 *   e manda editar a série no Google.
 *
 * Divisão de responsabilidades com o resto da pista B:
 *
 * - A puxada (B3) entrega a série pela interface `UnsupportedSeriesSink`. Como o contrato dessa
 *   interface é **síncrono** (a puxada não espera rede), `onUnsupportedSeries` só registra ou
 *   atualiza a linha; quem busca `instances` é `refreshSeries`/`refreshMirrors`, chamado pelo
 *   job diário da B6 (4.5) — e por uma rodada que acabou de descobrir espelho novo.
 * - O envio (B4) é injetado como `GoogleMirrorOutbox`; este serviço não monta corpo de evento
 *   nem fala com a fila diretamente.
 * - A janela é recalculada a cada rodada a partir de `ctx.now()`, então o job que roda todo dia
 *   **renova** a janela sozinho: as datas andam e as ocorrências que saíram da faixa são
 *   removidas localmente (sem tocar em cópia com envio pendente).
 *
 * Escritas: dado do usuário (identidade da série e ocorrências) sempre por `Core.mutate`, com
 * ator `sync` e `undoable: false` (2.10). O estado interno do motor aqui é a própria linha de
 * `calendar_mirror_series`, registrada em 3.4, e vai pelo mesmo caminho com retrato nulo — o
 * texto cru da regra nunca entra em `activity_log`, em log nem em resposta de API.
 */

// ---------------------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------------------

/** Janela materializada do espelho (2.8), em milissegundos. */
export interface MirrorWindow {
  readonly from: number;
  readonly to: number;
}

/** Fonte do access token da conta; o cache e a renovação são do motor (4.3). */
export interface GoogleMirrorTokenSource {
  accessToken(ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string>;
}

/** O que o espelho precisa do envio (B4); `GooglePushService` já satisfaz a forma. */
export interface GoogleMirrorOutbox {
  enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean;
}

export interface GoogleMirrorOptions {
  readonly client?: GoogleCalendarClient | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  /** Log do app; recebe só id e motivo, nunca o texto da regra nem token (6.4). */
  readonly logger?: Logger | undefined;
  readonly tokens: GoogleMirrorTokenSource;
  /** Fila de saída do B4; sem ela, `enqueueOccurrence` falha alto em vez de perder escrita. */
  readonly outbox?: GoogleMirrorOutbox | undefined;
}

export interface MirrorRefreshOptions {
  /** Prazo absoluto compartilhado pela rodada; protege o orçamento do job (SEG-2-01). */
  readonly deadline?: number | undefined;
  /** Séries visitadas por rodada; teto duro de `GOOGLE_LIMITS.unsupportedSeries` (20). */
  readonly maxSeries?: number | undefined;
  /** Ocorrências por série; teto duro de `GOOGLE_LIMITS.mirrorOccurrences` (50). */
  readonly maxOccurrences?: number | undefined;
}

/** Resultado da renovação de uma série. */
export interface MirrorRefreshOutcome {
  readonly seriesId: string;
  /** Ocorrências presentes na janela depois da rodada (criadas, atualizadas ou iguais). */
  readonly occurrences: number;
  /** Cópias locais removidas por terem saído da janela ou do Google. */
  readonly removed: number;
  /** Itens ignorados: ocorrência pendente de envio, fora da janela ou recusada pelo adaptador. */
  readonly skipped: number;
  /** Código fechado da falha da série; nulo no sucesso. */
  readonly error: GoogleErrorCode | null;
  readonly window: MirrorWindow;
}

/** Resultado da renovação de todas as séries de uma conta (job diário, 4.5). */
export interface MirrorRefreshResult {
  readonly series: number;
  readonly occurrences: number;
  readonly removed: number;
  readonly skipped: number;
  readonly errors: number;
  /** A rodada parou no prazo com séries ainda por visitar. */
  readonly exhausted: boolean;
}

export interface GoogleMirrorService extends UnsupportedSeriesSink {
  /** Série que voltou a caber na gramática: o espelho sai de cena (REV-3-07). */
  onSupportedSeries(ctx: Ctx, input: SupportedSeriesInput): void;
  /**
   * Registra ou atualiza a série que a puxada (B3) encaminhou. Síncrono por contrato da
   * interface; a materialização é de `refreshSeries`/`refreshMirrors`.
   */
  onUnsupportedSeries(ctx: Ctx, input: UnsupportedSeriesInput): void;
  /** Renova a janela de uma série e materializa/atualiza/remove as ocorrências. */
  refreshSeries(
    ctx: Ctx,
    seriesId: string,
    options?: MirrorRefreshOptions,
  ): Promise<MirrorRefreshOutcome>;
  /** Renova as séries de uma conta, respeitando 20 séries, 50 ocorrências e o prazo. */
  refreshMirrors(
    ctx: Ctx,
    accountId: string,
    options?: MirrorRefreshOptions,
  ): Promise<MirrorRefreshResult>;
  /** Linha da série espelho a que a ocorrência pertence; nulo se não for espelho. */
  seriesOfEvent(ctx: Ctx, eventId: string): CalendarMirrorSeries | null;
  /**
   * `409` quando o escopo pedido numa ocorrência espelho é de série (`following` ou `all`);
   * `this` é o único escopo que edita/apaga a ocorrência independente (2.8).
   *
   * B6 chama com o escopo **pedido pela tela** — `input.scope ?? 'this'` — antes de normalizar
   * evento único para `all`.
   */
  assertScopeEditable(ctx: Ctx, eventId: string, scope: EventScope): void;
}

// ---------------------------------------------------------------------------------------
// Constantes locais
// ---------------------------------------------------------------------------------------

const DAY_MS = 86_400_000;
/** Ator das escritas vindas do Google (2.10): aparece em Atividades como `sync`. */
const SYNC_ACTOR_ID = 'google';
/** Teto do nome da série em texto puro (3.1). */
const MAX_SUMMARY = 200;
/** Teto do texto cru da regra (3.1); só diagnóstico, nunca em log. */
const MAX_RULE_TEXT = 2_000;
const BIDI = /[\u202a-\u202e\u2066-\u2069]/gu;
const SINGLE_LINE_SEPARATORS = /[\s\p{Cc}]+/gu;
// Mantém a quebra de linha do `rule_text`; remove o resto dos caracteres de controle.
const RULE_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/gu;

type MappedOccurrence = Extract<MappedRemote, { type: 'event' }>;

/** Valores de `events` que a materialização grava (2.7). */
interface OccurrenceValues {
  title: string;
  description: string | null;
  location: string | null;
  linkUrl: string | null;
  allDay: boolean;
  startAt: number;
  endAt: number;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  rrule: null;
  reminderMinutes: readonly number[] | null;
  status: EventRow['status'];
}

// ---------------------------------------------------------------------------------------
// Funções puras
// ---------------------------------------------------------------------------------------

/** Janela curta do espelho (2.8): 7 dias atrás e 120 à frente. */
export function mirrorWindow(now: number): MirrorWindow {
  if (!Number.isFinite(now) || now < 0) {
    throw new ValidationError('Relógio inválido.');
  }
  return {
    from: now - GOOGLE_LIMITS.mirrorDaysBack * DAY_MS,
    to: now + GOOGLE_LIMITS.mirrorDaysAhead * DAY_MS,
  };
}

/** Texto de uma linha só, sem marcas de direção e com teto (SEG-2-04). */
function cleanSummary(value: string): string {
  const withoutBidi = value.replace(BIDI, '');
  const collapsed = withoutBidi.replace(SINGLE_LINE_SEPARATORS, ' ').trim();
  return collapsed.slice(0, MAX_SUMMARY);
}

/** Texto cru da regra, com teto e sem caracteres de controle; nunca vai para log (2.8). */
function cleanRuleText(value: string): string {
  return value.replace(BIDI, '').replace(RULE_CONTROL, '').slice(0, MAX_RULE_TEXT);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return max;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function syncContext(ctx: Ctx): Ctx {
  return {
    userId: ctx.userId,
    actor: { type: 'sync', id: SYNC_ACTOR_ID },
    requestId: ctx.requestId,
    now: () => ctx.now(),
  };
}

function sameReminders(left: readonly number[] | null, right: readonly number[] | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function occurrenceValues(fields: LocalEventFields): OccurrenceValues {
  return {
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
    // Ocorrência espelho é sempre evento independente: a regra fica só na série-mãe do Google.
    rrule: null,
    reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
    status: fields.status,
  };
}

/** Conteúdo enviável da ocorrência, igual ao que o envio montaria (2.5 e 2.7). */
function occurrenceHash(values: OccurrenceValues): string | null {
  try {
    return contentSyncHash({
      title: values.title,
      description: values.description,
      location: values.location,
      allDay: values.allDay,
      startAt: values.startAt,
      endAt: values.endAt,
      startDate: values.startDate,
      endDate: values.endDate,
      timeZone: values.timeZone,
      rrule: null,
      status: values.status,
      reminderMinutes: values.reminderMinutes === null ? null : [...values.reminderMinutes],
    });
  } catch {
    // Conteúdo incoerente não derruba a rodada; a próxima atualização recalcula.
    return null;
  }
}

function sameOccurrence(row: EventRow, values: OccurrenceValues, hash: string | null): boolean {
  return (
    row.deletedAt === null &&
    row.title === values.title &&
    row.description === values.description &&
    row.location === values.location &&
    row.linkUrl === values.linkUrl &&
    row.allDay === values.allDay &&
    row.startAt === values.startAt &&
    row.endAt === values.endAt &&
    row.startDate === values.startDate &&
    row.endDate === values.endDate &&
    row.timeZone === values.timeZone &&
    row.rrule === null &&
    row.status === values.status &&
    sameReminders(row.reminderMinutes, values.reminderMinutes) &&
    (hash === null || row.googleSyncHash === hash)
  );
}

function insideWindow(fields: LocalEventFields, window: MirrorWindow): boolean {
  // A ocorrência é materializada se **toca** a janela; `timeMin`/`timeMax` do Google filtram
  // pelo início, então a conferência local fecha o caso de evento que começou antes do corte.
  return fields.startAt < window.to && fields.endAt > window.from;
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGoogleMirrorService(
  core: Core,
  options: GoogleMirrorOptions,
): GoogleMirrorService {
  const { db } = core;
  const logger = options.logger;
  const client =
    options.client ??
    createGoogleCalendarClient({
      ...(options.endpoints === undefined ? {} : { endpoints: options.endpoints }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.logger === undefined
        ? {}
        : {
            logger: {
              warn(entry): void {
                options.logger?.warn('Chamada ao Google falhou.', {
                  status: entry.status ?? 0,
                  code: entry.code,
                  attempt: entry.attempt,
                });
              },
            },
          }),
    });

  // -------------------------------------------------------------------------------------
  // Leituras escopadas (6.6)
  // -------------------------------------------------------------------------------------

  function findAccount(userId: string, accountId: string): CalendarAccount | undefined {
    return db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, accountId)))
      .get();
  }

  function requireAccount(userId: string, accountId: string): CalendarAccount {
    const account = findAccount(userId, accountId);
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    return account;
  }

  function findCalendar(userId: string, calendarId: string) {
    return db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, userId), eq(calendars.id, calendarId)))
      .get();
  }

  function findAccountCalendar(
    userId: string,
    accountId: string,
    localCalendarId: string,
  ): CalendarAccountCalendar | undefined {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.localCalendarId, localCalendarId),
        ),
      )
      .orderBy(asc(calendarAccountCalendars.createdAt), asc(calendarAccountCalendars.id))
      .get();
  }

  function findSeriesById(userId: string, seriesId: string): CalendarMirrorSeries | undefined {
    return db
      .select()
      .from(calendarMirrorSeries)
      .where(and(scoped(calendarMirrorSeries, userId), eq(calendarMirrorSeries.id, seriesId)))
      .get();
  }

  function findSeriesForEvent(
    userId: string,
    calendarId: string,
    googleEventId: string,
  ): CalendarMirrorSeries | undefined {
    return db
      .select()
      .from(calendarMirrorSeries)
      .where(
        and(
          scoped(calendarMirrorSeries, userId),
          eq(calendarMirrorSeries.calendarId, calendarId),
          eq(calendarMirrorSeries.googleEventId, googleEventId),
        ),
      )
      .get();
  }

  function countSeries(userId: string, accountId: string): number {
    return db
      .select({ id: calendarMirrorSeries.id })
      .from(calendarMirrorSeries)
      .where(
        and(scoped(calendarMirrorSeries, userId), eq(calendarMirrorSeries.accountId, accountId)),
      )
      .all().length;
  }

  /** Evento pelo id remoto, inclusive lápide: o espelho pode ressuscitar cópia sem envio. */
  function findEventByGoogleId(
    userId: string,
    calendarId: string,
    googleEventId: string,
  ): EventRow | undefined {
    const rows = db
      .select()
      .from(events)
      .where(
        and(
          eq(events.userId, userId),
          eq(events.calendarId, calendarId),
          eq(events.googleEventId, googleEventId),
        ),
      )
      .orderBy(asc(events.createdAt), asc(events.id))
      .all();
    return rows.find((row) => row.deletedAt === null) ?? rows[0];
  }

  function findEventAnyState(userId: string, eventId: string): EventRow | undefined {
    return db
      .select()
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.id, eventId)))
      .get();
  }

  function liveOccurrences(userId: string, series: CalendarMirrorSeries): EventRow[] {
    return db
      .select()
      .from(events)
      .where(
        and(
          scoped(events, userId),
          eq(events.calendarId, series.calendarId),
          eq(events.origin, 'google'),
          eq(events.googleRecurringEventId, series.googleEventId),
        ),
      )
      .orderBy(asc(events.startAt), asc(events.id))
      .all();
  }

  /** Existe linha pendente na fila de saída para este evento? (2.5 e S23) */
  function hasPendingOutbox(userId: string, accountId: string, eventId: string): boolean {
    const row = db
      .select({ id: calendarOutbox.id })
      .from(calendarOutbox)
      .where(
        and(
          scoped(calendarOutbox, userId),
          eq(calendarOutbox.accountId, accountId),
          eq(calendarOutbox.eventId, eventId),
          isNull(calendarOutbox.doneAt),
        ),
      )
      .get();
    return row !== undefined;
  }

  return {
    onUnsupportedSeries(ctx, input) {
      registerSeries(ctx, input);
    },
    onSupportedSeries(ctx, input) {
      const series = findSeriesForEvent(ctx.userId, input.localCalendarId, input.googleEventId);
      if (series !== undefined) {
        retireSeries(ctx, series, 'Série do Google passou a ser suportada pela Cúpula');
      }
    },
    refreshSeries,
    refreshMirrors,
    seriesOfEvent,
    assertScopeEditable,
  };

  // -------------------------------------------------------------------------------------
  // Registro da série (chamado pela puxada, B3)
  // -------------------------------------------------------------------------------------

  function registerSeries(ctx: Ctx, input: UnsupportedSeriesInput): void {
    const account = requireAccount(ctx.userId, input.accountId);
    const calendar = findCalendar(ctx.userId, input.localCalendarId);
    if (
      calendar === undefined ||
      calendar.origin !== 'google' ||
      calendar.googleCalendarId !== input.googleCalendarId
    ) {
      // Calendário desmarcado/apagado entre a puxada e o registro: não inventa espelho.
      logger?.warn('Série espelho ignorada: calendário local não é espelho desta conta.', {
        event: input.googleEventId,
      });
      return;
    }

    const summary = cleanSummary(input.summary);
    const ruleText = cleanRuleText(input.ruleText);
    const existing = findSeriesForEvent(ctx.userId, input.localCalendarId, input.googleEventId);
    const syncCtx = syncContext(ctx);
    const now = ctx.now();

    if (existing === undefined) {
      if (countSeries(ctx.userId, account.id) >= GOOGLE_LIMITS.unsupportedSeries) {
        // Teto de 20 séries por conta (2.8): a série fica fora, sem derrubar a sincronização.
        logger?.warn('Teto de séries em modo espelho atingido; série ignorada.', {
          reason: input.reason,
        });
        return;
      }
      const id = newId();
      core.mutate(
        syncCtx,
        {
          action: 'create',
          entityType: 'calendar_mirror_series',
          entityId: id,
          summary: 'Série do Google em modo espelho',
          // O texto cru da regra fica fora do histórico e de qualquer log (2.8 e 6.4).
          snapshot: () => null,
          undoable: false,
        },
        () => {
          db.insert(calendarMirrorSeries)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              accountId: account.id,
              calendarId: input.localCalendarId,
              googleEventId: input.googleEventId,
              summary,
              reason: input.reason,
              ruleText,
            })
            .run();
        },
      );
      // Uma vez por série (2.8); sem título, sem regra e sem token.
      logger?.info('Série do Google fora da gramática entrou em modo espelho.', {
        event: input.googleEventId,
        reason: input.reason,
      });
      return;
    }

    core.mutate(
      syncCtx,
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: existing.id,
        summary: 'Série do Google em modo espelho atualizada',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({
            summary,
            reason: input.reason,
            ruleText,
            ...touch(now),
          })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, existing.id),
            ),
          )
          .run();
      },
    );
  }

  // -------------------------------------------------------------------------------------
  // Renovação da janela e materialização
  // -------------------------------------------------------------------------------------

  async function refreshSeries(
    ctx: Ctx,
    seriesId: string,
    refreshOptions: MirrorRefreshOptions = {},
  ): Promise<MirrorRefreshOutcome> {
    const series = findSeriesById(ctx.userId, seriesId);
    if (series === undefined) {
      throw new NotFoundError('Série espelho não encontrada.');
    }
    return await refreshSeriesRow(ctx, series, refreshOptions);
  }

  async function refreshMirrors(
    ctx: Ctx,
    accountId: string,
    refreshOptions: MirrorRefreshOptions = {},
  ): Promise<MirrorRefreshResult> {
    const account = requireAccount(ctx.userId, accountId);
    const empty: MirrorRefreshResult = {
      series: 0,
      occurrences: 0,
      removed: 0,
      skipped: 0,
      errors: 0,
      exhausted: false,
    };
    if (account.status !== 'connected' || account.refreshTokenCipher === null) {
      return empty;
    }

    const maxSeries = clamp(
      refreshOptions.maxSeries ?? GOOGLE_LIMITS.unsupportedSeries,
      1,
      GOOGLE_LIMITS.unsupportedSeries,
    );
    const deadline = refreshOptions.deadline ?? ctx.now() + GOOGLE_LIMITS.runBudgetMs;
    const rows = db
      .select()
      .from(calendarMirrorSeries)
      .where(
        and(
          scoped(calendarMirrorSeries, ctx.userId),
          eq(calendarMirrorSeries.accountId, account.id),
        ),
      )
      .orderBy(asc(calendarMirrorSeries.createdAt), asc(calendarMirrorSeries.id))
      .limit(maxSeries)
      .all();

    let series = 0;
    let occurrences = 0;
    let removed = 0;
    let skipped = 0;
    let errors = 0;
    let exhausted = false;
    for (const row of rows) {
      if (ctx.now() >= deadline) {
        // Orçamento da rodada (SEG-2-01): o job diário retoma o resto na próxima.
        exhausted = true;
        break;
      }
      const outcome = await refreshSeriesRow(ctx, row, refreshOptions);
      series += 1;
      occurrences += outcome.occurrences;
      removed += outcome.removed;
      skipped += outcome.skipped;
      if (outcome.error !== null) {
        errors += 1;
      }
    }
    return { series, occurrences, removed, skipped, errors, exhausted };
  }

  async function refreshSeriesRow(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    refreshOptions: MirrorRefreshOptions,
  ): Promise<MirrorRefreshOutcome> {
    const window = mirrorWindow(ctx.now());
    const calendar = findCalendar(ctx.userId, series.calendarId);
    const accountCalendar = findAccountCalendar(ctx.userId, series.accountId, series.calendarId);
    if (
      calendar === undefined ||
      calendar.origin !== 'google' ||
      calendar.googleCalendarId === null ||
      accountCalendar === undefined ||
      !accountCalendar.isSelected
    ) {
      // Calendário desmarcado para de sincronizar (2.9); os eventos já materializados ficam.
      return { seriesId: series.id, occurrences: 0, removed: 0, skipped: 0, error: null, window };
    }

    const maxOccurrences = clamp(
      refreshOptions.maxOccurrences ?? GOOGLE_LIMITS.mirrorOccurrences,
      1,
      GOOGLE_LIMITS.mirrorOccurrences,
    );

    let remoteEvents: readonly RemoteEvent[];
    try {
      remoteEvents = await fetchInstances(
        ctx,
        series,
        calendar.googleCalendarId,
        window,
        maxOccurrences,
      );
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410 || error.code === 'not_found') {
        // A série sumiu no Google (REV-3-07): tombstone da linha e das cópias sem envio
        // pendente, com registro em `activity_log`. A rodada segue.
        const removed = retireSeries(ctx, series, 'Série do Google apagada no Google');
        return {
          seriesId: series.id,
          occurrences: 0,
          removed,
          skipped: 0,
          error: null,
          window,
        };
      }
      // Por série em `last_error_code`; as outras continuam (4.5). Nada de texto do Google.
      recordSeriesError(ctx, series, error.code);
      logger?.warn('Não foi possível atualizar a série espelho.', {
        event: series.googleEventId,
        code: error.code,
      });
      return {
        seriesId: series.id,
        occurrences: 0,
        removed: 0,
        skipped: 0,
        error: error.code,
        window,
      };
    }

    const now = ctx.now();
    const context: MapContext = {
      now,
      fallbackTimeZone: userTimeZone(db, ctx.userId),
    };
    const seen = new Set<string>();
    let occurrences = 0;
    let skipped = 0;

    for (const remote of remoteEvents.slice(0, maxOccurrences)) {
      const mapped = mapRemoteOccurrence(remote, context);
      if (!mapped.ok) {
        // Item inválido não apaga cópia boa: marca como visto e conta (6.3).
        if (mapped.reason !== 'invalid_id') {
          seen.add(remote.id);
        }
        skipped += 1;
        continue;
      }
      const occurrence: MappedRemote = mapped.mapped;
      if (
        occurrence.type !== 'event' ||
        occurrence.googleRecurringEventId !== series.googleEventId
      ) {
        if (occurrence.type !== 'deleted') {
          seen.add(remote.id);
        }
        skipped += 1;
        continue;
      }
      if (!insideWindow(occurrence.fields, window)) {
        // Fora da janela renovada: não entra em `seen`, então a cópia local sai abaixo.
        skipped += 1;
        continue;
      }
      seen.add(occurrence.googleEventId);

      const existing = findEventByGoogleId(ctx.userId, series.calendarId, occurrence.googleEventId);
      if (existing !== undefined && hasPendingOutbox(ctx.userId, series.accountId, existing.id)) {
        // Alteração local ainda não enviada manda; o espelho não sobrescreve nem apaga (S23).
        skipped += 1;
        continue;
      }

      const values = occurrenceValues(occurrence.fields);
      const hash = occurrenceHash(values);
      if (existing === undefined) {
        createOccurrence(ctx, series, occurrence, values, hash, now);
        occurrences += 1;
        continue;
      }
      if (sameOccurrence(existing, values, hash)) {
        occurrences += 1;
        continue;
      }
      updateOccurrence(ctx, series, existing, occurrence, values, hash, now);
      occurrences += 1;
    }

    const removed = removeMissingOccurrences(ctx, series, seen, now);
    writeSeriesState(ctx, series, window, now);
    return { seriesId: series.id, occurrences, removed, skipped, error: null, window };
  }

  async function fetchInstances(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    googleCalendarId: string,
    window: MirrorWindow,
    maxOccurrences: number,
  ): Promise<readonly RemoteEvent[]> {
    const request = (accessToken: string): Promise<RemoteEvent[]> =>
      client.listInstances({
        calendarId: googleCalendarId,
        eventId: series.googleEventId,
        accessToken,
        timeMin: window.from,
        timeMax: window.to,
        maxResults: maxOccurrences,
        signal: AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs),
      });
    const token = await options.tokens.accessToken(ctx, series.accountId, false);
    try {
      return await request(token);
    } catch (error) {
      if (!(error instanceof GoogleApiError) || error.code !== 'unauthorized') {
        throw error;
      }
      // Token em cache recusado: descarta e tenta uma vez, como a puxada (4.3).
      const refreshed = await options.tokens.accessToken(ctx, series.accountId, true);
      return await request(refreshed);
    }
  }

  // -------------------------------------------------------------------------------------
  // Escrita das ocorrências (mutate, ator sync, sem desfazer — 2.10)
  // -------------------------------------------------------------------------------------

  function createOccurrence(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    occurrence: MappedOccurrence,
    values: OccurrenceValues,
    hash: string | null,
    now: number,
  ): void {
    const id = newId();
    core.mutate(
      syncContext(ctx),
      {
        action: 'create',
        entityType: 'event',
        entityId: id,
        summary: 'Ocorrência de série do Google materializada',
        undoable: false,
      },
      () => {
        db.insert(events)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            calendarId: series.calendarId,
            ...values,
            pageId: null,
            travelMinutes: null,
            revision: 1,
            origin: 'google',
            googleEventId: occurrence.googleEventId,
            googleEtag: occurrence.etag,
            googleRecurringEventId: series.googleEventId,
            externalUpdatedAt: occurrence.updatedAt,
            googleSyncHash: hash,
          })
          .run();
      },
    );
  }

  function updateOccurrence(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    row: EventRow,
    occurrence: MappedOccurrence,
    values: OccurrenceValues,
    hash: string | null,
    now: number,
  ): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: 'Ocorrência de série do Google atualizada',
        undoable: false,
      },
      () => {
        db.update(events)
          .set({
            ...values,
            googleEventId: occurrence.googleEventId,
            googleEtag: occurrence.etag,
            googleRecurringEventId: series.googleEventId,
            externalUpdatedAt: occurrence.updatedAt,
            googleSyncHash: hash,
            revision: row.revision + 1,
            // O remoto voltou a existir: cópia apagada sem envio pendente pode voltar.
            deletedAt: null,
            ...touch(now),
          })
          .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
          .run();
      },
    );
  }

  /** Cópias locais que saíram da janela/do Google, sem envio pendente (2.5 e S23). */
  function removeMissingOccurrences(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    seen: ReadonlySet<string>,
    now: number,
  ): number {
    let removed = 0;
    for (const row of liveOccurrences(ctx.userId, series)) {
      const googleEventId = row.googleEventId;
      if (googleEventId !== null && seen.has(googleEventId)) {
        continue;
      }
      if (hasPendingOutbox(ctx.userId, series.accountId, row.id)) {
        continue;
      }
      removeOccurrence(ctx, row, now);
      removed += 1;
    }
    return removed;
  }

  /**
   * Sai do modo espelho (REV-3-07): apaga logicamente a linha e as cópias materializadas sem
   * envio pendente. Dois gatilhos: a regra voltou a caber na gramática (o dono consertou no
   * Google) ou a série sumiu do Google (`404`/`410` de `instances`). Sem isso a tabela só
   * cresce: regra consertada duplica a grade e série apagada deixa fantasmas.
   */
  function retireSeries(ctx: Ctx, series: CalendarMirrorSeries, summary: string): number {
    const now = ctx.now();
    const removed = removeMissingOccurrences(ctx, series, new Set<string>(), now);
    core.mutate(
      syncContext(ctx),
      {
        action: 'delete',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary,
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set(softDelete(now))
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
    logger?.info('Série do Google saiu do modo espelho.', { reason: summary });
    return removed;
  }

  function removeOccurrence(ctx: Ctx, row: EventRow, now: number): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'delete',
        entityType: 'event',
        entityId: row.id,
        summary: 'Ocorrência de série do Google removida',
        undoable: false,
      },
      () => {
        db.update(events)
          .set(softDelete(now))
          .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
          .run();
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(and(eq(eventExceptions.userId, ctx.userId), eq(eventExceptions.eventId, row.id)))
          .run();
      },
    );
  }

  // -------------------------------------------------------------------------------------
  // Estado da linha de espelho (registro 3.4, retrato nulo)
  // -------------------------------------------------------------------------------------

  function writeSeriesState(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    window: MirrorWindow,
    now: number,
  ): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary: 'Janela da série espelho atualizada',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({
            expandedFrom: window.from,
            expandedTo: window.to,
            lastExpandedAt: now,
            lastErrorCode: null,
            ...touch(now),
          })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
  }

  function recordSeriesError(ctx: Ctx, series: CalendarMirrorSeries, code: GoogleErrorCode): void {
    const now = ctx.now();
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary: 'Falha ao atualizar série espelho',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({ lastErrorCode: code, ...touch(now) })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
  }

  // -------------------------------------------------------------------------------------
  // Escopo e fila de saída (2.8, I16 e B4)
  // -------------------------------------------------------------------------------------

  function seriesOfEvent(ctx: Ctx, eventId: string): CalendarMirrorSeries | null {
    const row = findEventAnyState(ctx.userId, eventId);
    if (
      row === undefined ||
      row.deletedAt !== null ||
      row.origin !== 'google' ||
      row.googleRecurringEventId === null
    ) {
      return null;
    }
    return findSeriesForEvent(ctx.userId, row.calendarId, row.googleRecurringEventId) ?? null;
  }

  function assertScopeEditable(ctx: Ctx, eventId: string, scope: EventScope): void {
    const series = seriesOfEvent(ctx, eventId);
    if (series === null || scope === 'this') {
      return;
    }
    // 2.8: não existe "este e os próximos" nem edição de regra numa série espelho.
    throw new ConflictError(
      'Série do Google com regra fora do formato da Cúpula — edite a série no Google.',
    );
  }
}
