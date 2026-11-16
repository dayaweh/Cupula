import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type { EventStatus, GoogleErrorCode } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarOutbox,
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
  EventException as EventExceptionRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent, RemoteEventPage } from '../google/client.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError } from '../google/errors.ts';
import { fromRemoteEvent } from '../google/map.ts';
import type {
  LocalEventFields,
  MappedException,
  MapContext,
  MapNotes,
  MappedRemote,
} from '../google/map.ts';
import type { MirrorReason } from '../google/recurrence-map.ts';
import { userTimeZone } from './settings.ts';
import { seriesSyncHash } from './google-sync-push.ts';

/**
 * Puxada do Google (contrato da fase 3, seções 2.5–2.10, 4.3, 6.3 e tarefa B3).
 *
 * Este é o lado Google → Cúpula do motor: sincronização completa retomável por página,
 * incremental por `syncToken` com os parâmetros congelados, `410` que vira completa na mesma
 * rodada e reconciliação de ausentes. O que **não** mora aqui, de propósito:
 *
 * - o **envio** e o **conflito** (pistas B4 em `google-sync-push.ts`/`google-conflicts.ts`):
 *   o conflito entra por injeção, pelo formato do contrato (`resolveConflict` devolve quem
 *   vence);
 * - o **espelho de série fora da gramática** (B5 em `google-mirror.ts`): a série é apenas
 *   encaminhada pela interface `UnsupportedSeriesSink`, que registra e materializa a janela;
 * - a **orquestração da rodada** (B6): token de acesso, prazos e registro de status entram
 *   por parâmetro/injeção, para o serviço não depender de outro serviço em construção.
 *
 * Invariantes que os testes cobram:
 *
 * - **Parâmetros congelados** (2.5): toda chamada a `events.list` leva `showDeleted=true`,
 *   `singleEvents=false`, `eventTypes=default` e `maxResults=2500`, com `syncToken` só no
 *   modo incremental e sem `timeMin`/`timeMax`/`orderBy`.
 * - **Token só no fim**: o `nextSyncToken` é gravado depois da última página aplicada; a
 *   página seguinte da completa é persistida em `full_sync_page_token`, então uma rodada
 *   interrompida retoma de onde parou em vez de recomeçar.
 * - **`410` não apaga fila** (R5 e S23): o token é descartado, a completa roda na mesma
 *   rodada e as linhas pendentes de `calendar_outbox` ficam intactas.
 * - **Reconciliação só sem fila** (S23): evento `origin='google'` ausente da varredura e sem
 *   linha pendente é excluído logicamente; com fila pendente, sobrevive.
 * - **Escritas de evento por `mutate`** com ator `sync` e `undoable: false` (2.10), enquanto
 *   o estado interno do motor (`sync_token`, página e `done_at`) usa `Core.transaction`,
 *   como `calendar_outbox`/`calendar_oauth_states` (3.4 e ADR 0008) — liberado ao B3 pelo
 *   coordenador, com a entrada em `ALLOWED` do `transaction-guard` feita pelo B4.
 * - **Sem laço**: o `google_sync_hash` do evento é recalculado a cada escrita pela **mesma**
 *   função do envio (`seriesSyncHash`, B4), então importar não faz a fila de saída enxergar
 *   mudança.
 */

// ---------------------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------------------

/** Por que uma série do Google entrou em modo espelho (2.8); espelha `calendar_mirror_series`. */
export interface UnsupportedSeriesInput {
  readonly accountId: string;
  /** Calendário-espelho local que receberia as ocorrências. */
  readonly localCalendarId: string;
  readonly googleCalendarId: string;
  /** Id da série-mãe no Google. */
  readonly googleEventId: string;
  /** Nome da série em texto puro (≤ 200), para a tela de status. */
  readonly summary: string;
  readonly reason: MirrorReason;
  /** Texto cru da regra (≤ 2 000), só para diagnóstico; nunca vai para log. */
  readonly ruleText: string;
}

/**
 * Ponto de chamada do espelho (B5). A puxada não grava `calendar_mirror_series` nem
 * materializa ocorrência: quem faz isso é `google-mirror.ts`, que o B6 injeta aqui.
 */
export interface UnsupportedSeriesSink {
  onUnsupportedSeries(ctx: Ctx, input: UnsupportedSeriesInput): void;
  /**
   * Série que voltou a caber na gramática da Cúpula (REV-3-07): o espelho sai de cena e as
   * ocorrências materializadas sem envio pendente são removidas. Opcional para não quebrar
   * quem só consome o aviso de série não suportada.
   */
  onSupportedSeries?(ctx: Ctx, input: SupportedSeriesInput): void;
}

/** Série que deixou o modo espelho porque a regra agora é suportada (REV-3-07). */
export interface SupportedSeriesInput {
  readonly accountId: string;
  readonly localCalendarId: string;
  readonly googleEventId: string;
}

/** Motivo do conflito registrado (2.6): mudaram os dois lados, ou empataram na margem. */
export type PullConflictReason = 'both_changed' | 'tie';

/**
 * Entrada do resolvedor de conflito (2.6). É o subconjunto mínimo que a puxada conhece;
 * `google-conflicts.ts` (B4) recebe o mesmo formato e devolve quem vence. Os nomes de campo
 * divergentes vão na lista `fields`, nunca os valores (a tabela de conflitos só guarda nomes).
 */
export interface PullConflictInput {
  readonly accountId: string;
  readonly localCalendarId: string;
  readonly eventId: string;
  readonly googleEventId: string | null;
  readonly localUpdatedAt: number;
  readonly remoteUpdatedAt: number;
  readonly localPending: boolean;
  readonly reason: PullConflictReason;
  readonly fields: readonly string[];
  readonly remote: RemoteEvent;
}

/** Interface de conflito do contrato 4.3 (`resolveConflict`), recebida por injeção. */
export interface PullConflictResolver {
  resolveConflict(ctx: Ctx, input: PullConflictInput): 'local' | 'remote';
}

/**
 * Fonte do access token da conta. O cache e a renovação vivem no motor (4.3); a puxada só
 * pede o token e, num `401`, pede de novo descartando o cache (`forceRefresh`).
 */
export interface GooglePullTokenSource {
  accessToken(ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string>;
}

export interface GoogleSyncPullOptions {
  /** Cliente do Google; produção usa a fábrica e os endpoints reais (2.4). */
  readonly client?: GoogleCalendarClient | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  /** Log do app; recebe só id/reason, nunca regra, texto do evento ou token (6.4). */
  readonly logger?: Logger | undefined;
  readonly tokens: GooglePullTokenSource;
  /** Espelho de série fora da gramática (B5). Sem ele, a série é só contada. */
  readonly mirror?: UnsupportedSeriesSink | undefined;
  /** Resolvedor de conflito (B4). Sem ele, um conflito fica pendente e o local sobrevive. */
  readonly conflicts?: PullConflictResolver | undefined;
}

export interface PullCalendarOptions {
  /** Prazo absoluto compartilhado pela rodada; o teto por calendário (20 s) continua valendo. */
  readonly deadline?: number | undefined;
}

/** Por que a rodada parou antes de concluir a sincronização deste calendário. */
export const PULL_STOP_REASONS = ['budget', 'pages', 'items', 'error'] as const;
export type PullStopReason = (typeof PULL_STOP_REASONS)[number];

/** Contadores de uma puxada (4.2 e 4.3). Nada aqui carrega texto do Google. */
export interface CalendarSyncOutcome {
  readonly localCalendarId: string | null;
  /** Eventos e exceções aplicados; a exclusão lógica conta aqui também. */
  readonly pulled: number;
  /** Itens recusados pelo adaptador mais as notas (texto cortado, lembrete descartado). */
  readonly skipped: number;
  readonly errors: number;
  readonly conflicts: number;
  readonly deleted: number;
  /** Séries encaminhadas ao espelho (2.8). */
  readonly mirrors: number;
  readonly pages: number;
  /** Eventos com texto cortado (2.7), sem dizer qual. */
  readonly truncated: number;
  /** Lembretes descartados no teto da fase 2 (2.7). */
  readonly remindersDropped: number;
  /** `true` só quando a sincronização completa terminou nesta rodada. */
  readonly fullSyncCompleted: boolean;
  /** `true` quando ainda há trabalho para a próxima rodada (orçamento, páginas, teto, erro). */
  readonly resumable: boolean;
  readonly stopped: PullStopReason | null;
}

export type ApplyType =
  'created' | 'updated' | 'deleted' | 'unchanged' | 'mirror' | 'skipped' | 'conflict';

/** Resultado de aplicar um item remoto isolado (`applyRemoteEvent`, 4.3). */
export interface ApplyOutcome {
  readonly type: ApplyType;
  /** Notas e recusas do item (texto cortado, lembrete descartado, id inválido). */
  readonly skipped: number;
  readonly conflict: boolean;
}

export interface GoogleSyncPullService {
  /**
   * Uma rodada de puxada de **um** calendário escolhido. Completa quando não há `syncToken`
   * (retomando `full_sync_page_token`, se houver); incremental depois disso (2.5).
   */
  pullCalendar(
    ctx: Ctx,
    accountId: string,
    calendar: CalendarAccountCalendar,
    options?: PullCalendarOptions,
  ): Promise<CalendarSyncOutcome>;
  /** Aplica um evento remoto isolado nos campos locais (4.3), sem orquestrar rodada. */
  applyRemoteEvent(
    ctx: Ctx,
    accountId: string,
    calendar: CalendarAccountCalendar,
    remote: RemoteEvent,
  ): ApplyOutcome;
}

// ---------------------------------------------------------------------------------------
// Constantes locais
// ---------------------------------------------------------------------------------------

/** Margem do "mais recente" entre o relógio do Google e o local (2.6). */
const TIE_MARGIN_MS = 2_000;
/** Busca de mestre ausente por rodada: cada uma é uma requisição a mais (2.5, orçamento). */
const MAX_MASTER_LOOKUPS = 25;
/** Teto da lista de nomes de campo divergentes (mesmo da tabela de conflitos, 3.1). */
const MAX_CONFLICT_FIELDS = 24;
/** Ator das escritas vindas do Google (2.10): aparece em Atividades como `sync`. */
const SYNC_ACTOR_ID = 'google';

/** Contadores mutáveis da rodada. */
interface PullStats {
  pulled: number;
  skipped: number;
  errors: number;
  conflicts: number;
  deleted: number;
  mirrors: number;
  pages: number;
  items: number;
  truncated: number;
  remindersDropped: number;
  masterLookups: number;
}

/** Estado da rodada que as funções internas compartilham. */
interface PullRun {
  readonly ctx: Ctx;
  /** Contexto com ator `sync` para `mutate`/`transaction` (2.10). */
  readonly syncCtx: Ctx;
  readonly accountId: string;
  readonly calendar: CalendarAccountCalendar;
  readonly localCalendarId: string;
  /** Nulo no caminho de `applyRemoteEvent` isolado, onde não há busca de mestre. */
  accessToken: string | null;
  readonly fallbackTimeZone: string;
  readonly stats: PullStats;
  /** `googleEventId` do mestre → id local; nulo = mestre inexistente no Google. */
  readonly masterCache: Map<string, string | null>;
  /** Ids remotos vistos na varredura, base da reconciliação (2.5). */
  readonly seen: Set<string>;
}

/** Campos de estado de sincronização de `calendar_account_calendars` (3.1). */
interface SyncStatePatch {
  readonly syncToken?: string | null;
  readonly syncTokenAt?: number | null;
  readonly fullSyncPageToken?: string | null;
  readonly fullSyncStartedAt?: number | null;
  readonly lastFullSyncAt?: number | null;
  readonly lastIncrementalSyncAt?: number | null;
  readonly lastErrorCode?: GoogleErrorCode | null;
  readonly lastErrorAt?: number | null;
}

type MappedEvent = Extract<MappedRemote, { type: 'event' }>;
type MappedInstance = Extract<MappedRemote, { type: 'instance' }>;
type MappedMirror = Extract<MappedRemote, { type: 'mirror' }>;

/** Valores de `events` que vêm dos campos mapeados (2.7). */
interface EventValues {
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
  rrule: string | null;
  reminderMinutes: number[] | null;
  status: EventStatus;
}

/** Valores de `event_exceptions` que vêm do remoto (3.2). */
interface ExceptionValues {
  kind: 'cancelled' | 'override';
  startAt: number | null;
  endAt: number | null;
  allDay: boolean | null;
  startDate: string | null;
  endDate: string | null;
  title: string | null;
  description: string | null;
  location: string | null;
  linkUrl: string | null;
  timeZone: string | null;
  status: EventStatus | null;
  googleEventId: string | null;
  googleEtag: string | null;
  origin: 'google';
}

function emptyStats(): PullStats {
  return {
    pulled: 0,
    skipped: 0,
    errors: 0,
    conflicts: 0,
    deleted: 0,
    mirrors: 0,
    pages: 0,
    items: 0,
    truncated: 0,
    remindersDropped: 0,
    masterLookups: 0,
  };
}

function syncContext(ctx: Ctx): Ctx {
  return {
    userId: ctx.userId,
    actor: { type: 'sync', id: SYNC_ACTOR_ID },
    requestId: ctx.requestId,
    now: () => ctx.now(),
  };
}

/** O remoto manda lembretes próprios? `useDefault` herda o padrão do calendário (2.7). */
function remoteHasReminders(remote: RemoteEvent): boolean {
  return remote.reminders !== null && !remote.reminders.useDefault;
}

function mapContextOf(run: PullRun): MapContext {
  return { now: run.ctx.now(), fallbackTimeZone: run.fallbackTimeZone };
}

function eventValues(fields: LocalEventFields): EventValues {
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
    rrule: fields.rrule,
    reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
    status: fields.status,
  };
}

function exceptionValues(exception: MappedException): ExceptionValues {
  return {
    kind: exception.kind,
    startAt: exception.startAt,
    endAt: exception.endAt,
    allDay: exception.allDay,
    startDate: exception.startDate,
    endDate: exception.endDate,
    title: exception.title,
    description: exception.description,
    location: exception.location,
    linkUrl: exception.linkUrl,
    timeZone: exception.timeZone,
    status: exception.status,
    googleEventId: exception.googleEventId,
    googleEtag: exception.etag,
    origin: 'google',
  };
}

/**
 * Assinatura do conteúdo que o Google manda, para reconhecer o eco do nosso próprio envio
 * (processo caiu entre o `POST` e o `COMMIT`): se o conteúdo é igual, não há conflito.
 */
function localSignature(row: EventRow): string {
  return JSON.stringify([
    row.title,
    row.description,
    row.location,
    // `link_url` é do Google (2.7 e REV-3-15): o dono não consegue enviá-lo e o `hangoutLink`
    // manda na importação. Fora da assinatura, editar o link local não cria conflito nem
    // provoca escrita — a próxima leitura repõe o valor remoto, como documentado no contrato.
    row.allDay,
    row.startAt,
    row.endAt,
    row.startDate,
    row.endDate,
    row.timeZone,
    row.rrule,
    row.status,
    row.reminderMinutes,
  ]);
}

function remoteSignature(mapped: MappedEvent, remote: RemoteEvent): string {
  const fields = mapped.fields;
  return JSON.stringify([
    fields.title,
    fields.description,
    fields.location,
    fields.allDay,
    fields.startAt,
    fields.endAt,
    fields.startDate,
    fields.endDate,
    fields.timeZone,
    fields.rrule,
    fields.status,
    remoteHasReminders(remote) ? fields.reminderMinutes : null,
  ]);
}

function divergentFields(row: EventRow, mapped: MappedEvent): string[] {
  const fields: string[] = [];
  if (row.title !== mapped.fields.title) {
    fields.push('title');
  }
  if (row.description !== mapped.fields.description) {
    fields.push('description');
  }
  if (row.location !== mapped.fields.location) {
    fields.push('location');
  }
  if (row.allDay !== mapped.fields.allDay) {
    fields.push('allDay');
  }
  if (row.startAt !== mapped.fields.startAt) {
    fields.push('startAt');
  }
  if (row.endAt !== mapped.fields.endAt) {
    fields.push('endAt');
  }
  if (row.timeZone !== mapped.fields.timeZone) {
    fields.push('timeZone');
  }
  if (row.rrule !== mapped.fields.rrule) {
    fields.push('rrule');
  }
  if (row.status !== mapped.fields.status) {
    fields.push('status');
  }
  return fields.slice(0, MAX_CONFLICT_FIELDS);
}

// ---------------------------------------------------------------------------------------
// Fábrica
// ---------------------------------------------------------------------------------------

export function createGoogleSyncPullService(
  core: Core,
  options: GoogleSyncPullOptions,
): GoogleSyncPullService {
  const { db } = core;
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
  // Leituras escopadas
  // -------------------------------------------------------------------------------------

  /** Conta do usuário; conta de outro usuário não existe para esta sessão (6.6 e S22). */
  function requireAccount(userId: string, accountId: string): CalendarAccount {
    const row = db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, accountId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    return row;
  }

  /** Linha de `calendar_account_calendars` da conta e do usuário (6.6). */
  function requireAccountCalendar(
    userId: string,
    accountId: string,
    calendarId: string,
  ): CalendarAccountCalendar {
    const row = db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.id, calendarId),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError('Calendário do Google não encontrado.');
    }
    return row;
  }

  /**
   * Evento pelo id remoto, inclusive excluído logicamente (tombstone): o Google ainda pode
   * devolver o evento e a regra do mais recente precisa enxergar a lápide. Prefere a linha
   * viva quando existem as duas.
   */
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

  function findEventById(userId: string, id: string): EventRow | undefined {
    return db
      .select()
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.id, id)))
      .get();
  }

  function liveExceptions(userId: string, eventId: string): EventExceptionRow[] {
    return db
      .select()
      .from(eventExceptions)
      .where(
        and(
          scoped(eventExceptions, userId),
          eq(eventExceptions.eventId, eventId),
          isNull(eventExceptions.deletedAt),
        ),
      )
      .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
      .all();
  }

  function findExceptionAt(
    userId: string,
    eventId: string,
    recurrenceAt: number,
  ): EventExceptionRow | undefined {
    return db
      .select()
      .from(eventExceptions)
      .where(
        and(
          scoped(eventExceptions, userId),
          eq(eventExceptions.eventId, eventId),
          eq(eventExceptions.recurrenceAt, recurrenceAt),
        ),
      )
      .get();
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

  // -------------------------------------------------------------------------------------
  // Estado interno do motor (3.4): escritas por `Core.transaction`, sem activity_log
  // -------------------------------------------------------------------------------------

  function writeCalendarState(run: PullRun, patch: SyncStatePatch): void {
    const now = run.ctx.now();
    core.transaction(() => {
      db.update(calendarAccountCalendars)
        .set({ ...patch, ...touch(now) })
        .where(
          and(
            scoped(calendarAccountCalendars, run.ctx.userId),
            eq(calendarAccountCalendars.id, run.calendar.id),
          ),
        )
        .run();
    });
  }

  /**
   * Fecha a linha pendente do evento na fila (coalescência: uma por evento com `done_at`
   * nulo). Chamar **dentro** da transação da escrita que a resolveu.
   */
  function markOutboxDone(run: PullRun, eventId: string, now: number): void {
    db.update(calendarOutbox)
      .set({ doneAt: now, ...softDelete(now) })
      .where(
        and(
          scoped(calendarOutbox, run.ctx.userId),
          eq(calendarOutbox.accountId, run.accountId),
          eq(calendarOutbox.eventId, eventId),
          isNull(calendarOutbox.doneAt),
        ),
      )
      .run();
  }

  /** Recalcula o `google_sync_hash` da linha com a **mesma** convenção do envio (B4). */
  function refreshEventHash(run: PullRun, eventId: string): void {
    const row = findEventById(run.ctx.userId, eventId);
    if (row === undefined) {
      return;
    }
    const hash = seriesSyncHash(row, liveExceptions(run.ctx.userId, eventId));
    db.update(events)
      .set({ googleSyncHash: hash })
      .where(and(eq(events.userId, run.ctx.userId), eq(events.id, eventId)))
      .run();
  }

  // -------------------------------------------------------------------------------------
  // Escrita de eventos e exceções (sempre por `mutate`, ator `sync`, sem desfazer)
  // -------------------------------------------------------------------------------------

  /**
   * Atualiza só a identidade remota (`etag` e `updated`), sem tocar no conteúdo. Usado no
   * eco do nosso envio (fila resolvida), no `local` vencedor do conflito (2.6) e quando o
   * remoto não mudou de conteúdo.
   */
  function writeRemoteMeta(
    run: PullRun,
    row: EventRow,
    mapped: MappedEvent,
    resolveQueue: boolean,
    revive = false,
  ): void {
    const now = run.ctx.now();
    core.transaction(() => {
      db.update(events)
        .set({
          googleEtag: mapped.etag,
          externalUpdatedAt: mapped.updatedAt,
          ...(row.googleEventId === null ? { googleEventId: mapped.googleEventId } : {}),
          // QA-3-06: o evento voltou vivo do Google e não há exclusão local pendente — a
          // lápide da desconexão (ou de uma exclusão antiga) deixa de valer. Sem isso, quem
          // "desconectou apagando" nunca mais via os eventos daquele calendário.
          ...(revive && row.deletedAt !== null ? { deletedAt: null } : {}),
        })
        .where(and(eq(events.userId, run.ctx.userId), eq(events.id, row.id)))
        .run();
      if (resolveQueue) {
        markOutboxDone(run, row.id, now);
      }
    });
  }

  function insertDerivedException(
    run: PullRun,
    eventId: string,
    exception: MappedException,
    now: number,
  ): void {
    db.insert(eventExceptions)
      .values({
        id: newId(),
        userId: run.ctx.userId,
        createdAt: now,
        updatedAt: now,
        eventId,
        recurrenceAt: exception.recurrenceAt,
        ...exceptionValues(exception),
      })
      .run();
  }

  /**
   * Grava as exceções que vêm dentro da `recurrence[]` do mestre (`EXDATE`/`RDATE`, 2.7).
   * Exceção com identidade remota própria (instância) é autoritativa e não é sobrescrita;
   * exceção local sem identidade remota também não é apagada — o envio a leva como `EXDATE`.
   */
  function syncDerivedExceptions(
    run: PullRun,
    eventId: string,
    exceptions: readonly MappedException[],
    now: number,
  ): void {
    const existing = liveExceptions(run.ctx.userId, eventId);
    const byRecurrence = new Map(existing.map((row) => [row.recurrenceAt, row]));
    const kept = new Set<number>();
    for (const exception of exceptions) {
      kept.add(exception.recurrenceAt);
      const row = byRecurrence.get(exception.recurrenceAt);
      if (row === undefined) {
        insertDerivedException(run, eventId, exception, now);
        continue;
      }
      if (row.googleEventId !== null) {
        continue;
      }
      db.update(eventExceptions)
        .set({ ...exceptionValues(exception), ...touch(now) })
        .where(and(eq(eventExceptions.userId, run.ctx.userId), eq(eventExceptions.id, row.id)))
        .run();
    }
    for (const row of existing) {
      if (row.googleEventId !== null || row.origin !== 'google') {
        continue;
      }
      if (kept.has(row.recurrenceAt)) {
        continue;
      }
      db.update(eventExceptions)
        .set(softDelete(now))
        .where(and(eq(eventExceptions.userId, run.ctx.userId), eq(eventExceptions.id, row.id)))
        .run();
    }
  }

  function createEvent(run: PullRun, mapped: MappedEvent, remote: RemoteEvent): void {
    const now = run.ctx.now();
    const id = newId();
    core.mutate(
      run.syncCtx,
      {
        action: 'create',
        entityType: 'event',
        entityId: id,
        summary: 'Evento do Google importado',
        undoable: false,
      },
      () => {
        db.insert(events)
          .values({
            id,
            userId: run.ctx.userId,
            createdAt: now,
            updatedAt: now,
            calendarId: run.localCalendarId,
            ...eventValues(mapped.fields),
            reminderMinutes: remoteHasReminders(remote)
              ? mapped.fields.reminderMinutes === null
                ? null
                : [...mapped.fields.reminderMinutes]
              : null,
            pageId: null,
            travelMinutes: null,
            revision: 1,
            origin: 'google',
            googleEventId: mapped.googleEventId,
            googleEtag: mapped.etag,
            googleRecurringEventId: mapped.googleRecurringEventId,
            externalUpdatedAt: mapped.updatedAt,
            googleSyncHash: null,
          })
          .run();
        syncDerivedExceptions(run, id, mapped.exceptions, now);
        refreshEventHash(run, id);
      },
    );
    run.stats.pulled += 1;
  }

  function updateEvent(
    run: PullRun,
    row: EventRow,
    mapped: MappedEvent,
    remote: RemoteEvent,
    resolveQueue: boolean,
  ): void {
    const now = run.ctx.now();
    const values = eventValues(mapped.fields);
    const reminderMinutes = remoteHasReminders(remote)
      ? mapped.fields.reminderMinutes === null
        ? null
        : [...mapped.fields.reminderMinutes]
      : row.reminderMinutes === null
        ? null
        : [...row.reminderMinutes];
    core.mutate(
      run.syncCtx,
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: 'Evento atualizado pelo Google',
        undoable: false,
      },
      () => {
        db.update(events)
          .set({
            ...values,
            reminderMinutes,
            googleEventId: mapped.googleEventId,
            googleEtag: mapped.etag,
            googleRecurringEventId: mapped.googleRecurringEventId,
            externalUpdatedAt: mapped.updatedAt,
            revision: row.revision + 1,
            ...(row.deletedAt === null ? {} : { deletedAt: null }),
            ...touch(now),
          })
          .where(and(eq(events.userId, run.ctx.userId), eq(events.id, row.id)))
          .run();
        syncDerivedExceptions(run, row.id, mapped.exceptions, now);
        if (resolveQueue) {
          markOutboxDone(run, row.id, now);
        }
        refreshEventHash(run, row.id);
      },
    );
    run.stats.pulled += 1;
  }

  /** Exclusão lógica de um evento e das suas exceções, fechando a fila pendente (2.7). */
  function removeEvent(run: PullRun, row: EventRow, summary: string): void {
    const now = run.ctx.now();
    core.mutate(
      run.syncCtx,
      {
        action: 'delete',
        entityType: 'event',
        entityId: row.id,
        summary,
        undoable: false,
      },
      () => {
        db.update(events)
          .set(softDelete(now))
          .where(and(eq(events.userId, run.ctx.userId), eq(events.id, row.id)))
          .run();
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(
            and(eq(eventExceptions.userId, run.ctx.userId), eq(eventExceptions.eventId, row.id)),
          )
          .run();
        markOutboxDone(run, row.id, now);
      },
    );
  }

  function applyDeleted(run: PullRun, googleEventId: string): void {
    const row = findEventByGoogleId(run.ctx.userId, run.localCalendarId, googleEventId);
    if (row === undefined || row.deletedAt !== null) {
      return;
    }
    // Cancelado sem `recurringEventId` é evento apagado no Google (2.7 e I17).
    removeEvent(run, row, 'Evento apagado no Google');
    run.stats.pulled += 1;
    run.stats.deleted += 1;
  }

  /**
   * Conflito (2.6): só quando os dois lados mudaram desde a última sincronização. Devolve
   * `null` quando não houve conflito (segue o caminho normal), ou o vencedor. Sem resolvedor
   * injetado, o local sobrevive e a linha da fila fica intacta — nada se perde.
   */
  function resolveConflict(
    run: PullRun,
    row: EventRow,
    mapped: MappedEvent,
    remote: RemoteEvent,
    remoteUpdatedAt: number,
  ): 'local' | 'remote' | null {
    const resolver = options.conflicts;
    if (resolver === undefined) {
      return null;
    }
    const reason: PullConflictReason =
      Math.abs(remoteUpdatedAt - row.updatedAt) <= TIE_MARGIN_MS ? 'tie' : 'both_changed';
    return resolver.resolveConflict(run.syncCtx, {
      accountId: run.accountId,
      localCalendarId: run.localCalendarId,
      eventId: row.id,
      googleEventId: row.googleEventId,
      localUpdatedAt: row.updatedAt,
      remoteUpdatedAt,
      localPending: true,
      reason,
      fields: divergentFields(row, mapped),
      remote,
    });
  }

  /**
   * Aplica um evento remoto sobre a linha local existente, respeitando o mais recente.
   * O conflito nunca apaga conteúdo sozinho: sem resolvedor, a rodada conta o conflito e
   * mantém o local e a fila.
   */
  function applyToExisting(
    run: PullRun,
    row: EventRow,
    mapped: MappedEvent,
    remote: RemoteEvent,
  ): void {
    const sameContent = localSignature(row) === remoteSignature(mapped, remote);
    const sameMeta = row.googleEtag === mapped.etag && row.externalUpdatedAt === mapped.updatedAt;
    const pending = hasPendingOutbox(run.ctx.userId, run.accountId, row.id);

    if (!pending) {
      if (sameContent) {
        if (!sameMeta || row.deletedAt !== null) {
          // `revive`: a linha é lápide e o Google ainda tem o evento (QA-3-06).
          writeRemoteMeta(run, row, mapped, false, row.deletedAt !== null);
        }
        return;
      }
      updateEvent(run, row, mapped, remote, false);
      return;
    }

    const remoteUpdatedAt = mapped.updatedAt;
    if (remoteUpdatedAt === null || remoteUpdatedAt === row.externalUpdatedAt) {
      // O remoto não mudou (ou não tem data, 6.3): a alteração pendente é do dono e vence.
      if (sameContent) {
        // Eco do nosso envio: o conteúdo já é o remoto; só a fila precisa fechar.
        writeRemoteMeta(run, row, mapped, true);
      }
      return;
    }

    if (sameContent) {
      // Mesmo conteúdo e o remoto "mudou" por causa do nosso próprio `PATCH`: sem conflito.
      writeRemoteMeta(run, row, mapped, true);
      return;
    }

    const winner = resolveConflict(run, row, mapped, remote, remoteUpdatedAt);
    if (winner === null) {
      // Sem resolvedor: local vence por segurança e o conflito fica para a próxima rodada.
      run.stats.conflicts += 1;
      run.stats.skipped += 1;
      return;
    }
    run.stats.conflicts += 1;
    if (winner === 'local') {
      // 2.6: atualiza o `etag` para o envio seguinte não bater em `412` e mantém a fila.
      writeRemoteMeta(run, row, mapped, false);
      return;
    }
    updateEvent(run, row, mapped, remote, true);
  }

  function applyEvent(run: PullRun, mapped: MappedEvent, remote: RemoteEvent): void {
    // REV-3-07: a série voltou a caber na gramática (o dono consertou a regra no Google). Só
    // série interessa aqui — evento único nunca teve linha de espelho, e a consulta extra
    // ficaria no caminho de todo item importado.
    if (mapped.fields.rrule !== null) {
      options.mirror?.onSupportedSeries?.(run.syncCtx, {
        accountId: run.accountId,
        localCalendarId: run.localCalendarId,
        googleEventId: mapped.googleEventId,
      });
    }
    const row =
      findEventByGoogleId(run.ctx.userId, run.localCalendarId, mapped.googleEventId) ??
      findAdoptable(run, mapped);
    if (row === undefined) {
      createEvent(run, mapped, remote);
      return;
    }
    applyToExisting(run, row, mapped, remote);
  }

  /**
   * Adoção pelo `cupula_event_id` que nós mesmos escrevemos (2.5): se o processo caiu entre o
   * `POST` e o `COMMIT`, o evento remoto encontra a linha local em vez de duplicá-la.
   */
  function findAdoptable(run: PullRun, mapped: MappedEvent): EventRow | undefined {
    if (mapped.cupulaEventId === null) {
      return undefined;
    }
    const row = findEventById(run.ctx.userId, mapped.cupulaEventId);
    if (row === undefined || row.calendarId !== run.localCalendarId) {
      return undefined;
    }
    if (row.googleEventId !== null && row.googleEventId !== mapped.googleEventId) {
      return undefined;
    }
    return row;
  }

  /** Aplica uma exceção/instância já com o mestre local resolvido (3.2 e 2.7). */
  function applyInstanceToMaster(run: PullRun, eventId: string, mapped: MappedInstance): void {
    const master = findEventById(run.ctx.userId, eventId);
    if (master === undefined || master.deletedAt !== null) {
      run.stats.skipped += 1;
      return;
    }
    if (hasPendingOutbox(run.ctx.userId, run.accountId, eventId)) {
      // REV-3-06: o dono editou a ocorrência (ou a série) e a fila ainda não saiu. A instância
      // remota não pode passar por cima da edição local; a rodada conta o conflito e a fila
      // continua. O envio resolve pelo mais recente (2.6).
      run.stats.skipped += 1;
      run.stats.conflicts += 1;
      return;
    }
    const now = run.ctx.now();
    core.mutate(
      run.syncCtx,
      {
        action: 'update',
        entityType: 'event',
        entityId: eventId,
        summary: 'Ocorrência do Google atualizada',
        undoable: false,
      },
      () => {
        const existing = findExceptionAt(run.ctx.userId, eventId, mapped.exception.recurrenceAt);
        const values = exceptionValues(mapped.exception);
        if (existing === undefined) {
          db.insert(eventExceptions)
            .values({
              id: newId(),
              userId: run.ctx.userId,
              createdAt: now,
              updatedAt: now,
              eventId,
              recurrenceAt: mapped.exception.recurrenceAt,
              ...values,
            })
            .run();
        } else {
          db.update(eventExceptions)
            .set({ ...values, ...touch(now) })
            .where(
              and(eq(eventExceptions.userId, run.ctx.userId), eq(eventExceptions.id, existing.id)),
            )
            .run();
        }
        // A série mudou por dentro: a revisão sobe para a UI recarregar (4.3).
        db.update(events)
          .set({ revision: master.revision + 1, ...touch(now) })
          .where(and(eq(events.userId, run.ctx.userId), eq(events.id, eventId)))
          .run();
        refreshEventHash(run, eventId);
      },
    );
    run.stats.pulled += 1;
  }

  /**
   * Acha o mestre local de uma instância. O Google não garante ordem de paginação: se a
   * instância chegou antes do mestre, busca o mestre por id (uma requisição, com teto por
   * rodada). Sem token (chamada isolada), só o que já está no banco é considerado.
   */
  async function resolveMaster(run: PullRun, googleMasterId: string): Promise<string | null> {
    const cached = run.masterCache.get(googleMasterId);
    if (cached !== undefined) {
      return cached;
    }
    const local = findEventByGoogleId(run.ctx.userId, run.localCalendarId, googleMasterId);
    if (local !== undefined) {
      const id = local.deletedAt === null ? local.id : null;
      run.masterCache.set(googleMasterId, id);
      return id;
    }
    if (run.accessToken === null || run.stats.masterLookups >= MAX_MASTER_LOOKUPS) {
      return null;
    }
    run.stats.masterLookups += 1;
    const remote = await client.getEvent(
      run.calendar.googleCalendarId,
      googleMasterId,
      run.accessToken,
      { attempt: 1 },
    );
    if (remote === null) {
      run.masterCache.set(googleMasterId, null);
      return null;
    }
    run.seen.add(remote.id);
    const mapped = fromRemoteEvent(remote, mapContextOf(run));
    if (mapped.ok && mapped.mapped.type === 'event') {
      applyEvent(run, mapped.mapped, remote);
    } else if (mapped.ok && mapped.mapped.type === 'mirror') {
      registerMirror(run, mapped.mapped);
    }
    const after = findEventByGoogleId(run.ctx.userId, run.localCalendarId, googleMasterId);
    const resolved = after !== undefined && after.deletedAt === null ? after.id : null;
    run.masterCache.set(googleMasterId, resolved);
    return resolved;
  }

  /** Encaminha a série fora da gramática para o espelho (B5); aqui não se grava nada (2.8). */
  function registerMirror(run: PullRun, mapped: MappedMirror): void {
    run.stats.mirrors += 1;
    // SEG-3-04: nada de `googleCalendarId` aqui — no calendário `primary` ele é o e-mail da
    // conta, e o log vai para o stdout, fora do banco cifrado. O id local é opaco.
    options.logger?.warn('Série do Google fora da gramática encaminhada ao espelho.', {
      calendar: run.localCalendarId,
      event: mapped.googleEventId,
      reason: mapped.reason,
    });
    options.mirror?.onUnsupportedSeries(run.syncCtx, {
      accountId: run.accountId,
      localCalendarId: run.localCalendarId,
      googleCalendarId: run.calendar.googleCalendarId,
      googleEventId: mapped.googleEventId,
      summary: mapped.summary,
      reason: mapped.reason,
      ruleText: mapped.ruleText,
    });
  }

  /** Conta as notas do mapeamento no `skipped` e nos contadores de status (2.7). */
  function countNotes(run: PullRun, notes: MapNotes): void {
    if (notes.truncated) {
      run.stats.truncated += 1;
      run.stats.skipped += 1;
    }
    if (notes.remindersDropped > 0) {
      run.stats.remindersDropped += notes.remindersDropped;
      run.stats.skipped += notes.remindersDropped;
    }
    if (notes.zeroDayAllDay) {
      run.stats.skipped += 1;
    }
  }

  /**
   * Aplica uma página: primeiro os eventos/séries/exclusões e os espelhos, depois as
   * instâncias — assim uma exceção cujo mestre está na mesma página encontra a série.
   */
  async function applyPage(run: PullRun, page: RemoteEventPage): Promise<void> {
    const instances: MappedInstance[] = [];
    for (const remote of page.items) {
      // A reconciliação olha o que a varredura viu: qualquer id listado conta como visto.
      run.seen.add(remote.id);
      const mapped = fromRemoteEvent(remote, mapContextOf(run));
      if (!mapped.ok) {
        run.stats.skipped += 1;
        continue;
      }
      countNotes(run, mapped.notes);
      if (mapped.mapped.type === 'event') {
        applyEvent(run, mapped.mapped, remote);
      } else if (mapped.mapped.type === 'deleted') {
        applyDeleted(run, mapped.mapped.googleEventId);
      } else if (mapped.mapped.type === 'mirror') {
        registerMirror(run, mapped.mapped);
      } else {
        instances.push(mapped.mapped);
      }
    }
    for (const instance of instances) {
      const masterId = await resolveMaster(run, instance.recurringEventId);
      if (masterId === null) {
        run.stats.skipped += 1;
        continue;
      }
      applyInstanceToMaster(run, masterId, instance);
    }
  }

  /**
   * Reconciliação da completa (2.5 e S23): evento importado daquele calendário que não
   * apareceu na varredura e **não** tem linha pendente na fila é excluído logicamente.
   * Ocorrência materializada pelo espelho (`google_recurring_event_id` preenchido) fica de
   * fora: ela não vem de `events.list`, vem do `instances` da série (2.8).
   *
   * A varredura pode ter sido retomada em outra rodada (`full_sync_page_token`), então o
   * "apareceu na varredura" não cabe só no `seen` desta rodada: evento cuja linha foi
   * tocada pela sincronização a partir do início da completa (`updated_at >= sweepStartedAt`)
   * foi visto numa página desta mesma varredura e sobrevive. Evento mais antigo que o
   * começo da varredura e ausente desta rodada é o que de fato sumiu do Google.
   */
  function reconcile(run: PullRun, sweepStartedAt: number): void {
    // Uma consulta só para a fila pendente: a varredura pode ter milhares de linhas (2.5).
    const pendingEventIds = new Set(
      db
        .select({ eventId: calendarOutbox.eventId })
        .from(calendarOutbox)
        .where(
          and(
            scoped(calendarOutbox, run.ctx.userId),
            eq(calendarOutbox.accountId, run.accountId),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .all()
        .map((row) => row.eventId),
    );
    const rows = db
      .select()
      .from(events)
      .where(
        and(
          scoped(events, run.ctx.userId),
          eq(events.calendarId, run.localCalendarId),
          eq(events.origin, 'google'),
          isNotNull(events.googleEventId),
          isNull(events.deletedAt),
        ),
      )
      .all();
    for (const row of rows) {
      const googleEventId = row.googleEventId;
      if (googleEventId === null || run.seen.has(googleEventId)) {
        continue;
      }
      if (row.googleRecurringEventId !== null) {
        continue;
      }
      if (row.updatedAt >= sweepStartedAt) {
        // Veio de uma página desta mesma varredura (rodada anterior da completa).
        continue;
      }
      if (pendingEventIds.has(row.id)) {
        // S23: o que o dono acabou de editar sobrevive à limpeza completa (R5).
        continue;
      }
      removeEvent(run, row, 'Evento removido do Google');
      run.stats.deleted += 1;
    }
  }

  function outcomeOf(
    run: PullRun,
    stop: PullStopReason | null,
    fullSyncCompleted: boolean,
  ): CalendarSyncOutcome {
    return {
      localCalendarId: run.localCalendarId,
      pulled: run.stats.pulled,
      skipped: run.stats.skipped,
      errors: run.stats.errors,
      conflicts: run.stats.conflicts,
      deleted: run.stats.deleted,
      mirrors: run.stats.mirrors,
      pages: run.stats.pages,
      truncated: run.stats.truncated,
      remindersDropped: run.stats.remindersDropped,
      fullSyncCompleted,
      resumable: stop !== null,
      stopped: stop,
    };
  }

  // -------------------------------------------------------------------------------------
  // Puxada de um calendário
  // -------------------------------------------------------------------------------------

  async function pullCalendar(
    ctx: Ctx,
    accountId: string,
    calendarRef: CalendarAccountCalendar,
    pullOptions: PullCalendarOptions = {},
  ): Promise<CalendarSyncOutcome> {
    const account = requireAccount(ctx.userId, accountId);
    // Releitura escopada: a linha que o chamador tem em mãos pode estar velha, e um id de
    // outro usuário não existe para esta sessão (6.6).
    const calendar = requireAccountCalendar(ctx.userId, account.id, calendarRef.id);
    const localCalendarId = calendar.localCalendarId;
    if (!calendar.isSelected || localCalendarId === null) {
      return {
        localCalendarId,
        pulled: 0,
        skipped: 0,
        errors: 0,
        conflicts: 0,
        deleted: 0,
        mirrors: 0,
        pages: 0,
        truncated: 0,
        remindersDropped: 0,
        fullSyncCompleted: false,
        resumable: false,
        stopped: null,
      };
    }

    const startedAt = ctx.now();
    const calendarDeadline = startedAt + GOOGLE_LIMITS.calendarBudgetMs;
    const deadline =
      pullOptions.deadline === undefined
        ? calendarDeadline
        : Math.min(calendarDeadline, pullOptions.deadline);
    const stats = emptyStats();
    const run: PullRun = {
      ctx,
      syncCtx: syncContext(ctx),
      accountId: account.id,
      calendar,
      localCalendarId,
      accessToken: null,
      fallbackTimeZone: userTimeZone(db, ctx.userId),
      stats,
      masterCache: new Map<string, string | null>(),
      seen: new Set<string>(),
    };
    // O token fica no `run` só durante a rodada; nunca é registrado nem devolvido (6.4).
    run.accessToken = await options.tokens.accessToken(ctx, account.id, false);

    let complete = calendar.syncToken === null;
    // SEG-3-03: a página da **incremental** também é retomável. O campo é o mesmo da completa
    // (`full_sync_page_token`), e o `sync_token` preenchido é o que diz qual é o modo; a
    // alternativa sem coluna nova seria reiniciar da página 1 para sempre quando a incremental
    // passasse de 40 páginas.
    let pageToken: string | null =
      complete || calendar.fullSyncPageToken !== null ? calendar.fullSyncPageToken : null;
    // Início da varredura completa: marca da reconciliação (2.5). Numa retomada, é o da
    // rodada que começou a varredura, não o desta.
    let sweepStartedAt = calendar.fullSyncStartedAt ?? startedAt;
    let restartedAfterGone = false;
    let forceRefreshed = false;
    let pagesThisRound = 0;

    if (complete && calendar.fullSyncStartedAt === null) {
      // Marca o começo da completa para diagnóstico e para o teto de tempo (3.1).
      writeCalendarState(run, { fullSyncStartedAt: startedAt });
    }

    /** Uma página de `events.list`; um `401` depois de renovar é de conta e sobe (4.3). */
    async function fetchPage(): Promise<RemoteEventPage> {
      const request = {
        calendarId: calendar.googleCalendarId,
        accessToken: run.accessToken ?? '',
        // Parâmetros congelados (2.5): iguais na completa e na incremental.
        syncToken: complete ? null : calendar.syncToken,
        pageToken,
        maxResults: GOOGLE_LIMITS.remotePageSize,
        signal: AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs),
      };
      try {
        return await client.listEvents(request);
      } catch (error) {
        if (!(error instanceof GoogleApiError) || error.code !== 'unauthorized' || forceRefreshed) {
          throw error;
        }
        // Token em cache que o Google já recusou: descarta e tenta uma vez (4.3).
        forceRefreshed = true;
        run.accessToken = await options.tokens.accessToken(ctx, account.id, true);
        return await client.listEvents({
          ...request,
          accessToken: run.accessToken,
        });
      }
    }

    for (;;) {
      if (pagesThisRound > 0 && ctx.now() >= deadline) {
        return outcomeOf(run, 'budget', false);
      }
      if (pagesThisRound >= GOOGLE_LIMITS.fullSyncPages) {
        return outcomeOf(run, 'pages', false);
      }

      let page: RemoteEventPage;
      try {
        page = await fetchPage();
      } catch (error) {
        if (
          error instanceof GoogleApiError &&
          error.code === 'sync_token_expired' &&
          !complete &&
          !restartedAfterGone
        ) {
          // `410`: o token não vale mais. Descarta, marca completa e roda na mesma rodada
          // (2.5). A fila de saída não é tocada (R5 e S23).
          restartedAfterGone = true;
          complete = true;
          pageToken = null;
          run.seen.clear();
          sweepStartedAt = ctx.now();
          writeCalendarState(run, {
            syncToken: null,
            syncTokenAt: null,
            fullSyncPageToken: null,
            fullSyncStartedAt: sweepStartedAt,
          });
          continue;
        }
        if (error instanceof GoogleApiError) {
          writeCalendarState(run, { lastErrorCode: error.code, lastErrorAt: ctx.now() });
        }
        throw error;
      }

      pagesThisRound += 1;
      stats.pages += 1;
      stats.items += page.items.length;
      await applyPage(run, page);

      const nextPage = page.nextPageToken;
      if (nextPage !== null) {
        pageToken = nextPage;
        if (complete) {
          // Retomada por página: a próxima rodada continua daqui em vez de recomeçar.
          writeCalendarState(run, {
            fullSyncPageToken: nextPage,
            fullSyncStartedAt: sweepStartedAt,
          });
        } else {
          // Incremental também retomável (SEG-3-03): grava a página e mantém o `sync_token`
          // antigo, que é o que a rodada seguinte volta a usar.
          writeCalendarState(run, { fullSyncPageToken: nextPage });
        }
        if (complete && stats.items >= GOOGLE_LIMITS.fullSyncItems) {
          // Teto de itens (2.5): erro visível, nunca silêncio.
          stats.errors += 1;
          writeCalendarState(run, {
            lastErrorCode: 'full_sync_incomplete',
            lastErrorAt: ctx.now(),
          });
          return outcomeOf(run, 'items', false);
        }
        continue;
      }

      const nextSyncToken = page.nextSyncToken;
      if (nextSyncToken === null) {
        // Sem `nextSyncToken` não há como avançar sem repetir tudo: erro do servidor.
        stats.errors += 1;
        writeCalendarState(run, { lastErrorCode: 'server_error', lastErrorAt: ctx.now() });
        return outcomeOf(run, 'error', false);
      }

      if (complete) {
        // Reconcilia antes de fechar a completa: o token só é gravado depois da última
        // página aplicada (2.5).
        reconcile(run, sweepStartedAt);
        writeCalendarState(run, {
          syncToken: nextSyncToken,
          syncTokenAt: ctx.now(),
          fullSyncPageToken: null,
          fullSyncStartedAt: null,
          lastFullSyncAt: ctx.now(),
          lastErrorCode: null,
          lastErrorAt: null,
        });
        return outcomeOf(run, null, true);
      }

      writeCalendarState(run, {
        syncToken: nextSyncToken,
        syncTokenAt: ctx.now(),
        fullSyncPageToken: null,
        fullSyncStartedAt: null,
        lastIncrementalSyncAt: ctx.now(),
        lastErrorCode: null,
        lastErrorAt: null,
      });
      return outcomeOf(run, null, false);
    }
  }

  // -------------------------------------------------------------------------------------
  // Aplicação isolada de um evento remoto (4.3)
  // -------------------------------------------------------------------------------------

  function applyRemoteEvent(
    ctx: Ctx,
    accountId: string,
    calendarRef: CalendarAccountCalendar,
    remote: RemoteEvent,
  ): ApplyOutcome {
    const account = requireAccount(ctx.userId, accountId);
    const calendar = requireAccountCalendar(ctx.userId, account.id, calendarRef.id);
    const localCalendarId = calendar.localCalendarId;
    if (!calendar.isSelected || localCalendarId === null) {
      return { type: 'skipped', skipped: 1, conflict: false };
    }
    const run: PullRun = {
      ctx,
      syncCtx: syncContext(ctx),
      accountId: account.id,
      calendar,
      localCalendarId,
      accessToken: null,
      fallbackTimeZone: userTimeZone(db, ctx.userId),
      stats: emptyStats(),
      masterCache: new Map<string, string | null>(),
      seen: new Set<string>(),
    };
    const mapped = fromRemoteEvent(remote, mapContextOf(run));
    if (!mapped.ok) {
      return { type: 'skipped', skipped: 1, conflict: false };
    }
    const skippedNotes =
      (mapped.notes.truncated ? 1 : 0) +
      mapped.notes.remindersDropped +
      (mapped.notes.zeroDayAllDay ? 1 : 0);
    const before = run.stats.conflicts;
    let type: ApplyType;
    if (mapped.mapped.type === 'event') {
      const existing = findEventByGoogleId(
        ctx.userId,
        localCalendarId,
        mapped.mapped.googleEventId,
      );
      applyEvent(run, mapped.mapped, remote);
      type = existing === undefined ? 'created' : 'updated';
    } else if (mapped.mapped.type === 'deleted') {
      const existing = findEventByGoogleId(
        ctx.userId,
        localCalendarId,
        mapped.mapped.googleEventId,
      );
      applyDeleted(run, mapped.mapped.googleEventId);
      type = existing === undefined ? 'unchanged' : 'deleted';
    } else if (mapped.mapped.type === 'mirror') {
      registerMirror(run, mapped.mapped);
      type = 'mirror';
    } else {
      const master = findEventByGoogleId(
        ctx.userId,
        localCalendarId,
        mapped.mapped.recurringEventId,
      );
      if (master === undefined) {
        return { type: 'skipped', skipped: skippedNotes + 1, conflict: false };
      }
      applyInstanceToMaster(run, master.id, mapped.mapped);
      type = 'updated';
    }
    const conflict = run.stats.conflicts > before;
    return { type: conflict ? 'conflict' : type, skipped: skippedNotes, conflict };
  }

  return { pullCalendar, applyRemoteEvent };
}
