import {
  DEFAULT_SETTINGS,
  GOOGLE_LIMITS,
  HABIT_HEATMAP_DAYS,
  LIMITS,
  PAGE_ATTACHED_LIMIT,
  TASK_VIEWS,
  agendaFeedQuerySchema,
  calendarCreateInputSchema,
  calendarUpdateInputSchema,
  CALENDAR_PALETTES,
  docToMarkdown,
  editorDocSchema,
  eventCreateInputSchema,
  eventScopeQuerySchema,
  goalCheckinInputSchema,
  goalCreateInputSchema,
  goalListQuerySchema,
  goalMilestoneCreateInputSchema,
  goalMilestoneOrderInputSchema,
  goalMilestoneUpdateInputSchema,
  goalOrderInputSchema,
  goalUpdateInputSchema,
  googleCalendarsInputSchema,
  googleDisconnectInputSchema,
  habitCreateInputSchema,
  habitIncrementInputSchema,
  habitListQuerySchema,
  habitLogInputSchema,
  habitOrderInputSchema,
  habitStatsQuerySchema,
  habitTodayQuerySchema,
  habitUpdateInputSchema,
  lifeWheelRangeQuerySchema,
  lifeWheelSaveInputSchema,
  monthSchema,
  routineCheckInputSchema,
  routineCreateInputSchema,
  routineStepsInputSchema,
  routineUpdateInputSchema,
  setTaggingsInputSchema,
  settingsSchema,
  taggingsQuerySchema,
  taskCreateInputSchema,
  taskFromChecklistInputSchema,
  taskUpdateInputSchema,
  type ActivityEntry,
  type AgendaOccurrence,
  type AgendaSource,
  type Backup,
  type Calendar,
  type CalendarPalette,
  type EditorDoc,
  type ErrorCode,
  type EventDetail,
  type EventException,
  type EventStatus,
  type EventSummary,
  type FileMeta,
  type Goal,
  type GoalCheckin,
  type GoalDetail,
  type GoalHabitMetric,
  type GoalKind,
  type GoalMilestone,
  type GoalProgress,
  type GoalSource,
  type GoalStatus,
  type GoogleAccessRole,
  type GoogleAccountStatus,
  type GoogleCalendar,
  type GoogleConflict,
  type GoogleConflictReason,
  type GoogleConflictWinner,
  type GoogleErrorCode,
  type GoogleSyncOutcome,
  type GoogleSyncResult,
  type GoogleStatus,
  type Habit,
  type HabitComparison,
  type HabitHeatDay,
  type HabitKind,
  type HabitLogResult,
  type HabitPeriod,
  type HabitSeriesPoint,
  type HabitStats,
  type HabitStatsBucket,
  type HabitTodayItem,
  type HabitWeekProgress,
  type Job,
  type LifeArea,
  type LifeWheelMonth,
  type LifeWheelScore,
  type NoteDbField,
  type NoteDbRow,
  type NoteTemplateDetail,
  type Notification,
  type PageAncestor,
  type PageDetail,
  type PageGraph,
  type PageLink,
  type PageLinkTarget,
  type PageSummary,
  type PageVersionDetail,
  type PageVersionKind,
  type PageVersionSummary,
  type Reminder,
  type RoutineDayStatus,
  type RoutineDetail,
  type RoutineStep,
  type RoutineSummary,
  type SearchHit,
  type ServerState,
  type Settings,
  type Status,
  type Tag,
  type TaskDetail,
  type TaskPriority,
  type TaskStatus,
  type TaskSummary,
} from '@cupula/contracts';
import { vi } from 'vitest';

/** Os dois escopos concedidos (contrato 2.1); literal para não puxar o domínio no front. */
export const FAKE_GRANTED_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

/** Senha mestra do servidor de mentira. */
export const FAKE_PASSWORD = 'uma frase bem comprida';
const ORIGIN = 'http://cupula.localhost:4317';
const PREFIX = '/api/v1';

export interface FakeCall {
  method: string;
  /** Caminho depois de `/api/v1`. */
  path: string;
  query: URLSearchParams;
  headers: Headers;
  credentials: RequestCredentials | undefined;
  /** Corpo como foi enviado (texto), e já interpretado. */
  rawBody: string | undefined;
  body: unknown;
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Corpo fora do JSON (exportação em Markdown), com o tipo que o servidor devolveria. */
  raw?: { text: string; contentType: string };
}

function ok(body: unknown, status = 200): Reply {
  return { status, body };
}

function fail(
  status: number,
  code: ErrorCode,
  message: string,
  headers?: Record<string, string>,
): Reply {
  return { status, body: { error: { code, message } }, ...(headers ? { headers } : {}) };
}

/** Erro com `details`, como o `409` de revisão do conteúdo (seção 2.7). */
function failWithDetails(
  status: number,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown>,
): Reply {
  return { status, body: { error: { code, message, details } } };
}

/** Título normalizado, a mesma ideia de `tagNameKey` (sem caixa e sem acento). */
function noteTitleKey(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

/** Alvos `[[ ]]` de um documento, na ordem em que aparecem, sem repetir. */
function collectWikilinkTargets(doc: EditorDoc): string[] {
  const targets = new Set<string>();
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (node['type'] === 'wikilink') {
      const attrs = node['attrs'];
      if (isRecord(attrs) && typeof attrs['target'] === 'string') targets.add(attrs['target']);
    }
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };
  for (const block of doc.content) visit(block);
  return [...targets];
}

/** Registro interno da página: metadados + conteúdo, como `pages` + `page_contents`. */
interface FakePageRecord {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  coverFileId: string | null;
  coverColor: string | null;
  position: number;
  isFavorite: boolean;
  isPinned: boolean;
  inboxedAt: number | null;
  contentUpdatedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  doc: EditorDoc;
  revision: number;
}

/** Versão guardada: resumo + documento, como `page_versions`. */
interface FakeVersionRecord extends PageVersionSummary {
  doc: EditorDoc;
  data: Record<string, unknown> | null;
}

/** Vínculo `[[ ]]`, resolvido ou pendente (seção 2.5). */
interface FakePageLink {
  id: string;
  sourceId: string;
  targetId: string | null;
  targetTitleKey: string;
  createdAt: number;
}

interface FakeOwnTemplate {
  ref: string;
  name: string;
  description: string;
  icon: string | null;
  doc: EditorDoc;
}

/* ---------- Fase 2: calendário, tarefas e rotinas ---------- */

/** Calendário local: o resumo da API mais a exclusão lógica. */
interface FakeCalendarRecord extends Calendar {
  deletedAt: number | null;
}

/** Ocorrência alterada ou cancelada de uma série (2.1). */
interface FakeEventExceptionRecord {
  id: string;
  eventId: string;
  recurrenceAt: number;
  kind: 'override' | 'cancelled';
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
  travelMinutes: number | null;
  status: EventStatus | null;
  deletedAt: number | null;
}

/** A série (ou o evento único), como `events`. */
interface FakeEventRecord {
  id: string;
  calendarId: string;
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
  travelMinutes: number | null;
  rrule: string | null;
  reminderMinutes: number[] | null;
  pageId: string | null;
  status: EventStatus;
  revision: number;
  origin: 'local' | 'google';
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

/** Tarefa: o detalhe da API sem as subtarefas, que são derivadas do `parentId`. */
interface FakeTaskRecord extends Omit<TaskDetail, 'subtasks'> {
  deletedAt: number | null;
}

/** Passo da rotina, com a exclusão lógica que o `replaceSteps` usa. */
interface FakeRoutineStepRecord extends RoutineStep {
  deletedAt: number | null;
}

/** Rotina: o detalhe da API sem os passos, que ficam na lista à parte. */
interface FakeRoutineRecord extends Omit<RoutineDetail, 'steps'> {
  deletedAt: number | null;
}

/** Marcação de passo num dia (`routine_checks`). */
interface FakeRoutineCheckRecord {
  id: string;
  routineId: string;
  stepId: string;
  day: string;
  checkedAt: number;
}

/* ---------- Fase 3: Google Calendar ---------- */

/**
 * Estado da integração com o Google no fake, com os seis estados que a tela precisa
 * distinguir: não configurado (`configured = false`), desconectado, conectado, sincronizando
 * (`holdGoogleSync`), erro (`error`/`lastSyncResult`) e `reconnect_required`.
 */
export interface FakeGoogleState {
  /** `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` no `.env` (2.2). */
  configured: boolean;
  status: GoogleAccountStatus;
  accountEmail: string | null;
  connectedAt: number | null;
  scopes: string[];
  lastSyncAt: number | null;
  lastSyncResult: GoogleSyncOutcome | null;
  error: { code: GoogleErrorCode; at: number } | null;
  pendingPushes: number;
  unsupportedSeries: number;
  nextPollAt: number | null;
  /** Última sincronização manual, para a trava de 10 s (2.5). */
  lastManualSyncAt: number | null;
  /** `false` simula o `revoke` que falhou na desconexão (2.11). */
  revokeAllowed: boolean;
  /** Calendários remotos conhecidos, com escolha e espelho local (2.9). */
  calendars: GoogleCalendar[];
  /** Conflitos resolvidos, do mais recente para o mais antigo (2.6). */
  conflicts: GoogleConflict[];
  /** Contadores da próxima rodada; nulo = derivados da fila. */
  nextSync: GoogleSyncResult | null;
}

/** Opções de `addGoogleCalendar`, só para preparar o estado dos testes. */
export interface FakeGoogleCalendarOptions {
  googleCalendarId?: string;
  accessRole?: GoogleAccessRole;
  isPrimary?: boolean;
  isSelected?: boolean;
  palette?: CalendarPalette;
  localCalendarId?: string | null;
}

/** Opções de `addGoogleConflict`; calendário e evento saem do estado quando omitidos. */
export interface FakeGoogleConflictOptions {
  calendarId?: string;
  eventId?: string;
  googleEventId?: string | null;
  winner?: GoogleConflictWinner;
  reason?: GoogleConflictReason;
  fields?: readonly string[];
  localUpdatedAt?: number;
  remoteUpdatedAt?: number;
}

/**
 * Resultado de `GET /search` no fake. O servidor calcula `day` a partir da entidade; o fake
 * deixa a data opcional porque a maioria dos testes só exercita o destino da paleta.
 */
export interface FakeSearchHit extends Omit<SearchHit, 'day'> {
  day?: string | null;
}

/* ---------- Fase 4: hábitos, metas e Roda da Vida ---------- */

/** Hábito do fake: o detalhe da API mais a exclusão lógica. */
interface FakeHabitRecord extends Habit {
  deletedAt: number | null;
}

/** Valor de um dia (`habit_logs`): uma linha por hábito por dia (2.1). */
interface FakeHabitLogRecord {
  id: string;
  habitId: string;
  day: string;
  value: number;
}

/** Meta sem o progresso calculado, que sai da leitura (2.6). */
interface FakeGoalRecord extends Omit<Goal, 'progress'> {
  deletedAt: number | null;
}

interface FakeGoalMilestoneRecord extends GoalMilestone {
  deletedAt: number | null;
}

interface FakeGoalCheckinRecord extends GoalCheckin {
  deletedAt: number | null;
}

/** Nota de uma área num mês (`life_wheel_scores`). */
interface FakeLifeWheelScoreRecord {
  id: string;
  month: string;
  lifeAreaId: string;
  score: number;
  note: string | null;
}

/** Opções de `addHabit`, só para preparar o estado dos testes. */
export interface FakeHabitOptions {
  icon?: string | null;
  lifeAreaId?: string | null;
  kind?: HabitKind;
  target?: number | null;
  unit?: string | null;
  step?: number | null;
  frequency?: Habit['frequency'];
  daysOfWeek?: number[] | null;
  timesPerWeek?: number | null;
  reminderTime?: string | null;
  startDay?: string;
  archivedAt?: number | null;
  pageId?: string | null;
  position?: number;
}

/** Opções de `addGoal`. */
export interface FakeGoalOptions {
  description?: string | null;
  lifeAreaId?: string | null;
  kind?: GoalKind;
  unit?: string | null;
  startValue?: number | null;
  targetValue?: number | null;
  source?: GoalSource;
  habitId?: string | null;
  habitMetric?: GoalHabitMetric | null;
  startDay?: string;
  dueDay?: string | null;
  completedAt?: number | null;
  archivedAt?: number | null;
  pageId?: string | null;
  position?: number;
}

/** Opções de `addGoalMilestone`. */
export interface FakeGoalMilestoneOptions {
  dueDay?: string | null;
  done?: boolean;
}

/** Opções de `addCalendar`, só para preparar o estado dos testes. */
export interface FakeCalendarOptions {
  palette?: CalendarPalette;
  isDefault?: boolean;
  isVisible?: boolean;
  /** Fase 3: calendário-espelho do Google na barra lateral (2.9 e 7.4). */
  origin?: 'local' | 'google';
  googleCalendarId?: string | null;
}

/** Opções de `addEvent`: datas, recorrência e o resto dos campos do evento. */
export interface FakeEventOptions {
  title?: string;
  calendarId?: string;
  allDay?: boolean;
  startAt?: number;
  endAt?: number;
  startDate?: string;
  endDate?: string;
  timeZone?: string;
  rrule?: string | null;
  description?: string | null;
  location?: string | null;
  linkUrl?: string | null;
  travelMinutes?: number | null;
  reminderMinutes?: number[] | null;
  pageId?: string | null;
  status?: EventStatus;
  /** Fase 3: evento importado do Google, para a marca de espelhado (7.4). */
  origin?: 'local' | 'google';
}

/** Opções de `addTask`. */
export interface FakeTaskOptions {
  dueAt?: number | null;
  dueDate?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  notes?: string | null;
  rrule?: string | null;
  reminderOffsetMinutes?: number | null;
  estimateMinutes?: number | null;
  parentId?: string | null;
  pageId?: string | null;
  tagIds?: string[];
}

/** Opções de `addRoutine`; `steps` é a lista de títulos, na ordem. */
export interface FakeRoutineOptions {
  icon?: string | null;
  startTime?: string;
  durationMinutes?: number;
  daysOfWeek?: number[];
  reminderOffsetMinutes?: number | null;
  isActive?: boolean;
  pageId?: string | null;
  position?: number;
  steps?: readonly string[];
}

/** Opções de `addPage`, só para preparar o estado dos testes. */
export interface FakePageOptions {
  parentId?: string | null;
  icon?: string | null;
  favorite?: boolean;
  pinned?: boolean;
  inbox?: boolean;
  position?: number;
  doc?: EditorDoc;
  contentUpdatedAt?: number | null;
}

/** Modelos embutidos de mentira: bastam dois para o fake exercitar a lista mista. */
const FAKE_BUILTIN_TEMPLATES = [
  {
    ref: 'b.meeting',
    name: 'Reunião',
    description: 'Pauta, decisões e próximos passos.',
    icon: '🗓️',
  },
  {
    ref: 'b.journal',
    name: 'Diário',
    description: 'Um registro do dia.',
    icon: '📔',
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(body: unknown, key: string): string {
  const value = isRecord(body) ? body[key] : undefined;
  return typeof value === 'string' ? value : '';
}

/** Página de lista por cursor numérico, como as rotas da fase 0 do fake. */
function paginate<T>(
  items: readonly T[],
  query: URLSearchParams,
  fallbackLimit = 50,
): { items: T[]; nextCursor: string | null } {
  const limit = Math.max(1, Number(query.get('limit') ?? String(fallbackLimit)));
  const start = Math.max(0, Number(query.get('cursor') ?? '0'));
  const page = items.slice(start, start + limit);
  const next = start + limit;
  return { items: page, nextCursor: next < items.length ? String(next) : null };
}

function isDbFieldType(value: unknown): value is NoteDbField['fieldType'] {
  return (
    value === 'text' ||
    value === 'number' ||
    value === 'date' ||
    value === 'checkbox' ||
    value === 'select' ||
    value === 'url' ||
    value === 'file'
  );
}

function isDbValue(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/* ------------------------------------------------------------------------------------------------
 * Calendário, tarefas e rotinas (fase 2): apoio do servidor de mentira
 *
 * O fake **não** importa `packages/domain` nem `packages/db`: a regra de repetição aqui é uma
 * expansão simplificada, em UTC, com as partes que as telas usam (`FREQ`, `INTERVAL`, `COUNT`,
 * `UNTIL`, `BYDAY`). O servidor de verdade expande em hora de parede do fuso do evento; o fake
 * trata todo dia como UTC, porque o que está em teste é o cliente e a tela, não a recorrência.
 * ---------------------------------------------------------------------------------------------- */

const DAY_MS = 24 * 60 * 60 * 1_000;
/** Teto de iterações da expansão de mentira, como no domínio. */
const FAKE_RULE_ITERATIONS = 1_000;
/** Ocorrências por série numa consulta (6.4). */
const FAKE_RULE_OCCURRENCES = 400;

type FakeFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

interface FakeRule {
  freq: FakeFrequency;
  interval: number;
  count: number | null;
  until: number | null;
  /** Dias da semana (0 = domingo), ou nulo quando a regra não limita. */
  byDay: number[] | null;
}

const WEEKDAY_BY_NAME: Readonly<Record<string, number>> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

const DAY_FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;
const RULE_UNTIL = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

/** Início do dia UTC de um instante. */
function dayStartOf(instant: number): number {
  const date = new Date(instant);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** `AAAA-MM-DD` de um instante, em UTC. */
function dayOf(instant: number): string {
  return new Date(dayStartOf(instant)).toISOString().slice(0, 10);
}

/** Instante da meia-noite UTC de um dia `AAAA-MM-DD`; nulo quando o dia não existe. */
function instantOfDay(day: string): number | null {
  const match = DAY_FORMAT.exec(day);
  if (match === null) return null;
  const instant = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dayOf(instant) === day ? instant : null;
}

/** Dia da semana de um `AAAA-MM-DD` (0 = domingo). */
function weekdayOf(day: string): number {
  const instant = instantOfDay(day);
  return instant === null ? 0 : new Date(instant).getUTCDay();
}

function parseFakeRule(rule: string | null): FakeRule | null {
  if (rule === null) return null;
  const parts = new Map<string, string>();
  for (const segment of rule.split(';')) {
    const at = segment.indexOf('=');
    if (at > 0) parts.set(segment.slice(0, at), segment.slice(at + 1));
  }
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') {
    return null;
  }
  const interval = Math.max(1, Number(parts.get('INTERVAL') ?? '1') || 1);
  const countRaw = Number(parts.get('COUNT') ?? '0');
  const count = Number.isFinite(countRaw) && countRaw > 0 ? countRaw : null;
  const untilRaw = RULE_UNTIL.exec(parts.get('UNTIL') ?? '');
  const until =
    untilRaw === null
      ? null
      : Date.UTC(
          Number(untilRaw[1]),
          Number(untilRaw[2]) - 1,
          Number(untilRaw[3]),
          Number(untilRaw[4]),
          Number(untilRaw[5]),
          Number(untilRaw[6]),
        );
  const byDayRaw = parts.get('BYDAY');
  const byDay =
    byDayRaw === undefined
      ? null
      : byDayRaw
          .split(',')
          .map((name) => WEEKDAY_BY_NAME[name.slice(-2)] ?? -1)
          .filter((value) => value >= 0);
  return {
    freq,
    interval,
    count,
    until,
    byDay: byDay === null || byDay.length === 0 ? null : byDay,
  };
}

/** Mesmo dia do mês, no mês deslocado; dia 31 em mês curto cai no último dia do mês. */
function addMonthsUtc(instant: number, months: number): number {
  const date = new Date(instant);
  const target = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth() + months,
      1,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return target.getTime();
}

/** Candidatos da regra, em ordem, a partir do início da série. */
function* fakeCandidates(rule: FakeRule, startAt: number): Generator<number> {
  const startDay = new Date(startAt).getUTCDay();
  if (rule.freq === 'DAILY') {
    for (let step = 0; step < FAKE_RULE_ITERATIONS; step += 1) {
      const instant = startAt + step * rule.interval * DAY_MS;
      if (rule.byDay === null || rule.byDay.includes(new Date(instant).getUTCDay())) {
        yield instant;
      }
    }
    return;
  }
  if (rule.freq === 'WEEKLY') {
    // Semana começando no dia do evento, como a regra canônica do domínio.
    const days = [...new Set(rule.byDay ?? [startDay])].sort(
      (a, b) => ((a - startDay + 7) % 7) - ((b - startDay + 7) % 7),
    );
    for (let week = 0; week < FAKE_RULE_ITERATIONS; week += 1) {
      const base = startAt + week * rule.interval * 7 * DAY_MS;
      for (const day of days) {
        yield base + ((day - startDay + 7) % 7) * DAY_MS;
      }
    }
    return;
  }
  const months = rule.freq === 'MONTHLY' ? rule.interval : rule.interval * 12;
  for (let step = 0; step < FAKE_RULE_ITERATIONS; step += 1) {
    yield addMonthsUtc(startAt, step * months);
  }
}

/**
 * Instantes em que a série começa dentro de `[from, to)`. Aplica `COUNT` e `UNTIL` e para no
 * teto de ocorrências; janela e teto são os mesmos do servidor (6.4).
 */
function expandFakeSeries(
  rule: FakeRule | null,
  startAt: number,
  from: number,
  to: number,
): number[] {
  if (rule === null) return startAt >= from && startAt < to ? [startAt] : [];
  const instants: number[] = [];
  let accepted = 0;
  for (const candidate of fakeCandidates(rule, startAt)) {
    if (rule.until !== null && candidate > rule.until) break;
    accepted += 1;
    if (rule.count !== null && accepted > rule.count) break;
    if (candidate >= to) break;
    if (candidate >= from) instants.push(candidate);
    if (instants.length >= FAKE_RULE_OCCURRENCES) break;
  }
  return instants;
}

/** Regra com `UNTIL` novo e sem `COUNT` (divisão de série, 2.10). */
function ruleUntil(rule: string, until: number): string {
  const date = new Date(Math.max(0, until));
  const stamp = [
    String(date.getUTCFullYear()).padStart(4, '0'),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('');
  const time = [
    String(date.getUTCHours()).padStart(2, '0'),
    String(date.getUTCMinutes()).padStart(2, '0'),
    String(date.getUTCSeconds()).padStart(2, '0'),
  ].join('');
  const parts = rule
    .split(';')
    .filter((segment) => !segment.startsWith('COUNT=') && !segment.startsWith('UNTIL='));
  parts.push(`UNTIL=${stamp}T${time}Z`);
  return parts.join(';');
}

function priorityRank(priority: TaskPriority): number {
  if (priority === 'high') return 3;
  if (priority === 'medium') return 2;
  if (priority === 'low') return 1;
  return 0;
}

/** Vencimento de uma tarefa: o instante do prazo com hora, ou a meia-noite UTC do dia. */
function dueOf(task: { dueAt: number | null; dueDate: string | null }): number | null {
  if (task.dueAt !== null) return task.dueAt;
  if (task.dueDate !== null) return instantOfDay(task.dueDate);
  return null;
}

/** Regra sem `COUNT` (a série nova da divisão ganha a contagem recalculada, 2.10). */
function ruleWithoutCount(rule: string): string {
  const parts = rule.split(';').filter((segment) => !segment.startsWith('COUNT='));
  return parts.join(';');
}

/** `AAAA-MM-DD` deslocado por dias, recontando o mês e o ano. */
function shiftDay(day: string, days: number): string {
  const instant = instantOfDay(day);
  return instant === null ? day : dayOf(instant + days * DAY_MS);
}

/** Índice absoluto do mês (`AAAA-MM`), como no contrato da Roda (2.7). */
function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

/** Mês deslocado por `delta`, formatado de volta em `AAAA-MM`. */
function shiftMonth(month: string, delta: number): string {
  const index = monthIndex(month) + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Chave do balde semanal no formato do contrato (`2026-W47`). */
function isoWeekKey(day: string): string {
  const instant = instantOfDay(day) ?? 0;
  const target = new Date(instant);
  const weekday = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - weekday + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return `${target.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** Distância em dias entre dois `AAAA-MM-DD`, contando o início e sem contar o fim. */
function daysBetweenDays(from: string, to: string): number {
  const start = instantOfDay(from);
  const end = instantOfDay(to);
  if (start === null || end === null) return 0;
  return Math.round((end - start) / DAY_MS);
}

/** Calor do dia: 0 sem registro, 4 cumprido, 1–3 frações da meta (4.1). */
function heatLevel(kind: HabitKind, target: number | null, value: number): number {
  if (value <= 0) return 0;
  if (kind === 'check') return 4;
  const goal = target !== null && target > 0 ? target : 1;
  if (value >= goal) return 4;
  return Math.min(3, Math.max(1, Math.ceil((value / goal) * 3)));
}

/** Percentual limitado a [0, 100] entre o valor inicial e o alvo (2.6). */
function percentBetween(current: number, start: number, target: number): number {
  if (target === start) return current >= target ? 100 : 0;
  return Math.min(100, Math.max(0, ((current - start) / (target - start)) * 100));
}

/**
 * Campos que o servidor recusa em `scope=this` (2.10): a exceção guarda a ocorrência, não a
 * série, então `page_id`, lembretes, calendário e regra só mudam pelo escopo dos "todos"
 * (`THIS_FORBIDDEN_FIELDS` em `packages/domain/src/services/events-occurrences.ts`).
 */
const THIS_FORBIDDEN_FIELDS = ['calendarId', 'pageId', 'reminderMinutes', 'rrule'] as const;

/** Campos de uma escrita em evento, já normalizados do corpo da requisição. */
interface FakeEventPatch {
  calendarId?: string;
  title?: string;
  description?: string | null;
  location?: string | null;
  linkUrl?: string | null;
  allDay?: boolean;
  startAt?: number;
  endAt?: number;
  startDate?: string;
  endDate?: string;
  timeZone?: string;
  travelMinutes?: number | null;
  rrule?: string | null;
  reminderMinutes?: number[] | null;
  pageId?: string | null;
  status?: EventStatus;
}

/**
 * Servidor da Cúpula de mentira, em memória, para os testes do front. Guarda o estado,
 * responde às rotas da fase 0 no formato dos contratos e anota cada chamada recebida.
 */
export class FakeApi {
  state: ServerState = 'open';
  authenticated = true;
  locked = false;
  version = '0.0.0-teste';
  /** Quando há valor, as rotas de senha respondem `429` com esse `Retry-After`. */
  retryAfterSeconds: number | null = null;
  /** Simula o servidor fora do ar: toda chamada falha na rede. */
  offline = false;
  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  tags: Tag[] = [];
  /** Tags por entidade (`GET/PUT /taggings`), como a tabela `taggings` da fase 0. */
  taggings: { entityType: string; entityId: string; tagIds: string[] }[] = [];
  lifeAreas: LifeArea[] = [];
  reminders: Reminder[] = [];
  notifications: Notification[] = [];
  activity: ActivityEntry[] = [];
  backups: Backup[] = [];
  jobs: Job[] = [];
  searchHits: FakeSearchHit[] = [];
  /** Páginas de Anotações: metadados + documento + revisão. */
  pages: FakePageRecord[] = [];
  pageVersions: FakeVersionRecord[] = [];
  noteLinks: FakePageLink[] = [];
  noteDbFields: NoteDbField[] = [];
  noteDbRows: NoteDbRow[] = [];
  noteTemplates: FakeOwnTemplate[] = [];
  files: FileMeta[] = [];
  /** Anexos: qual arquivo entrou em qual página no upload multipart. */
  attachments: { fileId: string; pageId: string | null }[] = [];
  /** Fase 2: calendários locais, séries de evento e exceções (2.1 e 2.3). */
  calendars: FakeCalendarRecord[] = [];
  events: FakeEventRecord[] = [];
  eventExceptions: FakeEventExceptionRecord[] = [];
  /** Retrato de cada "só este" do fake, para `POST /activity/:id/undo` (QA-2-15). */
  #occurrenceUndo = new Map<
    string,
    {
      eventId: string;
      occurrence: number;
      exception: FakeEventExceptionRecord | null;
      revision: number;
    }
  >();
  /** Fase 2: tarefas, rotinas, passos e marcações por dia (2.4 e 2.5). */
  tasks: FakeTaskRecord[] = [];
  routines: FakeRoutineRecord[] = [];
  routineSteps: FakeRoutineStepRecord[] = [];
  routineChecks: FakeRoutineCheckRecord[] = [];
  /** Fase 4: hábitos, valores do dia, metas, marcos, check-ins e a Roda (3.1). */
  habits: FakeHabitRecord[] = [];
  habitLogs: FakeHabitLogRecord[] = [];
  goals: FakeGoalRecord[] = [];
  goalMilestones: FakeGoalMilestoneRecord[] = [];
  goalCheckins: FakeGoalCheckinRecord[] = [];
  lifeWheelScores: FakeLifeWheelScoreRecord[] = [];
  /** Retrato do desfazer da fase 4 (I8): marco alterado e o mês anterior da Roda. */
  #milestoneUndo = new Map<
    string,
    { title: string; dueDay: string | null; doneAt: number | null; deletedAt: number | null }
  >();
  #lifeWheelUndo = new Map<string, FakeLifeWheelScoreRecord[]>();
  /** Fase 3: conexão, calendários remotos, conflitos e contadores do Google (5.1). */
  google: FakeGoogleState = {
    configured: true,
    status: 'disconnected',
    accountEmail: null,
    connectedAt: null,
    scopes: [],
    lastSyncAt: null,
    lastSyncResult: null,
    error: null,
    pendingPushes: 0,
    unsupportedSeries: 0,
    nextPollAt: null,
    lastManualSyncAt: null,
    revokeAllowed: true,
    calendars: [],
    conflicts: [],
    nextSync: null,
  };
  /** Respostas forçadas por rota (`"POST /tags"`), no lugar do comportamento normal. */
  readonly forced = new Map<string, Reply>();
  /** Respostas forçadas só quando a chamada satisfaz o predicado (ex.: documento enviado). */
  readonly forcedWhen = new Map<string, { when: (call: FakeCall) => boolean; reply: Reply }[]>();
  readonly calls: FakeCall[] = [];
  now = Date.UTC(2026, 10, 13, 15, 0);
  #nextId = 1;
  /** Sequência do `state` do OAuth falso; nunca reutiliza (2.2). */
  #nextGoogleState = 1;
  /** Portão de `POST /sync`: enquanto existir, a rota fica pendente (estado "sincronizando"). */
  #googleSyncGate: { promise: Promise<void>; release: () => void } | null = null;

  id(): string {
    const id = `00000000-0000-7000-8000-${this.#nextId.toString(16).padStart(12, '0')}`;
    this.#nextId += 1;
    return id;
  }

  status(): Status {
    return {
      state: this.state,
      authenticated: this.authenticated,
      locked: this.locked,
      version: this.version,
    };
  }

  /** Chamadas feitas a uma rota, ex.: `callsTo('POST', '/tags')`. */
  callsTo(method: string, path: string): FakeCall[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  force(route: string, status: number, code: ErrorCode, message = 'Erro simulado.'): void {
    this.forced.set(route, fail(status, code, message));
  }

  /**
   * Falha só na chamada que satisfizer `when` (ex.: o segundo `PATCH` que devolve o documento
   * do servidor). As demais chamadas à mesma rota seguem o comportamento normal.
   */
  forceWhen(
    route: string,
    when: (call: FakeCall) => boolean,
    status: number,
    code: ErrorCode,
    message = 'Erro simulado.',
  ): void {
    const entries = this.forcedWhen.get(route) ?? [];
    entries.push({ when, reply: fail(status, code, message) });
    this.forcedWhen.set(route, entries);
  }

  /** Remove as falhas condicionais de uma rota (as incondicionais ficam). */
  clearForcedWhen(route: string): void {
    this.forcedWhen.delete(route);
  }

  addReminder(
    title: string,
    dueAt: number,
    status: Reminder['status'] = 'pending',
    entity: { entityType?: string; entityId?: string; blockId?: string | null } = {},
  ): Reminder {
    const reminder: Reminder = {
      id: this.id(),
      title,
      dueAt,
      rrule: null,
      status,
      snoozedUntil: null,
      entityType: entity.entityType ?? null,
      entityId: entity.entityId ?? null,
      ...(entity.blockId === undefined ? {} : { blockId: entity.blockId }),
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.reminders.push(reminder);
    return reminder;
  }

  addNotification(title: string, read = false): Notification {
    const notification: Notification = {
      id: this.id(),
      reminderId: null,
      title,
      body: null,
      link: null,
      readAt: read ? this.now : null,
      createdAt: this.now,
    };
    this.notifications.push(notification);
    return notification;
  }

  addBackup(kind: Backup['kind'] = 'auto'): Backup {
    const backup: Backup = {
      id: this.id(),
      kind,
      path: `C:\\dados\\backups\\${this.backups.length + 1}`,
      size: 1_572_864,
      sha256: 'a'.repeat(64),
      verifiedAt: null,
      createdAt: this.now,
    };
    this.backups.push(backup);
    return backup;
  }

  log(
    action: ActivityEntry['action'],
    entityType: string,
    entityId: string,
    summary: string,
    undoable = action !== 'custom',
  ): ActivityEntry {
    const entry: ActivityEntry = {
      id: this.id(),
      actorType: 'user',
      actorId: null,
      action,
      entityType,
      entityId,
      summary,
      before: null,
      after: null,
      requestId: null,
      undoneAt: null,
      undoOfId: null,
      undoable,
      createdAt: this.now,
    };
    this.activity.unshift(entry);
    return entry;
  }

  /* ---------- Estado inicial de Anotações, para os testes ---------- */

  /** Documento vazio válido: um parágrafo com `blockId`. */
  emptyDoc(): EditorDoc {
    return {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: this.id() } }],
    };
  }

  addPage(title: string, options: FakePageOptions = {}): PageDetail {
    const parentId = options.inbox === true ? null : (options.parentId ?? null);
    const siblings = this.pages.filter(
      (page) => page.deletedAt === null && page.parentId === parentId,
    );
    const record: FakePageRecord = {
      id: this.id(),
      parentId,
      title,
      icon: options.icon ?? null,
      coverFileId: null,
      coverColor: null,
      position: options.position ?? siblings.length,
      isFavorite: options.favorite === true,
      isPinned: options.pinned === true,
      inboxedAt: options.inbox === true ? this.now : null,
      contentUpdatedAt: options.contentUpdatedAt ?? null,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
      doc: options.doc ?? this.emptyDoc(),
      revision: 1,
    };
    this.pages.push(record);
    if (record.title !== '') this.#resolvePendingLinks(noteTitleKey(record.title), record.id);
    return this.#detail(record);
  }

  addBacklink(sourceId: string, targetId: string): FakePageLink {
    const target = this.#record(targetId);
    if (!target) throw new Error('Página de destino inexistente no fake.');
    const link: FakePageLink = {
      id: this.id(),
      sourceId,
      targetId,
      targetTitleKey: noteTitleKey(target.title),
      createdAt: this.now,
    };
    this.noteLinks.push(link);
    return link;
  }

  /** Referência `[[título]]` ainda não resolvida (seção 2.5). */
  addPendingLink(sourceId: string, title: string): FakePageLink {
    const link: FakePageLink = {
      id: this.id(),
      sourceId,
      targetId: null,
      targetTitleKey: noteTitleKey(title),
      createdAt: this.now,
    };
    this.noteLinks.push(link);
    return link;
  }

  addOwnTemplate(name: string, doc?: EditorDoc): NoteTemplateDetail {
    const template: FakeOwnTemplate = {
      ref: this.id(),
      name,
      description: '',
      icon: null,
      doc: doc ?? this.emptyDoc(),
    };
    this.noteTemplates.push(template);
    return { ...this.#templateSummary(template), doc: template.doc };
  }

  /** Versão manual pronta, para o painel de histórico começar com dados. */
  addVersion(
    pageId: string,
    kind: PageVersionKind = 'manual',
    label: string | null = null,
  ): PageVersionSummary {
    const record = this.#record(pageId);
    if (!record) throw new Error('Página inexistente no fake.');
    return this.#versionSummary(this.#createVersion(record, kind, label));
  }

  /* ---------- Estado inicial de Calendário, Tarefas e Rotinas, para os testes ---------- */

  /** Calendário local pronto. Sem nenhum, o primeiro criado é o padrão. */
  addCalendar(name: string, options: FakeCalendarOptions = {}): Calendar {
    const record: FakeCalendarRecord = {
      id: this.id(),
      name,
      palette: options.palette ?? 'blue',
      position: this.calendars.filter((item) => item.deletedAt === null).length,
      isVisible: options.isVisible ?? true,
      isDefault: options.isDefault ?? this.calendars.length === 0,
      origin: options.origin ?? 'local',
      googleCalendarId: options.googleCalendarId ?? null,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.calendars.push(record);
    return this.#calendarSummary(record);
  }

  /** Série de evento; sem `startAt`/`startDate`, hoje às 9h (UTC), com uma hora. */
  addEvent(options: FakeEventOptions = {}): EventDetail {
    const calendar = this.calendars.find((item) => item.deletedAt === null);
    const calendarId = options.calendarId ?? calendar?.id;
    if (calendarId === undefined) throw new Error('Crie um calendário antes do evento.');
    if (!this.#aliveCalendar(calendarId)) throw new Error('Calendário inexistente no fake.');

    const allDay = options.allDay ?? false;
    const startAt = options.startAt ?? dayStartOf(this.now) + 9 * 60 * 60 * 1_000;
    const endAt = options.endAt ?? startAt + 60 * 60 * 1_000;
    const record: FakeEventRecord = {
      id: this.id(),
      calendarId,
      title: options.title ?? 'Evento',
      description: options.description ?? null,
      location: options.location ?? null,
      linkUrl: options.linkUrl ?? null,
      allDay,
      startAt,
      endAt,
      startDate: options.startDate ?? (allDay ? dayOf(startAt) : null),
      endDate: options.endDate ?? (allDay ? dayOf(endAt - 1) : null),
      timeZone: options.timeZone ?? 'America/Sao_Paulo',
      travelMinutes: options.travelMinutes ?? null,
      rrule: options.rrule ?? null,
      reminderMinutes: options.reminderMinutes ?? null,
      pageId: options.pageId ?? null,
      status: options.status ?? 'confirmed',
      revision: 1,
      origin: options.origin ?? 'local',
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.events.push(record);
    return this.#eventDetail(record);
  }

  /** Tarefa pronta; sem prazo, entra em "Sem data". */
  addTask(title: string, options: FakeTaskOptions = {}): TaskDetail {
    const record: FakeTaskRecord = {
      id: this.id(),
      title,
      dueAt: options.dueAt ?? null,
      dueDate: options.dueDate ?? null,
      priority: options.priority ?? 'none',
      status: options.status ?? 'open',
      completedAt: options.status === 'done' ? this.now : null,
      rrule: options.rrule ?? null,
      reminderOffsetMinutes: options.reminderOffsetMinutes ?? null,
      estimateMinutes: options.estimateMinutes ?? null,
      parentId: options.parentId ?? null,
      position: this.tasks.filter((item) => item.deletedAt === null).length,
      pageId: options.pageId ?? null,
      lifeAreaId: null,
      projectId: null,
      notes: options.notes ?? null,
      tagIds: options.tagIds ?? [],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.tasks.push(record);
    return this.#taskDetail(record);
  }

  /** Rotina pronta, com os passos na ordem dada. */
  addRoutine(title: string, options: FakeRoutineOptions = {}): RoutineDetail {
    const record: FakeRoutineRecord = {
      id: this.id(),
      title,
      icon: options.icon ?? null,
      startTime: options.startTime ?? '07:00',
      durationMinutes: options.durationMinutes ?? 60,
      daysOfWeek: options.daysOfWeek ?? [1, 2, 3, 4, 5],
      reminderOffsetMinutes: options.reminderOffsetMinutes ?? null,
      isActive: options.isActive ?? true,
      pageId: options.pageId ?? null,
      position: options.position ?? this.routines.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.routines.push(record);
    for (const [index, stepTitle] of (options.steps ?? []).entries()) {
      this.routineSteps.push({
        id: this.id(),
        routineId: record.id,
        title: stepTitle,
        durationMinutes: null,
        position: index,
        deletedAt: null,
      });
    }
    return this.#routineDetail(record);
  }

  /** Marca um passo num dia, como o `POST /routines/:id/check` faria. */
  checkStep(stepId: string, day: string): void {
    const step = this.routineSteps.find((item) => item.id === stepId && item.deletedAt === null);
    if (!step) throw new Error('Passo inexistente no fake.');
    this.#writeCheck(step.routineId, stepId, day, true);
  }

  /* ---------- Estado inicial de Hábitos, Metas e Roda da Vida, para os testes ---------- */

  /** Hábito pronto; sem `kind`, é uma caixa diária que começa hoje no fake. */
  addHabit(title: string, options: FakeHabitOptions = {}): Habit {
    const kind = options.kind ?? 'check';
    const record: FakeHabitRecord = {
      id: this.id(),
      title,
      icon: options.icon ?? null,
      lifeAreaId: options.lifeAreaId ?? null,
      kind,
      target: kind === 'quantity' ? (options.target ?? 1) : null,
      unit: kind === 'quantity' ? (options.unit ?? null) : null,
      step: kind === 'quantity' ? (options.step ?? options.target ?? 1) : null,
      frequency: options.frequency ?? 'daily',
      daysOfWeek: options.daysOfWeek === undefined ? null : options.daysOfWeek,
      timesPerWeek: options.timesPerWeek ?? null,
      reminderTime: options.reminderTime ?? null,
      startDay: options.startDay ?? dayOf(this.now),
      archivedAt: options.archivedAt ?? null,
      pageId: options.pageId ?? null,
      position: options.position ?? this.habits.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.habits.push(record);
    return this.#habitSummary(record);
  }

  /** Valor de um dia, como o `PUT …/logs/:day` gravaria (valor 0 remove a linha, 2.3). */
  addHabitLog(habitId: string, day: string, value: number): void {
    const habit = this.#habitRecord(habitId);
    if (!habit) throw new Error('Hábito inexistente no fake.');
    this.habitLogs = this.habitLogs.filter(
      (item) => !(item.habitId === habitId && item.day === day),
    );
    if (value > 0) this.habitLogs.push({ id: this.id(), habitId, day, value });
  }

  /** Meta pronta; sem `kind`, é numérica de 0 a 100, manual, começando hoje. */
  addGoal(title: string, options: FakeGoalOptions = {}): Goal {
    const kind = options.kind ?? 'numeric';
    const source = options.source ?? 'manual';
    const record: FakeGoalRecord = {
      id: this.id(),
      title,
      description: options.description ?? null,
      lifeAreaId: options.lifeAreaId ?? null,
      kind,
      unit: kind === 'numeric' ? (options.unit ?? null) : null,
      startValue: kind === 'numeric' ? (options.startValue ?? 0) : null,
      targetValue: kind === 'numeric' ? (options.targetValue ?? 100) : null,
      source,
      habitId: source === 'habit' ? (options.habitId ?? null) : null,
      habitMetric: source === 'habit' ? (options.habitMetric ?? 'sum') : null,
      startDay: options.startDay ?? dayOf(this.now),
      dueDay: options.dueDay ?? null,
      completedAt: options.completedAt ?? null,
      archivedAt: options.archivedAt ?? null,
      pageId: options.pageId ?? null,
      position: options.position ?? this.goals.filter((item) => item.deletedAt === null).length,
      revision: 1,
      habitRemoved: false,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.goals.push(record);
    return this.#goalSummary(record);
  }

  /** Registro manual de progresso (2.6); vale o último por `day` e depois por `createdAt`. */
  addGoalCheckin(
    goalId: string,
    day: string,
    value: number,
    note: string | null = null,
  ): GoalCheckin {
    const goal = this.#goalRecord(goalId);
    if (!goal) throw new Error('Meta inexistente no fake.');
    const record: FakeGoalCheckinRecord = {
      id: this.id(),
      goalId,
      day,
      value,
      note,
      // Um milissegundo por registro: o fake tem relógio fixo, mas "o último" precisa ser
      // distinguível, como o `created_at` do servidor (3.1).
      createdAt: this.now + this.goalCheckins.length,
      deletedAt: null,
    };
    this.goalCheckins.push(record);
    return {
      id: record.id,
      goalId: record.goalId,
      day: record.day,
      value: record.value,
      note: record.note,
      createdAt: record.createdAt,
    };
  }

  /** Marco pronto; `done` grava a conclusão no instante do fake. */
  addGoalMilestone(
    goalId: string,
    title: string,
    options: FakeGoalMilestoneOptions = {},
  ): GoalMilestone {
    const goal = this.#goalRecord(goalId);
    if (!goal) throw new Error('Meta inexistente no fake.');
    const record: FakeGoalMilestoneRecord = {
      id: this.id(),
      goalId,
      title,
      dueDay: options.dueDay ?? null,
      doneAt: options.done === true ? this.now : null,
      position: this.goalMilestones.filter(
        (item) => item.goalId === goalId && item.deletedAt === null,
      ).length,
      deletedAt: null,
    };
    this.goalMilestones.push(record);
    return {
      id: record.id,
      goalId: record.goalId,
      title: record.title,
      dueDay: record.dueDay,
      doneAt: record.doneAt,
      position: record.position,
    };
  }

  /** Avaliação de uma área num mês; substitui a anterior da mesma área e mês (4.4). */
  addLifeWheelScore(
    month: string,
    lifeAreaId: string,
    score: number,
    note: string | null = null,
  ): LifeWheelScore {
    this.lifeWheelScores = this.lifeWheelScores.filter(
      (item) => !(item.month === month && item.lifeAreaId === lifeAreaId),
    );
    const record: FakeLifeWheelScoreRecord = { id: this.id(), month, lifeAreaId, score, note };
    this.lifeWheelScores.push(record);
    return {
      lifeAreaId,
      lifeAreaName: this.#lifeAreaName(lifeAreaId),
      score,
      note,
    };
  }

  /* ---------- Estado inicial do Google Calendar, para os testes ---------- */

  /** Calendário remoto pronto; `selectable` segue o papel de acesso (2.1). */
  addGoogleCalendar(summary: string, options: FakeGoogleCalendarOptions = {}): GoogleCalendar {
    const accessRole = options.accessRole ?? 'owner';
    const calendar: GoogleCalendar = {
      googleCalendarId: options.googleCalendarId ?? `cal-${this.google.calendars.length + 1}`,
      summary,
      accessRole,
      isPrimary: options.isPrimary ?? false,
      selectable: accessRole === 'owner',
      isSelected: options.isSelected ?? false,
      palette: options.palette ?? 'blue',
      localCalendarId: options.localCalendarId ?? null,
    };
    if (calendar.isSelected && !calendar.selectable) {
      throw new Error('Calendário compartilhado não pode ser escolhido no fake.');
    }
    this.google.calendars.push(calendar);
    return calendar;
  }

  /** Conta conectada, com os dois escopos concedidos e o poll agendado (2.2). */
  connectGoogle(accountEmail = 'dono@exemplo.com'): void {
    this.google.status = 'connected';
    this.google.accountEmail = accountEmail;
    this.google.connectedAt = this.now;
    this.google.scopes = [...FAKE_GRANTED_SCOPES];
    this.google.error = null;
    this.google.nextPollAt = this.now + GOOGLE_LIMITS.pollIntervalMs;
  }

  /** Conta que precisa reconectar: acesso revogado ou token inválido (4.3). */
  requireGoogleReconnect(code: GoogleErrorCode = 'unauthorized'): void {
    this.google.status = 'reconnect_required';
    this.google.error = { code, at: this.now };
    this.google.lastSyncResult = 'error';
    this.google.nextPollAt = null;
  }

  /** Última rodada terminou em erro, com a conta ainda conectada (7.3). */
  setGoogleError(code: GoogleErrorCode): void {
    this.google.error = { code, at: this.now };
    this.google.lastSyncResult = 'error';
  }

  /** Conflito resolvido pronto, para a tela de status (2.6). */
  addGoogleConflict(options: FakeGoogleConflictOptions = {}): GoogleConflict {
    const calendar = this.calendars.find((item) => item.deletedAt === null);
    const event = this.events.find((item) => item.deletedAt === null);
    const conflict: GoogleConflict = {
      id: this.id(),
      calendarId: options.calendarId ?? calendar?.id ?? this.id(),
      eventId: options.eventId ?? event?.id ?? this.id(),
      googleEventId: options.googleEventId ?? null,
      localUpdatedAt: options.localUpdatedAt ?? this.now - 1_000,
      remoteUpdatedAt: options.remoteUpdatedAt ?? this.now,
      winner: options.winner ?? 'remote',
      reason: options.reason ?? 'both_changed',
      fields: [...(options.fields ?? [])],
      resolvedAt: this.now,
    };
    this.google.conflicts.unshift(conflict);
    return conflict;
  }

  /**
   * Segura o próximo `POST /sync` (estado "sincronizando" na tela). Devolve a função que
   * libera a resposta; sem chamá-la, a chamada fica pendente de propósito.
   */
  holdGoogleSync(): () => void {
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#googleSyncGate = { promise, release };
    return () => {
      if (this.#googleSyncGate?.promise === promise) this.#googleSyncGate = null;
      release();
    };
  }

  /** `GET /integrations/google/status`, derivado do estado acima (5.2). */
  googleStatus(): GoogleStatus {
    return {
      configured: this.google.configured,
      connected: this.google.status === 'connected',
      status: this.google.status,
      accountEmail: this.google.accountEmail,
      connectedAt: this.google.connectedAt,
      scopes: [...this.google.scopes],
      lastSyncAt: this.google.lastSyncAt,
      lastSyncResult: this.google.lastSyncResult,
      error: this.google.error,
      calendars: {
        total: this.google.calendars.length,
        selected: this.google.calendars.filter((item) => item.isSelected).length,
        // O servidor conta `accessRole !== 'owner'` (services/google-accounts.ts): `writer` e
        // `writerWithoutPrivateAccess` também não podem ser escolhidos (REV-3-17).
        readOnly: this.google.calendars.filter((item) => item.accessRole !== 'owner').length,
      },
      pendingPushes: this.google.pendingPushes,
      unsupportedSeries: this.google.unsupportedSeries,
      nextPollAt: this.google.nextPollAt,
    };
  }

  /* ---------- Apoio de Anotações ---------- */

  #record(id: string): FakePageRecord | undefined {
    return this.pages.find((page) => page.id === id);
  }

  #alive(id: string): FakePageRecord | undefined {
    return this.pages.find((page) => page.id === id && page.deletedAt === null);
  }

  #summary(record: FakePageRecord): PageSummary {
    const childCount = this.pages.filter(
      (page) => page.deletedAt === null && page.parentId === record.id,
    ).length;
    return {
      id: record.id,
      parentId: record.parentId,
      title: record.title,
      icon: record.icon,
      coverFileId: record.coverFileId,
      coverColor: record.coverColor,
      position: record.position,
      isFavorite: record.isFavorite,
      isPinned: record.isPinned,
      inboxedAt: record.inboxedAt,
      contentUpdatedAt: record.contentUpdatedAt,
      hasChildren: childCount > 0,
      childCount,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      deletedAt: record.deletedAt,
    };
  }

  #ancestors(record: FakePageRecord): PageAncestor[] {
    const ancestors: PageAncestor[] = [];
    const seen = new Set<string>();
    let cursor = record.parentId;
    while (cursor !== null && ancestors.length < 32 && !seen.has(cursor)) {
      seen.add(cursor);
      const parent = this.#record(cursor);
      if (!parent) break;
      ancestors.unshift({ id: parent.id, title: parent.title, icon: parent.icon });
      cursor = parent.parentId;
    }
    return ancestors;
  }

  #detail(record: FakePageRecord): PageDetail {
    return {
      ...this.#summary(record),
      doc: record.doc,
      revision: record.revision,
      ancestors: this.#ancestors(record),
    };
  }

  #versionSummary(record: FakeVersionRecord): PageVersionSummary {
    return {
      id: record.id,
      pageId: record.pageId,
      title: record.title,
      kind: record.kind,
      label: record.label,
      actorType: record.actorType,
      revision: record.revision,
      size: record.size,
      partial: record.partial,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #versionDetail(record: FakeVersionRecord): PageVersionDetail {
    return { ...this.#versionSummary(record), doc: record.doc, data: record.data };
  }

  #createVersion(
    page: FakePageRecord,
    kind: PageVersionKind,
    label: string | null,
  ): FakeVersionRecord {
    const version: FakeVersionRecord = {
      id: this.id(),
      pageId: page.id,
      title: page.title,
      kind,
      label,
      actorType: 'user',
      revision: page.revision,
      size: new TextEncoder().encode(JSON.stringify(page.doc)).length,
      partial: false,
      createdAt: this.now,
      updatedAt: this.now,
      doc: page.doc,
      data: null,
    };
    this.pageVersions.unshift(version);
    return version;
  }

  /** `[[ ]]` do documento vira linha em `noteLinks`, resolvida só com título único (2.5). */
  #reconcileLinks(pageId: string, doc: EditorDoc): void {
    this.noteLinks = this.noteLinks.filter((link) => link.sourceId !== pageId);
    const alive = this.pages.filter((page) => page.deletedAt === null);
    for (const target of collectWikilinkTargets(doc)) {
      const key = noteTitleKey(target);
      if (key === '') continue;
      const matches = alive.filter((page) => noteTitleKey(page.title) === key);
      const resolved = matches.length === 1 ? matches[0] : undefined;
      this.noteLinks.push({
        id: this.id(),
        sourceId: pageId,
        targetId: resolved?.id ?? null,
        targetTitleKey: key,
        createdAt: this.now,
      });
    }
  }

  #resolvePendingLinks(titleKey: string, pageId: string): void {
    for (const link of this.noteLinks) {
      if (link.targetId === null && link.targetTitleKey === titleKey) link.targetId = pageId;
    }
  }

  #templateSummary(template: FakeOwnTemplate) {
    return {
      ref: template.ref,
      builtin: false,
      name: template.name,
      description: template.description,
      icon: template.icon,
    };
  }

  #templateDetail(ref: string): NoteTemplateDetail | undefined {
    const builtin = FAKE_BUILTIN_TEMPLATES.find((template) => template.ref === ref);
    if (builtin) return { ...builtin, builtin: true, doc: this.emptyDoc() };
    const own = this.noteTemplates.find((template) => template.ref === ref);
    return own ? { ...this.#templateSummary(own), doc: own.doc } : undefined;
  }

  /** Ids da subárvore, incluindo as páginas já na lixeira (para restaurar e purgar). */
  #subtreeIds(rootId: string): string[] {
    const ids: string[] = [];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined || ids.includes(current)) continue;
      const page = this.#record(current);
      if (!page) continue;
      ids.push(current);
      for (const child of this.pages) {
        if (child.parentId === current) queue.push(child.id);
      }
    }
    return ids;
  }

  /* ---------- Apoio de Calendário, Tarefas e Rotinas (fase 2) ---------- */

  #calendarSummary(record: FakeCalendarRecord): Calendar {
    return {
      id: record.id,
      name: record.name,
      palette: record.palette,
      position: record.position,
      isVisible: record.isVisible,
      isDefault: record.isDefault,
      origin: record.origin,
      googleCalendarId: record.googleCalendarId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #aliveCalendar(id: string): FakeCalendarRecord | undefined {
    return this.calendars.find((item) => item.id === id && item.deletedAt === null);
  }

  /** Calendários vivos na ordem da barra lateral (5.2). */
  #calendarList(): Calendar[] {
    return this.calendars
      .filter((item) => item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
      .map((item) => this.#calendarSummary(item));
  }

  #eventRecord(id: string): FakeEventRecord | undefined {
    return this.events.find((item) => item.id === id && item.deletedAt === null);
  }

  #eventSummary(record: FakeEventRecord): EventSummary {
    return {
      id: record.id,
      calendarId: record.calendarId,
      title: record.title,
      allDay: record.allDay,
      startAt: record.startAt,
      endAt: record.endAt,
      startDate: record.startDate,
      endDate: record.endDate,
      timeZone: record.timeZone,
      rrule: record.rrule,
      status: record.status,
      revision: record.revision,
      origin: record.origin,
      pageId: record.pageId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #eventDetail(record: FakeEventRecord): EventDetail {
    return {
      ...this.#eventSummary(record),
      description: record.description,
      location: record.location,
      linkUrl: record.linkUrl,
      travelMinutes: record.travelMinutes,
      reminderMinutes: record.reminderMinutes,
      exceptions: this.#exceptionsOf(record.id),
    };
  }

  #exceptionsOf(eventId: string): EventException[] {
    return this.eventExceptions
      .filter((item) => item.eventId === eventId && item.deletedAt === null)
      .sort((a, b) => a.recurrenceAt - b.recurrenceAt)
      .map((item) => ({
        id: item.id,
        eventId: item.eventId,
        recurrenceAt: item.recurrenceAt,
        kind: item.kind,
        startAt: item.startAt,
        endAt: item.endAt,
        allDay: item.allDay,
        startDate: item.startDate,
        endDate: item.endDate,
        title: item.title,
        description: item.description,
        location: item.location,
        linkUrl: item.linkUrl,
        timeZone: item.timeZone,
        travelMinutes: item.travelMinutes,
        status: item.status,
      }));
  }

  #exceptionAt(eventId: string, recurrenceAt: number): FakeEventExceptionRecord | undefined {
    return this.eventExceptions.find(
      (item) =>
        item.eventId === eventId && item.recurrenceAt === recurrenceAt && item.deletedAt === null,
    );
  }

  /** Cria ou reaproveita a exceção de uma ocorrência (2.1). */
  #upsertException(
    eventId: string,
    recurrenceAt: number,
    kind: 'override' | 'cancelled',
  ): FakeEventExceptionRecord {
    const existing = this.#exceptionAt(eventId, recurrenceAt);
    const record =
      existing ??
      ((): FakeEventExceptionRecord => {
        const created: FakeEventExceptionRecord = {
          id: this.id(),
          eventId,
          recurrenceAt,
          kind,
          startAt: null,
          endAt: null,
          allDay: null,
          startDate: null,
          endDate: null,
          title: null,
          description: null,
          location: null,
          linkUrl: null,
          timeZone: null,
          travelMinutes: null,
          status: null,
          deletedAt: null,
        };
        this.eventExceptions.push(created);
        return created;
      })();
    record.kind = kind;
    // `cancelled` não guarda nenhum campo de override (3.1).
    if (kind === 'cancelled') {
      record.startAt = null;
      record.endAt = null;
      record.allDay = null;
      record.startDate = null;
      record.endDate = null;
      record.title = null;
      record.description = null;
      record.location = null;
      record.linkUrl = null;
      record.timeZone = null;
      record.travelMinutes = null;
      record.status = null;
    }
    return record;
  }

  /**
   * Ocorrências da série dentro de `[from, to)`, já com as exceções aplicadas: cancelada fica
   * de fora, `override` sobrescreve só os campos preenchidos (2.1).
   */
  #occurrences(
    record: FakeEventRecord,
    from: number,
    to: number,
  ): { occurrenceAt: number; start: number; end: number; allDay: boolean; title: string }[] {
    const span = Math.max(1, record.endAt - record.startAt);
    const instants = new Set(
      expandFakeSeries(parseFakeRule(record.rrule), record.startAt, from - span, to),
    );
    // Uma ocorrência movida para dentro da janela pode ter começado fora dela: a exceção
    // entra na conta pelo novo início, como o serviço faz ao carregar as exceções da faixa.
    for (const exception of this.eventExceptions) {
      if (exception.eventId !== record.id || exception.deletedAt !== null) continue;
      if (exception.kind !== 'override') continue;
      const start = exception.startAt ?? exception.recurrenceAt;
      if (start >= from && start < to) instants.add(exception.recurrenceAt);
    }
    const occurrences: {
      occurrenceAt: number;
      start: number;
      end: number;
      allDay: boolean;
      title: string;
    }[] = [];
    for (const occurrenceAt of [...instants].sort((a, b) => a - b)) {
      const exception = this.#exceptionAt(record.id, occurrenceAt);
      if (exception?.kind === 'cancelled') continue;
      const start = exception?.startAt ?? occurrenceAt;
      const end = exception?.endAt ?? start + span;
      if (start >= to || end <= from) continue;
      occurrences.push({
        occurrenceAt,
        start,
        end,
        allDay: exception?.allDay ?? record.allDay,
        title: exception?.title ?? record.title,
      });
    }
    return occurrences;
  }

  /** A ocorrência existe na regra? "Só este" e "este e os próximos" exigem isso (2.10). */
  #isOccurrence(record: FakeEventRecord, occurrence: number): boolean {
    if (record.rrule === null) return occurrence === record.startAt;
    return (
      expandFakeSeries(parseFakeRule(record.rrule), record.startAt, occurrence, occurrence + 1)
        .length > 0
    );
  }

  /** Aplica o retângulo de campos à série: instantes ou datas, mais o resto dos campos. */
  #applyEventPatch(record: FakeEventRecord, patch: FakeEventPatch): string | null {
    if (patch.calendarId !== undefined) {
      if (!this.#aliveCalendar(patch.calendarId)) return 'Calendário não encontrado.';
      record.calendarId = patch.calendarId;
    }
    if (patch.title !== undefined) record.title = patch.title;
    if (patch.description !== undefined) record.description = patch.description;
    if (patch.location !== undefined) record.location = patch.location;
    if (patch.linkUrl !== undefined) record.linkUrl = patch.linkUrl;
    if (patch.timeZone !== undefined) record.timeZone = patch.timeZone;
    if (patch.travelMinutes !== undefined) record.travelMinutes = patch.travelMinutes;
    if (patch.rrule !== undefined) record.rrule = patch.rrule;
    if (patch.reminderMinutes !== undefined) {
      record.reminderMinutes =
        patch.reminderMinutes === null
          ? null
          : [...new Set(patch.reminderMinutes)].sort((a, b) => a - b);
    }
    if (patch.pageId !== undefined) {
      if (patch.pageId !== null && !this.#alive(patch.pageId)) return 'Página não encontrada.';
      record.pageId = patch.pageId;
    }
    if (patch.status !== undefined) record.status = patch.status;
    if (patch.allDay !== undefined) record.allDay = patch.allDay;

    if (patch.startDate !== undefined && patch.endDate !== undefined) {
      const startAt = instantOfDay(patch.startDate);
      const endAt = instantOfDay(patch.endDate);
      if (startAt === null || endAt === null) return 'Data inválida.';
      record.startDate = patch.startDate;
      record.endDate = patch.endDate;
      record.startAt = startAt;
      record.endAt = endAt + DAY_MS;
    } else if (patch.startAt !== undefined && patch.endAt !== undefined) {
      if (patch.endAt <= patch.startAt) return 'O fim precisa ser depois do início.';
      record.startAt = patch.startAt;
      record.endAt = patch.endAt;
      if (record.allDay) {
        record.startDate = dayOf(patch.startAt);
        record.endDate = dayOf(patch.endAt - 1);
      }
    }
    record.updatedAt = this.now;
    record.revision += 1;
    return null;
  }

  /** Campos de evento vindos do corpo de `PATCH`/`move`, sem `baseRevision`/`scope`. */
  #eventPatch(body: unknown, instants: boolean): FakeEventPatch | null {
    if (!isRecord(body)) return null;
    const patch: FakeEventPatch = {};
    const text = (key: string): string | null | undefined => {
      const value = body[key];
      return value === null || typeof value === 'string' ? value : undefined;
    };
    const number = (key: string): number | null | undefined => {
      const value = body[key];
      return value === null || (typeof value === 'number' && Number.isFinite(value))
        ? value
        : undefined;
    };

    const title = text('title');
    if (typeof title === 'string') patch.title = title;
    const description = text('description');
    if (description !== undefined) patch.description = description;
    const location = text('location');
    if (location !== undefined) patch.location = location;
    const linkUrl = text('linkUrl');
    if (linkUrl !== undefined) patch.linkUrl = linkUrl;
    const timeZone = text('timeZone');
    if (typeof timeZone === 'string') patch.timeZone = timeZone;
    const calendarId = text('calendarId');
    if (typeof calendarId === 'string') patch.calendarId = calendarId;
    const pageId = text('pageId');
    if (pageId !== undefined) patch.pageId = pageId;
    const rrule = text('rrule');
    if (rrule !== undefined) patch.rrule = rrule;
    const travelMinutes = number('travelMinutes');
    if (travelMinutes !== undefined) patch.travelMinutes = travelMinutes;

    const allDay = body['allDay'];
    if (typeof allDay === 'boolean') patch.allDay = allDay;
    const status = body['status'];
    if (status === 'confirmed' || status === 'tentative' || status === 'cancelled') {
      patch.status = status;
    }
    const reminderMinutes = body['reminderMinutes'];
    if (reminderMinutes === null) {
      patch.reminderMinutes = null;
    } else if (Array.isArray(reminderMinutes)) {
      if (!reminderMinutes.every((value): value is number => typeof value === 'number'))
        return null;
      patch.reminderMinutes = reminderMinutes;
    }

    // `move` manda `start`/`end`; `PATCH` manda `startAt`/`endAt` ou as datas.
    const startAt = number(instants ? 'start' : 'startAt');
    const endAt = number(instants ? 'end' : 'endAt');
    if (typeof startAt === 'number' && typeof endAt === 'number') {
      if (endAt <= startAt) return null;
      patch.startAt = startAt;
      patch.endAt = endAt;
    }
    const startDate = text('startDate');
    const endDate = text('endDate');
    if (typeof startDate === 'string' && typeof endDate === 'string') {
      if (instantOfDay(startDate) === null || instantOfDay(endDate) === null) return null;
      patch.startDate = startDate;
      patch.endDate = endDate;
    }
    return patch;
  }

  /** Escrita em evento com escopo (2.10): `this` vira exceção, `following` divide a série. */
  #writeEvent(
    record: FakeEventRecord,
    scope: unknown,
    occurrence: number | null,
    patch: FakeEventPatch,
    withActivity = false,
  ): Reply {
    if (scope === 'this' || scope === 'following') {
      if (occurrence === null) {
        return fail(400, 'validation_error', 'Escopo por ocorrência exige occurrence.');
      }
      if (!this.#isOccurrence(record, occurrence)) {
        return fail(400, 'validation_error', 'A ocorrência não pertence à regra.');
      }
    }

    if (scope === 'this') {
      for (const field of THIS_FORBIDDEN_FIELDS) {
        if (patch[field] !== undefined) {
          // Mesma recusa do serviço: o duplo não pode aceitar o que o servidor recusa (REV-2-06).
          return fail(
            400,
            'validation_error',
            'Este campo é da série; altere com o escopo "todos".',
          );
        }
      }
      const before = this.#exceptionAt(record.id, occurrence ?? record.startAt);
      const beforeException = before === undefined ? null : { ...before };
      const beforeRevision = record.revision;
      const exception = this.#upsertException(record.id, occurrence ?? record.startAt, 'override');
      const issue = this.#applyExceptionPatch(exception, patch);
      if (issue !== null) return fail(404, 'not_found', issue);
      // A revisão da série sobe mesmo com a escrita na exceção (`bumpRevision` no serviço).
      record.revision += 1;
      record.updatedAt = this.now;
      if (!withActivity) {
        return ok({ eventId: record.id, revision: record.revision, split: null });
      }
      const entry = this.log(
        'update',
        'event_occurrence',
        `${record.id}:${String(occurrence ?? record.startAt)}`,
        'Ocorrência alterada',
      );
      this.#occurrenceUndo.set(entry.id, {
        eventId: record.id,
        occurrence: occurrence ?? record.startAt,
        exception: beforeException,
        revision: beforeRevision,
      });
      return ok({
        eventId: record.id,
        revision: record.revision,
        split: null,
        activityId: entry.id,
      });
    }

    if (scope === 'following' && occurrence !== null) {
      const span = Math.max(1, record.endAt - record.startAt);
      const dayShift = Math.round((occurrence - record.startAt) / DAY_MS);
      // A série velha termina na véspera da ocorrência de corte; a nova começa nela.
      if (record.rrule !== null) record.rrule = ruleUntil(record.rrule, occurrence - 1);
      record.updatedAt = this.now;
      record.revision += 1;

      const created: FakeEventRecord = {
        ...record,
        id: this.id(),
        rrule: record.rrule === null ? null : ruleWithoutCount(record.rrule),
        startAt: occurrence,
        endAt: occurrence + span,
        startDate: record.startDate === null ? null : shiftDay(record.startDate, dayShift),
        endDate: record.endDate === null ? null : shiftDay(record.endDate, dayShift),
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
      };
      const issue = this.#applyEventPatch(created, patch);
      if (issue !== null) return fail(404, 'not_found', issue);
      this.events.push(created);
      for (const exception of this.eventExceptions) {
        if (exception.eventId === record.id && exception.recurrenceAt >= occurrence) {
          exception.eventId = created.id;
        }
      }
      return ok({
        eventId: created.id,
        revision: created.revision,
        split: { oldEventId: record.id, newEventId: created.id },
      });
    }

    const issue = this.#applyEventPatch(record, patch);
    if (issue !== null) return fail(404, 'not_found', issue);
    return ok({ eventId: record.id, revision: record.revision, split: null });
  }

  /** Campos de uma exceção `override`: nulo herda da série (2.1). */
  #applyExceptionPatch(exception: FakeEventExceptionRecord, patch: FakeEventPatch): string | null {
    if (patch.title !== undefined) exception.title = patch.title;
    if (patch.description !== undefined) exception.description = patch.description;
    if (patch.location !== undefined) exception.location = patch.location;
    if (patch.linkUrl !== undefined) exception.linkUrl = patch.linkUrl;
    if (patch.timeZone !== undefined) exception.timeZone = patch.timeZone;
    if (patch.travelMinutes !== undefined) exception.travelMinutes = patch.travelMinutes;
    if (patch.status !== undefined) exception.status = patch.status;
    if (patch.allDay !== undefined) exception.allDay = patch.allDay;
    if (patch.startAt !== undefined) exception.startAt = patch.startAt;
    if (patch.endAt !== undefined) exception.endAt = patch.endAt;
    if (patch.startDate !== undefined) exception.startDate = patch.startDate;
    if (patch.endDate !== undefined) exception.endDate = patch.endDate;
    if (patch.startDate !== undefined && patch.endDate !== undefined) {
      const startAt = instantOfDay(patch.startDate);
      const endAt = instantOfDay(patch.endDate);
      if (startAt === null || endAt === null) return 'Data inválida.';
      exception.allDay = patch.allDay ?? true;
      exception.startAt = startAt;
      exception.endAt = endAt + DAY_MS;
    }
    return null;
  }

  #taskSummary(record: FakeTaskRecord): TaskSummary {
    return {
      id: record.id,
      title: record.title,
      dueAt: record.dueAt,
      dueDate: record.dueDate,
      priority: record.priority,
      status: record.status,
      completedAt: record.completedAt,
      rrule: record.rrule,
      estimateMinutes: record.estimateMinutes,
      parentId: record.parentId,
      position: record.position,
      pageId: record.pageId,
      lifeAreaId: record.lifeAreaId,
      projectId: record.projectId,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #subtasksOf(taskId: string): FakeTaskRecord[] {
    return this.tasks
      .filter((item) => item.deletedAt === null && item.parentId === taskId)
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
  }

  #taskDetail(record: FakeTaskRecord): TaskDetail {
    return {
      ...this.#taskSummary(record),
      notes: record.notes,
      reminderOffsetMinutes: record.reminderOffsetMinutes,
      tagIds: [...record.tagIds],
      subtasks: this.#subtasksOf(record.id).map((item) => this.#taskSummary(item)),
    };
  }

  #aliveTask(id: string): FakeTaskRecord | undefined {
    return this.tasks.find((item) => item.id === id && item.deletedAt === null);
  }

  /**
   * Lista de uma view (5.3). Ordena por vencimento, prioridade, posição e id; tarefa atrasada
   * só aparece em "Atrasadas" quando está aberta (2.4).
   */
  #tasksInView(
    view: 'today' | 'upcoming' | 'overdue' | 'no_date' | 'all',
    day: string,
    filters: { tagId?: string; pageId?: string; parentId?: string } = {},
  ): FakeTaskRecord[] {
    const start = instantOfDay(day) ?? dayStartOf(this.now);
    const end = start + DAY_MS;
    const candidates = this.tasks.filter((item) => {
      if (item.deletedAt !== null || item.status === 'cancelled') return false;
      // Como o servidor: as listas por data trazem só tarefas abertas; `all` traz todas (2.4).
      if (view !== 'all' && item.status !== 'open') return false;
      if (filters.tagId !== undefined && !item.tagIds.includes(filters.tagId)) return false;
      if (filters.pageId !== undefined && item.pageId !== filters.pageId) return false;
      if (filters.parentId !== undefined) {
        if (item.parentId !== filters.parentId) return false;
      } else if (item.parentId !== null) {
        return false;
      }
      const due = dueOf(item);
      if (view === 'today') return due !== null && due >= start && due < end;
      if (view === 'upcoming') return due !== null && due >= end;
      if (view === 'overdue') return due !== null && due < start && item.status === 'open';
      if (view === 'no_date') return due === null;
      return true;
    });
    return candidates.sort((a, b) => {
      const dueA = dueOf(a);
      const dueB = dueOf(b);
      if (dueA !== dueB) {
        if (dueA === null) return 1;
        if (dueB === null) return -1;
        return dueA - dueB;
      }
      return (
        priorityRank(b.priority) - priorityRank(a.priority) ||
        a.position - b.position ||
        a.id.localeCompare(b.id)
      );
    });
  }

  #routineSummary(record: FakeRoutineRecord): RoutineSummary {
    return {
      id: record.id,
      title: record.title,
      icon: record.icon,
      startTime: record.startTime,
      durationMinutes: record.durationMinutes,
      daysOfWeek: [...record.daysOfWeek],
      reminderOffsetMinutes: record.reminderOffsetMinutes,
      isActive: record.isActive,
      pageId: record.pageId,
      position: record.position,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #stepsOf(routineId: string): FakeRoutineStepRecord[] {
    return this.routineSteps
      .filter((item) => item.routineId === routineId && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #routineDetail(record: FakeRoutineRecord): RoutineDetail {
    return {
      ...this.#routineSummary(record),
      steps: this.#stepsOf(record.id).map((item) => ({
        id: item.id,
        routineId: item.routineId,
        title: item.title,
        durationMinutes: item.durationMinutes,
        position: item.position,
      })),
    };
  }

  #aliveRoutine(id: string): FakeRoutineRecord | undefined {
    return this.routines.find((item) => item.id === id && item.deletedAt === null);
  }

  /**
   * Próxima ocorrência de uma tarefa recorrente a partir de agora (2.4). O servidor recalcula
   * com `nextAfter`; aqui basta o mesmo passo da regra, com `COUNT`/`UNTIL` respeitados.
   */
  #nextDue(record: FakeTaskRecord): number | null {
    const rule = parseFakeRule(record.rrule);
    if (rule === null) return null;
    const base = dueOf(record) ?? this.now;
    let accepted = 0;
    for (const candidate of fakeCandidates(rule, base)) {
      if (rule.until !== null && candidate > rule.until) return null;
      accepted += 1;
      if (rule.count !== null && accepted > rule.count) return null;
      if (candidate > this.now) return candidate;
      if (accepted >= FAKE_RULE_OCCURRENCES) return null;
    }
    return null;
  }

  /** Estado da rotina num dia: cada passo e as contagens (4.5). */
  #dayStatus(record: FakeRoutineRecord, day: string): RoutineDayStatus {
    const steps = this.#stepsOf(record.id).map((item) => {
      const check = this.routineChecks.find(
        (entry) => entry.stepId === item.id && entry.day === day,
      );
      return {
        stepId: item.id,
        title: item.title,
        durationMinutes: item.durationMinutes,
        position: item.position,
        checked: check !== undefined,
        checkedAt: check?.checkedAt ?? null,
      };
    });
    const checked = steps.filter((step) => step.checked).length;
    return {
      routineId: record.id,
      title: record.title,
      icon: record.icon,
      day,
      startTime: record.startTime,
      durationMinutes: record.durationMinutes,
      total: steps.length,
      checked,
      done: steps.length > 0 && checked === steps.length,
      steps,
    };
  }

  #writeCheck(routineId: string, stepId: string, day: string, checked: boolean): RoutineDayStatus {
    const record = this.#aliveRoutine(routineId);
    if (!record) throw new Error('Rotina inexistente no fake.');
    this.routineChecks = this.routineChecks.filter(
      (entry) => !(entry.stepId === stepId && entry.day === day),
    );
    if (checked) {
      this.routineChecks.push({ id: this.id(), routineId, stepId, day, checkedAt: this.now });
    }
    return this.#dayStatus(record, day);
  }

  /* ---------- Apoio de Hábitos, Metas e Roda da Vida (fase 4) ---------- */

  #habitRecord(id: string): FakeHabitRecord | undefined {
    return this.habits.find((item) => item.id === id && item.deletedAt === null);
  }

  #goalRecord(id: string): FakeGoalRecord | undefined {
    return this.goals.find((item) => item.id === id && item.deletedAt === null);
  }

  #lifeAreaName(lifeAreaId: string): string {
    return this.lifeAreas.find((area) => area.id === lifeAreaId)?.name ?? 'Área removida';
  }

  #lifeAreaPosition(lifeAreaId: string): number {
    return (
      this.lifeAreas.find((area) => area.id === lifeAreaId)?.position ?? Number.MAX_SAFE_INTEGER
    );
  }

  #habitSummary(record: FakeHabitRecord): Habit {
    return {
      id: record.id,
      title: record.title,
      icon: record.icon,
      lifeAreaId: record.lifeAreaId,
      kind: record.kind,
      target: record.target,
      unit: record.unit,
      step: record.step,
      frequency: record.frequency,
      daysOfWeek: record.daysOfWeek === null ? null : [...record.daysOfWeek],
      timesPerWeek: record.timesPerWeek,
      reminderTime: record.reminderTime,
      startDay: record.startDay,
      archivedAt: record.archivedAt,
      pageId: record.pageId,
      position: record.position,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #habitValue(habitId: string, day: string): number {
    return this.habitLogs.find((item) => item.habitId === habitId && item.day === day)?.value ?? 0;
  }

  #habitDone(record: FakeHabitRecord, value: number): boolean {
    if (record.kind === 'check') return value >= 1;
    return record.target !== null && value >= record.target;
  }

  /** Agendado no dia: `daily` sempre, `weekdays` nos dias marcados, `weekly` todo dia (2.4). */
  #habitScheduled(record: FakeHabitRecord, day: string): boolean {
    if (instantOfDay(day) === null) return false;
    if (day < record.startDay) return false;
    if (record.archivedAt !== null && day > dayOf(record.archivedAt)) return false;
    if (record.frequency === 'weekdays') return (record.daysOfWeek ?? []).includes(weekdayOf(day));
    return true;
  }

  /** Progresso da semana corrente, na unidade da frequência (2.5). */
  #habitWeek(record: FakeHabitRecord, day: string): HabitWeekProgress {
    const start = shiftDay(day, -weekdayOf(day));
    let done = 0;
    for (let index = 0; index < 7; index += 1) {
      const current = shiftDay(start, index);
      if (!this.#habitScheduled(record, current)) continue;
      if (this.#habitDone(record, this.#habitValue(record.id, current))) done += 1;
    }
    const target =
      record.frequency === 'weekly'
        ? (record.timesPerWeek ?? 1)
        : record.frequency === 'weekdays'
          ? Math.max(1, record.daysOfWeek?.length ?? 1)
          : 7;
    return { done: Math.min(done, 7), target };
  }

  #habitTodayItem(record: FakeHabitRecord, day: string): HabitTodayItem {
    const value = this.#habitValue(record.id, day);
    return {
      habitId: record.id,
      title: record.title,
      icon: record.icon,
      lifeAreaId: record.lifeAreaId,
      kind: record.kind,
      unit: record.unit,
      step: record.step,
      frequency: record.frequency,
      day,
      value,
      target: record.target,
      done: this.#habitDone(record, value),
      week: this.#habitWeek(record, day),
      position: record.position,
      revision: record.revision,
    };
  }

  #habitLogResult(record: FakeHabitRecord, day: string): HabitLogResult {
    const value = this.#habitValue(record.id, day);
    return {
      habitId: record.id,
      day,
      value,
      target: record.target,
      done: this.#habitDone(record, value),
      week: this.#habitWeek(record, day),
    };
  }

  /**
   * Período fechado (`from`..`to`) como no serviço: recorte em `start_day`, hoje e o dia do
   * arquivamento; soma de valores e taxa. Em `weekly`, a taxa é proporcional por semana
   * (`times_per_week × dias cobertos ÷ 7`), como em `completionRate` (2.5); a semana do fake
   * começa no domingo, que é o padrão de `weekStartsOn`.
   */
  #habitPeriod(record: FakeHabitRecord, from: string, to: string): HabitPeriod {
    const today = dayOf(this.now);
    const archived = record.archivedAt === null ? null : dayOf(record.archivedAt);
    const start = from > record.startDay ? from : record.startDay;
    const upTo = to < today ? to : today;
    const end = archived !== null && archived < upTo ? archived : upTo;
    if (start > end) {
      return { from, to, value: 0, scheduled: 0, done: 0, rate: 0 };
    }

    if (record.frequency === 'weekly') {
      const target = record.timesPerWeek ?? 7;
      let weight = 0;
      let achieved = 0;
      let value = 0;
      let weekStart = shiftDay(start, -weekdayOf(start));
      while (weekStart <= end) {
        const weekFrom = weekStart > start ? weekStart : start;
        const weekEnd = shiftDay(weekStart, 6);
        const weekTo = weekEnd < end ? weekEnd : end;
        const covered = daysBetweenDays(weekFrom, weekTo) + 1;
        const proportionalTarget = (target * covered) / 7;
        let doneDays = 0;
        for (let day = weekFrom; day <= weekTo; day = shiftDay(day, 1)) {
          const dayValue = this.#habitValue(record.id, day);
          value += dayValue;
          if (this.#habitDone(record, dayValue)) doneDays += 1;
        }
        weight += proportionalTarget;
        achieved += Math.min(doneDays, proportionalTarget);
        weekStart = shiftDay(weekStart, 7);
      }
      return {
        from,
        to,
        value: Math.round(value * 1_000) / 1_000,
        scheduled: Math.round(weight),
        done: Math.round(achieved),
        rate: weight === 0 ? 0 : Math.min(1, achieved / weight),
      };
    }

    let value = 0;
    let scheduled = 0;
    let done = 0;
    for (let day = start; day <= end; day = shiftDay(day, 1)) {
      const dayValue = this.#habitValue(record.id, day);
      value += dayValue;
      if (!this.#habitScheduled(record, day)) continue;
      scheduled += 1;
      if (this.#habitDone(record, dayValue)) done += 1;
    }
    return {
      from,
      to,
      value: Math.round(value * 1_000) / 1_000,
      scheduled,
      done,
      rate: scheduled === 0 ? 0 : done / scheduled,
    };
  }

  /**
   * Sequência atual e recorde na unidade da frequência (2.5 e REV-4-19). O fake percorre todo o
   * histórico (`start_day` até o dia pedido), como o servidor, que lê o histórico inteiro só
   * para a sequência e o recorde.
   */
  #habitStreak(record: FakeHabitRecord, to: string): HabitStats['streak'] {
    const first = record.startDay;

    if (record.frequency === 'weekly') {
      const target = record.timesPerWeek ?? 1;
      const weekStart = (day: string): string => shiftDay(day, -weekdayOf(day));
      const doneInWeek = (start: string): number => {
        let done = 0;
        for (let index = 0; index < 7; index += 1) {
          const day = shiftDay(start, index);
          if (this.#habitDone(record, this.#habitValue(record.id, day))) done += 1;
        }
        return done;
      };
      const firstWeek = weekStart(first);
      const lastWeek = weekStart(to);
      let best = 0;
      let run = 0;
      for (let start = firstWeek; start <= lastWeek; start = shiftDay(start, 7)) {
        if (doneInWeek(start) >= target) {
          run += 1;
          best = Math.max(best, run);
        } else {
          run = 0;
        }
      }
      let current = 0;
      let cursor = lastWeek;
      while (cursor >= firstWeek) {
        if (doneInWeek(cursor) >= target) current += 1;
        // A semana corrente ainda pode fechar: não quebra enquanto não terminar (2.5).
        else if (cursor !== lastWeek) break;
        cursor = shiftDay(cursor, -7);
      }
      return { unit: 'week', current, best };
    }

    let best = 0;
    let run = 0;
    for (let day = first; day <= to; day = shiftDay(day, 1)) {
      if (!this.#habitScheduled(record, day)) continue;
      if (this.#habitDone(record, this.#habitValue(record.id, day))) {
        run += 1;
        best = Math.max(best, run);
      } else {
        run = 0;
      }
    }
    let current = 0;
    let cursor = to;
    // Hoje que ainda não foi cumprido não quebra: a sequência é a que termina ontem (2.5).
    if (
      this.#habitScheduled(record, to) &&
      !this.#habitDone(record, this.#habitValue(record.id, to))
    ) {
      cursor = shiftDay(to, -1);
    }
    while (cursor >= first) {
      if (this.#habitScheduled(record, cursor)) {
        if (this.#habitDone(record, this.#habitValue(record.id, cursor))) current += 1;
        else break;
      }
      cursor = shiftDay(cursor, -1);
    }
    return { unit: 'day', current, best };
  }

  /** Série por balde (`day`, `week` ou `month`), somando valor e contando agendados (4.1). */
  #habitSeries(
    record: FakeHabitRecord,
    from: string,
    to: string,
    bucket: HabitStatsBucket,
  ): HabitSeriesPoint[] {
    const buckets = new Map<
      string,
      { key: string; from: string; to: string; value: number; scheduled: number; done: number }
    >();
    for (let day = from; day <= to; day = shiftDay(day, 1)) {
      const key = bucket === 'day' ? day : bucket === 'week' ? isoWeekKey(day) : day.slice(0, 7);
      const entry = buckets.get(key) ?? {
        key,
        from: day,
        to: day,
        value: 0,
        scheduled: 0,
        done: 0,
      };
      entry.to = day;
      const value = this.#habitValue(record.id, day);
      entry.value += value;
      if (this.#habitScheduled(record, day)) {
        entry.scheduled += 1;
        if (this.#habitDone(record, value)) entry.done += 1;
      }
      buckets.set(key, entry);
    }
    return [...buckets.values()].map((entry) => ({
      ...entry,
      rate: entry.scheduled === 0 ? 0 : entry.done / entry.scheduled,
    }));
  }

  /** `GET /habits/:id/stats` no fake: calor determinístico e contas simples, sem domínio. */
  #habitStats(
    record: FakeHabitRecord,
    query: { from: string; to: string; bucket: HabitStatsBucket },
  ): HabitStats {
    const heatmap: HabitHeatDay[] = [];
    const heatStart = shiftDay(query.to, -(HABIT_HEATMAP_DAYS - 1));
    for (let index = 0; index < HABIT_HEATMAP_DAYS; index += 1) {
      const day = shiftDay(heatStart, index);
      const value = this.#habitValue(record.id, day);
      heatmap.push({ day, value, level: heatLevel(record.kind, record.target, value) });
    }

    const period = this.#habitPeriod(record, query.from, query.to);
    // Taxas das janelas do fim da janela pedida (2.5 e 5.1), como o servidor devolve: a tela
    // não agrega e, como ela pede `to = hoje`, as janelas são as correntes.
    const today = dayOf(this.now);
    const anchor = query.to < today ? query.to : today;
    const weekStart = shiftDay(anchor, -weekdayOf(anchor));
    const rates: HabitStats['rates'] = {
      week: this.#habitPeriod(record, weekStart, anchor),
      month: this.#habitPeriod(record, `${anchor.slice(0, 7)}-01`, anchor),
      year: this.#habitPeriod(record, `${anchor.slice(0, 4)}-01-01`, anchor),
    };
    const previousTo = shiftDay(query.from, -1);
    const previousFrom = shiftDay(query.from, -(daysBetweenDays(query.from, query.to) + 1));
    let comparison: HabitComparison | null = null;
    if (previousFrom >= record.startDay) {
      const previous = this.#habitPeriod(record, previousFrom, previousTo);
      comparison = {
        current: period,
        previous,
        rateDelta: period.rate - previous.rate,
        valueDelta: period.value - previous.value,
      };
    }

    return {
      habitId: record.id,
      from: query.from,
      to: query.to,
      bucket: query.bucket,
      heatmap,
      streak: this.#habitStreak(record, query.to),
      period,
      rates,
      series: this.#habitSeries(record, query.from, query.to, query.bucket),
      comparison,
    };
  }

  #goalMilestonesOf(goalId: string): FakeGoalMilestoneRecord[] {
    return this.goalMilestones
      .filter((item) => item.goalId === goalId && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #goalCheckinsOf(goalId: string): FakeGoalCheckinRecord[] {
    return this.goalCheckins
      .filter((item) => item.goalId === goalId && item.deletedAt === null)
      .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt - b.createdAt);
  }

  /** Valor atual de uma meta numérica (2.6): último check-in ou `start_value` + métrica. */
  #goalCurrentValue(record: FakeGoalRecord, checkins: readonly FakeGoalCheckinRecord[]): number {
    const start = record.startValue ?? 0;
    if (record.source === 'habit' && record.habitId !== null) {
      const habit = this.habits.find((item) => item.id === record.habitId);
      if (habit === undefined) return start;
      const logs = this.habitLogs.filter(
        (item) => item.habitId === habit.id && item.day >= record.startDay,
      );
      const metric =
        record.habitMetric === 'days'
          ? logs.filter((item) => this.#habitDone(habit, item.value)).length
          : logs.reduce((sum, item) => sum + item.value, 0);
      return start + metric;
    }
    // Fonte `manual` (2.6 e REV-4-13): vale o último por `day` e, no mesmo dia, por
    // `created_at` — não o último criado em qualquer dia.
    const last = [...checkins]
      .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt - b.createdAt)
      .at(-1);
    return last?.value ?? start;
  }

  /** Meta lê um hábito removido logicamente? A meta continua com os registros até a exclusão. */
  #goalHabitRemoved(record: FakeGoalRecord): boolean {
    if (record.source !== 'habit' || record.habitId === null) return false;
    const habit = this.habits.find((item) => item.id === record.habitId);
    return habit !== undefined && habit.deletedAt !== null;
  }

  #goalStatus(record: FakeGoalRecord, percent: number, today: string): GoalStatus {
    if (record.completedAt !== null || percent >= 100) return 'completed';
    if (record.dueDay === null) return 'no_due';
    if (record.dueDay < today) return 'behind';
    if (record.kind === 'numeric' && record.startValue !== null && record.targetValue !== null) {
      const span = daysBetweenDays(record.startDay, record.dueDay);
      const elapsed = Math.max(0, daysBetweenDays(record.startDay, today));
      const ideal = span <= 0 ? 100 : Math.min(100, (elapsed / span) * 100);
      // Mais de cinco pontos abaixo do ritmo ideal é "atrasada" (2.6).
      if (percent < ideal - 5) return 'behind';
    }
    return 'on_track';
  }

  /** `GET /goals/:id/progress` no fake: série real, reta ideal, projeção e status (2.6). */
  #goalProgressOf(record: FakeGoalRecord): GoalProgress {
    const today = dayOf(this.now);
    const checkins = this.#goalCheckinsOf(record.id);
    const milestones = this.#goalMilestonesOf(record.id);

    let currentValue: number;
    if (record.kind === 'boolean') currentValue = record.completedAt === null ? 0 : 1;
    else if (record.kind === 'milestones') {
      currentValue = milestones.filter((item) => item.doneAt !== null).length;
    } else currentValue = this.#goalCurrentValue(record, checkins);

    let percent: number;
    if (record.kind === 'boolean') percent = currentValue >= 1 ? 100 : 0;
    else if (record.kind === 'milestones') {
      percent = milestones.length === 0 ? 0 : (currentValue / milestones.length) * 100;
    } else {
      percent = percentBetween(currentValue, record.startValue ?? 0, record.targetValue ?? 0);
    }

    const habitLogs =
      record.source === 'habit' && record.habitId !== null
        ? this.habitLogs.filter(
            (item) => item.habitId === record.habitId && item.day >= record.startDay,
          )
        : [];
    const real: GoalProgress['real'] =
      record.kind === 'numeric'
        ? record.source === 'habit'
          ? [...habitLogs]
              .sort((a, b) => a.day.localeCompare(b.day))
              .map((item) => ({ day: item.day, value: item.value }))
          : checkins.map((item) => ({ day: item.day, value: item.value }))
        : [];

    const ideal: GoalProgress['ideal'] =
      record.kind === 'numeric' &&
      record.startValue !== null &&
      record.targetValue !== null &&
      record.dueDay !== null
        ? [
            { day: record.startDay, value: record.startValue },
            { day: record.dueDay, value: record.targetValue },
          ]
        : [];

    let projection: GoalProgress['projection'] = null;
    if (record.kind === 'numeric' && record.startValue !== null && record.targetValue !== null) {
      const elapsed = daysBetweenDays(record.startDay, today);
      const remaining = record.targetValue - currentValue;
      const speed = elapsed <= 0 ? 0 : (currentValue - record.startValue) / elapsed;
      if (speed > 0 && remaining > 0) {
        projection = {
          day: shiftDay(today, Math.ceil(remaining / speed)),
          value: record.targetValue,
        };
      }
    }

    return {
      goalId: record.id,
      currentValue,
      percent,
      status: this.#goalStatus(record, percent, today),
      habitRemoved: this.#goalHabitRemoved(record),
      real,
      ideal,
      projection,
    };
  }

  #goalSummary(record: FakeGoalRecord): Goal {
    const progress = this.#goalProgressOf(record);
    return {
      id: record.id,
      title: record.title,
      description: record.description,
      lifeAreaId: record.lifeAreaId,
      kind: record.kind,
      unit: record.unit,
      startValue: record.startValue,
      targetValue: record.targetValue,
      source: record.source,
      habitId: record.habitId,
      habitMetric: record.habitMetric,
      startDay: record.startDay,
      dueDay: record.dueDay,
      completedAt: record.completedAt,
      archivedAt: record.archivedAt,
      pageId: record.pageId,
      position: record.position,
      revision: record.revision,
      habitRemoved: this.#goalHabitRemoved(record),
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      progress: {
        currentValue: progress.currentValue,
        percent: progress.percent,
        status: progress.status,
      },
    };
  }

  #goalDetail(record: FakeGoalRecord): GoalDetail {
    return {
      ...this.#goalSummary(record),
      milestones: this.#goalMilestonesOf(record.id).map((item) => ({
        id: item.id,
        goalId: item.goalId,
        title: item.title,
        dueDay: item.dueDay,
        doneAt: item.doneAt,
        position: item.position,
      })),
      checkins: this.#goalCheckinsOf(record.id).map((item) => ({
        id: item.id,
        goalId: item.goalId,
        day: item.day,
        value: item.value,
        note: item.note,
        createdAt: item.createdAt,
      })),
    };
  }

  /** `GET /life-wheel` e `PUT /life-wheel/:month`: notas do mês na ordem das áreas (2.7). */
  #lifeWheelMonth(month: string): LifeWheelMonth {
    const scores = this.lifeWheelScores
      .filter((item) => item.month === month)
      .sort(
        (a, b) =>
          this.#lifeAreaPosition(a.lifeAreaId) - this.#lifeAreaPosition(b.lifeAreaId) ||
          a.lifeAreaId.localeCompare(b.lifeAreaId),
      )
      .map((item) => ({
        lifeAreaId: item.lifeAreaId,
        lifeAreaName: this.#lifeAreaName(item.lifeAreaId),
        score: item.score,
        note: item.note,
      }));
    return { month, scores };
  }

  /** Identidade visual das fontes do feed (7.4). */
  #agendaSources(): AgendaSource[] {
    return [
      { id: 'events', label: 'Eventos', icon: 'calendar-days', palettes: [...CALENDAR_PALETTES] },
      { id: 'tasks', label: 'Tarefas', icon: 'square-check', palettes: ['green'] },
      { id: 'routines', label: 'Rotinas', icon: 'list-checks', palettes: ['orange'] },
      { id: 'reminders', label: 'Lembretes', icon: 'alarm-clock', palettes: ['violet'] },
      // Fase 4, I1: hábito é fonte própria, sempre na cor da área de Metas e Hábitos.
      { id: 'habits', label: 'Hábitos', icon: 'list-checks', palettes: ['orange'] },
    ];
  }

  /** Itens de evento da janela, com a paleta do calendário. */
  #eventFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const record of this.events) {
      if (record.deletedAt !== null) continue;
      const calendar = this.#aliveCalendar(record.calendarId);
      if (calendar === undefined) continue;
      for (const occurrence of this.#occurrences(record, from, to)) {
        items.push({
          kind: 'event',
          id: record.id,
          occurrenceAt: occurrence.occurrenceAt,
          title: occurrence.title,
          start: occurrence.start,
          end: occurrence.end,
          allDay: occurrence.allDay,
          timeZone: record.timeZone,
          palette: calendar.palette,
          icon: 'calendar-days',
          sourceId: calendar.id,
          navigable: true,
          meta: {
            eventId: record.id,
            calendarId: calendar.id,
            origin: record.origin,
            ...(record.travelMinutes === null ? {} : { travelMinutes: record.travelMinutes }),
            ...(record.linkUrl === null ? {} : { link: record.linkUrl }),
          },
        });
      }
    }
    return items;
  }

  /** Itens de tarefa com prazo: dia inteiro para `dueDate`, bloco curto para `dueAt`. */
  #taskFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const record of this.tasks) {
      if (record.deletedAt !== null || record.status === 'cancelled') continue;
      const due = dueOf(record);
      if (due === null) continue;
      const allDay = record.dueAt === null;
      const start = allDay ? dayStartOf(due) : due;
      const end = allDay
        ? start + DAY_MS
        : due + Math.max(1, record.estimateMinutes ?? 30) * 60_000;
      if (start >= to || end <= from) continue;
      items.push({
        kind: 'task',
        id: record.id,
        occurrenceAt: due,
        title: record.title,
        start,
        end,
        allDay,
        timeZone: 'UTC',
        palette: 'green',
        icon: 'square-check',
        sourceId: null,
        navigable: true,
        meta: {
          status: record.status === 'done' ? 'done' : 'open',
          priority: record.priority,
          taskId: record.id,
          pageId: record.pageId,
        },
      });
    }
    return items;
  }

  /** Itens de rotina: um bloco por dia em que a rotina é ativa (2.5). */
  #routineFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const record of this.routines) {
      if (record.deletedAt !== null || !record.isActive) continue;
      const [hours = 0, minutes = 0] = record.startTime.split(':').map(Number);
      for (let dayStart = dayStartOf(from); dayStart < to; dayStart += DAY_MS) {
        const day = dayOf(dayStart);
        if (!record.daysOfWeek.includes(weekdayOf(day))) continue;
        const start = dayStart + (hours * 60 + minutes) * 60_000;
        const end = start + record.durationMinutes * 60_000;
        if (start >= to || end <= from) continue;
        const status = this.#dayStatus(record, day);
        items.push({
          kind: 'routine',
          id: record.id,
          occurrenceAt: start,
          title: record.title,
          start,
          end,
          allDay: false,
          timeZone: 'UTC',
          palette: 'orange',
          icon: 'list-checks',
          sourceId: null,
          navigable: true,
          meta: {
            routineId: record.id,
            checkedSteps: status.checked,
            totalSteps: status.total,
          },
        });
      }
    }
    return items;
  }

  /** Lembretes avulsos e de bloco de nota; os presos a item não viram item (2.6). */
  #reminderFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const reminder of this.reminders) {
      const standalone = reminder.entityType === null;
      if (!standalone && reminder.entityType !== 'page') continue;
      if (reminder.dueAt < from || reminder.dueAt >= to) continue;
      // Mesmo `link` que o servidor monta (2.14/QA-2-08): avulso abre o cartão da Início;
      // de nota abre a nota, no bloco quando tem.
      const blockId = standalone ? null : (reminder.blockId ?? null);
      const link = standalone
        ? `/?lembrete=${encodeURIComponent(reminder.id)}`
        : reminder.entityId === null
          ? null
          : `/anotacoes/${encodeURIComponent(reminder.entityId)}${
              blockId === null ? '' : `#b-${encodeURIComponent(blockId)}`
            }`;
      items.push({
        kind: 'reminder',
        id: reminder.id,
        occurrenceAt: reminder.dueAt,
        title: reminder.title,
        start: reminder.dueAt,
        end: reminder.dueAt + 30 * 60_000,
        allDay: false,
        timeZone: 'UTC',
        palette: 'violet',
        icon: 'alarm-clock',
        sourceId: null,
        navigable: true,
        meta: {
          pageId: standalone ? null : reminder.entityId,
          blockId,
          link,
        },
      });
    }
    return items;
  }

  /**
   * Itens de hábito (fase 4, 2.8 e I1): um por hábito **agendado** no dia, de dia inteiro, com
   * o valor do dia, a meta, a unidade e o cumprido em `meta` — o mesmo que o provedor do
   * domínio monta. A varredura é por dia, como a do provedor.
   */
  #habitFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (let dayStart = dayStartOf(from); dayStart < to; dayStart += DAY_MS) {
      const day = dayOf(dayStart);
      const start = dayStart;
      const end = dayStart + DAY_MS;
      if (start >= to || end <= from) continue;
      for (const record of this.habits) {
        if (record.deletedAt !== null || !this.#habitScheduled(record, day)) continue;
        const value = this.#habitValue(record.id, day);
        items.push({
          kind: 'habit',
          id: record.id,
          occurrenceAt: start,
          title: record.title,
          start,
          end,
          allDay: true,
          // O dia inteiro anda com o próprio dia (UTC no fake, como tarefa e rotina).
          timeZone: 'UTC',
          palette: 'orange',
          icon: 'list-checks',
          sourceId: null,
          navigable: true,
          meta: {
            habitId: record.id,
            value,
            target: record.target,
            unit: record.unit,
            done: this.#habitDone(record, value),
          },
        });
      }
    }
    return items;
  }

  /**
   * Feed da janela (5.1): junta as fontes, ordena por `(start, id)` e pagina por cursor.
   * A validação de janela e de fontes repete o serviço, para a tela receber os mesmos erros.
   */
  #agendaFeed(query: URLSearchParams): Reply {
    const from = Number(query.get('from') ?? '');
    const to = Number(query.get('to') ?? '');
    const parsed = agendaFeedQuerySchema.safeParse({
      from,
      to,
      ...(query.get('sources') === null ? {} : { sources: query.get('sources') ?? '' }),
      ...(query.get('cursor') === null ? {} : { cursor: query.get('cursor') ?? '' }),
      ...(query.get('limit') === null ? {} : { limit: query.get('limit') ?? '' }),
    });
    if (!parsed.success) return fail(400, 'validation_error', 'Intervalo do feed inválido.');
    const sources = parsed.data.sources ?? ['events', 'tasks', 'routines', 'reminders', 'habits'];
    const wanted = new Set(sources);
    const items: AgendaOccurrence[] = [
      ...(wanted.has('events') ? this.#eventFeedItems(from, to) : []),
      ...(wanted.has('tasks') ? this.#taskFeedItems(from, to) : []),
      ...(wanted.has('routines') ? this.#routineFeedItems(from, to) : []),
      ...(wanted.has('reminders') ? this.#reminderFeedItems(from, to) : []),
      ...(wanted.has('habits') ? this.#habitFeedItems(from, to) : []),
    ].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));

    const limit = Math.max(1, parsed.data.limit);
    const start = Math.max(0, Number(parsed.data.cursor ?? '0'));
    const page = items.slice(start, start + limit);
    const next = start + limit;
    return ok({
      items: page,
      truncated: false,
      nextCursor: next < items.length ? String(next) : null,
    });
  }

  /** Troca o `fetch` global por este servidor. O `vi.unstubAllGlobals()` do setup desfaz. */
  install(): this {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      this.#fetch(input, init),
    );
    return this;
  }

  #fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input), ORIGIN);
    const method = (init.method ?? 'GET').toUpperCase();
    const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
    const rawBody = typeof init.body === 'string' ? init.body : undefined;
    let body: unknown;
    try {
      if (rawBody !== undefined) body = JSON.parse(rawBody);
    } catch {
      body = undefined;
    }
    const headers = new Headers(init.headers);
    const call: FakeCall = {
      method,
      path,
      query: url.searchParams,
      headers,
      credentials: init.credentials,
      rawBody,
      body,
    };
    this.calls.push(call);
    if (this.offline) return Promise.reject(new TypeError('Failed to fetch'));

    // "Sincronizando": a resposta de `POST /sync` só sai quando o teste liberar o portão.
    const gate = this.#googleSyncGate;
    if (method === 'POST' && path === '/integrations/google/sync' && gate !== null) {
      return gate.promise.then(() =>
        this.#reply(method, path, url, body, headers, init.body, call),
      );
    }
    return Promise.resolve(this.#reply(method, path, url, body, headers, init.body, call));
  }

  #reply(
    method: string,
    path: string,
    url: URL,
    body: unknown,
    headers: Headers,
    requestBody: RequestInit['body'],
    call: FakeCall,
  ): Response {
    const reply = this.#route(method, path, url.searchParams, body, headers, requestBody, call);
    return new Response(reply.raw ? reply.raw.text : JSON.stringify(reply.body), {
      status: reply.status,
      headers: {
        'Content-Type': reply.raw ? reply.raw.contentType : 'application/json',
        ...reply.headers,
      },
    });
  }

  #password(body: unknown): Reply | null {
    if (this.retryAfterSeconds !== null) {
      return fail(429, 'rate_limited', 'Muitas tentativas. Aguarde antes de tentar de novo.', {
        'Retry-After': String(this.retryAfterSeconds),
      });
    }
    if (textOf(body, 'password') !== FAKE_PASSWORD) {
      return fail(401, 'unauthorized', 'Não foi possível autenticar.');
    }
    return null;
  }

  #session(): Reply {
    return ok({ expiresAt: this.now + 7 * 86_400_000, locked: this.locked });
  }

  #route(
    method: string,
    path: string,
    query: URLSearchParams,
    body: unknown,
    headers: Headers,
    requestBody: RequestInit['body'],
    call: FakeCall,
  ): Reply {
    const route = `${method} ${path}`;
    const forced = this.forced.get(route);
    if (forced) return forced;
    const conditional = this.forcedWhen.get(route)?.find((entry) => entry.when(call));
    if (conditional) return conditional.reply;

    if (method !== 'GET' && headers.get('X-Cupula-Request') !== '1') {
      return fail(403, 'forbidden', 'Requisição recusada.');
    }

    if (route === 'GET /status') return ok(this.status());
    if (route === 'POST /auth/setup') {
      if (this.state !== 'uninitialized') return fail(409, 'invalid_state', 'Já configurada.');
      this.state = 'open';
      this.authenticated = true;
      return this.#session();
    }
    if (route === 'POST /auth/login') {
      const denied = this.#password(body);
      if (denied) return denied;
      this.state = 'open';
      this.authenticated = true;
      this.locked = false;
      return this.#session();
    }

    if (!this.authenticated) return fail(401, 'unauthorized', 'Sessão inválida ou expirada.');
    if (route === 'POST /auth/logout') {
      this.authenticated = false;
      this.locked = false;
      return ok({ ok: true });
    }
    if (route === 'POST /auth/unlock') {
      const denied = this.#password(body);
      if (denied) return denied;
      this.locked = false;
      return this.#session();
    }
    if (this.locked) return fail(423, 'locked', 'Sessão bloqueada.');

    if (route === 'POST /auth/lock') {
      this.locked = true;
      return ok({ ok: true });
    }
    if (route === 'POST /auth/change-password') {
      if (textOf(body, 'currentPassword') !== FAKE_PASSWORD) {
        return fail(401, 'unauthorized', 'Não foi possível autenticar.');
      }
      return ok({ ok: true });
    }

    if (route === 'GET /settings') return ok(this.settings);
    if (route === 'PATCH /settings') {
      // A senha não faz parte das preferências: sai antes de montar o resultado.
      const patch = isRecord(body)
        ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'password'))
        : {};
      const backup = isRecord(patch.backup) ? patch.backup : {};
      // O bloco `calendar` é parcial no PATCH e volta completo no GET: mescla como o servidor.
      const calendar = isRecord(patch.calendar) ? patch.calendar : {};
      // Como o servidor: caminho de rede é recusado, e trocar a pasta exige a senha.
      if (typeof backup.dir === 'string' && backup.dir.startsWith('\\\\')) {
        return fail(400, 'validation_error', 'A pasta de backup precisa ser um caminho absoluto.');
      }
      if (backup.dir !== undefined && backup.dir !== this.settings.backup.dir) {
        if (!isRecord(body) || body.password === undefined) {
          return fail(403, 'forbidden', 'Confirme a senha mestra para trocar a pasta de backup.');
        }
        const denied = this.#password(body);
        if (denied) return denied;
      }
      this.settings = settingsSchema.parse({
        ...this.settings,
        ...patch,
        backup: { ...this.settings.backup, ...backup },
        calendar: { ...this.settings.calendar, ...calendar },
      });
      return ok(this.settings);
    }

    if (route === 'GET /reminders') {
      const statuses = (query.get('status') ?? '').split(',').filter(Boolean);
      const open = this.reminders.filter(
        (item) => statuses.length === 0 || statuses.includes(item.status),
      );
      const limit = Math.max(1, Number(query.get('limit') ?? '20'));
      const start = Number(query.get('cursor') ?? '0');
      const items = open.slice(start, start + limit);
      const next = start + limit;
      return ok({ items, nextCursor: next < open.length ? String(next) : null });
    }
    if (route === 'POST /reminders') {
      const dueAt = isRecord(body) && typeof body.dueAt === 'number' ? body.dueAt : this.now;
      const reminder = this.addReminder(textOf(body, 'title'), dueAt);
      this.log('create', 'reminder', reminder.id, 'Lembrete criado');
      return ok(reminder, 201);
    }
    const reminderId = /^\/reminders\/([^/]+)$/.exec(path)?.[1];
    if (reminderId !== undefined) {
      const reminder = this.reminders.find((item) => item.id === reminderId);
      if (!reminder) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(reminder, isRecord(body) ? body : {});
        this.log('update', 'reminder', reminder.id, 'Lembrete alterado');
        return ok(reminder);
      }
      if (method === 'DELETE') {
        this.reminders = this.reminders.filter((item) => item.id !== reminderId);
        this.log('delete', 'reminder', reminder.id, 'Lembrete excluído');
        return ok({ ok: true });
      }
    }

    /* ---------- Anotações: páginas (seção 5.1) ---------- */

    if (route === 'GET /pages') {
      const parentId = query.get('parentId');
      if (parentId !== null && !this.#alive(parentId)) {
        return fail(404, 'not_found', 'Página mãe não encontrada.');
      }
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.parentId === parentId)
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/favorites') {
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.isFavorite)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/recent') {
      const limit = Math.max(1, Number(query.get('limit') ?? '20'));
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.contentUpdatedAt !== null)
        .sort((a, b) => (b.contentUpdatedAt ?? 0) - (a.contentUpdatedAt ?? 0))
        .slice(0, limit)
        .map((page) => this.#summary(page));
      return ok({ items, nextCursor: null });
    }
    if (route === 'GET /pages/inbox') {
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.inboxedAt !== null)
        .sort((a, b) => (b.inboxedAt ?? 0) - (a.inboxedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/trash') {
      const items = this.pages
        .filter((page) => page.deletedAt !== null)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/graph') {
      const taggedId = query.get('tagId');
      if (taggedId !== null) {
        // O fake não liga tags a páginas: com filtro por tag, o grafo vem vazio.
        return ok({ nodes: [], edges: [], truncated: false });
      }
      const aliveIds = new Set(
        this.pages.filter((page) => page.deletedAt === null).map((page) => page.id),
      );
      const allEdges = this.noteLinks.filter(
        (link) =>
          link.targetId !== null && aliveIds.has(link.sourceId) && aliveIds.has(link.targetId),
      );
      const pageId = query.get('pageId');
      let selectedIds = aliveIds;
      let selectedEdges = allEdges;
      if (pageId !== null) {
        if (!aliveIds.has(pageId)) return fail(404, 'not_found', 'Página não encontrada.');
        const depth = Math.min(2, Math.max(1, Number(query.get('depth') ?? '1')));
        const seen = new Set([pageId]);
        let frontier = [pageId];
        for (let step = 0; step < depth; step += 1) {
          const next: string[] = [];
          for (const current of frontier) {
            for (const edge of allEdges) {
              const neighbour =
                edge.sourceId === current
                  ? edge.targetId
                  : edge.targetId === current
                    ? edge.sourceId
                    : null;
              if (neighbour !== null && !seen.has(neighbour)) {
                seen.add(neighbour);
                next.push(neighbour);
              }
            }
          }
          frontier = next;
        }
        selectedIds = seen;
        selectedEdges = allEdges.filter(
          (edge) => seen.has(edge.sourceId) && edge.targetId !== null && seen.has(edge.targetId),
        );
      }
      const nodes = this.pages
        .filter((page) => page.deletedAt === null && selectedIds.has(page.id))
        .map((page) => ({ id: page.id, title: page.title, icon: page.icon }));
      const edges = selectedEdges.flatMap((link) =>
        link.targetId === null ? [] : [{ sourceId: link.sourceId, targetId: link.targetId }],
      );
      const graph: PageGraph = {
        nodes: nodes.slice(0, 500),
        edges: edges.slice(0, 2_000),
        truncated: nodes.length > 500 || edges.length > 2_000,
      };
      return ok(graph);
    }
    if (route === 'GET /pages/link-targets') {
      const term = noteTitleKey(query.get('q') ?? '');
      const items: PageLinkTarget[] = this.pages
        .filter(
          (page) =>
            page.deletedAt === null && term !== '' && noteTitleKey(page.title).includes(term),
        )
        .slice(0, 10)
        .map((page) => ({ id: page.id, title: page.title, icon: page.icon }));
      return ok({ items });
    }
    if (route === 'POST /pages') {
      const parentValue = isRecord(body) ? body['parentId'] : undefined;
      let parentId: string | null = null;
      if (typeof parentValue === 'string') {
        if (!this.#alive(parentValue)) return fail(404, 'not_found', 'Página mãe não encontrada.');
        parentId = parentValue;
      }
      const inbox = isRecord(body) && body['inbox'] === true;
      if (inbox) parentId = null;

      let doc = this.emptyDoc();
      const templateRef =
        isRecord(body) && typeof body['templateRef'] === 'string' ? body['templateRef'] : null;
      if (templateRef !== null) {
        const template = this.#templateDetail(templateRef);
        if (!template) return fail(404, 'not_found', 'Modelo não encontrado.');
        doc = template.doc;
      }
      if (isRecord(body) && body['doc'] !== undefined) {
        const parsed = editorDocSchema.safeParse(body['doc']);
        if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
        doc = parsed.data;
      }

      const iconValue = isRecord(body) ? body['icon'] : undefined;
      const icon = typeof iconValue === 'string' ? iconValue : null;
      const positionValue = isRecord(body) ? body['position'] : undefined;
      const position = typeof positionValue === 'number' ? positionValue : undefined;
      const page = this.addPage(textOf(body, 'title'), {
        parentId,
        doc,
        inbox,
        icon,
        ...(position === undefined ? {} : { position }),
      });
      return ok(page, 201);
    }

    const pageRestoreMatch = /^\/pages\/([^/]+)\/restore$/.exec(path);
    if (pageRestoreMatch && method === 'POST') {
      const id = pageRestoreMatch[1];
      const record = id === undefined ? undefined : this.#record(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      if (record.deletedAt === null) {
        return fail(409, 'invalid_state', 'A página não está na lixeira.');
      }
      const parent = record.parentId === null ? undefined : this.#record(record.parentId);
      if (record.parentId !== null && (parent === undefined || parent.deletedAt !== null)) {
        return fail(409, 'conflict', 'Restaure a página mãe primeiro.');
      }
      for (const pageId of this.#subtreeIds(record.id)) {
        const page = this.#record(pageId);
        if (page) {
          page.deletedAt = null;
          page.updatedAt = this.now;
        }
      }
      return ok(this.#detail(record));
    }

    const pagePurgeMatch = /^\/pages\/([^/]+)\/purge$/.exec(path);
    if (pagePurgeMatch && method === 'DELETE') {
      const id = pagePurgeMatch[1];
      const record = id === undefined ? undefined : this.#record(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      if (record.deletedAt === null) {
        return fail(409, 'conflict', 'A página precisa estar na lixeira.');
      }
      const ids = this.#subtreeIds(record.id);
      const idsSet = new Set(ids);
      const links = this.noteLinks.filter(
        (link) =>
          idsSet.has(link.sourceId) || (link.targetId !== null && idsSet.has(link.targetId)),
      ).length;
      this.pages = this.pages.filter((page) => !idsSet.has(page.id));
      this.pageVersions = this.pageVersions.filter((version) => !idsSet.has(version.pageId));
      this.noteLinks = this.noteLinks.filter(
        (link) =>
          !idsSet.has(link.sourceId) && (link.targetId === null || !idsSet.has(link.targetId)),
      );
      this.noteDbFields = this.noteDbFields.filter((field) => !idsSet.has(field.pageId));
      this.noteDbRows = this.noteDbRows.filter((row) => !idsSet.has(row.pageId));
      return ok({ pages: ids.length, files: 0, blobs: 0, links });
    }

    if (route === 'DELETE /pages/trash') {
      const trashed = this.pages.filter((page) => page.deletedAt !== null);
      const idsSet = new Set(trashed.map((page) => page.id));
      const links = this.noteLinks.filter(
        (link) =>
          idsSet.has(link.sourceId) || (link.targetId !== null && idsSet.has(link.targetId)),
      ).length;
      this.pages = this.pages.filter((page) => page.deletedAt === null);
      this.pageVersions = this.pageVersions.filter((version) => !idsSet.has(version.pageId));
      this.noteLinks = this.noteLinks.filter(
        (link) =>
          !idsSet.has(link.sourceId) && (link.targetId === null || !idsSet.has(link.targetId)),
      );
      this.noteDbFields = this.noteDbFields.filter((field) => !idsSet.has(field.pageId));
      this.noteDbRows = this.noteDbRows.filter((row) => !idsSet.has(row.pageId));
      return ok({ pages: trashed.length, files: 0, blobs: 0, links });
    }

    const pageMoveMatch = /^\/pages\/([^/]+)\/move$/.exec(path);
    if (pageMoveMatch && method === 'PUT') {
      const id = pageMoveMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const parentValue = isRecord(body) ? body['parentId'] : undefined;
      const parentId = typeof parentValue === 'string' ? parentValue : null;
      if (parentId !== null) {
        if (!this.#alive(parentId)) return fail(404, 'not_found', 'Página mãe não encontrada.');
        const seen = new Set<string>();
        let cursor: string | null = parentId;
        while (cursor !== null && !seen.has(cursor)) {
          if (cursor === record.id) {
            return fail(409, 'conflict', 'Não dá para mover uma página para dentro dela mesma.');
          }
          seen.add(cursor);
          cursor = this.#record(cursor)?.parentId ?? null;
        }
      }
      const positionValue = isRecord(body) ? body['position'] : undefined;
      record.parentId = parentId;
      record.position = typeof positionValue === 'number' ? positionValue : 0;
      record.inboxedAt = null;
      record.updatedAt = this.now;
      return ok(this.#summary(record));
    }

    const pageContentMatch = /^\/pages\/([^/]+)\/content$/.exec(path);
    if (pageContentMatch && method === 'PATCH') {
      const id = pageContentMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const baseValue = isRecord(body) ? body['baseRevision'] : undefined;
      const baseRevision = typeof baseValue === 'number' ? baseValue : 0;
      if (baseRevision !== record.revision) {
        return failWithDetails(409, 'conflict', 'A nota mudou em outra aba.', {
          currentRevision: record.revision,
          updatedAt: record.contentUpdatedAt ?? this.now,
        });
      }
      const parsed = editorDocSchema.safeParse(isRecord(body) ? body['doc'] : undefined);
      if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');

      const lastAuto = this.pageVersions.find(
        (version) => version.pageId === record.id && version.kind === 'auto',
      );
      const autoDue = lastAuto === undefined || this.now - lastAuto.createdAt >= 10 * 60_000;
      const versionId = autoDue ? this.#createVersion(record, 'auto', null).id : null;

      record.doc = parsed.data;
      record.revision += 1;
      record.contentUpdatedAt = this.now;
      record.updatedAt = this.now;
      this.#reconcileLinks(record.id, record.doc);
      return ok({ revision: record.revision, updatedAt: record.contentUpdatedAt, versionId });
    }

    const pageExportMatch = /^\/pages\/([^/]+)\/export\.md$/.exec(path);
    if (pageExportMatch && method === 'GET') {
      const id = pageExportMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const markdown = docToMarkdown(record.doc, {
        title: record.title,
        icon: record.icon,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
      const safe =
        record.title
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .trim()
          .slice(0, 80) || 'nota';
      return {
        status: 200,
        body: null,
        headers: { 'Content-Disposition': `attachment; filename="${safe}.md"` },
        raw: { text: markdown, contentType: 'text/markdown; charset=utf-8' },
      };
    }

    const pageBacklinksMatch = /^\/pages\/([^/]+)\/backlinks$/.exec(path);
    if (pageBacklinksMatch && method === 'GET') {
      const id = pageBacklinksMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const key = noteTitleKey(record.title);
      const items: PageLink[] = [];
      for (const link of this.noteLinks) {
        const source = this.#record(link.sourceId);
        if (!source) continue;
        const resolved = link.targetId === record.id;
        const pending = link.targetId === null && link.targetTitleKey === key;
        if (!resolved && !pending) continue;
        items.push({
          linkId: link.id,
          pageId: source.id,
          title: source.title,
          icon: source.icon,
          targetId: link.targetId,
          targetTitleKey: link.targetTitleKey,
          pending,
          deletedAt: source.deletedAt,
          createdAt: link.createdAt,
          updatedAt: source.updatedAt,
        });
      }
      items.sort((a, b) => b.createdAt - a.createdAt);
      return ok(paginate(items, query));
    }

    /* ---------- Anotações: versões (seção 5.2) ---------- */

    const versionSessionEndMatch = /^\/pages\/([^/]+)\/versions\/session-end$/.exec(path);
    if (versionSessionEndMatch && method === 'POST') {
      const pageId = versionSessionEndMatch[1];
      const record = pageId === undefined ? undefined : this.#alive(pageId);
      if (!pageId || !record) return fail(404, 'not_found', 'Página não encontrada.');
      // Como o serviço: só cria se o documento mudou desde a última versão (2.6).
      const last = this.pageVersions.find((version) => version.pageId === pageId);
      const changed = last === undefined || JSON.stringify(last.doc) !== JSON.stringify(record.doc);
      const version = changed ? this.#createVersion(record, 'auto', null) : null;
      return ok({ version: version === null ? null : this.#versionSummary(version) });
    }

    const versionRestoreMatch = /^\/pages\/([^/]+)\/versions\/([^/]+)\/restore$/.exec(path);
    if (versionRestoreMatch && method === 'POST') {
      const pageId = versionRestoreMatch[1];
      const versionId = versionRestoreMatch[2];
      const record = pageId === undefined ? undefined : this.#alive(pageId);
      if (!pageId || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const version =
        versionId === undefined
          ? undefined
          : this.pageVersions.find((item) => item.id === versionId && item.pageId === record.id);
      if (!version) return fail(404, 'not_found', 'Versão não encontrada.');
      const baseValue = isRecord(body) ? body['baseRevision'] : undefined;
      const baseRevision = typeof baseValue === 'number' ? baseValue : 0;
      if (baseRevision !== record.revision) {
        return failWithDetails(409, 'conflict', 'A nota mudou em outra aba.', {
          currentRevision: record.revision,
          updatedAt: record.contentUpdatedAt ?? this.now,
        });
      }
      this.#createVersion(record, 'pre_restore', null);
      record.doc = version.doc;
      record.revision += 1;
      record.contentUpdatedAt = this.now;
      record.updatedAt = this.now;
      this.#reconcileLinks(record.id, record.doc);
      return ok({
        ...this.#detail(record),
        restoredData: version.data !== null,
        partial: version.partial,
      });
    }

    const versionDetailMatch = /^\/pages\/([^/]+)\/versions\/([^/]+)$/.exec(path);
    if (versionDetailMatch && method === 'GET') {
      const pageId = versionDetailMatch[1];
      const versionId = versionDetailMatch[2];
      if (pageId === undefined || !this.#record(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const version = this.pageVersions.find(
        (item) => item.id === versionId && item.pageId === pageId,
      );
      if (!version) return fail(404, 'not_found', 'Versão não encontrada.');
      return ok(this.#versionDetail(version));
    }

    const versionsMatch = /^\/pages\/([^/]+)\/versions$/.exec(path);
    if (versionsMatch) {
      const pageId = versionsMatch[1];
      if (pageId === undefined || !this.#record(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      if (method === 'GET') {
        const items = this.pageVersions
          .filter((version) => version.pageId === pageId)
          .map((version) => this.#versionSummary(version));
        return ok(paginate(items, query, 20));
      }
      if (method === 'POST') {
        const record = this.#alive(pageId);
        if (!record) return fail(404, 'not_found', 'Página não encontrada.');
        const labelValue = isRecord(body) ? body['label'] : undefined;
        const label = typeof labelValue === 'string' ? labelValue : null;
        return ok(this.#versionSummary(this.#createVersion(record, 'manual', label)), 201);
      }
    }

    /* ---------- Anotações: banco de dados do bloco (seção 5.3) ---------- */

    const noteDbRowMatch = /^\/pages\/([^/]+)\/databases\/([^/]+)\/rows\/([^/]+)$/.exec(path);
    if (noteDbRowMatch) {
      const pageId = noteDbRowMatch[1];
      const blockId = noteDbRowMatch[2];
      const rowId = noteDbRowMatch[3];
      if (pageId === undefined || blockId === undefined || rowId === undefined) {
        return fail(404, 'not_found', 'Linha não encontrada.');
      }
      if (!this.#record(pageId)) return fail(404, 'not_found', 'Página não encontrada.');
      const row = this.noteDbRows.find(
        (item) => item.id === rowId && item.pageId === pageId && item.blockId === blockId,
      );
      if (!row) return fail(404, 'not_found', 'Linha não encontrada.');
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        const values = body['values'];
        if (isRecord(values)) {
          const fields = this.noteDbFields.filter(
            (field) => field.pageId === pageId && field.blockId === blockId,
          );
          for (const [key, value] of Object.entries(values)) {
            if (!fields.some((field) => field.key === key)) {
              return fail(400, 'validation_error', 'Campo desconhecido na linha.');
            }
            if (!isDbValue(value)) return fail(400, 'validation_error', 'Valor inválido.');
            row.values[key] = value;
          }
        }
        const positionValue = body['position'];
        if (typeof positionValue === 'number') row.position = positionValue;
        row.updatedAt = this.now;
        return ok(row);
      }
      if (method === 'DELETE') {
        this.noteDbRows = this.noteDbRows.filter((item) => item.id !== rowId);
        return ok({ ok: true });
      }
    }

    const noteDbMatch = /^\/pages\/([^/]+)\/databases\/([^/]+)\/(fields|rows)$/.exec(path);
    if (noteDbMatch) {
      const pageId = noteDbMatch[1];
      const blockId = noteDbMatch[2];
      const kind = noteDbMatch[3];
      if (pageId === undefined || blockId === undefined || kind === undefined) {
        return fail(404, 'not_found', 'Bloco não encontrado.');
      }
      if (!this.#record(pageId)) return fail(404, 'not_found', 'Página não encontrada.');

      if (kind === 'fields' && method === 'GET') {
        const items = this.noteDbFields
          .filter((field) => field.pageId === pageId && field.blockId === blockId)
          .sort((a, b) => a.position - b.position);
        return ok({ items });
      }
      if (kind === 'fields' && method === 'PUT') {
        const rawFields = isRecord(body) && Array.isArray(body['fields']) ? body['fields'] : null;
        if (!rawFields) return fail(400, 'validation_error', 'Informe os campos do bloco.');
        if (rawFields.length > 30) return fail(409, 'conflict', 'Teto de campos do bloco.');
        const fields: NoteDbField[] = [];
        for (const [index, raw] of rawFields.entries()) {
          if (!isRecord(raw)) return fail(400, 'validation_error', 'Campo inválido.');
          const key = raw['key'];
          const label = raw['label'];
          const fieldType = raw['fieldType'];
          if (typeof key !== 'string' || typeof label !== 'string' || !isDbFieldType(fieldType)) {
            return fail(400, 'validation_error', 'Campo inválido.');
          }
          const rawOptions = raw['options'];
          const options: NonNullable<NoteDbField['options']> = [];
          if (Array.isArray(rawOptions)) {
            for (const option of rawOptions) {
              if (!isRecord(option)) continue;
              const optionId = option['id'];
              const optionLabel = option['label'];
              if (typeof optionId !== 'string' || typeof optionLabel !== 'string') continue;
              const color = option['color'];
              options.push(
                typeof color === 'string'
                  ? { id: optionId, label: optionLabel, color }
                  : { id: optionId, label: optionLabel, color: null },
              );
            }
          }
          const positionValue = raw['position'];
          fields.push({
            id: this.id(),
            pageId,
            blockId,
            key,
            label,
            fieldType,
            options: fieldType === 'select' ? options : null,
            position: typeof positionValue === 'number' ? positionValue : index,
            createdAt: this.now,
            updatedAt: this.now,
          });
        }
        this.noteDbFields = this.noteDbFields.filter(
          (field) => !(field.pageId === pageId && field.blockId === blockId),
        );
        this.noteDbFields.push(...fields);
        return ok({ items: fields });
      }
      if (kind === 'rows' && method === 'GET') {
        const items = this.noteDbRows
          .filter((row) => row.pageId === pageId && row.blockId === blockId)
          .sort((a, b) => a.position - b.position);
        return ok(paginate(items, query));
      }
      if (kind === 'rows' && method === 'POST') {
        if (!isRecord(body) || !isRecord(body['values'])) {
          return fail(400, 'validation_error', 'Informe os valores da linha.');
        }
        const fields = this.noteDbFields.filter(
          (field) => field.pageId === pageId && field.blockId === blockId,
        );
        const values: NoteDbRow['values'] = {};
        for (const [key, value] of Object.entries(body['values'])) {
          if (!fields.some((field) => field.key === key)) {
            return fail(400, 'validation_error', 'Campo desconhecido na linha.');
          }
          if (!isDbValue(value)) return fail(400, 'validation_error', 'Valor inválido.');
          values[key] = value;
        }
        const siblings = this.noteDbRows.filter(
          (row) => row.pageId === pageId && row.blockId === blockId,
        );
        const positionValue = body['position'];
        const row: NoteDbRow = {
          id: this.id(),
          pageId,
          blockId,
          values,
          position: typeof positionValue === 'number' ? positionValue : siblings.length,
          createdAt: this.now,
          updatedAt: this.now,
        };
        this.noteDbRows.push(row);
        return ok(row, 201);
      }
    }

    /* ---------- Anotações: modelos (seção 5.4) ---------- */

    if (route === 'GET /templates') {
      const items = [
        ...FAKE_BUILTIN_TEMPLATES.map((template) => ({ ...template, builtin: true })),
        ...this.noteTemplates.map((template) => this.#templateSummary(template)),
      ];
      return ok({ items });
    }
    if (route === 'POST /templates') {
      const name = textOf(body, 'name');
      if (
        this.noteTemplates.some((template) => noteTitleKey(template.name) === noteTitleKey(name))
      ) {
        return fail(409, 'conflict', 'Já existe um modelo com esse nome.');
      }
      const parsed = editorDocSchema.safeParse(isRecord(body) ? body['doc'] : undefined);
      if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
      const description = textOf(body, 'description');
      const iconValue = isRecord(body) ? body['icon'] : undefined;
      const template: FakeOwnTemplate = {
        ref: this.id(),
        name,
        description,
        icon: typeof iconValue === 'string' ? iconValue : null,
        doc: parsed.data,
      };
      this.noteTemplates.push(template);
      return ok(this.#templateSummary(template), 201);
    }
    const templateMatch = /^\/templates\/([^/]+)$/.exec(path);
    if (templateMatch) {
      const ref = templateMatch[1];
      if (ref === undefined) return fail(404, 'not_found', 'Modelo não encontrado.');
      const detail = this.#templateDetail(ref);
      if (!detail) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (detail.builtin && method !== 'GET') {
        return fail(403, 'forbidden', 'Modelo embutido não pode ser alterado.');
      }
      if (method === 'GET') return ok(detail);
      const own = this.noteTemplates.find((template) => template.ref === ref);
      if (!own) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        if (typeof body['name'] === 'string') {
          const name = body['name'];
          const duplicate = this.noteTemplates.some(
            (template) =>
              template.ref !== ref && noteTitleKey(template.name) === noteTitleKey(name),
          );
          if (duplicate) return fail(409, 'conflict', 'Já existe um modelo com esse nome.');
          own.name = name;
        }
        if (typeof body['description'] === 'string') own.description = body['description'];
        if (body['icon'] === null || typeof body['icon'] === 'string') {
          own.icon = typeof body['icon'] === 'string' ? body['icon'] : null;
        }
        if (body['doc'] !== undefined) {
          const parsed = editorDocSchema.safeParse(body['doc']);
          if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
          own.doc = parsed.data;
        }
        return ok(this.#templateSummary(own));
      }
      if (method === 'DELETE') {
        this.noteTemplates = this.noteTemplates.filter((template) => template.ref !== ref);
        return ok({ ok: true });
      }
    }

    /* ---------- Anotações: upload de anexo (seção 2.10) ---------- */

    const fileMetaMatch = /^\/files\/([^/]+)\/meta$/.exec(path);
    if (fileMetaMatch && method === 'GET') {
      const id = fileMetaMatch[1];
      const meta = id === undefined ? undefined : this.files.find((file) => file.id === id);
      if (!meta) return fail(404, 'not_found', 'Arquivo não encontrado.');
      return ok(meta);
    }

    if (route === 'POST /files') {
      const form = requestBody instanceof FormData ? requestBody : null;
      if (form === null) return fail(400, 'validation_error', 'Envie multipart/form-data.');
      const uploaded = form.get('file');
      if (!(uploaded instanceof File)) {
        return fail(400, 'validation_error', 'Envie exatamente um arquivo no campo "file".');
      }
      const pageIdValue = form.get('pageId');
      const pageId = typeof pageIdValue === 'string' ? pageIdValue : null;
      if (pageId !== null && !this.#alive(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const inline =
        uploaded.type.startsWith('image/') ||
        uploaded.type === 'application/pdf' ||
        uploaded.type === 'text/plain';
      const meta: FileMeta = {
        id: this.id(),
        mime: uploaded.type === '' ? 'application/octet-stream' : uploaded.type,
        size: uploaded.size,
        sha256: 'a'.repeat(64),
        originalName: uploaded.name,
        safeName: uploaded.name.replace(/[^\w.\- ]/g, '_'),
        disposition: inline ? 'inline' : 'attachment',
        width: null,
        height: null,
        createdAt: this.now,
        updatedAt: this.now,
      };
      this.files.push(meta);
      this.attachments.push({ fileId: meta.id, pageId });
      return ok(meta, 201);
    }

    /* ---------- Anotações: itens presos à nota (fase 2, 2.13) ---------- */

    const pageAttachedMatch = /^\/pages\/([^/]+)\/attached$/.exec(path);
    if (pageAttachedMatch && method === 'GET') {
      const id = pageAttachedMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      return ok({
        tasks: this.tasks
          .filter((item) => item.deletedAt === null && item.pageId === record.id)
          .slice(0, PAGE_ATTACHED_LIMIT)
          .map((item) => this.#taskSummary(item)),
        events: this.events
          .filter((item) => item.deletedAt === null && item.pageId === record.id)
          .slice(0, PAGE_ATTACHED_LIMIT)
          .map((item) => this.#eventSummary(item)),
        reminders: this.reminders
          .filter((item) => item.entityType === 'page' && item.entityId === record.id)
          .slice(0, PAGE_ATTACHED_LIMIT),
      });
    }

    /* ---------- Anotações: página por id (por último, para não capturar as estáticas) ---------- */

    const pageByIdMatch = /^\/pages\/([^/]+)$/.exec(path);
    if (pageByIdMatch) {
      const id = pageByIdMatch[1];
      const stored = id === undefined ? undefined : this.#record(id);
      if (!id || !stored) return fail(404, 'not_found', 'Página não encontrada.');
      if (method === 'DELETE') {
        if (stored.deletedAt !== null) {
          return fail(409, 'conflict', 'A página já está na lixeira.');
        }
        const ids = this.#subtreeIds(stored.id).filter((pageId) => {
          const page = this.#record(pageId);
          return page !== undefined && page.deletedAt === null;
        });
        for (const pageId of ids) {
          const page = this.#record(pageId);
          if (page) {
            page.deletedAt = this.now;
            page.updatedAt = this.now;
          }
        }
        return ok({ ok: true, trashed: ids.length });
      }
      // Conteúdo e metadados de página na lixeira não são lidos nem alterados por aqui.
      if (stored.deletedAt !== null) return fail(404, 'not_found', 'Página não encontrada.');
      const record = stored;
      if (method === 'GET') return ok(this.#detail(record));
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        if (typeof body['title'] === 'string') {
          record.title = body['title'];
          this.#resolvePendingLinks(noteTitleKey(record.title), record.id);
        }
        if (body['icon'] === null || typeof body['icon'] === 'string') {
          record.icon = typeof body['icon'] === 'string' ? body['icon'] : null;
        }
        if (body['coverFileId'] === null || typeof body['coverFileId'] === 'string') {
          record.coverFileId = typeof body['coverFileId'] === 'string' ? body['coverFileId'] : null;
        }
        if (body['coverColor'] === null || typeof body['coverColor'] === 'string') {
          record.coverColor = typeof body['coverColor'] === 'string' ? body['coverColor'] : null;
        }
        if (typeof body['isFavorite'] === 'boolean') record.isFavorite = body['isFavorite'];
        if (typeof body['isPinned'] === 'boolean') record.isPinned = body['isPinned'];
        record.updatedAt = this.now;
        return ok(this.#summary(record));
      }
    }

    if (route === 'GET /tags') return ok({ items: this.tags });
    if (route === 'GET /taggings') {
      const parsed = taggingsQuerySchema.safeParse({
        entityType: query.get('entityType'),
        entityId: query.get('entityId'),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Consulta de tags inválida.');
      const found = this.taggings.find(
        (item) =>
          item.entityType === parsed.data.entityType && item.entityId === parsed.data.entityId,
      );
      return ok({
        entityType: parsed.data.entityType,
        entityId: parsed.data.entityId,
        tagIds: found?.tagIds ?? [],
      });
    }
    if (route === 'PUT /taggings') {
      const parsed = setTaggingsInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Tags inválidas.');
      if (parsed.data.tagIds.some((id) => !this.tags.some((tag) => tag.id === id))) {
        return fail(400, 'validation_error', 'Tag inexistente.');
      }
      const { entityType, entityId, tagIds } = parsed.data;
      this.taggings = this.taggings.filter(
        (item) => !(item.entityType === entityType && item.entityId === entityId),
      );
      this.taggings.push({ entityType, entityId, tagIds: [...tagIds] });
      return ok({ entityType, entityId, tagIds: [...tagIds] });
    }
    if (route === 'POST /tags') {
      const name = textOf(body, 'name');
      if (this.tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
        return fail(409, 'conflict', 'Já existe uma tag com esse nome.');
      }
      const color = isRecord(body) && typeof body.color === 'string' ? body.color : null;
      const tag: Tag = { id: this.id(), name, color, createdAt: this.now, updatedAt: this.now };
      this.tags.push(tag);
      this.log('create', 'tag', tag.id, 'Tag criada');
      return ok(tag, 201);
    }
    const tagId = /^\/tags\/([^/]+)$/.exec(path)?.[1];
    if (tagId !== undefined) {
      const tag = this.tags.find((item) => item.id === tagId);
      if (!tag) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(tag, isRecord(body) ? body : {});
        return ok(tag);
      }
      if (method === 'DELETE') {
        this.tags = this.tags.filter((item) => item.id !== tagId);
        return ok({ ok: true });
      }
    }

    if (route === 'GET /life-areas') return ok({ items: this.lifeAreas });
    if (route === 'POST /life-areas') {
      const position =
        isRecord(body) && typeof body.position === 'number' ? body.position : this.lifeAreas.length;
      const area: LifeArea = {
        id: this.id(),
        name: textOf(body, 'name'),
        color: null,
        icon: null,
        position,
        createdAt: this.now,
        updatedAt: this.now,
      };
      this.lifeAreas.push(area);
      return ok(area, 201);
    }
    if (route === 'PUT /life-areas/order') {
      const ids =
        isRecord(body) && Array.isArray(body.ids)
          ? body.ids.filter((id): id is string => typeof id === 'string')
          : [];
      if (ids.length !== this.lifeAreas.length || new Set(ids).size !== ids.length) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as áreas.');
      }
      const ordered: LifeArea[] = [];
      for (const [position, id] of ids.entries()) {
        const area = this.lifeAreas.find((item) => item.id === id);
        if (!area) return fail(400, 'validation_error', 'Área desconhecida na ordem.');
        ordered.push({ ...area, position });
      }
      this.lifeAreas = ordered;
      this.log('custom', 'life_area_order', 'life-areas', 'Ordem das áreas alterada', false);
      return ok({ items: this.lifeAreas });
    }
    const areaId = /^\/life-areas\/([^/]+)$/.exec(path)?.[1];
    if (areaId !== undefined) {
      const area = this.lifeAreas.find((item) => item.id === areaId);
      if (!area) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(area, isRecord(body) ? body : {});
        return ok(area);
      }
      if (method === 'DELETE') {
        this.lifeAreas = this.lifeAreas.filter((item) => item.id !== areaId);
        return ok({ ok: true });
      }
    }

    if (route === 'GET /notifications') {
      const unreadOnly = query.get('unreadOnly') === 'true';
      const items = this.notifications.filter((item) => !unreadOnly || item.readAt === null);
      return ok({ items, nextCursor: null });
    }
    const readId = /^\/notifications\/([^/]+)\/read$/.exec(path)?.[1];
    if (readId !== undefined && method === 'POST') {
      const notification = this.notifications.find((item) => item.id === readId);
      if (!notification) return fail(404, 'not_found', 'Registro não encontrado.');
      notification.readAt = this.now;
      return ok(notification);
    }

    if (route === 'GET /activity') {
      const limit = Number(query.get('limit') ?? '50');
      const start = Number(query.get('cursor') ?? '0');
      const items = this.activity.slice(start, start + limit);
      const next = start + limit;
      return ok({ items, nextCursor: next < this.activity.length ? String(next) : null });
    }
    const undoId = /^\/activity\/([^/]+)\/undo$/.exec(path)?.[1];
    if (undoId !== undefined && method === 'POST') {
      const entry = this.activity.find((item) => item.id === undoId);
      if (!entry) return fail(404, 'not_found', 'Registro não encontrado.');
      if (entry.undoneAt !== null) return fail(409, 'conflict', 'Esta ação já foi desfeita.');
      entry.undoneAt = this.now;
      if (entry.action === 'create' && entry.entityType === 'reminder') {
        this.reminders = this.reminders.filter((item) => item.id !== entry.entityId);
      }
      if (entry.action === 'create' && entry.entityType === 'tag') {
        this.tags = this.tags.filter((item) => item.id !== entry.entityId);
      }
      if (entry.action === 'delete' && entry.entityType === 'habit') {
        // Fase 4, I8: apagar hábito é exclusão lógica com desfazer; o desfazer o traz de volta
        // com o histórico e a posição originais (contrato 3.4 e 4.2).
        const record = this.habits.find((item) => item.id === entry.entityId);
        if (record !== undefined) record.deletedAt = null;
      }
      if (entry.entityType === 'goal') {
        // Meta excluída volta com marcos e check-ins intactos (2.6 e I8).
        const record = this.goals.find((item) => item.id === entry.entityId);
        if (record !== undefined) {
          record.deletedAt = entry.action === 'create' ? this.now : null;
        }
      }
      if (entry.entityType === 'goal_checkin') {
        // Criar registro desfaz apagando-o; apagar desfaz restaurando-o (I8).
        const checkin = this.goalCheckins.find((item) => item.id === entry.entityId);
        if (checkin !== undefined) {
          checkin.deletedAt = entry.action === 'create' ? this.now : null;
        }
      }
      if (entry.entityType === 'goal_milestone') {
        const milestone = this.goalMilestones.find((item) => item.id === entry.entityId);
        if (milestone !== undefined) {
          if (entry.action === 'create') milestone.deletedAt = this.now;
          else if (entry.action === 'delete') milestone.deletedAt = null;
          else if (entry.action === 'update') {
            const before = this.#milestoneUndo.get(entry.id);
            if (before !== undefined) Object.assign(milestone, before);
          }
        }
      }
      if (entry.entityType === 'life_wheel_month') {
        // O desfazer devolve o mês inteiro, como o `PUT` substitui o mês inteiro (4.4).
        const before = this.#lifeWheelUndo.get(entry.id);
        if (before !== undefined) {
          this.lifeWheelScores = [
            ...this.lifeWheelScores.filter((item) => item.month !== entry.entityId),
            ...before.map((item) => ({ ...item })),
          ];
        }
      }
      if (entry.entityType === 'event_occurrence') {
        // QA-2-15: o desfazer devolve a ocorrência ao estado anterior — sem exceção, quando
        // o gesto criou uma —, em vez de gravar uma segunda mudança idêntica à série.
        const saved = this.#occurrenceUndo.get(entry.id);
        if (saved !== undefined) {
          const live = this.#exceptionAt(saved.eventId, saved.occurrence);
          if (saved.exception === null) {
            if (live !== undefined) live.deletedAt = this.now;
          } else if (live !== undefined) {
            Object.assign(live, saved.exception, { deletedAt: null });
          } else {
            this.eventExceptions.push({ ...saved.exception });
          }
          const record = this.events.find((item) => item.id === saved.eventId);
          if (record !== undefined) record.revision = saved.revision;
        }
      }
      const undo = this.log(
        'delete',
        entry.entityType,
        entry.entityId,
        entry.action === 'create' ? 'Criação desfeita' : 'Ação desfeita',
        false,
      );
      undo.undoOfId = entry.id;
      return ok(undo);
    }

    if (route === 'GET /search') {
      const q = (query.get('q') ?? '').toLowerCase();
      return ok({ items: this.searchHits.filter((hit) => hit.title.toLowerCase().includes(q)) });
    }

    if (route === 'GET /backups') return ok({ items: this.backups });
    if (route === 'POST /backups') {
      return ok(this.addBackup('manual'), 201);
    }
    const verifyId = /^\/backups\/([^/]+)\/verify$/.exec(path)?.[1];
    if (verifyId !== undefined && method === 'POST') {
      const backup = this.backups.find((item) => item.id === verifyId);
      if (!backup) return fail(404, 'not_found', 'Registro não encontrado.');
      backup.verifiedAt = this.now;
      return ok({ id: backup.id, ok: true, problems: [], verifiedAt: this.now });
    }
    if (route === 'POST /export') {
      const denied = this.#password(body);
      if (denied) return denied;
      return ok({ path: 'C:\\dados\\exports\\2026-11-13', tables: 17, rows: 42, files: 0 }, 201);
    }
    if (route === 'GET /system/jobs') return ok({ items: this.jobs });

    /* ---------- Calendário: calendários (seção 5.2) ---------- */

    if (route === 'GET /calendars') {
      // Primeiro uso (4.2): o servidor cria "Pessoal" na primeira leitura, e o duplo faz igual
      // para nenhum teste exercitar um estado que o app real não produz (REV-2-02/REV-2-06).
      if (this.#calendarList().length === 0) this.addCalendar('Pessoal', { isDefault: true });
      return ok({ items: this.#calendarList() });
    }

    if (route === 'POST /calendars') {
      const parsed = calendarCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Calendário inválido.');
      if (this.#calendarList().length >= 20) {
        return fail(409, 'conflict', 'Teto de calendários atingido.');
      }
      const calendar = this.addCalendar(parsed.data.name, {
        palette: parsed.data.palette,
        ...(parsed.data.isDefault === true ? { isDefault: true } : {}),
      });
      if (parsed.data.isDefault === true) {
        for (const item of this.calendars) item.isDefault = item.id === calendar.id;
      }
      return ok(calendar, 201);
    }

    if (route === 'PUT /calendars/order') {
      const ids =
        isRecord(body) && Array.isArray(body['ids'])
          ? body['ids'].filter((id): id is string => typeof id === 'string')
          : [];
      const alive = this.#calendarList();
      if (
        ids.length !== alive.length ||
        new Set(ids).size !== ids.length ||
        alive.some((item) => !ids.includes(item.id))
      ) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todos os calendários.');
      }
      for (const [position, id] of ids.entries()) {
        const calendar = this.#aliveCalendar(id);
        if (calendar) calendar.position = position;
      }
      return ok({ items: this.#calendarList() });
    }

    const calendarMatch = /^\/calendars\/([^/]+)$/.exec(path);
    if (calendarMatch) {
      const calendarId = calendarMatch[1];
      const calendar = calendarId === undefined ? undefined : this.#aliveCalendar(calendarId);
      if (!calendar) return fail(404, 'not_found', 'Calendário não encontrado.');
      if (method === 'PATCH') {
        const parsed = calendarUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Calendário inválido.');
        if (parsed.data.name !== undefined) calendar.name = parsed.data.name;
        if (parsed.data.palette !== undefined) calendar.palette = parsed.data.palette;
        if (parsed.data.isVisible !== undefined) calendar.isVisible = parsed.data.isVisible;
        if (parsed.data.isDefault === true) {
          for (const item of this.calendars) item.isDefault = item.id === calendar.id;
        } else if (parsed.data.isDefault === false) {
          calendar.isDefault = false;
        }
        calendar.updatedAt = this.now;
        return ok(this.#calendarSummary(calendar));
      }
      if (method === 'DELETE') {
        const events = this.events.filter(
          (item) => item.deletedAt === null && item.calendarId === calendar.id,
        ).length;
        if (events > 0) {
          return fail(409, 'conflict', `O calendário ainda tem ${events} evento(s).`);
        }
        calendar.deletedAt = this.now;
        return ok({ ok: true, events: 0 });
      }
    }

    /* ---------- Calendário: eventos (seção 5.2) ---------- */

    if (route === 'GET /events') {
      const from = Number(query.get('from') ?? '');
      const to = Number(query.get('to') ?? '');
      if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) {
        return fail(400, 'validation_error', 'Intervalo inválido.');
      }
      const wantedCalendar = query.get('calendarId');
      if (wantedCalendar !== null && !this.#aliveCalendar(wantedCalendar)) {
        return fail(404, 'not_found', 'Calendário não encontrado.');
      }
      const items = this.events
        .filter((item) => item.deletedAt === null)
        .filter((item) => wantedCalendar === null || item.calendarId === wantedCalendar)
        // A série que começou antes da janela continua aparecendo depois dela (2.1).
        .filter((item) => item.startAt < to && (item.rrule !== null || item.endAt > from))
        .sort((a, b) => a.startAt - b.startAt || a.id.localeCompare(b.id))
        .map((item) => this.#eventSummary(item));
      return ok(paginate(items, query));
    }

    if (route === 'POST /events') {
      const parsed = eventCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Evento inválido.');
      const data = parsed.data;
      if (!this.#aliveCalendar(data.calendarId)) {
        return fail(404, 'not_found', 'Calendário não encontrado.');
      }
      if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      let startAt: number;
      let endAt: number;
      let startDate: string | null = null;
      let endDate: string | null = null;
      if (data.allDay) {
        if (data.startDate === undefined || data.endDate === undefined) {
          return fail(400, 'validation_error', 'Evento de dia inteiro exige startDate e endDate.');
        }
        const start = instantOfDay(data.startDate);
        const end = instantOfDay(data.endDate);
        if (start === null || end === null) return fail(400, 'validation_error', 'Data inválida.');
        startAt = start;
        endAt = end + DAY_MS;
        startDate = data.startDate;
        endDate = data.endDate;
      } else {
        if (data.startAt === undefined || data.endAt === undefined) {
          return fail(400, 'validation_error', 'Evento com horário exige startAt e endAt.');
        }
        startAt = data.startAt;
        endAt = data.endAt;
      }
      const reminders = data.reminderMinutes ?? null;
      const record: FakeEventRecord = {
        id: this.id(),
        calendarId: data.calendarId,
        title: data.title,
        description: data.description ?? null,
        location: data.location ?? null,
        linkUrl: data.linkUrl ?? null,
        allDay: data.allDay,
        startAt,
        endAt,
        startDate,
        endDate,
        timeZone: data.timeZone,
        travelMinutes: data.travelMinutes ?? null,
        rrule: data.rrule ?? null,
        reminderMinutes: reminders === null ? null : [...new Set(reminders)].sort((a, b) => a - b),
        pageId: data.pageId ?? null,
        status: data.status ?? 'confirmed',
        revision: 1,
        origin: 'local',
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.events.push(record);
      return ok(this.#eventDetail(record), 201);
    }

    const eventActionMatch = /^\/events\/([^/]+)\/(move|duplicate|reminders|page)$/.exec(path);
    if (eventActionMatch) {
      const eventId = eventActionMatch[1];
      const action = eventActionMatch[2];
      const record = eventId === undefined ? undefined : this.#eventRecord(eventId);
      if (!record) return fail(404, 'not_found', 'Evento não encontrado.');
      if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
      const baseRevision = typeof body['baseRevision'] === 'number' ? body['baseRevision'] : 0;

      if (action === 'move') {
        if (baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O evento mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const patch = this.#eventPatch(body, true);
        if (patch === null) return fail(400, 'validation_error', 'Movimento inválido.');
        const scope = body['scope'];
        const occurrence = typeof body['occurrence'] === 'number' ? body['occurrence'] : null;
        return this.#writeEvent(record, scope, occurrence, patch, true);
      }

      if (action === 'duplicate') {
        const occurrence = typeof body['occurrence'] === 'number' ? body['occurrence'] : null;
        if (occurrence === null || !this.#isOccurrence(record, occurrence)) {
          return fail(400, 'validation_error', 'A ocorrência não pertence à regra.');
        }
        const instance = this.#occurrences(record, occurrence, occurrence + 1)[0];
        const copy: FakeEventRecord = {
          ...record,
          id: this.id(),
          rrule: null,
          startAt: instance?.start ?? occurrence,
          endAt: instance?.end ?? occurrence + (record.endAt - record.startAt),
          allDay: instance?.allDay ?? record.allDay,
          title: instance?.title ?? record.title,
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
        };
        this.events.push(copy);
        return ok(this.#eventDetail(copy), 201);
      }

      if (action === 'reminders') {
        const minutes = body['minutes'];
        if (
          !Array.isArray(minutes) ||
          !minutes.every((value): value is number => typeof value === 'number')
        ) {
          return fail(400, 'validation_error', 'Lista de lembretes inválida.');
        }
        record.reminderMinutes = [...new Set(minutes)].sort((a, b) => a - b);
        record.updatedAt = this.now;
        return ok(this.#eventDetail(record));
      }

      // action === 'page'
      const pageId = body['pageId'];
      if (pageId !== null && typeof pageId !== 'string') {
        return fail(400, 'validation_error', 'Página inválida.');
      }
      if (pageId !== null && !this.#alive(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      record.pageId = pageId;
      record.updatedAt = this.now;
      return ok(this.#eventDetail(record));
    }

    const eventMatch = /^\/events\/([^/]+)$/.exec(path);
    if (eventMatch) {
      const eventId = eventMatch[1];
      const record = eventId === undefined ? undefined : this.#eventRecord(eventId);
      if (!record) return fail(404, 'not_found', 'Evento não encontrado.');

      if (method === 'GET') {
        const detail = this.#eventDetail(record);
        const fromParam = query.get('from');
        const toParam = query.get('to');
        const occurrenceParam = query.get('occurrence');
        if (occurrenceParam !== null) {
          const occurrence = Number(occurrenceParam);
          return ok({
            ...detail,
            exceptions: detail.exceptions.filter((item) => item.recurrenceAt === occurrence),
          });
        }
        if (fromParam === null && toParam === null) return ok(detail);
        const from = Number(fromParam ?? '0');
        const to = Number(toParam ?? String(Number.MAX_SAFE_INTEGER));
        return ok({
          ...detail,
          exceptions: detail.exceptions.filter(
            (item) => item.recurrenceAt >= from && item.recurrenceAt < to,
          ),
        });
      }

      if (method === 'PATCH') {
        const patch = this.#eventPatch(body, false);
        if (patch === null) return fail(400, 'validation_error', 'Evento inválido.');
        const baseRevision =
          isRecord(body) && typeof body['baseRevision'] === 'number' ? body['baseRevision'] : 0;
        if (baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O evento mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const scope = isRecord(body) ? body['scope'] : undefined;
        const occurrence =
          isRecord(body) && typeof body['occurrence'] === 'number' ? body['occurrence'] : null;
        return this.#writeEvent(record, scope, occurrence, patch);
      }

      if (method === 'DELETE') {
        const occurrenceParam = query.get('occurrence');
        const parsed = eventScopeQuerySchema.safeParse({
          scope: query.get('scope'),
          ...(occurrenceParam === null ? {} : { occurrence: Number(occurrenceParam) }),
        });
        if (!parsed.success) return fail(400, 'validation_error', 'Escopo inválido.');
        const occurrence = parsed.data.occurrence ?? null;
        if (parsed.data.scope !== 'all') {
          if (occurrence === null || !this.#isOccurrence(record, occurrence)) {
            return fail(400, 'validation_error', 'A ocorrência não pertence à regra.');
          }
        }
        if (parsed.data.scope === 'this') {
          this.#upsertException(record.id, occurrence ?? record.startAt, 'cancelled');
          // "Apagar só este" também sobe a revisão da série (`cancelOccurrenceThis`, REV-2-06).
          record.revision += 1;
          record.updatedAt = this.now;
          return ok({ eventId: record.id, revision: record.revision, split: null });
        }
        if (parsed.data.scope === 'following') {
          if (record.rrule !== null) {
            record.rrule = ruleUntil(record.rrule, (occurrence ?? record.startAt) - 1);
          }
          record.revision += 1;
          record.updatedAt = this.now;
          return ok({ eventId: record.id, revision: record.revision, split: null });
        }
        record.deletedAt = this.now;
        record.updatedAt = this.now;
        for (const exception of this.eventExceptions) {
          if (exception.eventId === record.id) exception.deletedAt = this.now;
        }
        return ok({ eventId: record.id, revision: record.revision, split: null });
      }
    }

    /* ---------- Tarefas (seção 5.3) ---------- */

    if (route === 'GET /tasks') {
      const view = TASK_VIEWS.find((item) => item === (query.get('view') ?? 'all'));
      if (view === undefined) return fail(400, 'validation_error', 'View de tarefa inválida.');
      const day = query.get('date') ?? dayOf(this.now);
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      const tagId = query.get('tagId');
      const pageId = query.get('pageId');
      const parentId = query.get('parentId');
      const items = this.#tasksInView(view, day, {
        ...(tagId === null ? {} : { tagId }),
        ...(pageId === null ? {} : { pageId }),
        ...(parentId === null ? {} : { parentId }),
      }).map((item) => this.#taskSummary(item));
      return ok(paginate(items, query));
    }

    if (route === 'GET /tasks/today') {
      const day = query.get('date') ?? dayOf(this.now);
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      return ok({
        today: this.#tasksInView('today', day)
          .slice(0, 50)
          .map((item) => this.#taskSummary(item)),
        overdue: this.#tasksInView('overdue', day)
          .slice(0, 50)
          .map((item) => this.#taskSummary(item)),
      });
    }

    if (route === 'POST /tasks') {
      const parsed = taskCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Tarefa inválida.');
      const data = parsed.data;
      if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      if (
        data.parentId !== undefined &&
        data.parentId !== null &&
        !this.#aliveTask(data.parentId)
      ) {
        return fail(404, 'not_found', 'Tarefa mãe não encontrada.');
      }
      const record: FakeTaskRecord = {
        id: this.id(),
        title: data.title,
        dueAt: data.dueAt ?? null,
        dueDate: data.dueDate ?? null,
        priority: data.priority ?? 'none',
        status: 'open',
        completedAt: null,
        rrule: data.rrule ?? null,
        reminderOffsetMinutes: data.reminderOffsetMinutes ?? null,
        estimateMinutes: data.estimateMinutes ?? null,
        parentId: data.parentId ?? null,
        position: this.tasks.filter((item) => item.deletedAt === null).length,
        pageId: data.pageId ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        projectId: null,
        notes: data.notes ?? null,
        tagIds: data.tagIds === undefined ? [] : [...data.tagIds],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.tasks.push(record);
      return ok(this.#taskDetail(record), 201);
    }

    if (route === 'POST /tasks/from-checklist') {
      const parsed = taskFromChecklistInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Tarefa inválida.');
      if (!this.#alive(parsed.data.pageId)) return fail(404, 'not_found', 'Página não encontrada.');
      const record: FakeTaskRecord = {
        id: this.id(),
        title: parsed.data.text,
        dueAt: null,
        dueDate: null,
        priority: 'none',
        status: 'open',
        completedAt: null,
        rrule: null,
        reminderOffsetMinutes: null,
        estimateMinutes: null,
        parentId: null,
        position: this.tasks.filter((item) => item.deletedAt === null).length,
        pageId: parsed.data.pageId,
        lifeAreaId: null,
        projectId: null,
        notes: null,
        tagIds: [],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.tasks.push(record);
      return ok(this.#taskDetail(record), 201);
    }

    const taskActionMatch = /^\/tasks\/([^/]+)\/(complete|reopen|move|page)$/.exec(path);
    if (taskActionMatch) {
      const taskId = taskActionMatch[1];
      const action = taskActionMatch[2];
      const record = taskId === undefined ? undefined : this.#aliveTask(taskId);
      if (!record) return fail(404, 'not_found', 'Tarefa não encontrada.');
      if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
      const baseRevision = typeof body['baseRevision'] === 'number' ? body['baseRevision'] : 0;

      if (action === 'page') {
        const pageId = body['pageId'];
        if (pageId !== null && typeof pageId !== 'string') {
          return fail(400, 'validation_error', 'Página inválida.');
        }
        if (pageId !== null && !this.#alive(pageId)) {
          return fail(404, 'not_found', 'Página não encontrada.');
        }
        record.pageId = pageId;
        record.updatedAt = this.now;
        return ok(this.#taskDetail(record));
      }

      if (baseRevision !== record.revision) {
        return failWithDetails(409, 'conflict', 'A tarefa mudou em outra aba.', {
          currentRevision: record.revision,
          updatedAt: record.updatedAt,
        });
      }

      if (action === 'complete') {
        if (record.status === 'done') {
          return fail(400, 'validation_error', 'A tarefa já está concluída.');
        }
        const next = record.rrule === null ? null : this.#nextDue(record);
        if (next !== null) {
          // Tarefa recorrente rola depois de concluir e continua aberta (2.4).
          if (record.dueAt !== null) record.dueAt = next;
          else record.dueDate = dayOf(next);
          record.revision += 1;
          record.updatedAt = this.now;
          return ok({
            task: this.#taskDetail(record),
            next: this.#taskSummary(record),
          });
        }
        record.status = 'done';
        record.completedAt = this.now;
        record.revision += 1;
        record.updatedAt = this.now;
        return ok({ task: this.#taskDetail(record), next: null });
      }

      if (action === 'reopen') {
        record.status = 'open';
        record.completedAt = null;
        record.revision += 1;
        record.updatedAt = this.now;
        return ok(this.#taskDetail(record));
      }

      // action === 'move'
      const beforeId = body['beforeId'];
      if (beforeId !== null && typeof beforeId !== 'string') {
        return fail(400, 'validation_error', 'Referência inválida.');
      }
      const siblings = this.tasks
        .filter(
          (item) =>
            item.deletedAt === null && item.id !== record.id && item.parentId === record.parentId,
        )
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      const index =
        beforeId === null ? siblings.length : siblings.findIndex((item) => item.id === beforeId);
      if (index < 0) return fail(404, 'not_found', 'Tarefa de referência não encontrada.');
      siblings.splice(index, 0, record);
      for (const [position, item] of siblings.entries()) item.position = position;
      record.updatedAt = this.now;
      return ok(this.#taskSummary(record));
    }

    const taskMatch = /^\/tasks\/([^/]+)$/.exec(path);
    if (taskMatch) {
      const taskId = taskMatch[1];
      const record = taskId === undefined ? undefined : this.#aliveTask(taskId);
      if (!record) return fail(404, 'not_found', 'Tarefa não encontrada.');
      if (method === 'GET') return ok(this.#taskDetail(record));
      if (method === 'PATCH') {
        const parsed = taskUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Tarefa inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A tarefa mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (data.title !== undefined) record.title = data.title;
        if (data.notes !== undefined) record.notes = data.notes;
        if (data.priority !== undefined) record.priority = data.priority;
        if (data.rrule !== undefined) record.rrule = data.rrule;
        if (data.estimateMinutes !== undefined) record.estimateMinutes = data.estimateMinutes;
        if (data.lifeAreaId !== undefined) record.lifeAreaId = data.lifeAreaId;
        if (data.tagIds !== undefined) record.tagIds = [...data.tagIds];
        if (data.dueAt !== undefined) {
          record.dueAt = data.dueAt;
          if (data.dueAt !== null) record.dueDate = null;
        }
        if (data.dueDate !== undefined) {
          record.dueDate = data.dueDate;
          if (data.dueDate !== null) record.dueAt = null;
        }
        if (data.pageId !== undefined) {
          if (data.pageId !== null && !this.#alive(data.pageId)) {
            return fail(404, 'not_found', 'Página não encontrada.');
          }
          record.pageId = data.pageId;
        }
        if (data.parentId !== undefined) {
          if (data.parentId !== null && !this.#aliveTask(data.parentId)) {
            return fail(404, 'not_found', 'Tarefa mãe não encontrada.');
          }
          record.parentId = data.parentId;
        }
        if (data.status !== undefined) {
          record.status = data.status;
          if (data.status === 'done') record.completedAt = this.now;
          else if (data.status === 'open') record.completedAt = null;
        }
        record.revision += 1;
        record.updatedAt = this.now;
        return ok(this.#taskDetail(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        return ok({ ok: true });
      }
    }

    /* ---------- Rotinas (seção 5.4) ---------- */

    if (route === 'GET /routines') {
      const items = this.routines
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#routineDetail(item));
      return ok({ items });
    }

    if (route === 'POST /routines') {
      const parsed = routineCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Rotina inválida.');
      if (this.routines.filter((item) => item.deletedAt === null).length >= 50) {
        return fail(409, 'conflict', 'Teto de rotinas atingido.');
      }
      if (
        parsed.data.pageId !== undefined &&
        parsed.data.pageId !== null &&
        !this.#alive(parsed.data.pageId)
      ) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const record: FakeRoutineRecord = {
        id: this.id(),
        title: parsed.data.title,
        icon: parsed.data.icon ?? null,
        startTime: parsed.data.startTime,
        durationMinutes: parsed.data.durationMinutes ?? 60,
        daysOfWeek: [...new Set(parsed.data.daysOfWeek)].sort((a, b) => a - b),
        reminderOffsetMinutes: parsed.data.reminderOffsetMinutes ?? null,
        isActive: parsed.data.isActive ?? true,
        pageId: parsed.data.pageId ?? null,
        position: parsed.data.position ?? this.routines.length,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.routines.push(record);
      return ok(this.#routineDetail(record), 201);
    }

    if (route === 'GET /routines/today') {
      const day = query.get('date') ?? dayOf(this.now);
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      const weekday = weekdayOf(day);
      const items = this.routines
        .filter(
          (item) => item.deletedAt === null && item.isActive && item.daysOfWeek.includes(weekday),
        )
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#dayStatus(item, day));
      return ok({ items });
    }

    const routineActionMatch = /^\/routines\/([^/]+)\/(steps|check)$/.exec(path);
    if (routineActionMatch) {
      const routineId = routineActionMatch[1];
      const action = routineActionMatch[2];
      const record = routineId === undefined ? undefined : this.#aliveRoutine(routineId);
      if (!record) return fail(404, 'not_found', 'Rotina não encontrada.');
      if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');

      if (action === 'steps') {
        const parsed = routineStepsInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Passos inválidos.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A rotina mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const kept: FakeRoutineStepRecord[] = [];
        for (const [position, step] of parsed.data.steps.entries()) {
          const existing =
            step.id === undefined
              ? undefined
              : this.routineSteps.find(
                  (item) =>
                    item.id === step.id && item.routineId === record.id && item.deletedAt === null,
                );
          if (existing !== undefined) {
            existing.title = step.title;
            existing.durationMinutes = step.durationMinutes ?? null;
            existing.position = position;
            kept.push(existing);
            continue;
          }
          const created: FakeRoutineStepRecord = {
            id: this.id(),
            routineId: record.id,
            title: step.title,
            durationMinutes: step.durationMinutes ?? null,
            position,
            deletedAt: null,
          };
          this.routineSteps.push(created);
          kept.push(created);
        }
        // O passo que saiu da lista é excluído; a marcação antiga continua no histórico (4.5).
        for (const item of this.routineSteps) {
          if (item.routineId === record.id && item.deletedAt === null && !kept.includes(item)) {
            item.deletedAt = this.now;
          }
        }
        record.revision += 1;
        record.updatedAt = this.now;
        return ok(this.#routineDetail(record));
      }

      // action === 'check'
      const parsed = routineCheckInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Marcação inválida.');
      const step = this.routineSteps.find(
        (item) =>
          item.id === parsed.data.stepId && item.routineId === record.id && item.deletedAt === null,
      );
      if (!step) return fail(404, 'not_found', 'Passo não encontrado.');
      const dayInstant = instantOfDay(parsed.data.day);
      if (dayInstant === null) return fail(400, 'validation_error', 'Data inválida.');
      if (Math.abs(dayInstant - dayStartOf(this.now)) > 366 * DAY_MS) {
        return fail(400, 'validation_error', 'Dia fora do intervalo permitido.');
      }
      return ok(this.#writeCheck(record.id, step.id, parsed.data.day, parsed.data.checked));
    }

    const routineMatch = /^\/routines\/([^/]+)$/.exec(path);
    if (routineMatch) {
      const routineId = routineMatch[1];
      const record = routineId === undefined ? undefined : this.#aliveRoutine(routineId);
      if (!record) return fail(404, 'not_found', 'Rotina não encontrada.');
      if (method === 'GET') return ok(this.#routineDetail(record));
      if (method === 'PATCH') {
        const parsed = routineUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Rotina inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A rotina mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (data.title !== undefined) record.title = data.title;
        if (data.icon !== undefined) record.icon = data.icon;
        if (data.startTime !== undefined) record.startTime = data.startTime;
        if (data.durationMinutes !== undefined) record.durationMinutes = data.durationMinutes;
        if (data.daysOfWeek !== undefined) {
          record.daysOfWeek = [...new Set(data.daysOfWeek)].sort((a, b) => a - b);
        }
        if (data.reminderOffsetMinutes !== undefined) {
          record.reminderOffsetMinutes = data.reminderOffsetMinutes;
        }
        if (data.isActive !== undefined) record.isActive = data.isActive;
        if (data.pageId !== undefined) {
          if (data.pageId !== null && !this.#alive(data.pageId)) {
            return fail(404, 'not_found', 'Página não encontrada.');
          }
          record.pageId = data.pageId;
        }
        if (data.position !== undefined) record.position = data.position;
        record.revision += 1;
        record.updatedAt = this.now;
        return ok(this.#routineDetail(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        for (const step of this.routineSteps) {
          if (step.routineId === record.id) step.deletedAt = this.now;
        }
        return ok({ ok: true });
      }
    }

    /* ---------- Hábitos (fase 4, seção 5.1) ---------- */

    if (route === 'GET /habits') {
      const parsed = habitListQuerySchema.safeParse(
        query.get('archived') === null ? {} : { archived: query.get('archived') ?? '' },
      );
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de hábitos inválido.');
      const items = this.habits
        .filter(
          (item) => item.deletedAt === null && (parsed.data.archived || item.archivedAt === null),
        )
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#habitSummary(item));
      return ok({ items });
    }

    if (route === 'POST /habits') {
      const parsed = habitCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Hábito inválido.');
      const alive = this.habits.filter((item) => item.deletedAt === null);
      if (alive.filter((item) => item.archivedAt === null).length >= LIMITS.activeHabits) {
        return fail(409, 'conflict', 'Teto de hábitos ativos atingido.');
      }
      if (alive.length >= LIMITS.habits) {
        return fail(409, 'conflict', 'Teto de hábitos atingido.');
      }
      const data = parsed.data;
      if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      const record: FakeHabitRecord = {
        id: this.id(),
        title: data.title,
        icon: data.icon ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        kind: data.kind,
        target: data.kind === 'quantity' ? (data.target ?? null) : null,
        unit: data.kind === 'quantity' ? (data.unit ?? null) : null,
        step: data.kind === 'quantity' ? (data.step ?? data.target ?? null) : null,
        frequency: data.frequency,
        daysOfWeek:
          data.daysOfWeek === undefined || data.daysOfWeek === null
            ? null
            : [...new Set(data.daysOfWeek)].sort((a, b) => a - b),
        timesPerWeek: data.timesPerWeek ?? null,
        reminderTime: data.reminderTime ?? null,
        startDay: data.startDay ?? dayOf(this.now),
        archivedAt: null,
        pageId: data.pageId ?? null,
        position: data.position ?? alive.length,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.habits.push(record);
      this.log('create', 'habit', record.id, 'Hábito criado');
      return ok(this.#habitSummary(record), 201);
    }

    if (route === 'GET /habits/today') {
      const parsed = habitTodayQuerySchema.safeParse(
        query.get('day') === null ? {} : { day: query.get('day') ?? '' },
      );
      if (!parsed.success) return fail(400, 'validation_error', 'Dia inválido.');
      const day = parsed.data.day ?? dayOf(this.now);
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Dia inválido.');
      const items = this.habits
        // O dia do arquivamento ainda conta (2.4): `#habitScheduled` já exclui só os dias
        // seguintes. Filtrar `archivedAt === null` tirava o hábito no próprio dia (REV-4-13).
        .filter((item) => item.deletedAt === null && this.#habitScheduled(item, day))
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#habitTodayItem(item, day));
      return ok({ day, items });
    }

    if (route === 'PUT /habits/order') {
      const parsed = habitOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de hábitos inválida.');
      const alive = [...this.habits]
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt);
      const ids = parsed.data.ids;
      // Como o serviço: a ordem pedida vai para a frente; o que não veio (arquivados) fica
      // depois, na ordem relativa que já tinha (4.2).
      if (ids.some((id) => !alive.some((item) => item.id === id))) {
        return fail(404, 'not_found', 'Hábito não encontrado.');
      }
      const ordered = [...ids, ...alive.filter((item) => !ids.includes(item.id)).map((i) => i.id)];
      for (const [position, id] of ordered.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      this.log('custom', 'habit_order', 'habits', 'Ordem dos hábitos alterada', false);
      return ok({
        items: this.habits
          .filter((item) => item.deletedAt === null)
          .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
          .map((item) => this.#habitSummary(item)),
      });
    }

    const habitLogMatch = /^\/habits\/([^/]+)\/logs\/([^/]+?)(\/increment)?$/.exec(path);
    if (habitLogMatch) {
      const record =
        habitLogMatch[1] === undefined ? undefined : this.#habitRecord(habitLogMatch[1]);
      if (!record) return fail(404, 'not_found', 'Hábito não encontrado.');
      const day = habitLogMatch[2] ?? '';
      const increment = habitLogMatch[3] === '/increment';
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Dia inválido.');
      if (day > dayOf(this.now)) {
        return fail(400, 'validation_error', 'Não dá para registrar um dia futuro.');
      }
      if (day < record.startDay) {
        return fail(400, 'validation_error', 'O dia é anterior ao início do hábito.');
      }
      if (record.archivedAt !== null && day > dayOf(record.archivedAt)) {
        return fail(400, 'validation_error', 'O hábito está arquivado desde esse dia.');
      }

      if (method === 'PUT') {
        const parsed = habitLogInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Valor do dia inválido.');
        this.habitLogs = this.habitLogs.filter(
          (item) => !(item.habitId === record.id && item.day === day),
        );
        // Valor 0 apaga a linha: "sem linha" e "zero" significam a mesma coisa (2.3).
        if (parsed.data.value > 0) {
          this.habitLogs.push({ id: this.id(), habitId: record.id, day, value: parsed.data.value });
        }
        return ok(this.#habitLogResult(record, day));
      }

      if (method === 'POST' && increment) {
        const parsed = habitIncrementInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Incremento inválido.');
        const value = Math.max(0, this.#habitValue(record.id, day) + parsed.data.delta);
        this.habitLogs = this.habitLogs.filter(
          (item) => !(item.habitId === record.id && item.day === day),
        );
        if (value > 0) this.habitLogs.push({ id: this.id(), habitId: record.id, day, value });
        return ok(this.#habitLogResult(record, day));
      }

      if (method === 'DELETE') {
        this.habitLogs = this.habitLogs.filter(
          (item) => !(item.habitId === record.id && item.day === day),
        );
        return ok(this.#habitLogResult(record, day));
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const habitStatsMatch = /^\/habits\/([^/]+)\/stats$/.exec(path);
    if (habitStatsMatch !== null && method === 'GET') {
      const record =
        habitStatsMatch[1] === undefined ? undefined : this.#habitRecord(habitStatsMatch[1]);
      if (!record) return fail(404, 'not_found', 'Hábito não encontrado.');
      const parsed = habitStatsQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
        ...(query.get('bucket') === null ? {} : { bucket: query.get('bucket') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Janela de estatística inválida.');
      return ok(this.#habitStats(record, parsed.data));
    }

    const habitActionMatch = /^\/habits\/([^/]+)\/(archive|unarchive)$/.exec(path);
    if (habitActionMatch !== null && method === 'POST') {
      const record =
        habitActionMatch[1] === undefined ? undefined : this.#habitRecord(habitActionMatch[1]);
      if (!record) return fail(404, 'not_found', 'Hábito não encontrado.');
      record.archivedAt = habitActionMatch[2] === 'archive' ? this.now : null;
      record.revision += 1;
      record.updatedAt = this.now;
      this.log(
        'update',
        'habit',
        record.id,
        record.archivedAt === null ? 'Hábito desarquivado' : 'Hábito arquivado',
      );
      return ok(this.#habitSummary(record));
    }

    const habitMatch = /^\/habits\/([^/]+)$/.exec(path);
    if (habitMatch) {
      const record = habitMatch[1] === undefined ? undefined : this.#habitRecord(habitMatch[1]);
      if (!record) return fail(404, 'not_found', 'Hábito não encontrado.');
      if (method === 'GET') return ok(this.#habitSummary(record));
      if (method === 'PATCH') {
        const parsed = habitUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Hábito inválido.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O hábito mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (
          data.lifeAreaId !== undefined &&
          data.lifeAreaId !== null &&
          !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
        ) {
          return fail(404, 'not_found', 'Área da vida não encontrada.');
        }
        if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
          return fail(404, 'not_found', 'Página não encontrada.');
        }
        if (data.title !== undefined) record.title = data.title;
        if (data.icon !== undefined) record.icon = data.icon;
        if (data.lifeAreaId !== undefined) record.lifeAreaId = data.lifeAreaId;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.target !== undefined) record.target = data.target;
        if (data.unit !== undefined) record.unit = data.unit;
        if (data.step !== undefined) record.step = data.step;
        if (data.frequency !== undefined) record.frequency = data.frequency;
        if (data.daysOfWeek !== undefined) {
          record.daysOfWeek =
            data.daysOfWeek === null ? null : [...new Set(data.daysOfWeek)].sort((a, b) => a - b);
        }
        if (data.timesPerWeek !== undefined) record.timesPerWeek = data.timesPerWeek;
        if (data.reminderTime !== undefined) record.reminderTime = data.reminderTime;
        if (data.startDay !== undefined) record.startDay = data.startDay;
        if (data.position !== undefined) record.position = data.position;
        if (data.pageId !== undefined) record.pageId = data.pageId;
        // O serviço vê o hábito inteiro (4.2): caixa não guarda meta, unidade nem incremento.
        if (record.kind === 'check') {
          record.target = null;
          record.unit = null;
          record.step = null;
        }
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'habit', record.id, 'Hábito atualizado');
        return ok(this.#habitSummary(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        this.log('delete', 'habit', record.id, 'Hábito excluído');
        return ok({ ok: true });
      }
    }

    /* ---------- Metas (fase 4, seção 5.2) ---------- */

    if (route === 'GET /goals') {
      const parsed = goalListQuerySchema.safeParse({
        ...(query.get('status') === null ? {} : { status: query.get('status') ?? '' }),
        ...(query.get('archived') === null ? {} : { archived: query.get('archived') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de metas inválido.');
      const items = this.goals
        .filter(
          (item) => item.deletedAt === null && (parsed.data.archived || item.archivedAt === null),
        )
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#goalSummary(item))
        .filter(
          (item) => parsed.data.status === undefined || item.progress.status === parsed.data.status,
        );
      return ok({ items });
    }

    if (route === 'POST /goals') {
      const parsed = goalCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Meta inválida.');
      if (this.goals.filter((item) => item.deletedAt === null).length >= LIMITS.goals) {
        return fail(409, 'conflict', 'Teto de metas atingido.');
      }
      const data = parsed.data;
      if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      if (data.habitId !== undefined && data.habitId !== null && !this.#habitRecord(data.habitId)) {
        return fail(404, 'not_found', 'Hábito não encontrado.');
      }
      const source = data.source ?? 'manual';
      const record: FakeGoalRecord = {
        id: this.id(),
        title: data.title,
        description: data.description ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        kind: data.kind,
        unit: data.kind === 'numeric' ? (data.unit ?? null) : null,
        startValue: data.kind === 'numeric' ? (data.startValue ?? null) : null,
        targetValue: data.kind === 'numeric' ? (data.targetValue ?? null) : null,
        source,
        habitId: source === 'habit' ? (data.habitId ?? null) : null,
        habitMetric: source === 'habit' ? (data.habitMetric ?? null) : null,
        startDay: data.startDay ?? dayOf(this.now),
        dueDay: data.dueDay ?? null,
        completedAt: null,
        archivedAt: null,
        pageId: data.pageId ?? null,
        position: data.position ?? this.goals.filter((item) => item.deletedAt === null).length,
        revision: 1,
        habitRemoved: false,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.goals.push(record);
      this.log('create', 'goal', record.id, 'Meta criada');
      return ok(this.#goalDetail(record), 201);
    }

    if (route === 'PUT /goals/order') {
      const parsed = goalOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de metas inválida.');
      const alive = this.goals.filter((item) => item.deletedAt === null);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as metas.');
      }
      for (const [position, id] of ids.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      this.log('custom', 'goal_order', 'goals', 'Ordem das metas alterada', false);
      return ok({
        items: this.goals
          .filter((item) => item.deletedAt === null)
          .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
          .map((item) => this.#goalSummary(item)),
      });
    }

    const goalActionMatch = /^\/goals\/([^/]+)\/(progress|archive|unarchive|complete|reopen)$/.exec(
      path,
    );
    if (goalActionMatch !== null) {
      const record =
        goalActionMatch[1] === undefined ? undefined : this.#goalRecord(goalActionMatch[1]);
      if (!record) return fail(404, 'not_found', 'Meta não encontrada.');
      const action = goalActionMatch[2];

      if (action === 'progress' && method === 'GET') return ok(this.#goalProgressOf(record));

      if (method === 'POST') {
        if (action === 'archive') record.archivedAt = this.now;
        else if (action === 'unarchive') record.archivedAt = null;
        else if (action === 'complete') {
          if (record.kind === 'numeric') {
            return fail(400, 'validation_error', 'Só meta de sim/não ou por marcos conclui à mão.');
          }
          record.completedAt = this.now;
        } else if (action === 'reopen') record.completedAt = null;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'goal', record.id, 'Meta atualizada');
        return ok(this.#goalDetail(record));
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const goalCheckinMatch = /^\/goals\/([^/]+)\/checkins(?:\/([^/]+))?$/.exec(path);
    if (goalCheckinMatch !== null) {
      const record =
        goalCheckinMatch[1] === undefined ? undefined : this.#goalRecord(goalCheckinMatch[1]);
      if (!record) return fail(404, 'not_found', 'Meta não encontrada.');

      if (method === 'POST' && goalCheckinMatch[2] === undefined) {
        if (record.source === 'habit') {
          return fail(
            409,
            'invalid_state',
            'Meta alimentada por hábito não aceita check-in manual.',
          );
        }
        if (record.kind !== 'numeric') {
          return fail(400, 'validation_error', 'Só meta numérica tem registro de progresso.');
        }
        const parsed = goalCheckinInputSchema.safeParse(body);
        if (!parsed.success)
          return fail(400, 'validation_error', 'Registro de progresso inválido.');
        const checkin: FakeGoalCheckinRecord = {
          id: this.id(),
          goalId: record.id,
          day: parsed.data.day,
          value: parsed.data.value,
          note: parsed.data.note ?? null,
          createdAt: this.now + this.goalCheckins.length,
          deletedAt: null,
        };
        this.goalCheckins.push(checkin);
        this.log('create', 'goal_checkin', checkin.id, 'Progresso registrado');
        // O servidor devolve o detalhe da meta (5.2), não o check-in: o cliente aplica o
        // progresso novo no cache (REV-4-13 e FIX-W1).
        return ok(this.#goalDetail(record));
      }

      if (method === 'DELETE' && goalCheckinMatch[2] !== undefined) {
        const checkin = this.goalCheckins.find(
          (item) =>
            item.id === goalCheckinMatch[2] && item.goalId === record.id && item.deletedAt === null,
        );
        if (!checkin) return fail(404, 'not_found', 'Registro não encontrado.');
        checkin.deletedAt = this.now;
        this.log('delete', 'goal_checkin', checkin.id, 'Registro removido');
        return ok(this.#goalDetail(record));
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const goalMilestoneOrderMatch = /^\/goals\/([^/]+)\/milestones\/order$/.exec(path);
    if (goalMilestoneOrderMatch !== null && method === 'PUT') {
      const record =
        goalMilestoneOrderMatch[1] === undefined
          ? undefined
          : this.#goalRecord(goalMilestoneOrderMatch[1]);
      if (!record) return fail(404, 'not_found', 'Meta não encontrada.');
      const parsed = goalMilestoneOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de marcos inválida.');
      const alive = this.#goalMilestonesOf(record.id);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todos os marcos.');
      }
      for (const [position, id] of ids.entries()) {
        const milestone = alive.find((item) => item.id === id);
        if (milestone !== undefined) milestone.position = position;
      }
      record.revision += 1;
      record.updatedAt = this.now;
      return ok(this.#goalDetail(record));
    }

    const goalMilestoneMatch = /^\/goals\/([^/]+)\/milestones(?:\/([^/]+))?$/.exec(path);
    if (goalMilestoneMatch !== null) {
      const record =
        goalMilestoneMatch[1] === undefined ? undefined : this.#goalRecord(goalMilestoneMatch[1]);
      if (!record) return fail(404, 'not_found', 'Meta não encontrada.');

      if (method === 'POST' && goalMilestoneMatch[2] === undefined) {
        const parsed = goalMilestoneCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Marco inválido.');
        if (this.#goalMilestonesOf(record.id).length >= LIMITS.goalMilestones) {
          return fail(409, 'conflict', 'Teto de marcos atingido.');
        }
        const milestone: FakeGoalMilestoneRecord = {
          id: this.id(),
          goalId: record.id,
          title: parsed.data.title,
          dueDay: parsed.data.dueDay ?? null,
          doneAt: null,
          position: this.#goalMilestonesOf(record.id).length,
          deletedAt: null,
        };
        this.goalMilestones.push(milestone);
        this.log('create', 'goal_milestone', milestone.id, 'Marco criado');
        // O servidor devolve o detalhe da meta (5.2), com o marco novo na lista.
        return ok(this.#goalDetail(record));
      }

      if (goalMilestoneMatch[2] !== undefined && method === 'PATCH') {
        const milestone = this.goalMilestones.find(
          (item) =>
            item.id === goalMilestoneMatch[2] &&
            item.goalId === record.id &&
            item.deletedAt === null,
        );
        if (!milestone) return fail(404, 'not_found', 'Marco não encontrado.');
        const parsed = goalMilestoneUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Marco inválido.');
        // Retrato para o desfazer (I8): o servidor restaura o marco anterior.
        const before = {
          title: milestone.title,
          dueDay: milestone.dueDay,
          doneAt: milestone.doneAt,
          deletedAt: milestone.deletedAt,
        };
        if (parsed.data.title !== undefined) milestone.title = parsed.data.title;
        if (parsed.data.dueDay !== undefined) milestone.dueDay = parsed.data.dueDay;
        if (parsed.data.done !== undefined) {
          milestone.doneAt = parsed.data.done ? (milestone.doneAt ?? this.now) : null;
        }
        record.updatedAt = this.now;
        this.#milestoneUndo.set(
          this.log('update', 'goal_milestone', milestone.id, 'Marco alterado').id,
          before,
        );
        return ok(this.#goalDetail(record));
      }

      if (goalMilestoneMatch[2] !== undefined && method === 'DELETE') {
        const milestone = this.goalMilestones.find(
          (item) =>
            item.id === goalMilestoneMatch[2] &&
            item.goalId === record.id &&
            item.deletedAt === null,
        );
        if (!milestone) return fail(404, 'not_found', 'Marco não encontrado.');
        milestone.deletedAt = this.now;
        record.updatedAt = this.now;
        this.log('delete', 'goal_milestone', milestone.id, 'Marco removido');
        return ok(this.#goalDetail(record));
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const goalMatch = /^\/goals\/([^/]+)$/.exec(path);
    if (goalMatch) {
      const record = goalMatch[1] === undefined ? undefined : this.#goalRecord(goalMatch[1]);
      if (!record) return fail(404, 'not_found', 'Meta não encontrada.');
      if (method === 'GET') return ok(this.#goalDetail(record));
      if (method === 'PATCH') {
        const parsed = goalUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Meta inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A meta mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (
          data.lifeAreaId !== undefined &&
          data.lifeAreaId !== null &&
          !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
        ) {
          return fail(404, 'not_found', 'Área da vida não encontrada.');
        }
        if (
          data.habitId !== undefined &&
          data.habitId !== null &&
          !this.#habitRecord(data.habitId)
        ) {
          return fail(404, 'not_found', 'Hábito não encontrado.');
        }
        if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
          return fail(404, 'not_found', 'Página não encontrada.');
        }
        const nextStartDay = data.startDay ?? record.startDay;
        const nextDueDay = data.dueDay !== undefined ? data.dueDay : record.dueDay;
        if (nextDueDay !== null && nextDueDay < nextStartDay) {
          return fail(
            400,
            'validation_error',
            'O prazo precisa ser no mesmo dia do início ou depois.',
          );
        }
        if (data.title !== undefined) record.title = data.title;
        if (data.description !== undefined) record.description = data.description;
        if (data.lifeAreaId !== undefined) record.lifeAreaId = data.lifeAreaId;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.unit !== undefined) record.unit = data.unit;
        if (data.startValue !== undefined) record.startValue = data.startValue;
        if (data.targetValue !== undefined) record.targetValue = data.targetValue;
        if (data.source !== undefined) record.source = data.source;
        if (data.habitId !== undefined) record.habitId = data.habitId;
        if (data.habitMetric !== undefined) record.habitMetric = data.habitMetric;
        if (data.startDay !== undefined) record.startDay = data.startDay;
        if (data.dueDay !== undefined) record.dueDay = data.dueDay;
        if (data.position !== undefined) record.position = data.position;
        if (data.pageId !== undefined) record.pageId = data.pageId;
        // Coerência do hábito inteiro (4.3): só numérica tem valores; só a fonte `habit` liga.
        if (record.kind !== 'numeric') {
          record.startValue = null;
          record.targetValue = null;
          record.unit = null;
        }
        if (record.source !== 'habit') {
          record.habitId = null;
          record.habitMetric = null;
        }
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'goal', record.id, 'Meta atualizada');
        return ok(this.#goalDetail(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        this.log('delete', 'goal', record.id, 'Meta excluída');
        return ok({ ok: true });
      }
    }

    /* ---------- Roda da Vida (fase 4, seção 5.3) ---------- */

    if (route === 'GET /life-wheel') {
      const parsed = lifeWheelRangeQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Intervalo da Roda inválido.');
      const items: LifeWheelMonth[] = [];
      // O serviço devolve **todos** os meses do intervalo, inclusive os sem nota: o mês vazio
      // é a resposta de "ainda não avaliado" (REV-4-13).
      for (let month = parsed.data.from; month <= parsed.data.to; month = shiftMonth(month, 1)) {
        items.push(this.#lifeWheelMonth(month));
      }
      return ok({ items });
    }

    const lifeWheelMatch = /^\/life-wheel\/([^/]+)$/.exec(path);
    if (lifeWheelMatch !== null && method === 'PUT') {
      const parsedMonth = monthSchema.safeParse(lifeWheelMatch[1] ?? '');
      if (!parsedMonth.success) return fail(400, 'validation_error', 'Mês inválido.');
      const month = parsedMonth.data;
      if (month > dayOf(this.now).slice(0, 7)) {
        return fail(400, 'validation_error', 'Não dá para avaliar um mês futuro.');
      }
      const parsed = lifeWheelSaveInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Avaliação da Roda inválida.');
      for (const score of parsed.data.scores) {
        if (!this.lifeAreas.some((area) => area.id === score.lifeAreaId)) {
          return fail(404, 'not_found', 'Área da vida não encontrada.');
        }
      }
      const before = this.lifeWheelScores
        .filter((item) => item.month === month)
        .map((item) => ({ ...item }));
      this.lifeWheelScores = this.lifeWheelScores.filter((item) => item.month !== month);
      for (const score of parsed.data.scores) {
        this.lifeWheelScores.push({
          id: this.id(),
          month,
          lifeAreaId: score.lifeAreaId,
          score: score.score,
          note: score.note ?? null,
        });
      }
      this.#lifeWheelUndo.set(
        this.log('update', 'life_wheel_month', month, 'Roda da Vida avaliada').id,
        before,
      );
      return ok(this.#lifeWheelMonth(month));
    }

    /* ---------- Agenda (seção 5.1) ---------- */

    if (route === 'GET /agenda/sources') return ok({ items: this.#agendaSources() });
    if (route === 'GET /agenda/feed') return this.#agendaFeed(query);

    /* ---------- Google Calendar (fase 3, seção 5.1) ---------- */

    if (route === 'GET /integrations/google/status') return ok(this.googleStatus());

    if (route === 'POST /integrations/google/connect') {
      if (!this.google.configured) {
        return fail(
          409,
          'invalid_state',
          'Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET no .env. Veja o README.',
        );
      }
      const state = `fake-state-${this.#nextGoogleState}`;
      this.#nextGoogleState += 1;
      return ok({
        authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?client_id=fake-client&response_type=code&code_challenge=fake-challenge&code_challenge_method=S256&state=${state}`,
        expiresAt: this.now + GOOGLE_LIMITS.oauthStateTtlMs,
      });
    }

    if (route === 'GET /integrations/google/calendars') {
      if (this.google.status !== 'connected') {
        return fail(409, 'invalid_state', 'Conecte o Google antes de ver os calendários.');
      }
      return ok({ items: this.google.calendars.map((item) => ({ ...item })) });
    }

    if (route === 'PUT /integrations/google/calendars') {
      if (this.google.status !== 'connected') {
        return fail(409, 'invalid_state', 'Conecte o Google antes de escolher calendários.');
      }
      const parsed = googleCalendarsInputSchema.safeParse(body);
      if (!parsed.success) {
        return fail(400, 'validation_error', 'Escolha de calendários inválida.');
      }
      const choices = new Map(parsed.data.items.map((item) => [item.googleCalendarId, item]));
      if (
        choices.size !== this.google.calendars.length ||
        this.google.calendars.some((item) => !choices.has(item.googleCalendarId))
      ) {
        return fail(400, 'validation_error', 'A escolha precisa incluir todos os calendários.');
      }
      for (const calendar of this.google.calendars) {
        const choice = choices.get(calendar.googleCalendarId);
        if (choice === undefined) continue;
        if (choice.isSelected && !calendar.selectable) {
          return fail(
            400,
            'validation_error',
            'Calendário compartilhado: o escopo mínimo não dá acesso.',
          );
        }
        calendar.isSelected = choice.isSelected;
        if (choice.palette !== undefined) calendar.palette = choice.palette;
        // Escolher liga o calendário-espelho local; desmarcar não apaga (2.9 e 2.11).
        if (choice.isSelected && calendar.localCalendarId === null) {
          calendar.localCalendarId = this.id();
        }
      }
      return ok({ items: this.google.calendars.map((item) => ({ ...item })) });
    }

    if (route === 'POST /integrations/google/sync') {
      if (this.google.status !== 'connected') {
        return fail(409, 'invalid_state', 'Conecte o Google antes de sincronizar.');
      }
      if (
        this.google.lastManualSyncAt !== null &&
        this.now - this.google.lastManualSyncAt < GOOGLE_LIMITS.manualSyncGapMs
      ) {
        const retryAfterMs =
          GOOGLE_LIMITS.manualSyncGapMs - (this.now - this.google.lastManualSyncAt);
        return {
          status: 429,
          body: {
            error: {
              code: 'rate_limited',
              message: 'Aguarde antes de sincronizar de novo.',
              details: { retryAfterMs },
            },
          },
          headers: { 'Retry-After': String(Math.ceil(retryAfterMs / 1_000)) },
        };
      }
      const result: GoogleSyncResult = this.google.nextSync ?? {
        pulled: 0,
        pushed: this.google.pendingPushes,
        conflicts: 0,
        skipped: 0,
        errors: 0,
      };
      this.google.lastManualSyncAt = this.now;
      this.google.lastSyncAt = this.now;
      this.google.pendingPushes = Math.max(0, this.google.pendingPushes - result.pushed);
      this.google.lastSyncResult =
        result.errors > 0 ? 'error' : this.google.pendingPushes > 0 ? 'partial' : 'ok';
      if (result.errors === 0) this.google.error = null;
      this.google.nextPollAt = this.now + GOOGLE_LIMITS.pollIntervalMs;
      return ok(result);
    }

    if (route === 'POST /integrations/google/disconnect') {
      if (this.google.status !== 'connected') {
        return fail(409, 'invalid_state', 'O Google já está desconectado.');
      }
      const parsed = googleDisconnectInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pedido de desconexão inválido.');
      // O servidor conta os eventos importados **vivos** dos calendários-espelho e, com
      // `keepEvents = false`, apaga só eles (2.11 e REV-3-17). O espelho local existe para os
      // dois lados: a linha em `calendars` (`origin: 'google'`) e o `localCalendarId` da lista
      // remota; os dois entram.
      const mirrorIds = new Set(
        this.calendars
          .filter((item) => item.deletedAt === null && item.origin === 'google')
          .map((item) => item.id),
      );
      for (const remote of this.google.calendars) {
        if (remote.localCalendarId !== null) mirrorIds.add(remote.localCalendarId);
      }
      const imported = this.events.filter(
        (item) =>
          item.deletedAt === null && item.origin === 'google' && mirrorIds.has(item.calendarId),
      );
      if (!parsed.data.keepEvents) {
        for (const event of imported) event.deletedAt = this.now;
      }
      this.google.status = 'disconnected';
      this.google.accountEmail = null;
      this.google.connectedAt = null;
      this.google.scopes = [];
      this.google.error = null;
      this.google.nextPollAt = null;
      this.google.lastManualSyncAt = null;
      return ok({
        revoked: this.google.revokeAllowed,
        events: imported.length,
        kept: parsed.data.keepEvents,
      });
    }

    if (route === 'GET /integrations/google/conflicts') {
      const raw = Number(query.get('limit') ?? '50');
      const limit = Number.isFinite(raw) ? Math.min(50, Math.max(1, Math.trunc(raw))) : 50;
      return ok({ items: this.google.conflicts.slice(0, limit) });
    }

    return fail(404, 'not_found', 'Rota não encontrada.');
  }
}
