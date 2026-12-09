import {
  DEFAULT_SETTINGS,
  GOOGLE_LIMITS,
  HABIT_HEATMAP_DAYS,
  LIMITS,
  MCP_LIMITS,
  PAGE_ATTACHED_LIMIT,
  PERSON_PHOTO_MAX_BYTES,
  TASK_VIEWS,
  agendaFeedQuerySchema,
  calendarCreateInputSchema,
  calendarUpdateInputSchema,
  CALENDAR_PALETTES,
  circleCreateInputSchema,
  circleOrderInputSchema,
  circleUpdateInputSchema,
  cupolaCreateInputSchema,
  cupolaMemberRoleInputSchema,
  cupolaRenameInputSchema,
  docToMarkdown,
  dreamBoardBackgroundInputSchema,
  dreamBoardCreateInputSchema,
  dreamBoardItemCreateInputSchema,
  dreamBoardItemUpdateInputSchema,
  dreamBoardListQuerySchema,
  dreamBoardOrderInputSchema,
  dreamBoardUpdateInputSchema,
  dreamCopyInputSchema,
  dreamCreateInputSchema,
  dreamFromTravelInputSchema,
  dreamImageInputSchema,
  dreamLayoutInputSchema,
  dreamLinkInputSchema,
  dreamListQuerySchema,
  dreamMosaicMoveInputSchema,
  dreamOpenverseQuerySchema,
  dreamOrderInputSchema,
  dreamRealizeInputSchema,
  dreamRealizedQuerySchema,
  dreamTransformInputSchema,
  dreamUpdateInputSchema,
  editorDocSchema,
  eventCreateInputSchema,
  eventScopeQuerySchema,
  financeAccountAdjustInputSchema,
  financeAccountCreateInputSchema,
  financeAccountListQuerySchema,
  financeAccountOrderInputSchema,
  financeAccountUpdateInputSchema,
  FINANCE_IMPORT_MAX_BYTES,
  FINANCE_IMPORT_MAX_ROWS,
  financeBudgetDefaultInputSchema,
  financeBudgetMonthInputSchema,
  financeCardStatementsQuerySchema,
  financeCashFlowQuerySchema,
  financeCategoriesReportQuerySchema,
  financeCategoryCreateInputSchema,
  financeCategoryOrderInputSchema,
  financeCategoryUpdateInputSchema,
  financeImportCommitInputSchema,
  financeImportPreviewInputSchema,
  financeIncomeExpenseQuerySchema,
  financeMonthProjectionQuerySchema,
  financeNetWorthQuerySchema,
  financeOverviewQuerySchema,
  financeRecurrenceCreateInputSchema,
  financeRecurrenceSkipInputSchema,
  financeRecurrenceUpdateInputSchema,
  financeStatementPayInputSchema,
  financeTopExpensesQuerySchema,
  financeTransactionClearInputSchema,
  financeTransactionCreateInputSchema,
  financeTransactionExportQuerySchema,
  financeTransactionListQuerySchema,
  financeTransactionScopeQuerySchema,
  financeTransactionUpdateInputSchema,
  focusMarkInputSchema,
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
  journalDayUpdateInputSchema,
  lifeWheelRangeQuerySchema,
  lifeWheelSaveInputSchema,
  monthSchema,
  peopleImportCommitInputSchema,
  PEOPLE_IMPORT_CARDS,
  PEOPLE_IMPORT_MAX_BYTES,
  peopleListQuerySchema,
  personCadenceInputSchema,
  personCreateInputSchema,
  reviewCompleteInputSchema,
  personDateInputSchema,
  personDateUpdateInputSchema,
  personInteractionCreateInputSchema,
  personInteractionUpdateInputSchema,
  personNoteInputSchema,
  personSnoozeInputSchema,
  personUpdateInputSchema,
  projectAgendaQuerySchema,
  projectAreaInputSchema,
  projectCreateInputSchema,
  projectListQuerySchema,
  projectMilestoneCreateInputSchema,
  projectMilestoneUpdateInputSchema,
  projectStatusCreateInputSchema,
  projectStatusOrderInputSchema,
  projectStatusUpdateInputSchema,
  projectTasksQuerySchema,
  projectUpdateInputSchema,
  mcpClientCreateInputSchema,
  mcpClientPatchInputSchema,
  quoteCreateInputSchema,
  quoteOrderInputSchema,
  quoteUpdateInputSchema,
  routineCheckInputSchema,
  routineCreateInputSchema,
  routineStepsInputSchema,
  routineUpdateInputSchema,
  setTaggingsInputSchema,
  settingsSchema,
  searchQuerySchema,
  searchRecentCreateInputSchema,
  taggingsQuerySchema,
  taskCreateInputSchema,
  taskFromChecklistInputSchema,
  taskTimeBlockInputSchema,
  taskUpdateInputSchema,
  RATE_SCALE,
  convertToBrlCents,
  travelBudgetInputSchema,
  travelChecklistApplyInputSchema,
  travelChecklistCreateInputSchema,
  travelChecklistItemCreateInputSchema,
  travelChecklistItemUpdateInputSchema,
  travelChecklistTemplateCreateInputSchema,
  travelChecklistTemplateUpdateInputSchema,
  travelChecklistUpdateInputSchema,
  travelCompanionInputSchema,
  travelExpenseCreateInputSchema,
  travelExpenseRateInputSchema,
  travelExpenseUpdateInputSchema,
  travelGeocodeQuerySchema,
  travelItineraryItemCreateInputSchema,
  travelItineraryItemUpdateInputSchema,
  travelItineraryMoveInputSchema,
  travelPhotoOrderInputSchema,
  travelPhotoUpdateInputSchema,
  travelPlaceCreateInputSchema,
  travelPlaceListQuerySchema,
  travelPlaceSearchQuerySchema,
  travelPlaceTripInputSchema,
  travelPlaceUpdateInputSchema,
  travelPlaceVisitInputSchema,
  travelRateQuerySchema,
  travelRateRefreshInputSchema,
  travelReservationCreateInputSchema,
  travelReservationListQuerySchema,
  travelReservationPaidAccountInputSchema,
  travelReservationUpdateInputSchema,
  travelTripAccountInputSchema,
  travelTripAreaInputSchema,
  travelTripCoverInputSchema,
  travelTripCreateInputSchema,
  travelTripGoalInputSchema,
  travelTripListQuerySchema,
  travelTripOrderInputSchema,
  travelTripUpdateInputSchema,
  type ActivityEntry,
  type AgendaOccurrence,
  type AgendaSource,
  type Backup,
  type Calendar,
  type CalendarPalette,
  type CupolaMember,
  type CupolaRole,
  type CupolaSummary,
  type Dream,
  type DreamAppPhoto,
  type DreamBoard,
  type DreamBoardDetail,
  type DreamBoardItem,
  type DreamCredit,
  type DreamDetail,
  type DreamGeometry,
  type DreamImagePair,
  type DreamImageRef,
  type DreamLink,
  type DreamProgress,
  type DreamTravelCandidates,
  type EditorDoc,
  type ErrorCode,
  type EventDetail,
  type EventException,
  type EventStatus,
  type EventSummary,
  type FileMeta,
  type FinanceAccount,
  type FinanceAccountKind,
  type FinanceBudgetMonth,
  type FinanceBudgetMonthItem,
  type FinanceCategory,
  type FinanceCategoryKind,
  type FinanceCsvMapping,
  type FinanceImportBatch,
  type FinanceImportFormat,
  type FinanceImportPreview,
  type FinanceImportPreviewRow,
  type FinanceOverview,
  type FinanceOverviewStatement,
  type FinancePaymentMethod,
  type FinanceRecurrence,
  type FinanceStatement,
  type FinanceStatementSummary,
  type FinanceStatus,
  type FinanceSubscriptions,
  type FinanceTransaction,
  type FinanceTransactionKind,
  type Goal,
  type GoalCheckin,
  type GoalDetail,
  type GoalFinanceMetric,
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
  type McpActivityItem,
  type McpApproval,
  type McpApprovalPreview,
  type McpApprovalStatus,
  type McpClient,
  type McpConnection,
  type McpClientScope,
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
  type Circle,
  type CircleRef,
  type PeopleImportPreview,
  type PeopleImportPreviewRow,
  type PersonDate,
  type PersonDetail,
  type PersonInteraction,
  type PersonInteractionKind,
  type PersonMentionResolved,
  type PersonSummary,
  type ProjectCard,
  type ProjectDetail,
  type ProjectMilestone,
  type ProjectOverview,
  type ProjectStatus,
  type ProjectStatusKind,
  type ProjectTaskGroup,
  type ProjectTasks,
  type Quote,
  type Reminder,
  type ReviewPrevious,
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
  type PersonRef,
  type TravelBudgetCategory,
  type TravelBudgetSummary,
  type TravelChecklist,
  type TravelChecklistTemplate,
  type TravelCompanion,
  type TravelExpense,
  type TravelItinerary,
  type TravelItineraryDay,
  type TravelItineraryItem,
  type TravelMapData,
  type TravelOverview,
  type TravelOverviewTrip,
  type TravelPhoto,
  type TravelPlace,
  type TravelPlaceKind,
  type TravelRate,
  type TravelRateOrigin,
  type TravelReservation,
  type TravelReservationType,
  type TravelStatus,
  type TravelStop,
  type TravelTrip,
  type TravelTripDetail,
  type TravelTripImpact,
  type TravelTripRef,
  type Weather,
  type WeatherPlace,
} from '@cupula/contracts';
import { vi } from 'vitest';
import { daysBetween } from '../pages/people/people-format.ts';

export const FAKE_GRANTED_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;

export const FAKE_PASSWORD = 'uma frase bem comprida';
const ORIGIN = 'http://cupula.localhost:4317';
const PREFIX = '/api/v1';

export interface FakeCall {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  credentials: RequestCredentials | undefined;
  rawBody: string | undefined;
  body: unknown;
  form?: FormData | null;
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  raw?: { text: string; contentType: string };
}

function ok(body: unknown, status = 200): Reply {
  return { status, body };
}

function semPrevia(approval: McpApproval): McpApproval {
  if (approval.status === 'pending' || approval.preview === undefined) {
    return approval;
  }
  const semPreview = { ...approval };
  delete semPreview.preview;
  return semPreview;
}

function fail(
  status: number,
  code: ErrorCode,
  message: string,
  headers?: Record<string, string>,
): Reply {
  return { status, body: { error: { code, message } }, ...(headers ? { headers } : {}) };
}

function failWithDetails(
  status: number,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown>,
): Reply {
  return { status, body: { error: { code, message, details } } };
}

function noteTitleKey(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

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

interface FakePageRecord {
  id: string;
  parentId: string | null;
  cupolaId: string | null;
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

interface FakeVersionRecord extends PageVersionSummary {
  doc: EditorDoc;
  data: Record<string, unknown> | null;
}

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

interface FakeCalendarRecord extends Calendar {
  deletedAt: number | null;
}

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
  taskId: string | null;
  taskOccurrenceAt: number | null;
  status: EventStatus;
  revision: number;
  origin: 'local' | 'google';
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeTaskRecord extends Omit<TaskDetail, 'subtasks'> {
  userId: string;
  milestoneId: string | null;
  deletedAt: number | null;
}

interface FakeRoutineStepRecord extends RoutineStep {
  deletedAt: number | null;
}

interface FakeRoutineRecord extends Omit<RoutineDetail, 'steps'> {
  deletedAt: number | null;
}

interface FakeRoutineCheckRecord {
  id: string;
  routineId: string;
  stepId: string;
  day: string;
  checkedAt: number;
}

export interface FakeGoogleState {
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
  lastManualSyncAt: number | null;
  revokeAllowed: boolean;
  calendars: GoogleCalendar[];
  conflicts: GoogleConflict[];
  nextSync: GoogleSyncResult | null;
}

export interface FakeGoogleCalendarOptions {
  googleCalendarId?: string;
  accessRole?: GoogleAccessRole;
  isPrimary?: boolean;
  isSelected?: boolean;
  palette?: CalendarPalette;
  localCalendarId?: string | null;
}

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

export interface FakeSearchHit extends Omit<SearchHit, 'day'> {
  day?: string | null;
  lifeAreaId?: string | null;
  cupolaId?: string | null;
  updatedAt?: number;
}

interface FakeJournalDayRecord {
  id: string;
  day: string;
  pageId: string | null;
  mood: number | null;
  starred: boolean;
  highlight: string | null;
  createdAt: number;
  updatedAt: number;
}

interface FakeWeeklyReviewRecord {
  id: string;
  weekStart: string;
  status: 'done' | 'skipped';
  pageId: string | null;
  answers: Record<string, string>;
  highlight: string | null;
  completedAt: number | null;
  revision: number;
}

interface FakeTaskFocusRecord {
  id: string;
  taskId: string;
  weekStart: string;
}

interface FakeSearchRecentRecord {
  id: string;
  query: string;
  queryKey: string;
  usedAt: number;
}

interface FakeQuoteRecord {
  id: string;
  text: string;
  author: string | null;
  position: number;
  deletedAt: number | null;
}

interface FakeSpecialPageRecord {
  kind: 'journal' | 'reviews';
  pageId: string;
}

interface FakeWeatherCacheRecord {
  latitude: number;
  longitude: number;
  city: WeatherPlace;
  fetchedAt: number;
}

interface FakeHabitRecord extends Habit {
  deletedAt: number | null;
}

interface FakeHabitLogRecord {
  id: string;
  habitId: string;
  day: string;
  value: number;
}

interface FakeGoalRecord extends Omit<
  Goal,
  'progress' | 'habitRemoved' | 'financeAccountWarning' | 'projectRemoved' | 'projectCancelled'
> {
  deletedAt: number | null;
}

interface FakeGoalMilestoneRecord extends GoalMilestone {
  deletedAt: number | null;
}

interface FakeGoalCheckinRecord extends GoalCheckin {
  deletedAt: number | null;
}

interface FakeLifeWheelScoreRecord {
  id: string;
  month: string;
  lifeAreaId: string;
  score: number;
  note: string | null;
}

interface FakeFinanceAccountRecord {
  id: string;
  name: string;
  kind: FinanceAccountKind;
  openingBalanceCents: number;
  openingDay: string;
  color: string;
  icon: string | null;
  closingDay: number | null;
  dueDay: number | null;
  creditLimitCents: number | null;
  csvMapping: FinanceCsvMapping | null;
  archivedAt: number | null;
  pageId: string | null;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeFinanceCategoryRecord {
  id: string;
  name: string;
  kind: FinanceCategoryKind;
  parentId: string | null;
  color: string;
  icon: string | null;
  position: number;
  deletedAt: number | null;
}

interface FakeFinanceTransactionRecord {
  id: string;
  kind: FinanceTransactionKind;
  day: string;
  amountCents: number;
  accountId: string;
  transferAccountId: string | null;
  categoryId: string | null;
  description: string;
  note: string | null;
  paymentMethod: FinancePaymentMethod | null;
  status: FinanceStatus;
  statementMonth: string | null;
  installmentGroupId: string | null;
  installmentIndex: number | null;
  installmentCount: number | null;
  recurrenceId: string | null;
  occurrenceDay: string | null;
  importBatchId: string | null;
  externalId: string | null;
  autoClear: boolean;
  pageId: string | null;
  travelExpenseId?: string | null;
  tagIds: string[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeFinanceRecurrenceRecord {
  id: string;
  kind: FinanceTransactionKind;
  amountCents: number;
  accountId: string;
  transferAccountId: string | null;
  categoryId: string | null;
  description: string;
  note: string | null;
  paymentMethod: FinancePaymentMethod | null;
  rrule: string;
  startDay: string;
  endDay: string | null;
  remindDaysBefore: number;
  autoClear: boolean;
  isSubscription: boolean;
  paused: boolean;
  exceptions: string[];
  pageId: string | null;
  tagIds: string[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeFinanceBudgetRecord {
  id: string;
  categoryId: string;
  month: string | null;
  startMonth: string;
  amountCents: number;
}

interface FakeFinanceImportBatchRecord extends FinanceImportBatch {
  deletedAt: number | null;
}

interface FakeFinancePreviewRecord {
  accountId: string;
  format: FinanceImportFormat;
  fileName: string;
  mapping: FinanceCsvMapping | null;
  rows: FinanceImportPreviewRow[];
  duplicateCount: number;
}

interface FakeCupolaRecord {
  id: string;
  name: string;
  isPersonal: boolean;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeCupolaMemberRecord {
  cupolaId: string;
  userId: string;
  displayName: string;
  role: CupolaRole;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeProjectStatusRecord {
  id: string;
  cupolaId: string;
  name: string;
  kind: ProjectStatusKind;
  palette: CalendarPalette;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeProjectRecord {
  id: string;
  cupolaId: string;
  statusId: string;
  name: string;
  description: string | null;
  icon: string | null;
  palette: CalendarPalette;
  priority: TaskPriority;
  startDay: string | null;
  dueDay: string | null;
  pageId: string | null;
  remindEnabled: boolean;
  manualProgress: number | null;
  closedAt: number | null;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeProjectMilestoneRecord {
  id: string;
  projectId: string;
  title: string;
  day: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeProjectAreaRecord {
  projectId: string;
  userId: string;
  lifeAreaId: string | null;
  revision: number;
}

interface FakeCircleRecord {
  id: string;
  name: string;
  nameKey: string;
  palette: CalendarPalette;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakePersonRecord {
  id: string;
  name: string;
  nameKey: string;
  nickname: string | null;
  photoFileId: string | null;
  company: string | null;
  role: string | null;
  metWhere: string | null;
  pageId: string | null;
  lifeAreaId: string | null;
  birthMonth: number | null;
  birthDay: number | null;
  birthYear: number | null;
  remindDaysBefore: number;
  contactEveryDays: number | null;
  cadenceStartedDay: string | null;
  contactSnoozedUntil: string | null;
  importBatchId: string | null;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakePersonEmailRecord {
  id: string;
  personId: string;
  label: string;
  address: string;
  addressKey: string;
  revision: number;
  deletedAt: number | null;
}

interface FakePersonPhoneRecord {
  id: string;
  personId: string;
  label: string;
  number: string;
  numberKey: string;
  revision: number;
  deletedAt: number | null;
}

interface FakePersonLinkRecord {
  id: string;
  personId: string;
  label: string;
  url: string;
  revision: number;
  deletedAt: number | null;
}

interface FakePersonCircleRecord {
  personId: string;
  circleId: string;
  revision: number;
  deletedAt: number | null;
}

interface FakePersonInteractionRecord {
  id: string;
  personId: string;
  kind: PersonInteractionKind;
  occurredOn: string;
  summary: string;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakePersonDateRecord {
  id: string;
  personId: string;
  label: string;
  month: number;
  day: number;
  year: number | null;
  yearly: boolean;
  revision: number;
  deletedAt: number | null;
}

interface FakeEventPersonRecord {
  eventId: string;
  personId: string;
  revision: number;
  deletedAt: number | null;
}

interface FakeTaskPersonRecord {
  taskId: string;
  personId: string;
  revision: number;
  deletedAt: number | null;
}

interface FakePersonImportBatchRecord {
  id: string;
  fileName: string;
  contactCount: number;
  importedCount: number;
  duplicateCount: number;
  skippedCount: number;
  createdAt: number;
  deletedAt: number | null;
}

interface FakePeoplePreviewRecord {
  fileName: string;
  rows: PeopleImportPreviewRow[];
  body: string;
}

export interface FakePersonOptions {
  nickname?: string | null;
  photoFileId?: string | null;
  company?: string | null;
  role?: string | null;
  metWhere?: string | null;
  birthMonth?: number | null;
  birthDay?: number | null;
  birthYear?: number | null;
  emails?: readonly { label: string; address: string }[];
  phones?: readonly { label: string; number: string }[];
  links?: readonly { label: string; url: string }[];
  circleIds?: readonly string[];
  tagIds?: readonly string[];
  lifeAreaId?: string | null;
  pageId?: string | null;
  remindDaysBefore?: number;
  contactEveryDays?: number | null;
  cadenceStartedDay?: string | null;
  contactSnoozedUntil?: string | null;
  importBatchId?: string | null;
}

export interface FakeCircleOptions {
  palette?: CalendarPalette;
  position?: number;
}

export interface FakePersonInteractionOptions {
  kind?: PersonInteractionKind;
  occurredOn?: string;
  summary?: string;
}

export interface FakePersonDateOptions {
  label: string;
  month: number;
  day: number;
  year?: number | null;
  yearly?: boolean;
}

const FAKE_USER_ID = '00000000-0000-7000-8000-fffffffffff1';
const FAKE_USER_NAME = 'Você';

const FAKE_DEFAULT_PROJECT_STATUSES: readonly {
  readonly name: string;
  readonly kind: ProjectStatusKind;
  readonly palette: CalendarPalette;
}[] = [
  { name: 'Ideia', kind: 'not_started', palette: 'blue' },
  { name: 'Planejado', kind: 'not_started', palette: 'violet' },
  { name: 'Em andamento', kind: 'active', palette: 'amber' },
  { name: 'Pausado', kind: 'paused', palette: 'orange' },
  { name: 'Concluído', kind: 'done', palette: 'green' },
  { name: 'Cancelado', kind: 'cancelled', palette: 'red' },
];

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
  financeMetric?: GoalFinanceMetric | null;
  financeAccountIds?: string[];
  startDay?: string;
  dueDay?: string | null;
  completedAt?: number | null;
  archivedAt?: number | null;
  pageId?: string | null;
  projectId?: string | null;
  position?: number;
}

export interface FakeGoalMilestoneOptions {
  dueDay?: string | null;
  done?: boolean;
}

export interface FakeFinanceAccountOptions {
  openingBalanceCents?: number;
  openingDay?: string;
  color?: string;
  icon?: string | null;
  closingDay?: number | null;
  dueDay?: number | null;
  creditLimitCents?: number | null;
  archivedAt?: number | null;
  pageId?: string | null;
  position?: number;
}

export interface FakeFinanceCategoryOptions {
  parentId?: string | null;
  color?: string;
  icon?: string | null;
  position?: number;
}

export interface FakeFinanceTransactionOptions {
  kind?: FinanceTransactionKind;
  day?: string;
  amountCents?: number;
  accountId?: string;
  transferAccountId?: string | null;
  categoryId?: string | null;
  note?: string | null;
  paymentMethod?: FinancePaymentMethod | null;
  status?: FinanceStatus;
  statementMonth?: string | null;
  installmentGroupId?: string | null;
  installmentIndex?: number | null;
  installmentCount?: number | null;
  recurrenceId?: string | null;
  occurrenceDay?: string | null;
  importBatchId?: string | null;
  externalId?: string | null;
  autoClear?: boolean;
  pageId?: string | null;
  tagIds?: string[];
}

export interface FakeFinanceRecurrenceOptions {
  kind?: FinanceTransactionKind;
  amountCents?: number;
  accountId?: string;
  transferAccountId?: string | null;
  categoryId?: string | null;
  note?: string | null;
  paymentMethod?: FinancePaymentMethod | null;
  rrule?: string;
  startDay?: string;
  endDay?: string | null;
  remindDaysBefore?: number;
  autoClear?: boolean;
  isSubscription?: boolean;
  paused?: boolean;
  exceptions?: string[];
  pageId?: string | null;
  tagIds?: string[];
}

export interface FakeFinanceBudgetOptions {
  month?: string | null;
  startMonth?: string;
}

export interface FakeCalendarOptions {
  palette?: CalendarPalette;
  isDefault?: boolean;
  isVisible?: boolean;
  origin?: 'local' | 'google';
  googleCalendarId?: string | null;
}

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
  origin?: 'local' | 'google';
  taskId?: string | null;
  personIds?: readonly string[];
}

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

export interface FakeProjectTaskOptions extends FakeTaskOptions {
  projectId?: string | null;
  milestoneId?: string | null;
  personIds?: readonly string[];
}

export interface FakeCupolaOptions {
  name?: string;
  isPersonal?: boolean;
}

export interface FakeProjectStatusOptions {
  cupolaId?: string;
  kind?: ProjectStatusKind;
  palette?: CalendarPalette;
  position?: number;
}

export interface FakeProjectOptions {
  cupolaId?: string;
  statusId?: string;
  description?: string | null;
  icon?: string | null;
  palette?: CalendarPalette;
  priority?: TaskPriority;
  startDay?: string | null;
  dueDay?: string | null;
  pageId?: string | null;
  remindEnabled?: boolean;
  manualProgress?: number | null;
  lifeAreaId?: string | null;
}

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
  {
    ref: 'b.trip',
    name: 'Viagem',
    description: 'Destino e datas, roteiro, bagagem e avisos.',
    icon: '✈️',
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(body: unknown, key: string): string {
  const value = isRecord(body) ? body[key] : undefined;
  return typeof value === 'string' ? value : '';
}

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

const DAY_MS = 24 * 60 * 60 * 1_000;
const FAKE_FINANCE_COLOR = '#' + '7f9c84';
const FAKE_RULE_ITERATIONS = 1_000;
const FAKE_RULE_OCCURRENCES = 400;

type FakeFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

interface FakeRule {
  freq: FakeFrequency;
  interval: number;
  count: number | null;
  until: number | null;
  byDay: number[] | null;
  byMonthDay: number[];
  byMonth: number[];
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
const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;
const SHORT_MONTH_NAMES = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
] as const;

const FAKE_BUILTIN_QUOTES: readonly Quote[] = [
  {
    id: '00000000-0000-7000-8000-0000000000b1',
    text: 'A persistência é o caminho do êxito.',
    author: 'Charles Chaplin',
    position: 0,
  },
  {
    id: '00000000-0000-7000-8000-0000000000b2',
    text: 'Nada é tão nosso quanto os nossos sonhos.',
    author: 'Dostoiévski',
    position: 1,
  },
  {
    id: '00000000-0000-7000-8000-0000000000b3',
    text: 'O essencial é invisível aos olhos.',
    author: 'Antoine de Saint-Exupéry',
    position: 2,
  },
  {
    id: '00000000-0000-7000-8000-0000000000b4',
    text: 'Quem olha para fora sonha; quem olha para dentro desperta.',
    author: 'Carl Jung',
    position: 3,
  },
];

function quoteHash(value: string): number {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return hash >>> 0;
}

function searchKeyOf(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function dayStartOf(instant: number): number {
  const date = new Date(instant);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function dayOf(instant: number): string {
  return new Date(dayStartOf(instant)).toISOString().slice(0, 10);
}

function instantOfDay(day: string): number | null {
  const match = DAY_FORMAT.exec(day);
  if (match === null) return null;
  const instant = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return dayOf(instant) === day ? instant : null;
}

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
    byMonthDay: ruleNumberList(parts.get('BYMONTHDAY'), -31, 31),
    byMonth: ruleNumberList(parts.get('BYMONTH'), 1, 12).sort((left, right) => left - right),
  };
}

function ruleNumberList(raw: string | undefined, min: number, max: number): number[] {
  if (raw === undefined) return [];
  const values = raw
    .split(',')
    .map(Number)
    .filter((value) => Number.isInteger(value) && value !== 0 && value >= min && value <= max);
  return [...new Set(values)];
}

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

function lastDayOfMonthUtc(instant: number): number {
  const date = new Date(instant);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

function monthDayInstant(monthBase: number, day: number): number {
  const date = new Date(monthBase);
  const lastDay = lastDayOfMonthUtc(monthBase);
  const target = day < 0 ? Math.max(1, lastDay + day + 1) : Math.min(day, lastDay);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), target);
}

function* fakeFinanceCandidates(rule: FakeRule, startDay: string): Generator<string> {
  const start = instantOfDay(startDay);
  if (start === null) return;
  const date = new Date(start);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + 1;
  const days = rule.byMonthDay.length > 0 ? rule.byMonthDay : [date.getUTCDate()];
  const months = rule.byMonth.length > 0 ? rule.byMonth : [month];
  const firstMonth = Date.UTC(year, month - 1, 1);
  for (let step = 0; step < FAKE_RULE_ITERATIONS; step += 1) {
    const bases =
      rule.freq === 'MONTHLY'
        ? [addMonthsUtc(firstMonth, step * rule.interval)]
        : months.map((item) => Date.UTC(year + step * rule.interval, item - 1, 1));
    for (const base of bases) {
      if (rule.freq === 'MONTHLY' && rule.byMonth.length > 0) {
        if (!rule.byMonth.includes(new Date(base).getUTCMonth() + 1)) continue;
      }
      for (const day of days) {
        yield dayOf(monthDayInstant(base, day));
      }
    }
  }
}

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

function dueOf(task: { dueAt: number | null; dueDate: string | null }): number | null {
  if (task.dueAt !== null) return task.dueAt;
  if (task.dueDate !== null) return instantOfDay(task.dueDate);
  return null;
}

function ruleWithoutCount(rule: string): string {
  const parts = rule.split(';').filter((segment) => !segment.startsWith('COUNT='));
  return parts.join(';');
}

function shiftDay(day: string, days: number): string {
  const instant = instantOfDay(day);
  return instant === null ? day : dayOf(instant + days * DAY_MS);
}

function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

function shiftMonth(month: string, delta: number): string {
  const index = monthIndex(month) + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}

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

function heatLevel(kind: HabitKind, target: number | null, value: number): number {
  if (value <= 0) return 0;
  if (kind === 'check') return 4;
  const goal = target !== null && target > 0 ? target : 1;
  if (value >= goal) return 4;
  return Math.min(3, Math.max(1, Math.ceil((value / goal) * 3)));
}

function percentBetween(current: number, start: number, target: number): number {
  if (target === start) return current >= target ? 100 : 0;
  return Math.min(100, Math.max(0, ((current - start) / (target - start)) * 100));
}

function financeValidDay(day: string): boolean {
  const instant = instantOfDay(day);
  if (instant === null) return false;
  return new Date(instant).toISOString().slice(0, 10) === day;
}

function financeMonthFromIndex(index: number): string {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`;
}

function financeStatementMonth(day: string, closingDay: number, dueDay: number): string {
  const closingIndex =
    monthIndex(day.slice(0, 7)) + (Number(day.slice(8, 10)) > closingDay ? 1 : 0);
  return financeMonthFromIndex(closingIndex + (dueDay > closingDay ? 0 : 1));
}

function financeStatementDates(
  month: string,
  closingDay: number,
  dueDay: number,
): { closingDate: string; dueDate: string } {
  const dueIndex = monthIndex(month);
  const closingIndex = dueDay > closingDay ? dueIndex : dueIndex - 1;
  return {
    closingDate: `${financeMonthFromIndex(closingIndex)}-${String(closingDay).padStart(2, '0')}`,
    dueDate: `${month}-${String(dueDay).padStart(2, '0')}`,
  };
}

function financeInstallmentMonths(firstMonth: string, count: number): string[] {
  const start = monthIndex(firstMonth);
  return Array.from({ length: count }, (_, index) => financeMonthFromIndex(start + index));
}

function financeCentsFromText(raw: string, decimal: 'comma' | 'dot'): number | null {
  let text = raw.trim().replace(/R\$/g, '').replace(/\s/g, '');
  if (text === '') return null;
  const negative = text.startsWith('(') && text.endsWith(')');
  if (negative) text = text.slice(1, -1);
  if (decimal === 'comma') {
    text = text.replaceAll('.', '').replace(',', '.');
  } else {
    text = text.replaceAll(',', '');
  }
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const isNegative = negative || text.startsWith('-');
  const magnitude = Math.abs(Number(text));
  const cents = Math.round(magnitude * 100);
  if (!Number.isSafeInteger(cents)) return null;
  return isNegative ? -cents : cents;
}

function financeNormalizeDescription(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function financeCsvCells(line: string, separator: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line.charAt(index);
    if (character === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (character === separator && !quoted) {
      cells.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current);
  return cells;
}

const FAKE_CSV_MAPPING: FinanceCsvMapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 0,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

const THIS_FORBIDDEN_FIELDS = ['calendarId', 'pageId', 'reminderMinutes', 'rrule'] as const;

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

interface FakeTravelTripRecord {
  id: string;
  name: string;
  cupolaId: string | null;
  myRole: CupolaRole | null;
  status: 'dream' | 'planning' | 'cancelled';
  startDay: string | null;
  endDay: string | null;
  timeZone: string;
  coverFileId: string | null;
  lifeAreaId: string | null;
  pageId: string | null;
  defaultAccountId: string | null;
  budgetTotalCents: number;
  remindEnabled: boolean;
  goalId: string | null;
  wishPlaceId: string | null;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeTravelStopRecord {
  id: string;
  tripId: string;
  city: string;
  country: string;
  countryCode: string | null;
  startDay: string;
  endDay: string;
  timeZone: string | null;
  lat: number | null;
  lon: number | null;
  position: number;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelItineraryRecord {
  id: string;
  tripId: string;
  day: string | null;
  position: number;
  title: string;
  time: string | null;
  place: string | null;
  note: string | null;
  link: string | null;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelReservationRecord {
  id: string;
  tripId: string;
  type: TravelReservationType;
  title: string;
  startAt: number;
  endAt: number;
  timeZone: string;
  place: string | null;
  confirmationCode: string | null;
  amountMinor: number | null;
  currency: string | null;
  status: 'pending' | 'confirmed' | 'cancelled';
  paid: boolean;
  paidExpenseId: string | null;
  remindMinutes: number | null;
  note: string | null;
  airline: string | null;
  flightNumber: string | null;
  origin: string | null;
  destination: string | null;
  address: string | null;
  checkIn: string | null;
  checkOut: string | null;
  fileIds: string[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeTravelExpenseRecord {
  id: string;
  tripId: string;
  category: TravelBudgetCategory;
  description: string;
  day: string;
  amountMinor: number;
  currency: string;
  rateScaled: number;
  rateSource: 'api' | 'manual';
  rateDay: string;
  brlCents: number;
  accountId: string;
  paidByUserId: string;
  reservationId: string | null;
  transactionId: string | null;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeTravelBudgetRecord {
  tripId: string;
  category: TravelBudgetCategory;
  plannedCents: number;
  revision: number;
}

interface FakeTravelRateRecord {
  currency: string;
  day: string;
  rateScaled: number;
  source: TravelRateOrigin;
  fetchedAt: number;
}

interface FakeTravelChecklistTemplateRecord {
  id: string;
  name: string;
  position: number;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelChecklistTemplateItemRecord {
  id: string;
  templateId: string;
  title: string;
  position: number;
  deletedAt: number | null;
}

interface FakeTravelChecklistRecord {
  id: string;
  tripId: string;
  templateId: string | null;
  name: string;
  position: number;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelChecklistItemRecord {
  id: string;
  checklistId: string;
  title: string;
  checked: boolean;
  position: number;
  taskId: string | null;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelPhotoRecord {
  id: string;
  tripId: string;
  fileId: string;
  position: number;
  caption: string | null;
  takenDay: string | null;
  revision: number;
  deletedAt: number | null;
}

interface FakeTravelPlaceRecord {
  id: string;
  name: string;
  city: string;
  country: string;
  countryCode: string | null;
  lat: number | null;
  lon: number | null;
  note: string | null;
  kind: TravelPlaceKind;
  tripId: string | null;
  itineraryItemId: string | null;
  visitedDay: string | null;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeTravelCompanionRecord {
  tripId: string;
  personId: string;
  revision: number;
  deletedAt: number | null;
}

interface FakeDreamCreditRecord {
  creator: string | null;
  creatorUrl: string | null;
  license: 'cc0' | 'by' | 'by-sa';
  licenseVersion: string | null;
  licenseUrl: string | null;
  landingUrl: string | null;
  sourceId: string;
}

interface FakeDreamBoardRecord {
  id: string;
  cupolaId: string | null;
  name: string;
  isMain: boolean;
  background: 'paper' | 'lavender' | 'night' | 'mist' | 'image';
  backgroundFileId: string | null;
  backgroundThumbFileId: string | null;
  layoutRevision: number;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeDreamRecord {
  id: string;
  cupolaId: string | null;
  title: string;
  phrase: string | null;
  imageFileId: string | null;
  imageThumbFileId: string | null;
  imageSource: 'upload' | 'app' | 'openverse' | null;
  credit: FakeDreamCreditRecord | null;
  lifeAreaId: string | null;
  horizonKind: 'year' | 'someday' | 'date';
  horizonYear: number | null;
  horizonDay: string | null;
  status: 'dreaming' | 'on_the_way' | 'realized';
  pageId: string | null;
  realizedDay: string | null;
  realizedNote: string | null;
  realizedFileId: string | null;
  realizedThumbFileId: string | null;
  position: number;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

interface FakeDreamBoardItemRecord {
  id: string;
  boardId: string;
  kind: 'dream' | 'text' | 'image';
  dreamId: string | null;
  text: string | null;
  textStyle: 'title' | 'phrase' | null;
  imageFileId: string | null;
  imageThumbFileId: string | null;
  imageSource: 'upload' | 'app' | 'openverse' | null;
  credit: FakeDreamCreditRecord | null;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  z: number;
  mosaicPosition: number;
  revision: number;
  deletedAt: number | null;
}

interface FakeDreamLinkRecord {
  id: string;
  dreamId: string;
  targetType: 'goal' | 'project' | 'travel_trip' | 'travel_place';
  targetId: string;
  suggestionDismissedAt: number | null;
  revision: number;
  deletedAt: number | null;
}

export interface FakeDreamOptions {
  cupolaId?: string | null;
  phrase?: string | null;
  lifeAreaId?: string | null;
  tagIds?: string[];
  horizon?: {
    kind: 'year' | 'someday' | 'date';
    year?: number | null | undefined;
    day?: string | null | undefined;
  };
  status?: 'dreaming' | 'on_the_way' | 'realized';
  image?: {
    fileId: string;
    thumbFileId: string;
    source: 'upload' | 'app' | 'openverse';
    credit?: FakeDreamCreditRecord | null | undefined;
  } | null;
  realized?: { day: string; note?: string | null } | null;
  pageId?: string | null;
  position?: number;
}

export interface FakeDreamBoardOptions {
  cupolaId?: string | null;
  isMain?: boolean;
  background?: 'paper' | 'lavender' | 'night' | 'mist' | 'image';
  backgroundFileId?: string | null;
  backgroundThumbFileId?: string | null;
  position?: number;
}

export interface FakeDreamBoardItemOptions {
  kind: 'dream' | 'text' | 'image';
  dreamId?: string;
  text?: string;
  textStyle?: 'title' | 'phrase';
  image?: {
    fileId: string;
    thumbFileId: string;
    source: 'upload' | 'app' | 'openverse';
    credit?: FakeDreamCreditRecord | null;
  };
  geometry?: Partial<DreamGeometry>;
}

export interface FakeTravelStopOptions {
  city: string;
  country: string;
  countryCode?: string | null | undefined;
  startDay: string;
  endDay: string;
  timeZone?: string | null | undefined;
  lat?: number | null | undefined;
  lon?: number | null | undefined;
}

export interface FakeTravelTripOptions {
  cupolaId?: string | null;
  myRole?: CupolaRole | null;
  lifeAreaId?: string | null;
  tagIds?: string[];
  status?: 'dream' | 'planning' | 'cancelled';
  startDay?: string | null;
  endDay?: string | null;
  timeZone?: string;
  defaultAccountId?: string | null;
  budgetTotalCents?: number;
  remindEnabled?: boolean;
  goalId?: string | null;
  wishPlaceId?: string | null;
  position?: number;
  stops?: FakeTravelStopOptions[];
  createNote?: boolean;
  seedChecklists?: boolean;
}

export interface FakeTravelItineraryOptions {
  day?: string | null;
  title: string;
  time?: string | null;
  place?: string | null;
  note?: string | null;
  link?: string | null;
}

export interface FakeTravelReservationOptions {
  type?: TravelReservationType;
  title?: string;
  startAt: number;
  endAt: number;
  timeZone?: string;
  place?: string | null;
  confirmationCode?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
  status?: 'pending' | 'confirmed' | 'cancelled';
  paid?: boolean;
  remindMinutes?: number | null;
  note?: string | null;
  flight?: {
    airline?: string | null;
    number?: string | null;
    origin?: string | null;
    destination?: string | null;
  };
  stay?: { address?: string | null; checkIn?: string | null; checkOut?: string | null };
}

export interface FakeTravelExpenseOptions {
  category?: TravelBudgetCategory;
  description?: string;
  day?: string;
  amountMinor: number;
  currency?: string;
  rateScaled?: number;
  rateSource?: 'api' | 'manual';
  accountId?: string;
  reservationId?: string | null;
}

export interface FakeTravelPhotoOptions {
  caption?: string | null;
  takenDay?: string | null;
  fileName?: string;
}

export interface FakeTravelPlaceOptions {
  city?: string;
  country?: string;
  countryCode?: string | null;
  lat?: number | null;
  lon?: number | null;
  note?: string | null;
  kind?: TravelPlaceKind;
  tripId?: string | null;
  itineraryItemId?: string | null;
  visitedDay?: string | null;
}

function travelZonedDay(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function travelZonedClock(instant: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('hour')}:${value('minute')}`;
}

function travelZonedInstant(day: string, time: string, timeZone: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const guess = Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, hours ?? 0, minutes ?? 0);
  const offsetAt = (instant: number): number => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(instant));
    const value = (type: string): number =>
      Number(parts.find((part) => part.type === type)?.value ?? '0');
    const local = Date.UTC(
      value('year'),
      value('month') - 1,
      value('day'),
      value('hour'),
      value('minute'),
      value('second'),
    );
    return local - instant;
  };
  const before = guess - offsetAt(guess - DAY_MS);
  const after = guess - offsetAt(guess + DAY_MS);
  const exact = [before, after].filter((instant) => instant + offsetAt(instant) === guess);
  return exact.length === 0 ? before : Math.min(...exact);
}

function travelRangeDays(startDay: string, endDay: string): string[] {
  const days: string[] = [];
  let day = startDay;
  for (let guard = 0; guard < 366 && day <= endDay; guard += 1) {
    days.push(day);
    day = shiftDay(day, 1);
  }
  return days;
}

function travelDayDistance(startDay: string, endDay: string): number {
  const start = instantOfDay(startDay);
  const end = instantOfDay(endDay);
  if (start === null || end === null) return 0;
  return Math.round((end - start) / DAY_MS);
}

function travelEffectiveRange(
  trip: { startDay: string | null; endDay: string | null },
  stops: readonly { startDay: string; endDay: string }[],
): { startDay: string; endDay: string } | null {
  if (stops.length > 0) {
    const startDay = stops.map((stop) => stop.startDay).sort()[0] ?? null;
    const endDay =
      stops
        .map((stop) => stop.endDay)
        .sort()
        .at(-1) ?? null;
    if (startDay === null || endDay === null) return null;
    return { startDay, endDay };
  }
  if (trip.startDay === null || trip.endDay === null) return null;
  return { startDay: trip.startDay, endDay: trip.endDay };
}

function travelStatusOf(input: {
  stored: 'dream' | 'planning' | 'cancelled';
  range: { startDay: string; endDay: string } | null;
  hasConfirmedReservation: boolean;
  today: string;
}): TravelStatus {
  if (input.stored === 'cancelled') return 'cancelled';
  if (input.range === null) return 'dream';
  if (input.range.startDay <= input.today && input.today <= input.range.endDay) return 'ongoing';
  if (input.today > input.range.endDay) return 'done';
  if (input.hasConfirmedReservation && input.today < input.range.startDay) return 'booked';
  return 'planning';
}

function travelPickRate<T extends { day: string }>(rows: readonly T[], day: string): T | undefined {
  const sorted = [...rows].sort((a, b) => a.day.localeCompare(b.day));
  const exact = sorted.find((row) => row.day === day);
  if (exact !== undefined) return exact;
  const before = sorted.filter((row) => row.day < day).at(-1);
  if (before !== undefined) return before;
  return sorted[0];
}

const FAKE_OPENVERSE_IMAGES: readonly {
  id: string;
  title: string;
  creator: string;
  license: 'cc0' | 'by' | 'by-sa';
  licenseVersion: string;
  width: number;
  height: number;
}[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Farol na costa',
    creator: 'Ana Prado',
    license: 'by',
    licenseVersion: '4.0',
    width: 1_600,
    height: 1_200,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Casa de pedra',
    creator: 'Bruno Lima',
    license: 'by-sa',
    licenseVersion: '4.0',
    width: 1_920,
    height: 1_080,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    title: 'Mar ao amanhecer',
    creator: 'Domínio público',
    license: 'cc0',
    licenseVersion: '1.0',
    width: 1_200,
    height: 1_600,
  },
];

const FAKE_TRAVEL_CURRENCY_RATES: Readonly<Record<string, number>> = {
  BRL: RATE_SCALE,
  USD: 545_000_000,
  EUR: 612_000_000,
  GBP: 705_000_000,
  JPY: 3_600_000,
  ARS: 550_000,
  CAD: 400_000_000,
  AUD: 360_000_000,
  CHF: 640_000_000,
};

function fakeTravelRate(currency: string): number {
  return FAKE_TRAVEL_CURRENCY_RATES[currency] ?? 500_000_000;
}

const FAKE_TRAVEL_BUDGET_CATEGORIES: readonly TravelBudgetCategory[] = [
  'transport',
  'stay',
  'food',
  'tours',
  'shopping',
  'other',
];

const FAKE_TRAVEL_RESERVATION_CATEGORY: Readonly<
  Record<TravelReservationType, TravelBudgetCategory>
> = {
  flight: 'transport',
  stay: 'stay',
  car: 'transport',
  train: 'transport',
  tour: 'tours',
  restaurant: 'food',
  other: 'other',
};

const FAKE_TRAVEL_CATEGORY_NAME: Readonly<Record<TravelBudgetCategory, string>> = {
  transport: 'Transporte',
  stay: 'Hospedagem',
  food: 'Alimentação',
  tours: 'Passeios',
  shopping: 'Compras',
  other: 'Outros',
};

const FAKE_TRAVEL_GEOCODE = [
  {
    displayName: 'Sintra, Lisboa, Portugal',
    name: 'Sintra',
    city: 'Sintra',
    country: 'Portugal',
    countryCode: 'PT' as const,
    lat: 38.8029,
    lon: -9.3817,
  },
  {
    displayName: 'Lisboa, Portugal',
    name: 'Lisboa',
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT' as const,
    lat: 38.7223,
    lon: -9.1393,
  },
  {
    displayName: 'Porto, Portugal',
    name: 'Porto',
    city: 'Porto',
    country: 'Portugal',
    countryCode: 'PT' as const,
    lat: 41.1579,
    lon: -8.6291,
  },
  {
    displayName: 'Paris, Île-de-France, França',
    name: 'Paris',
    city: 'Paris',
    country: 'França',
    countryCode: 'FR' as const,
    lat: 48.8566,
    lon: 2.3522,
  },
  {
    displayName: 'Tóquio, Japão',
    name: 'Tóquio',
    city: 'Tóquio',
    country: 'Japão',
    countryCode: 'JP' as const,
    lat: 35.6762,
    lon: 139.6503,
  },
];

const FAKE_TRAVEL_WORLD = {
  type: 'FeatureCollection' as const,
  features: [
    {
      type: 'Feature' as const,
      properties: { name: 'Portugal', iso_a2: 'PT' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-9.5, 36.9],
            [-6.2, 36.9],
            [-6.2, 42.2],
            [-9.5, 42.2],
            [-9.5, 36.9],
          ],
        ],
      },
    },
    {
      type: 'Feature' as const,
      properties: { name: 'Brasil', iso_a2: 'BR' },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-74, -34],
            [-34, -34],
            [-34, 5],
            [-74, 5],
            [-74, -34],
          ],
        ],
      },
    },
  ],
};

export class FakeApi {
  state: ServerState = 'open';
  authenticated = true;
  locked = false;
  version = '0.0.0-teste';
  retryAfterSeconds: number | null = null;
  offline = false;
  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  tags: Tag[] = [];
  taggings: { entityType: string; entityId: string; tagIds: string[] }[] = [];
  lifeAreas: LifeArea[] = [];
  reminders: Reminder[] = [];
  notifications: Notification[] = [];
  aiClients: McpClient[] = [];
  aiApprovals: McpApproval[] = [];
  aiActivityItems: McpActivityItem[] = [];
  aiApprovalEffects = new Map<string, () => { ok: true } | { ok: false; reason: string }>();
  aiActivityPageSize = 50;
  aiConnection: McpConnection = { port: 4317, bridgePath: 'C:/Cupula/scripts/mcp-ponte.ts' };
  activity: ActivityEntry[] = [];
  backups: Backup[] = [];
  jobs: Job[] = [];
  searchHits: FakeSearchHit[] = [];
  pages: FakePageRecord[] = [];
  pageVersions: FakeVersionRecord[] = [];
  noteLinks: FakePageLink[] = [];
  noteDbFields: NoteDbField[] = [];
  noteDbRows: NoteDbRow[] = [];
  noteTemplates: FakeOwnTemplate[] = [];
  files: FileMeta[] = [];
  attachments: { fileId: string; pageId: string | null }[] = [];
  calendars: FakeCalendarRecord[] = [];
  events: FakeEventRecord[] = [];
  eventExceptions: FakeEventExceptionRecord[] = [];
  #occurrenceUndo = new Map<
    string,
    {
      eventId: string;
      occurrence: number;
      exception: FakeEventExceptionRecord | null;
      revision: number;
    }
  >();
  tasks: FakeTaskRecord[] = [];
  routines: FakeRoutineRecord[] = [];
  routineSteps: FakeRoutineStepRecord[] = [];
  routineChecks: FakeRoutineCheckRecord[] = [];
  habits: FakeHabitRecord[] = [];
  habitLogs: FakeHabitLogRecord[] = [];
  goals: FakeGoalRecord[] = [];
  goalMilestones: FakeGoalMilestoneRecord[] = [];
  goalCheckins: FakeGoalCheckinRecord[] = [];
  lifeWheelScores: FakeLifeWheelScoreRecord[] = [];
  financeAccounts: FakeFinanceAccountRecord[] = [];
  financeCategories: FakeFinanceCategoryRecord[] = [];
  financeTransactions: FakeFinanceTransactionRecord[] = [];
  financeRecurrences: FakeFinanceRecurrenceRecord[] = [];
  financeBudgets: FakeFinanceBudgetRecord[] = [];
  financeImportBatches: FakeFinanceImportBatchRecord[] = [];
  financeAttachments: { fileId: string; transactionId: string }[] = [];
  #financePreviews = new Map<string, FakeFinancePreviewRecord>();
  #nextPreview = 1;
  cupolas: FakeCupolaRecord[] = [];
  cupolaMembers: FakeCupolaMemberRecord[] = [];
  projectStatuses: FakeProjectStatusRecord[] = [];
  projects: FakeProjectRecord[] = [];
  projectMilestones: FakeProjectMilestoneRecord[] = [];
  projectAreas: FakeProjectAreaRecord[] = [];
  personFeedItems: AgendaOccurrence[] = [];
  circles: FakeCircleRecord[] = [];
  people: FakePersonRecord[] = [];
  personEmails: FakePersonEmailRecord[] = [];
  personPhones: FakePersonPhoneRecord[] = [];
  personLinks: FakePersonLinkRecord[] = [];
  personCircles: FakePersonCircleRecord[] = [];
  personInteractions: FakePersonInteractionRecord[] = [];
  personDates: FakePersonDateRecord[] = [];
  eventPeople: FakeEventPersonRecord[] = [];
  taskPeople: FakeTaskPersonRecord[] = [];
  personImportBatches: FakePersonImportBatchRecord[] = [];
  #peoplePreviews = new Map<string, FakePeoplePreviewRecord>();
  #consumedPeoplePreviews = new Set<string>();
  #mentionLinks = new Map<string, string>();
  #peoplePreviewOrder = 0;
  #personUndo = new Map<string, () => void>();
  travelTrips: FakeTravelTripRecord[] = [];
  travelStops: FakeTravelStopRecord[] = [];
  travelItinerary: FakeTravelItineraryRecord[] = [];
  travelReservations: FakeTravelReservationRecord[] = [];
  travelExpenses: FakeTravelExpenseRecord[] = [];
  travelBudgets: FakeTravelBudgetRecord[] = [];
  travelRates: FakeTravelRateRecord[] = [];
  travelChecklistTemplates: FakeTravelChecklistTemplateRecord[] = [];
  travelChecklistTemplateItems: FakeTravelChecklistTemplateItemRecord[] = [];
  travelChecklists: FakeTravelChecklistRecord[] = [];
  travelChecklistItems: FakeTravelChecklistItemRecord[] = [];
  travelPhotos: FakeTravelPhotoRecord[] = [];
  travelPlaces: FakeTravelPlaceRecord[] = [];
  travelCompanions: FakeTravelCompanionRecord[] = [];
  dreamBoards: FakeDreamBoardRecord[] = [];
  dreams: FakeDreamRecord[] = [];
  dreamBoardItems: FakeDreamBoardItemRecord[] = [];
  dreamLinks: FakeDreamLinkRecord[] = [];
  dreamOpenverseSearches = 0;
  dreamsLastVisitAt: number | null = null;
  journalDays: FakeJournalDayRecord[] = [];
  weeklyReviews: FakeWeeklyReviewRecord[] = [];
  taskFocus: FakeTaskFocusRecord[] = [];
  searchRecents: FakeSearchRecentRecord[] = [];
  quotes: FakeQuoteRecord[] = [];
  specialPages: FakeSpecialPageRecord[] = [];
  weatherCache: FakeWeatherCacheRecord | null = null;
  #travelTemplatesSeeded = false;
  #travelMoveUndo = new Map<
    string,
    readonly { id: string; day: string | null; position: number }[]
  >();
  #travelTripDeleteUndo = new Map<
    string,
    {
      stopIds: string[];
      itemIds: string[];
      reservationIds: string[];
      photoIds: string[];
      checklistIds: string[];
      checklistItemIds: string[];
      companionPersonIds: string[];
      expenseIds: string[];
      transactionIds: string[];
      budgets: FakeTravelBudgetRecord[];
    }
  >();
  #goalDeleteUndo = new Map<string, { linkIds: string[] }>();
  #travelPlaceDeleteUndo = new Map<string, { linkIds: string[] }>();
  #travelExpenseDeleteUndo = new Map<string, { expenseId: string; transactionId: string | null }>();
  #travelPhotoDeleteUndo = new Map<
    string,
    { photoId: string; tripId: string; previousCoverFileId: string | null }
  >();
  #travelCoverUndo = new Map<
    string,
    { photoId: string; tripId: string; previousCoverFileId: string | null }
  >();
  #milestoneUndo = new Map<
    string,
    { title: string; dueDay: string | null; doneAt: number | null; deletedAt: number | null }
  >();
  #lifeWheelUndo = new Map<string, FakeLifeWheelScoreRecord[]>();
  #taskMoveUndo = new Map<
    string,
    {
      readonly positions: readonly { id: string; position: number }[];
      readonly milestoneId: string | null;
    }
  >();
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
  readonly forced = new Map<string, Reply>();
  readonly forcedWhen = new Map<string, { when: (call: FakeCall) => boolean; reply: Reply }[]>();
  readonly calls: FakeCall[] = [];
  now = Date.UTC(2026, 10, 13, 15, 0);
  #nextId = 1;
  #recentTick = 0;
  #nextGoogleState = 1;
  #googleSyncGate: { promise: Promise<void>; release: () => void } | null = null;
  #aiReadsGate: { promise: Promise<void>; release: () => void } | null = null;

  constructor() {
    const seeds: readonly [string, CalendarPalette][] = [
      ['Família', 'magenta'],
      ['Amigos', 'teal'],
      ['Trabalho', 'blue'],
      ['Conhecidos', 'amber'],
    ];
    for (const [index, [name, palette]] of seeds.entries()) {
      this.circles.push({
        id: this.id(),
        name,
        nameKey: noteTitleKey(name),
        palette,
        position: index,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      });
    }
  }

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

  callsTo(method: string, path: string): FakeCall[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  force(route: string, status: number, code: ErrorCode, message = 'Erro simulado.'): void {
    this.forced.set(route, fail(status, code, message));
  }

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

  addAiClient(name: string, scope: McpClientScope = 'read'): McpClient {
    const client: McpClient = {
      id: this.id(),
      name,
      scope,
      createdAt: this.now,
      lastUsedAt: null,
      revokedAt: null,
    };
    this.aiClients.push(client);
    return client;
  }

  addAiApproval(init: {
    clientId: string;
    tool: string;
    summary: string;
    status?: McpApprovalStatus;
    createdAt?: number;
    result?: unknown;
    decidedAt?: number | null;
    preview?: McpApprovalPreview;
  }): McpApproval {
    const client = this.aiClients.find((item) => item.id === init.clientId);
    const createdAt = init.createdAt ?? this.now;
    const status = init.status ?? 'pending';
    const approval: McpApproval = {
      id: this.id(),
      clientId: init.clientId,
      clientName: client?.name ?? '',
      tool: init.tool,
      summary: init.summary,
      ...(init.preview === undefined ? {} : { preview: init.preview }),
      status,
      result: init.result ?? null,
      createdAt,
      expiresAt: createdAt + MCP_LIMITS.approvalTtlMs,
      decidedAt: init.decidedAt ?? (status === 'pending' ? null : this.now),
    };
    this.aiApprovals.push(approval);
    this.notifications.push({
      id: this.id(),
      reminderId: null,
      title: `A IA pediu: ${init.summary}`.slice(0, LIMITS.title),
      body: approval.clientName,
      link: `/ia/pedidos?pedido=${approval.id}`,
      readAt: null,
      createdAt,
    });
    return approval;
  }

  addAiRead(init: {
    clientId: string;
    tool: string;
    entityType: string | null;
    entityId?: string | null;
    outcome?: McpActivityItem['outcome'];
    createdAt?: number;
  }): McpActivityItem {
    const client = this.aiClients.find((item) => item.id === init.clientId);
    const item: McpActivityItem = {
      id: this.id(),
      kind: 'read',
      clientId: init.clientId,
      clientName: client?.name ?? '',
      tool: init.tool,
      summary: init.entityType === null ? 'Leitura' : `Leitura em ${init.entityType}`,
      title: null,
      entityType: init.entityType,
      entityId: init.entityId ?? null,
      linkable: false,
      outcome: init.outcome ?? 'ok',
      undoable: false,
      createdAt: init.createdAt ?? this.now,
    };
    this.aiActivityItems.push(item);
    return item;
  }

  addAiWrite(init: {
    clientId: string;
    summary: string;
    entityType: string;
    entityId?: string;
    title?: string;
    linkable?: boolean;
    undoable?: boolean;
    createdAt?: number;
  }): McpActivityItem {
    const client = this.aiClients.find((item) => item.id === init.clientId);
    const entityId = init.entityId ?? this.id();
    const createdAt = init.createdAt ?? this.now;
    const entry = this.log(
      'create',
      init.entityType,
      entityId,
      init.summary,
      init.undoable ?? true,
    );
    entry.actorType = 'mcp';
    entry.actorId = init.clientId;
    entry.createdAt = createdAt;
    const item: McpActivityItem = {
      id: entry.id,
      kind: 'write',
      clientId: init.clientId,
      clientName: client?.name ?? '',
      tool: init.entityType,
      summary: init.summary,
      title: init.title ?? null,
      entityType: init.entityType,
      entityId,
      linkable: init.linkable ?? true,
      outcome: null,
      undoable: init.undoable ?? true,
      createdAt,
    };
    this.aiActivityItems.push(item);
    return item;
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

  #logPersonUndo(
    action: ActivityEntry['action'],
    entityType: string,
    entityId: string,
    summary: string,
    restore: () => void,
  ): ActivityEntry {
    const entry = this.log(action, entityType, entityId, summary);
    this.#personUndo.set(entry.id, restore);
    return entry;
  }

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
      cupolaId: null,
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

  addVersion(
    pageId: string,
    kind: PageVersionKind = 'manual',
    label: string | null = null,
  ): PageVersionSummary {
    const record = this.#record(pageId);
    if (!record) throw new Error('Página inexistente no fake.');
    return this.#versionSummary(this.#createVersion(record, kind, label));
  }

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
      taskId: options.taskId ?? null,
      taskOccurrenceAt: null,
      status: options.status ?? 'confirmed',
      revision: 1,
      origin: options.origin ?? 'local',
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.events.push(record);
    this.#setEventPeople(record.id, options.personIds ?? []);
    return this.#eventDetail(record);
  }

  addTask(title: string, options: FakeProjectTaskOptions = {}): TaskDetail {
    const record: FakeTaskRecord = {
      id: this.id(),
      userId: FAKE_USER_ID,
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
      position: this.#nextTaskPosition(options),
      pageId: options.pageId ?? null,
      lifeAreaId: null,
      projectId: options.projectId ?? null,
      milestoneId: options.milestoneId ?? null,
      notes: options.notes ?? null,
      tagIds: options.tagIds ?? [],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.tasks.push(record);
    this.#setTaskPeople(record.id, options.personIds ?? []);
    if (record.projectId !== null && record.rrule === null) {
      const project = this.#projectRecord(record.projectId);
      if (project !== undefined) project.manualProgress = null;
    }
    return this.#taskDetail(record);
  }

  addLifeArea(name: string): LifeArea {
    const area: LifeArea = {
      id: this.id(),
      name,
      color: null,
      icon: null,
      position: this.lifeAreas.length,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.lifeAreas.push(area);
    return area;
  }

  addCircle(name: string, options: FakeCircleOptions = {}): Circle {
    const record: FakeCircleRecord = {
      id: this.id(),
      name,
      nameKey: noteTitleKey(name),
      palette: options.palette ?? 'blue',
      position: options.position ?? this.circles.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.circles.push(record);
    return this.#circleOutput(record);
  }

  addPerson(name: string, options: FakePersonOptions = {}): PersonSummary {
    const record: FakePersonRecord = {
      id: this.id(),
      name,
      nameKey: noteTitleKey(name),
      nickname: options.nickname ?? null,
      photoFileId: options.photoFileId ?? null,
      company: options.company ?? null,
      role: options.role ?? null,
      metWhere: options.metWhere ?? null,
      pageId: options.pageId ?? null,
      lifeAreaId: options.lifeAreaId ?? null,
      birthMonth: options.birthMonth ?? null,
      birthDay: options.birthDay ?? null,
      birthYear: options.birthYear ?? null,
      remindDaysBefore: options.remindDaysBefore ?? 3,
      contactEveryDays: options.contactEveryDays ?? null,
      cadenceStartedDay: options.cadenceStartedDay ?? null,
      contactSnoozedUntil: options.contactSnoozedUntil ?? null,
      importBatchId: options.importBatchId ?? null,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.people.push(record);
    for (const email of options.emails ?? []) {
      this.personEmails.push(this.#newPersonEmail(record.id, email));
    }
    for (const phone of options.phones ?? []) {
      this.personPhones.push(this.#newPersonPhone(record.id, phone));
    }
    for (const link of options.links ?? []) {
      this.personLinks.push({ ...this.#newPersonLink(record.id, link) });
    }
    this.#setPersonCircles(record.id, options.circleIds ?? []);
    if (options.tagIds !== undefined) {
      this.taggings = this.taggings.filter(
        (item) => !(item.entityType === 'person' && item.entityId === record.id),
      );
      this.taggings.push({
        entityType: 'person',
        entityId: record.id,
        tagIds: [...options.tagIds],
      });
    }
    return this.#personSummary(record);
  }

  addPersonInteraction(
    personId: string,
    options: FakePersonInteractionOptions = {},
  ): PersonInteraction {
    const record: FakePersonInteractionRecord = {
      id: this.id(),
      personId,
      kind: options.kind ?? 'other',
      occurredOn: options.occurredOn ?? dayOf(this.now),
      summary: options.summary ?? 'Interação',
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.personInteractions.push(record);
    return this.#manualInteraction(record);
  }

  addPersonDate(personId: string, options: FakePersonDateOptions): PersonDate {
    const record: FakePersonDateRecord = {
      id: this.id(),
      personId,
      label: options.label,
      month: options.month,
      day: options.day,
      year: options.year ?? null,
      yearly: options.yearly ?? true,
      revision: 1,
      deletedAt: null,
    };
    this.personDates.push(record);
    return this.#personDateOutput(record);
  }

  addTravelTrip(name: string, options: FakeTravelTripOptions = {}): TravelTripDetail {
    const record: FakeTravelTripRecord = {
      id: this.id(),
      name,
      cupolaId: options.cupolaId ?? null,
      myRole: options.myRole ?? null,
      status: options.status ?? (options.startDay ? 'planning' : 'dream'),
      startDay: options.startDay ?? null,
      endDay: options.endDay ?? null,
      timeZone: options.timeZone ?? 'America/Sao_Paulo',
      coverFileId: null,
      lifeAreaId: options.lifeAreaId ?? null,
      pageId: null,
      defaultAccountId: options.defaultAccountId ?? null,
      budgetTotalCents: options.budgetTotalCents ?? 0,
      remindEnabled: options.remindEnabled ?? true,
      goalId: options.goalId ?? null,
      wishPlaceId: options.wishPlaceId ?? null,
      position:
        options.position ?? this.travelTrips.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.travelTrips.push(record);
    for (const stop of options.stops ?? []) this.#travelAddStop(record.id, stop);
    if (options.tagIds !== undefined) {
      this.taggings = this.taggings.filter(
        (item) => !(item.entityType === 'travel_trip' && item.entityId === record.id),
      );
      this.taggings.push({
        entityType: 'travel_trip',
        entityId: record.id,
        tagIds: [...options.tagIds],
      });
    }
    if (options.createNote === true) {
      const page = this.addPage(name);
      record.pageId = page.id;
    }
    if (options.seedChecklists === true) this.#travelSeedTripChecklists(record);
    return this.#travelTripDetail(record);
  }

  addTravelStop(tripId: string, options: FakeTravelStopOptions): TravelStop {
    const record = this.#travelAddStop(tripId, options);
    return this.#travelStopOutput(record);
  }

  addTravelItineraryItem(tripId: string, options: FakeTravelItineraryOptions): TravelItineraryItem {
    const record: FakeTravelItineraryRecord = {
      id: this.id(),
      tripId,
      day: options.day ?? null,
      position: this.travelItinerary.filter(
        (item) =>
          item.tripId === tripId && item.day === (options.day ?? null) && item.deletedAt === null,
      ).length,
      title: options.title,
      time: options.time ?? null,
      place: options.place ?? null,
      note: options.note ?? null,
      link: options.link ?? null,
      revision: 1,
      deletedAt: null,
    };
    this.travelItinerary.push(record);
    return this.#travelItemOutput(record);
  }

  addTravelReservation(tripId: string, options: FakeTravelReservationOptions): TravelReservation {
    const record = this.#travelAddReservation(tripId, options);
    return this.#travelReservationOutput(record);
  }

  addTravelExpense(tripId: string, options: FakeTravelExpenseOptions): TravelExpense {
    const trip = this.#travelTrip(tripId);
    if (trip === undefined) throw new Error('Viagem inexistente no fake.');
    const currency = options.currency ?? 'BRL';
    const day = options.day ?? dayOf(this.now);
    const record = this.#travelCreateExpense(trip, {
      category: options.category ?? 'other',
      description: options.description ?? 'Gasto',
      day,
      amountMinor: options.amountMinor,
      currency,
      rateScaled:
        options.rateScaled ?? (currency === 'BRL' ? RATE_SCALE : fakeTravelRate(currency)),
      rateSource: options.rateSource ?? 'api',
      rateDay: day,
      ...(options.accountId === undefined ? {} : { accountId: options.accountId }),
      paidByUserId: FAKE_USER_ID,
      reservationId: options.reservationId ?? null,
    });
    return this.#travelExpenseOutput(record);
  }

  addTravelPhoto(tripId: string, options: FakeTravelPhotoOptions = {}): TravelPhoto {
    const record = this.#travelAddPhoto(tripId, options.fileName ?? 'foto.jpg', 2_048);
    if (options.caption !== undefined) record.caption = options.caption;
    if (options.takenDay !== undefined) record.takenDay = options.takenDay;
    return this.#travelPhotoOutput(record);
  }

  addTravelPlace(name: string, options: FakeTravelPlaceOptions = {}): TravelPlace {
    const kind = options.kind ?? 'wish';
    const record: FakeTravelPlaceRecord = {
      id: this.id(),
      name,
      city: options.city ?? name,
      country: options.country ?? 'Portugal',
      countryCode: options.countryCode ?? null,
      lat: options.lat ?? null,
      lon: options.lon ?? null,
      note: options.note ?? null,
      kind,
      tripId: options.tripId ?? null,
      itineraryItemId: options.itineraryItemId ?? null,
      visitedDay: kind === 'visited' ? (options.visitedDay ?? dayOf(this.now)) : null,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.travelPlaces.push(record);
    return this.#travelPlaceOutput(record);
  }

  addTravelRate(
    currency: string,
    day: string,
    rateScaled: number = fakeTravelRate(currency),
    source: TravelRateOrigin = 'awesomeapi',
  ): TravelRate {
    const record: FakeTravelRateRecord = {
      currency,
      day,
      rateScaled,
      source,
      fetchedAt: this.now,
    };
    this.travelRates = this.travelRates.filter(
      (item) => !(item.currency === currency && item.day === day),
    );
    this.travelRates.push(record);
    return {
      currency: record.currency as TravelRate['currency'],
      day: record.day,
      rateScaled: record.rateScaled,
      source: record.source,
      stale: false,
      fetchedAt: record.fetchedAt,
    };
  }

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

  checkStep(stepId: string, day: string): void {
    const step = this.routineSteps.find((item) => item.id === stepId && item.deletedAt === null);
    if (!step) throw new Error('Passo inexistente no fake.');
    this.#writeCheck(step.routineId, stepId, day, true);
  }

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

  addHabitLog(habitId: string, day: string, value: number): void {
    const habit = this.#habitRecord(habitId);
    if (!habit) throw new Error('Hábito inexistente no fake.');
    this.habitLogs = this.habitLogs.filter(
      (item) => !(item.habitId === habitId && item.day === day),
    );
    if (value > 0) this.habitLogs.push({ id: this.id(), habitId, day, value });
  }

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
      financeMetric: source === 'finance' ? (options.financeMetric ?? 'balance') : null,
      financeAccountIds: source === 'finance' ? (options.financeAccountIds ?? []) : [],
      startDay: options.startDay ?? dayOf(this.now),
      dueDay: options.dueDay ?? null,
      completedAt: options.completedAt ?? null,
      archivedAt: options.archivedAt ?? null,
      pageId: options.pageId ?? null,
      projectId: options.projectId ?? null,
      position: options.position ?? this.goals.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.goals.push(record);
    return this.#goalSummary(record);
  }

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

  addFinanceAccount(
    name: string,
    kind: FinanceAccountKind,
    options: FakeFinanceAccountOptions = {},
  ): FinanceAccount {
    const isCard = kind === 'credit_card';
    const record: FakeFinanceAccountRecord = {
      id: this.id(),
      name,
      kind,
      openingBalanceCents: options.openingBalanceCents ?? 0,
      openingDay: options.openingDay ?? dayOf(this.now),
      color: options.color ?? FAKE_FINANCE_COLOR,
      icon: options.icon ?? null,
      closingDay: isCard ? (options.closingDay ?? 3) : null,
      dueDay: isCard ? (options.dueDay ?? 10) : null,
      creditLimitCents: isCard ? (options.creditLimitCents ?? null) : null,
      csvMapping: null,
      archivedAt: options.archivedAt ?? null,
      pageId: options.pageId ?? null,
      position:
        options.position ?? this.financeAccounts.filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.financeAccounts.push(record);
    return this.#financeAccountOutput(record);
  }

  addFinanceCategory(
    name: string,
    kind: FinanceCategoryKind,
    options: FakeFinanceCategoryOptions = {},
  ): FinanceCategory {
    const record: FakeFinanceCategoryRecord = {
      id: this.id(),
      name,
      kind,
      parentId: options.parentId ?? null,
      color: options.color ?? FAKE_FINANCE_COLOR,
      icon: options.icon ?? null,
      position:
        options.position ??
        this.financeCategories.filter(
          (item) => item.deletedAt === null && item.parentId === (options.parentId ?? null),
        ).length,
      deletedAt: null,
    };
    this.financeCategories.push(record);
    return this.#financeCategoryOutput(record);
  }

  addFinanceTransaction(
    description: string,
    options: FakeFinanceTransactionOptions = {},
  ): FinanceTransaction {
    const account =
      options.accountId === undefined
        ? this.financeAccounts.find((item) => item.deletedAt === null)
        : this.#financeAccountRecord(options.accountId);
    if (account === undefined) throw new Error('Crie uma conta antes do lançamento no fake.');
    const kind = options.kind ?? 'expense';
    const day = options.day ?? dayOf(this.now);
    const statementMonth =
      options.statementMonth === undefined
        ? kind === 'expense' &&
          account.kind === 'credit_card' &&
          account.closingDay !== null &&
          account.dueDay !== null
          ? financeStatementMonth(day, account.closingDay, account.dueDay)
          : null
        : options.statementMonth;
    const record: FakeFinanceTransactionRecord = {
      id: this.id(),
      kind,
      day,
      amountCents: options.amountCents ?? 1_000,
      accountId: account.id,
      transferAccountId: options.transferAccountId ?? null,
      categoryId: options.categoryId ?? null,
      description,
      note: options.note ?? null,
      paymentMethod: options.paymentMethod ?? null,
      status: options.status ?? 'cleared',
      statementMonth,
      installmentGroupId: options.installmentGroupId ?? null,
      installmentIndex: options.installmentIndex ?? null,
      installmentCount: options.installmentCount ?? null,
      recurrenceId: options.recurrenceId ?? null,
      occurrenceDay: options.occurrenceDay ?? null,
      importBatchId: options.importBatchId ?? null,
      externalId: options.externalId ?? null,
      autoClear: options.autoClear ?? false,
      pageId: options.pageId ?? null,
      tagIds: [...(options.tagIds ?? [])],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.financeTransactions.push(record);
    return this.#financeTransactionOutput(record);
  }

  addFinanceRecurrence(
    description: string,
    options: FakeFinanceRecurrenceOptions = {},
  ): FinanceRecurrence {
    const account =
      options.accountId === undefined
        ? this.financeAccounts.find((item) => item.deletedAt === null)
        : this.#financeAccountRecord(options.accountId);
    if (account === undefined) throw new Error('Crie uma conta antes da recorrência no fake.');
    const record: FakeFinanceRecurrenceRecord = {
      id: this.id(),
      kind: options.kind ?? 'expense',
      amountCents: options.amountCents ?? 1_000,
      accountId: account.id,
      transferAccountId: options.transferAccountId ?? null,
      categoryId: options.categoryId ?? null,
      description,
      note: options.note ?? null,
      paymentMethod: options.paymentMethod ?? null,
      rrule: options.rrule ?? 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: options.startDay ?? dayOf(this.now),
      endDay: options.endDay ?? null,
      remindDaysBefore: options.remindDaysBefore ?? 2,
      autoClear: options.autoClear ?? false,
      isSubscription: options.isSubscription ?? false,
      paused: options.paused ?? false,
      exceptions: [...(options.exceptions ?? [])],
      pageId: options.pageId ?? null,
      tagIds: [...(options.tagIds ?? [])],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.financeRecurrences.push(record);
    return this.#financeRecurrenceOutput(record);
  }

  addFinanceBudget(
    categoryId: string,
    amountCents: number,
    options: FakeFinanceBudgetOptions = {},
  ): void {
    this.financeBudgets.push({
      id: this.id(),
      categoryId,
      month: options.month ?? null,
      startMonth: options.startMonth ?? dayOf(this.now).slice(0, 7),
      amountCents,
    });
  }

  addCupola(name: string, options: FakeCupolaOptions = {}): CupolaSummary {
    const record = this.#createCupolaRecord(name, options.isPersonal ?? false);
    return this.#cupolaSummary(record);
  }

  addProjectStatus(
    cupolaId: string,
    name: string,
    options: FakeProjectStatusOptions = {},
  ): ProjectStatus {
    const record: FakeProjectStatusRecord = {
      id: this.id(),
      cupolaId,
      name,
      kind: options.kind ?? 'active',
      palette: options.palette ?? 'amber',
      position:
        options.position ??
        this.#statusesOf(cupolaId).filter((item) => item.deletedAt === null).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.projectStatuses.push(record);
    return this.#projectStatusOutput(record);
  }

  addProject(name: string, options: FakeProjectOptions = {}): ProjectCard {
    const cupola =
      options.cupolaId === undefined
        ? this.#personalCupola()
        : this.#cupolaRecord(options.cupolaId);
    if (cupola === undefined) throw new Error('Cúpula inexistente no fake.');
    const status =
      options.statusId === undefined
        ? this.#statusesOf(cupola.id)[0]
        : this.#statusRecord(options.statusId);
    if (status === undefined || status.cupolaId !== cupola.id) {
      throw new Error('Status inexistente no fake.');
    }
    const record: FakeProjectRecord = {
      id: this.id(),
      cupolaId: cupola.id,
      statusId: status.id,
      name,
      description: options.description ?? null,
      icon: options.icon ?? null,
      palette: options.palette ?? 'violet',
      priority: options.priority ?? 'none',
      startDay: options.startDay ?? null,
      dueDay: options.dueDay ?? null,
      pageId: options.pageId ?? null,
      remindEnabled: options.remindEnabled ?? true,
      manualProgress: options.manualProgress ?? null,
      closedAt: options.statusId === undefined ? null : this.#closedAtFor(status.kind, null),
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.projects.push(record);
    if (options.lifeAreaId !== undefined) {
      this.projectAreas.push({
        projectId: record.id,
        userId: FAKE_USER_ID,
        lifeAreaId: options.lifeAreaId,
        revision: 1,
      });
    }
    return this.#projectCard(record);
  }

  addProjectMilestone(projectId: string, title: string, day: string): ProjectMilestone {
    const record: FakeProjectMilestoneRecord = {
      id: this.id(),
      projectId,
      title,
      day,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.projectMilestones.push(record);
    return this.#milestoneOutput(record);
  }

  #createCupolaRecord(name: string, isPersonal: boolean): FakeCupolaRecord {
    const record: FakeCupolaRecord = {
      id: this.id(),
      name,
      isPersonal,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.cupolas.push(record);
    this.cupolaMembers.push({
      cupolaId: record.id,
      userId: FAKE_USER_ID,
      displayName: FAKE_USER_NAME,
      role: 'owner',
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    });
    for (const [position, status] of FAKE_DEFAULT_PROJECT_STATUSES.entries()) {
      this.projectStatuses.push({
        id: this.id(),
        cupolaId: record.id,
        name: status.name,
        kind: status.kind,
        palette: status.palette,
        position,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      });
    }
    return record;
  }

  #personalCupola(): FakeCupolaRecord {
    const found = this.cupolas.find((item) => item.isPersonal && item.deletedAt === null);
    return found ?? this.#createCupolaRecord('Pessoal', true);
  }

  #cupolaOrDefault(id: string | null | undefined): FakeCupolaRecord | undefined {
    return id === null || id === undefined ? this.#personalCupola() : this.#cupolaRecord(id);
  }

  #cupolaRecord(id: string): FakeCupolaRecord | undefined {
    return this.cupolas.find((item) => item.id === id && item.deletedAt === null);
  }

  #memberRecord(cupolaId: string, userId: string): FakeCupolaMemberRecord | undefined {
    return this.cupolaMembers.find(
      (item) => item.cupolaId === cupolaId && item.userId === userId && item.deletedAt === null,
    );
  }

  #membersOf(cupolaId: string): FakeCupolaMemberRecord[] {
    return this.cupolaMembers
      .filter((item) => item.cupolaId === cupolaId && item.deletedAt === null)
      .sort((a, b) => a.createdAt - b.createdAt || a.userId.localeCompare(b.userId));
  }

  #cupolaSummary(record: FakeCupolaRecord): CupolaSummary {
    return {
      id: record.id,
      name: record.name,
      isPersonal: record.isPersonal,
      role: this.#memberRecord(record.id, FAKE_USER_ID)?.role ?? 'owner',
      memberCount: this.#membersOf(record.id).length,
      projectCount: this.projects.filter(
        (item) => item.cupolaId === record.id && item.deletedAt === null,
      ).length,
      revision: record.revision,
    };
  }

  #memberOutput(record: FakeCupolaMemberRecord): CupolaMember {
    return {
      userId: record.userId,
      displayName: record.displayName,
      role: record.role,
      revision: record.revision,
    };
  }

  #statusRecord(id: string): FakeProjectStatusRecord | undefined {
    return this.projectStatuses.find((item) => item.id === id && item.deletedAt === null);
  }

  #statusesOf(cupolaId: string): FakeProjectStatusRecord[] {
    return this.projectStatuses
      .filter((item) => item.cupolaId === cupolaId && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #projectStatusOutput(record: FakeProjectStatusRecord): ProjectStatus {
    return {
      id: record.id,
      cupolaId: record.cupolaId,
      name: record.name,
      kind: record.kind,
      palette: record.palette,
      position: record.position,
      revision: record.revision,
    };
  }

  #projectRecord(id: string): FakeProjectRecord | undefined {
    return this.projects.find((item) => item.id === id && item.deletedAt === null);
  }

  #projectsOf(cupolaId: string): FakeProjectRecord[] {
    return this.projects.filter((item) => item.cupolaId === cupolaId && item.deletedAt === null);
  }

  #milestonesOf(projectId: string): FakeProjectMilestoneRecord[] {
    return this.projectMilestones
      .filter((item) => item.projectId === projectId && item.deletedAt === null)
      .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt - b.createdAt);
  }

  #milestoneOutput(record: FakeProjectMilestoneRecord): ProjectMilestone {
    return {
      id: record.id,
      projectId: record.projectId,
      title: record.title,
      day: record.day,
      revision: record.revision,
    };
  }

  #projectTasksOf(projectId: string): FakeTaskRecord[] {
    return this.tasks
      .filter(
        (item) => item.deletedAt === null && item.projectId === projectId && item.parentId === null,
      )
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #projectProgress(record: FakeProjectRecord): {
    progress: ProjectCard['progress'];
    tasksOpen: number;
    tasksDone: number;
    tasksCancelled: number;
    tasksRecurring: number;
  } {
    let countable = 0;
    let countableDone = 0;
    let tasksOpen = 0;
    let tasksDone = 0;
    let tasksCancelled = 0;
    let tasksRecurring = 0;
    for (const task of this.#projectTasksOf(record.id)) {
      if (task.status === 'cancelled') {
        tasksCancelled += 1;
        continue;
      }
      if (task.rrule !== null) tasksRecurring += 1;
      if (task.status === 'done') tasksDone += 1;
      else tasksOpen += 1;
      if (task.rrule === null) {
        countable += 1;
        if (task.status === 'done') countableDone += 1;
      }
    }
    const progress: ProjectCard['progress'] =
      countable > 0
        ? {
            percent: Math.round((countableDone / countable) * 100),
            mode: 'tasks',
            done: countableDone,
            total: countable,
          }
        : {
            percent: record.manualProgress ?? 0,
            mode: record.manualProgress === null ? 'empty' : 'manual',
            done: 0,
            total: 0,
          };
    return { progress, tasksOpen, tasksDone, tasksCancelled, tasksRecurring };
  }

  #areaOf(projectId: string): FakeProjectAreaRecord | undefined {
    return this.projectAreas.find(
      (item) => item.projectId === projectId && item.userId === FAKE_USER_ID,
    );
  }

  #isOverdue(record: FakeProjectRecord, kind: ProjectStatusKind, today: string): boolean {
    return (
      record.dueDay !== null && record.dueDay < today && kind !== 'done' && kind !== 'cancelled'
    );
  }

  #closedAtFor(kind: ProjectStatusKind, current: number | null): number | null {
    if (kind === 'done' || kind === 'cancelled') return current ?? this.now;
    return null;
  }

  #projectCard(record: FakeProjectRecord, today: string = dayOf(this.now)): ProjectCard {
    const status = this.#statusRecord(record.statusId) ?? this.#statusesOf(record.cupolaId)[0];
    if (status === undefined) throw new Error('Projeto sem status no fake.');
    const counters = this.#projectProgress(record);
    return {
      id: record.id,
      cupolaId: record.cupolaId,
      name: record.name,
      description: record.description,
      icon: record.icon,
      palette: record.palette,
      priority: record.priority,
      status: this.#projectStatusOutput(status),
      startDay: record.startDay,
      dueDay: record.dueDay,
      isOverdue: this.#isOverdue(record, status.kind, today),
      progress: counters.progress,
      tasksOpen: counters.tasksOpen,
      tasksDone: counters.tasksDone,
      tasksCancelled: counters.tasksCancelled,
      tasksRecurring: counters.tasksRecurring,
      milestoneCount: this.#milestonesOf(record.id).length,
      lifeAreaId: this.#areaOf(record.id)?.lifeAreaId ?? null,
      revision: record.revision,
    };
  }

  #projectNote(record: FakeProjectRecord): ProjectDetail['note'] {
    if (record.pageId === null) return null;
    const page = this.pages.find((item) => item.id === record.pageId);
    if (page === undefined) return null;
    return {
      pageId: page.id,
      title: page.title,
      deletedAt: page.deletedAt,
      myRole: this.#memberRecord(record.cupolaId, FAKE_USER_ID)?.role ?? 'viewer',
    };
  }

  #projectDetail(record: FakeProjectRecord): ProjectDetail {
    return {
      ...this.#projectCard(record),
      milestones: this.#milestonesOf(record.id).map((item) => this.#milestoneOutput(item)),
      manualProgress: record.manualProgress,
      closedAt: record.closedAt,
      note: this.#projectNote(record),
      pageId: record.pageId,
      remindEnabled: record.remindEnabled,
      dream: this.#dreamOfTarget('project', record.id),
    };
  }

  #linkProjectPage(project: FakeProjectRecord, pageId: string): string | null {
    const page = this.pages.find((item) => item.id === pageId && item.deletedAt === null);
    if (page === undefined) return 'Página não encontrada.';
    if (page.cupolaId !== null) return 'A página já é nota de uma cúpula.';
    if (this.pages.some((item) => item.deletedAt === null && item.parentId === pageId)) {
      return 'A página tem subpáginas.';
    }
    if (
      this.projects.some(
        (item) => item.id !== project.id && item.pageId === pageId && item.deletedAt === null,
      )
    ) {
      return 'A página já está ligada a outro projeto.';
    }
    page.cupolaId = project.cupolaId;
    page.parentId = null;
    page.revision += 1;
    page.updatedAt = this.now;
    return null;
  }

  #unlinkProjectPage(record: FakeProjectRecord): void {
    if (record.pageId === null) return;
    const page = this.pages.find((item) => item.id === record.pageId);
    if (page !== undefined) {
      page.cupolaId = null;
      page.parentId = null;
      page.revision += 1;
      page.updatedAt = this.now;
    }
    record.pageId = null;
  }

  #financeAccountRecord(id: string): FakeFinanceAccountRecord | undefined {
    return this.financeAccounts.find((item) => item.id === id && item.deletedAt === null);
  }

  #financeCategoryRecord(id: string): FakeFinanceCategoryRecord | undefined {
    return this.financeCategories.find((item) => item.id === id && item.deletedAt === null);
  }

  #financeTransactionRecord(id: string): FakeFinanceTransactionRecord | undefined {
    return this.financeTransactions.find((item) => item.id === id && item.deletedAt === null);
  }

  #financeRecurrenceRecord(id: string): FakeFinanceRecurrenceRecord | undefined {
    return this.financeRecurrences.find((item) => item.id === id && item.deletedAt === null);
  }

  #financeMovement(
    account: FakeFinanceAccountRecord,
    fromDay: string,
    toDay: string = '9999-12-31',
  ): number {
    let cents = 0;
    for (const item of this.financeTransactions) {
      if (item.deletedAt !== null || item.status !== 'cleared') continue;
      if (item.day < fromDay || item.day > toDay) continue;
      const source = item.accountId === account.id;
      const target = item.transferAccountId === account.id;
      if (!source && !target) continue;
      if (source) {
        if (item.kind === 'income' || item.kind === 'adjustment') cents += item.amountCents;
        else cents -= item.amountCents;
      }
      if (target && item.kind === 'transfer') cents += item.amountCents;
    }
    return cents;
  }

  #financeBalance(account: FakeFinanceAccountRecord, untilDay: string = '9999-12-31'): number {
    return account.openingBalanceCents + this.#financeMovement(account, '0000-01-01', untilDay);
  }

  #financeActiveAt(account: FakeFinanceAccountRecord, day: string): boolean {
    if (account.openingDay > day) return false;
    return account.archivedAt === null || dayOf(account.archivedAt) >= day;
  }

  #financeAccountOutput(record: FakeFinanceAccountRecord): FinanceAccount {
    const balanceCents = this.#financeBalance(record);
    const isCard = record.kind === 'credit_card';
    const debtCents = isCard ? Math.max(0, -balanceCents) : null;
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      openingBalanceCents: record.openingBalanceCents,
      openingDay: record.openingDay,
      balanceCents,
      color: record.color,
      icon: record.icon,
      closingDay: record.closingDay,
      dueDay: record.dueDay,
      creditLimitCents: record.creditLimitCents,
      debtCents,
      availableCents:
        isCard && record.creditLimitCents !== null
          ? record.creditLimitCents - (debtCents ?? 0)
          : null,
      csvMapping: record.csvMapping,
      archivedAt: record.archivedAt,
      pageId: record.pageId,
      position: record.position,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #financeCategoryOutput(record: FakeFinanceCategoryRecord): FinanceCategory {
    return {
      id: record.id,
      name: record.name,
      kind: record.kind,
      parentId: record.parentId,
      color: record.color,
      icon: record.icon,
      position: record.position,
      children: this.financeCategories
        .filter((item) => item.deletedAt === null && item.parentId === record.id)
        .sort(
          (a, b) =>
            a.position - b.position ||
            a.name.localeCompare(b.name, 'pt-BR') ||
            a.id.localeCompare(b.id),
        )
        .map((item) => ({
          id: item.id,
          name: item.name,
          kind: item.kind,
          parentId: item.parentId,
          color: item.color,
          icon: item.icon,
          position: item.position,
        })),
    };
  }

  #financeCategoryRoots(): FinanceCategory[] {
    return this.financeCategories
      .filter((item) => item.deletedAt === null && item.parentId === null)
      .sort(
        (a, b) =>
          a.position - b.position ||
          a.name.localeCompare(b.name, 'pt-BR') ||
          a.id.localeCompare(b.id),
      )
      .map((item) => this.#financeCategoryOutput(item));
  }

  #financeTransactionOutput(record: FakeFinanceTransactionRecord): FinanceTransaction {
    const travelExpense =
      record.travelExpenseId === undefined || record.travelExpenseId === null
        ? undefined
        : this.travelExpenses.find(
            (item) => item.id === record.travelExpenseId && item.deletedAt === null,
          );
    const travelTrip =
      travelExpense === undefined
        ? undefined
        : this.travelTrips.find(
            (item) => item.id === travelExpense.tripId && item.deletedAt === null,
          );
    return {
      id: record.id,
      kind: record.kind,
      day: record.day,
      amountCents: record.amountCents,
      accountId: record.accountId,
      transferAccountId: record.transferAccountId,
      categoryId: record.categoryId,
      description: record.description,
      note: record.note,
      paymentMethod: record.paymentMethod,
      status: record.status,
      statementMonth: record.statementMonth,
      installmentGroupId: record.installmentGroupId,
      installmentIndex: record.installmentIndex,
      installmentCount: record.installmentCount,
      recurrenceId: record.recurrenceId,
      occurrenceDay: record.occurrenceDay,
      importBatchId: record.importBatchId,
      autoClear: record.autoClear,
      pageId: record.pageId,
      ...(travelExpense === undefined || travelTrip === undefined
        ? {}
        : {
            travelExpenseId: travelExpense.id,
            travel: {
              tripId: travelTrip.id,
              tripName: travelTrip.name,
              expenseId: travelExpense.id,
              amountMinor: travelExpense.amountMinor,
              currency: travelExpense.currency,
              rateScaled: travelExpense.rateScaled,
            },
          }),
      revision: record.revision,
      tagIds: [...record.tagIds],
      attachmentCount: this.financeAttachments.filter((item) => item.transactionId === record.id)
        .length,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #financeStatementItems(cardId: string, month: string): FakeFinanceTransactionRecord[] {
    return this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.accountId === cardId &&
          item.kind === 'expense' &&
          item.statementMonth === month,
      )
      .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt - b.createdAt);
  }

  #financeStatementPaid(cardId: string, month: string): number {
    return this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'transfer' &&
          item.transferAccountId === cardId &&
          item.statementMonth === month,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
  }

  #financeStatement(card: FakeFinanceAccountRecord, month: string): FinanceStatement {
    const items = this.#financeStatementItems(card.id, month);
    const totalCents = items.reduce((sum, item) => sum + item.amountCents, 0);
    const paidCents = this.#financeStatementPaid(card.id, month);
    const closingDay = card.closingDay ?? 1;
    const dueDay = card.dueDay ?? 1;
    const { closingDate, dueDate } = financeStatementDates(month, closingDay, dueDay);
    const today = dayOf(this.now);
    let state: FinanceStatementSummary['state'];
    if (totalCents > 0 && paidCents >= totalCents) state = 'paid';
    else if (today > dueDate && paidCents < totalCents) state = 'overdue';
    else if (paidCents > 0 && paidCents < totalCents) state = 'partial';
    else if (today > closingDate) state = 'closed';
    else state = 'open';
    return {
      month,
      closingDate,
      dueDate,
      totalCents,
      paidCents,
      state,
      items: items.map((item) => ({
        transactionId: item.id,
        day: item.day,
        description: item.description,
        amountCents: Math.abs(item.amountCents),
        categoryId: item.categoryId,
        installmentIndex: item.installmentIndex,
        installmentCount: item.installmentCount,
      })),
    };
  }

  #financeStatementSummary(statement: FinanceStatement): FinanceStatementSummary {
    return {
      month: statement.month,
      closingDate: statement.closingDate,
      dueDate: statement.dueDate,
      totalCents: statement.totalCents,
      paidCents: statement.paidCents,
      state: statement.state,
    };
  }

  #financeOverviewStatement(
    card: FakeFinanceAccountRecord,
    month: string,
  ): FinanceOverviewStatement {
    return {
      ...this.#financeStatementSummary(this.#financeStatement(card, month)),
      accountId: card.id,
      accountName: card.name,
    };
  }

  #financeBudgetMonthOf(record: FakeFinanceTransactionRecord): string {
    return record.statementMonth ?? record.day.slice(0, 7);
  }

  #financeBudgetRule(
    categoryId: string,
    month: string,
  ): { defaultCents: number | null; monthCents: number | null } {
    const adjustment = this.financeBudgets.find(
      (item) => item.categoryId === categoryId && item.month === month,
    );
    const standard = this.financeBudgets
      .filter(
        (item) => item.categoryId === categoryId && item.month === null && item.startMonth <= month,
      )
      .sort((a, b) => b.startMonth.localeCompare(a.startMonth))[0];
    return {
      defaultCents: standard?.amountCents ?? null,
      monthCents: adjustment?.amountCents ?? null,
    };
  }

  #financeCategoryTree(categoryId: string): string[] {
    return [
      categoryId,
      ...this.financeCategories
        .filter((item) => item.deletedAt === null && item.parentId === categoryId)
        .map((item) => item.id),
    ];
  }

  #financeBudgetItem(record: FakeFinanceCategoryRecord, month: string): FinanceBudgetMonthItem {
    const rule = this.#financeBudgetRule(record.id, month);
    const budgetCents = rule.monthCents ?? rule.defaultCents ?? 0;
    const ids =
      record.parentId === null
        ? new Set(this.#financeCategoryTree(record.id))
        : new Set([record.id]);
    const spentCents = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.categoryId !== null &&
          ids.has(item.categoryId) &&
          this.#financeBudgetMonthOf(item) === month,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
    const percent =
      budgetCents <= 0
        ? spentCents > 0
          ? 100
          : 0
        : Math.round((spentCents / budgetCents) * 10_000) / 100;
    const thresholdReached: FinanceBudgetMonthItem['thresholdReached'] =
      budgetCents <= 0
        ? spentCents > 0
          ? 100
          : null
        : spentCents * 100 >= budgetCents * 100
          ? 100
          : spentCents * 100 >= budgetCents * 80
            ? 80
            : null;
    return {
      categoryId: record.id,
      categoryName: record.name,
      budgetCents,
      defaultCents: rule.defaultCents,
      monthCents: rule.monthCents,
      spentCents,
      percent,
      thresholdReached,
    };
  }

  #financeBudgetMonth(month: string): FinanceBudgetMonth {
    const budgeted = this.financeCategories
      .filter((item) => item.deletedAt === null && item.kind === 'expense')
      .filter((item) => {
        const rule = this.#financeBudgetRule(item.id, month);
        return rule.defaultCents !== null || rule.monthCents !== null;
      });
    const items = budgeted
      .map((item) => this.#financeBudgetItem(item, month))
      .sort(
        (a, b) =>
          a.categoryName.localeCompare(b.categoryName, 'pt-BR') ||
          (a.categoryId < b.categoryId ? -1 : a.categoryId > b.categoryId ? 1 : 0),
      );
    const parentOf = new Map(budgeted.map((item) => [item.id, item.parentId]));
    let totalBudgetCents = 0;
    let totalSpentCents = 0;
    for (const item of items) {
      const parentId = parentOf.get(item.categoryId) ?? null;
      if (parentId !== null && parentOf.has(parentId)) continue;
      totalBudgetCents += item.budgetCents;
      totalSpentCents += item.spentCents;
    }
    return { month, items, totalBudgetCents, totalSpentCents };
  }

  #financeRecurrenceDays(
    record: FakeFinanceRecurrenceRecord,
    fromDay: string,
    toDay: string,
  ): string[] {
    const rule = parseFakeRule(record.rrule);
    const from = instantOfDay(fromDay);
    const to = instantOfDay(toDay);
    if (from === null || to === null) return [];
    const days: string[] = [];
    if (rule !== null && (rule.freq === 'MONTHLY' || rule.freq === 'YEARLY')) {
      const seen = new Set<string>();
      let accepted = 0;
      for (const day of fakeFinanceCandidates(rule, record.startDay)) {
        accepted += 1;
        if (rule.count !== null && accepted > rule.count) break;
        if (rule.until !== null && (instantOfDay(day) ?? 0) > rule.until) break;
        if (day < record.startDay) continue;
        if (record.endDay !== null && day > record.endDay) break;
        if (day < fromDay) continue;
        if (day > toDay) break;
        if (record.exceptions.includes(day) || seen.has(day)) continue;
        seen.add(day);
        days.push(day);
        if (days.length >= FAKE_RULE_OCCURRENCES) break;
      }
      return days;
    }
    const startAt = instantOfDay(record.startDay);
    if (startAt === null) return [];
    for (const instant of expandFakeSeries(rule, startAt, from, to + DAY_MS)) {
      const day = dayOf(instant);
      if (day < record.startDay) continue;
      if (record.endDay !== null && day > record.endDay) continue;
      if (record.exceptions.includes(day)) continue;
      days.push(day);
    }
    return days;
  }

  #financeRecurrenceNext(record: FakeFinanceRecurrenceRecord): string[] {
    const today = dayOf(this.now);
    const from = record.startDay > today ? record.startDay : today;
    return this.#financeRecurrenceDays(record, from, shiftDay(from, 730)).slice(0, 12);
  }

  #financeRecurrenceOutput(record: FakeFinanceRecurrenceRecord): FinanceRecurrence {
    return {
      id: record.id,
      kind: record.kind,
      amountCents: record.amountCents,
      accountId: record.accountId,
      transferAccountId: record.transferAccountId,
      categoryId: record.categoryId,
      description: record.description,
      note: record.note,
      paymentMethod: record.paymentMethod,
      rrule: record.rrule,
      startDay: record.startDay,
      endDay: record.endDay,
      remindDaysBefore: record.remindDaysBefore,
      autoClear: record.autoClear,
      isSubscription: record.isSubscription,
      paused: record.paused,
      nextOccurrences: this.#financeRecurrenceNext(record),
      pageId: record.pageId,
      tagIds: [...record.tagIds],
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #financeSubscriptions(): FinanceSubscriptions {
    const items = this.financeRecurrences
      .filter(
        (item) =>
          item.deletedAt === null && item.isSubscription && !item.paused && item.kind === 'expense',
      )
      .map((item) => {
        const rule = parseFakeRule(item.rrule);
        const interval = rule?.interval ?? 1;
        const monthlyCents =
          rule?.freq === 'WEEKLY'
            ? Math.round((item.amountCents * 52) / 12)
            : rule?.freq === 'YEARLY'
              ? Math.round(item.amountCents / (12 * interval))
              : Math.round(item.amountCents / interval);
        const annualCents =
          rule?.freq === 'WEEKLY'
            ? item.amountCents * 52
            : rule?.freq === 'YEARLY'
              ? Math.round(item.amountCents / interval)
              : Math.round((item.amountCents * 12) / interval);
        return {
          recurrenceId: item.id,
          description: item.description,
          accountId: item.accountId,
          amountCents: item.amountCents,
          nextChargeDay: this.#financeRecurrenceNext(item)[0] ?? dayOf(this.now),
          monthlyCents,
          annualCents,
        };
      })
      .sort((a, b) => a.nextChargeDay.localeCompare(b.nextChargeDay));
    return {
      items,
      totalAnnualCents: items.reduce((sum, item) => sum + item.annualCents, 0),
    };
  }

  #journalSummary(day: string): Reply {
    const start = instantOfDay(day);
    if (start === null) return fail(400, 'validation_error', 'Data inválida.');
    const end = start + DAY_MS;
    const expenses = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.status === 'cleared' &&
          item.day === day,
      )
      .sort((a, b) => b.amountCents - a.amountCents || a.id.localeCompare(b.id));
    const tasksDone = this.tasks
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.status === 'done' &&
          item.completedAt !== null &&
          item.completedAt >= start &&
          item.completedAt < end,
      )
      .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0) || a.id.localeCompare(b.id))
      .map((item) => ({ id: item.id, title: item.title }));
    const habitsDone = this.habits
      .filter((item) => item.deletedAt === null)
      .filter((item) => this.#habitDone(item, this.#habitValue(item.id, day)))
      .map((item) => ({ id: item.id, title: item.title }));
    const trips: { id: string; name: string; kind: 'start' | 'end' }[] = [];
    for (const trip of this.travelTrips) {
      if (trip.deletedAt !== null) continue;
      const range = this.#travelRange(trip);
      if (range === null) continue;
      if (range.startDay === day) trips.push({ id: trip.id, name: trip.name, kind: 'start' });
      if (range.endDay === day) trips.push({ id: trip.id, name: trip.name, kind: 'end' });
    }
    const dreams = this.dreams
      .filter(
        (item) => item.deletedAt === null && item.status === 'realized' && item.realizedDay === day,
      )
      .map((item) => ({ id: item.id, title: item.title }));
    return ok({
      day,
      events: this.#eventFeedItems(start, end).filter((item) => {
        const calendar = item.sourceId === null ? undefined : this.#aliveCalendar(item.sourceId);
        return calendar === undefined || calendar.isVisible;
      }),
      tasksDone,
      habitsDone,
      finance: {
        totalCents: expenses.reduce((sum, item) => sum + item.amountCents, 0),
        topExpenses: expenses.slice(0, 5).map((item) => ({
          transactionId: item.id,
          day: item.day,
          description: item.description,
          amountCents: item.amountCents,
          categoryId: item.categoryId,
          accountId: item.accountId,
        })),
      },
      trips,
      dreams,
    });
  }

  #pendingWeek(): string {
    const today = dayOf(this.now);
    const current = this.#weekStartOf(today);
    return weekdayOf(today) === 0 ? current : shiftDay(current, -7);
  }

  #reviewRecord(weekStart: string): FakeWeeklyReviewRecord | undefined {
    return this.weeklyReviews.find((item) => item.weekStart === weekStart);
  }

  #reviewOutput(record: FakeWeeklyReviewRecord) {
    return {
      weekStart: record.weekStart,
      status: record.status,
      pageId: record.pageId,
      answers: { ...record.answers },
      highlight: record.highlight,
      completedAt: record.completedAt,
      revision: record.revision,
    };
  }

  #weekLabel(start: string, end: string): string {
    const [startYear, startMonth, startDate] = start.split('-');
    const [endYear, endMonth, endDate] = end.split('-');
    const startShort = SHORT_MONTH_NAMES[Number(startMonth) - 1] ?? '';
    const endShort = SHORT_MONTH_NAMES[Number(endMonth) - 1] ?? '';
    if (startYear === endYear && startMonth === endMonth) {
      return `${Number(startDate)} a ${Number(endDate)} de ${endShort} de ${endYear ?? ''}`;
    }
    if (startYear === endYear) {
      return `${Number(startDate)} de ${startShort} a ${Number(endDate)} de ${endShort} de ${endYear ?? ''}`;
    }
    return `${Number(startDate)} de ${startShort} de ${startYear ?? ''} a ${Number(endDate)} de ${endShort} de ${endYear ?? ''}`;
  }

  #reviewTitle(weekStart: string): string {
    const week = Number(isoWeekKey(weekStart).slice(6));
    return `Revisão: semana ${week} (${this.#weekLabel(weekStart, shiftDay(weekStart, 6))})`;
  }

  #reviewDoc(record: FakeWeeklyReviewRecord): EditorDoc {
    const lines = Object.entries(record.answers).map(([id, answer]) => `${id}: ${answer}`);
    const content: EditorDoc['content'] = [
      {
        type: 'paragraph',
        attrs: { blockId: this.id() },
        content: [{ type: 'text', text: 'Revisão da semana' }],
      },
      ...lines.map((text) => ({
        type: 'paragraph' as const,
        attrs: { blockId: this.id() },
        content: [{ type: 'text' as const, text }],
      })),
    ];
    return { type: 'doc', attrs: { version: 1 }, content };
  }

  #upsertReviewNote(record: FakeWeeklyReviewRecord): void {
    const collection = this.#ensureSpecialPage('reviews', 'Revisões');
    const title = this.#reviewTitle(record.weekStart);
    const doc = this.#reviewDoc(record);
    const page = record.pageId === null ? undefined : this.#alive(record.pageId);
    if (page !== undefined) {
      page.title = title;
      page.doc = doc;
      page.revision += 1;
      page.updatedAt = this.now;
      return;
    }
    const created = this.addPage(title, { parentId: collection.id, doc });
    record.pageId = created.id;
  }

  #focusItems(weekStart: string) {
    return this.taskFocus
      .filter((item) => item.weekStart === weekStart)
      .flatMap((item) => {
        const task = this.#aliveTask(item.taskId);
        const project =
          task?.projectId === null || task?.projectId === undefined
            ? undefined
            : this.projects.find((row) => row.id === task.projectId && row.deletedAt === null);
        return task === undefined
          ? []
          : [
              {
                ...this.#taskSummary(task),
                weekStart: item.weekStart,
                myRole: this.#dreamRole(project?.cupolaId ?? null),
              },
            ];
      });
  }

  #applyReviewFocus(weekStart: string, taskIds: readonly string[]): Reply | null {
    const target = shiftDay(weekStart, 7);
    let count = this.taskFocus.filter((item) => item.weekStart === target).length;
    const seen = new Set(
      this.taskFocus.filter((item) => item.weekStart === target).map((item) => item.taskId),
    );
    for (const taskId of taskIds) {
      if (seen.has(taskId)) continue;
      const task = this.#aliveTask(taskId);
      if (task === undefined || task.status !== 'open') continue;
      if (count >= LIMITS.focusPerWeek) {
        return fail(400, 'focus_limit', 'O foco da semana chegou ao limite.');
      }
      this.taskFocus.push({ id: this.id(), taskId, weekStart: target });
      seen.add(taskId);
      count += 1;
    }
    return null;
  }

  #reviewPrevious(weekStart: string): ReviewPrevious {
    const start = instantOfDay(weekStart);
    if (start === null) return null;
    const end = start + 7 * DAY_MS;
    const weekEnd = shiftDay(weekStart, 6);
    const weekDays = Array.from({ length: 7 }, (_, index) => shiftDay(weekStart, index));
    const tasksDone = this.tasks.filter(
      (item) =>
        item.deletedAt === null &&
        item.status === 'done' &&
        item.completedAt !== null &&
        item.completedAt >= start &&
        item.completedAt < end,
    ).length;
    const tasksOverdue = this.tasks.filter((item) => {
      if (item.deletedAt !== null || item.status !== 'open') return false;
      const due = dueOf(item);
      return due !== null && due < end;
    }).length;
    let habitMarks = 0;
    for (const habit of this.habits.filter((item) => item.deletedAt === null)) {
      for (const day of weekDays) {
        if (this.#habitDone(habit, this.#habitValue(habit.id, day))) habitMarks += 1;
      }
    }
    const events = this.#eventFeedItems(start, end).filter((item) => {
      const calendar = item.sourceId === null ? undefined : this.#aliveCalendar(item.sourceId);
      return calendar === undefined || calendar.isVisible;
    }).length;
    const weekSpentCents = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.status === 'cleared' &&
          item.day >= weekStart &&
          item.day <= weekEnd,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
    if (tasksDone + tasksOverdue + habitMarks + events + weekSpentCents === 0) return null;
    return { tasksDone, tasksOverdue, habitMarks, events, weekSpentCents };
  }

  #reviewSummary(weekStart: string): Reply {
    const weekEnd = shiftDay(weekStart, 6);
    const start = instantOfDay(weekStart);
    const end = start === null ? null : start + 7 * DAY_MS;
    if (start === null || end === null) return fail(400, 'validation_error', 'Data inválida.');
    const month = weekEnd.slice(0, 7);
    const mood = Array.from({ length: 7 }, (_, index) => {
      const day = shiftDay(weekStart, index);
      return this.#journalRecord(day)?.mood ?? null;
    });
    const moods = mood.filter((value): value is number => value !== null);
    const moodAverage =
      moods.length === 0
        ? null
        : Math.round((moods.reduce((sum, value) => sum + value, 0) / moods.length) * 10) / 10;
    const tasksDone = this.tasks.filter(
      (item) =>
        item.deletedAt === null &&
        item.status === 'done' &&
        item.completedAt !== null &&
        item.completedAt >= start &&
        item.completedAt < end,
    ).length;
    const tasksOverdue = this.tasks.filter((item) => {
      if (item.deletedAt !== null || item.status !== 'open') return false;
      const due = dueOf(item);
      return due !== null && due < end;
    }).length;
    const weekDays = Array.from({ length: 7 }, (_, index) => shiftDay(weekStart, index));
    let habitExpected = 0;
    let habitMarks = 0;
    for (const habit of this.habits.filter((item) => item.deletedAt === null)) {
      if (habit.frequency === 'weekly') {
        habitExpected += Math.min(7, habit.timesPerWeek ?? 1);
      } else {
        habitExpected += weekDays.filter((day) => this.#habitScheduled(habit, day)).length;
      }
      for (const day of weekDays) {
        if (this.#habitDone(habit, this.#habitValue(habit.id, day))) habitMarks += 1;
      }
    }
    const weekExpenses = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.status === 'cleared' &&
          item.day >= weekStart &&
          item.day <= weekEnd,
      )
      .sort((a, b) => b.amountCents - a.amountCents || a.id.localeCompare(b.id));
    const monthSpentCents = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.status === 'cleared' &&
          item.day <= weekEnd &&
          this.#financeBudgetMonthOf(item) === month,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
    const budget = this.#financeBudgetMonth(month);
    const hasBudget = budget.items.some((item) => item.budgetCents > 0);
    const goalIds = new Set<string>();
    for (const checkin of this.goalCheckins) {
      if (checkin.deletedAt === null && checkin.day >= weekStart && checkin.day <= weekEnd) {
        goalIds.add(checkin.goalId);
      }
    }
    for (const goal of this.goals) {
      if (
        goal.deletedAt === null &&
        goal.completedAt !== null &&
        goal.completedAt >= start &&
        goal.completedAt < end
      ) {
        goalIds.add(goal.id);
      }
    }
    const goals = [...goalIds].flatMap((goalId) => {
      const goal = this.#goalRecord(goalId);
      return goal === undefined
        ? []
        : [
            {
              id: goal.id,
              title: goal.title,
              percent: this.#goalProgressOf(goal).percent,
            },
          ];
    });
    const dreams = this.dreams
      .filter((item) => item.deletedAt === null && item.updatedAt >= start && item.updatedAt < end)
      .map((item) => ({ id: item.id, title: item.title, status: item.status }));
    const trips: { id: string; name: string; moment: 'started' | 'ended' | 'soon' }[] = [];
    for (const trip of this.travelTrips) {
      if (trip.deletedAt !== null) continue;
      const range = this.#travelRange(trip);
      if (range === null) continue;
      if (range.startDay >= weekStart && range.startDay <= weekEnd) {
        trips.push({ id: trip.id, name: trip.name, moment: 'started' });
      } else if (range.endDay >= weekStart && range.endDay <= weekEnd) {
        trips.push({ id: trip.id, name: trip.name, moment: 'ended' });
      } else if (range.startDay > weekEnd && range.startDay <= shiftDay(weekEnd, 30)) {
        trips.push({ id: trip.id, name: trip.name, moment: 'soon' });
      }
    }
    return ok({
      weekStart,
      weekEnd,
      numbers: {
        tasksDone,
        tasksOverdue,
        habitMarks,
        habitExpected,
        events: this.#eventFeedItems(start, end).filter((item) => {
          const calendar = item.sourceId === null ? undefined : this.#aliveCalendar(item.sourceId);
          return calendar === undefined || calendar.isVisible;
        }).length,
        moodAverage,
      },
      mood,
      previous: this.#reviewPrevious(shiftDay(weekStart, -7)),
      money: {
        weekSpentCents: weekExpenses.reduce((sum, item) => sum + item.amountCents, 0),
        monthSpentCents,
        monthBudgetCents: hasBudget ? budget.totalBudgetCents : null,
        topExpenses: weekExpenses.slice(0, 3).map((item) => ({
          transactionId: item.id,
          day: item.day,
          description: item.description,
          amountCents: item.amountCents,
          categoryId: item.categoryId,
          accountId: item.accountId,
        })),
      },
      goals,
      dreams,
      trips,
      focusLeft: this.#focusItems(weekStart),
    });
  }

  #lifeAreaPanel(areaId: string): Reply {
    const area = this.lifeAreas.find((item) => item.id === areaId);
    if (area === undefined) return fail(404, 'not_found', 'Área não encontrada.');
    const projectIds = new Set(
      this.projectAreas
        .filter((item) => item.userId === FAKE_USER_ID && item.lifeAreaId === area.id)
        .map((item) => item.projectId),
    );
    const projects = this.projects
      .filter((item) => item.deletedAt === null && projectIds.has(item.id))
      .map((item) => ({
        id: item.id,
        name: item.name,
        status: this.#statusRecord(item.statusId)?.name ?? '',
        percent: this.#projectProgress(item).progress.percent,
      }));
    const openTasks = this.tasks
      .filter(
        (item) => item.deletedAt === null && item.status === 'open' && item.lifeAreaId === area.id,
      )
      .sort((a, b) => {
        const dueA = dueOf(a);
        const dueB = dueOf(b);
        if (dueA !== dueB) {
          if (dueA === null) return 1;
          if (dueB === null) return -1;
          return dueA - dueB;
        }
        return a.position - b.position || a.id.localeCompare(b.id);
      })
      .slice(0, 20)
      .map((item) => this.#taskSummary(item));
    const doneLast30 = this.tasks.filter(
      (item) =>
        item.deletedAt === null &&
        item.status === 'done' &&
        item.lifeAreaId === area.id &&
        item.completedAt !== null &&
        item.completedAt >= this.now - 30 * DAY_MS,
    ).length;
    const goals = this.goals
      .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
      .map((item) => {
        const progress = this.#goalProgressOf(item);
        return {
          id: item.id,
          title: item.title,
          percent: progress.percent,
          status: progress.status,
        };
      });
    const habits = this.habits
      .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
      .map((item) => ({ id: item.id, title: item.title, icon: item.icon }));
    const dreams = this.dreams
      .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
      .map((item) => ({ id: item.id, title: item.title, status: item.status }));
    const trips = this.travelTrips
      .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
      .map((item) => ({ id: item.id, name: item.name, status: this.#travelStatus(item) }));
    const people = this.people
      .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
      .map((item) => ({
        id: item.id,
        name: item.name,
        nickname: item.nickname,
        photoFileId: item.photoFileId,
      }));
    const pageIds = new Set<string>();
    for (const project of this.projects) {
      if (projectIds.has(project.id) && project.pageId !== null) pageIds.add(project.pageId);
    }
    for (const goal of this.goals) {
      if (goal.deletedAt === null && goal.lifeAreaId === area.id && goal.pageId !== null) {
        pageIds.add(goal.pageId);
      }
    }
    for (const habit of this.habits) {
      if (habit.deletedAt === null && habit.lifeAreaId === area.id && habit.pageId !== null) {
        pageIds.add(habit.pageId);
      }
    }
    for (const dream of this.dreams) {
      if (dream.deletedAt === null && dream.lifeAreaId === area.id && dream.pageId !== null) {
        pageIds.add(dream.pageId);
      }
    }
    for (const trip of this.travelTrips) {
      if (trip.deletedAt === null && trip.lifeAreaId === area.id && trip.pageId !== null) {
        pageIds.add(trip.pageId);
      }
    }
    for (const person of this.people) {
      if (person.deletedAt === null && person.lifeAreaId === area.id && person.pageId !== null) {
        pageIds.add(person.pageId);
      }
    }
    const notes = [...pageIds]
      .flatMap((pageId) => {
        const page = this.#alive(pageId);
        return page === undefined
          ? []
          : [{ id: page.id, title: page.title, updatedAt: page.updatedAt }];
      })
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 20);
    const currentMonth = dayOf(this.now).slice(0, 7);
    const wheel = Array.from({ length: 12 }, (_, index) =>
      shiftMonth(currentMonth, index - 11),
    ).flatMap((month) => {
      const score = this.lifeWheelScores.find(
        (item) => item.month === month && item.lifeAreaId === area.id,
      );
      return score === undefined ? [] : [{ month: score.month, score: score.score }];
    });
    return ok({
      area,
      projects,
      tasks: { items: openTasks, doneLast30 },
      goals,
      habits,
      dreams,
      trips,
      people,
      notes,
      wheel,
    });
  }

  #searchSpecialHits(q: string): FakeSearchHit[] {
    const term = q.toLowerCase();
    const hits: FakeSearchHit[] = [];
    for (const item of this.journalDays) {
      if (item.pageId === null) continue;
      const page = this.#alive(item.pageId);
      if (page === undefined || !page.title.toLowerCase().includes(term)) continue;
      hits.push({
        entityType: 'page',
        entityId: page.id,
        title: page.title,
        snippet: '',
        day: item.day,
        special: 'journal',
        lifeAreaId: null,
        cupolaId: null,
        updatedAt: page.updatedAt,
      });
    }
    for (const item of this.weeklyReviews) {
      if (item.status !== 'done' || item.pageId === null) continue;
      const page = this.#alive(item.pageId);
      if (page === undefined || !page.title.toLowerCase().includes(term)) continue;
      hits.push({
        entityType: 'page',
        entityId: page.id,
        title: page.title,
        snippet: '',
        day: item.weekStart,
        special: 'review',
        lifeAreaId: null,
        cupolaId: null,
        updatedAt: page.updatedAt,
      });
    }
    return hits;
  }

  #weatherPayload(city: WeatherPlace, fetchedAt: number, stale: boolean): Weather {
    const condition = 'partly_cloudy' as const;
    const today = dayOf(fetchedAt);
    return {
      city,
      current: { temperatureC: 24.5, condition },
      days: Array.from({ length: 4 }, (_, index) => ({
        day: shiftDay(today, index),
        condition,
        minC: 18 + index,
        maxC: 26 + index,
      })),
      stale,
      fetchedAt,
    };
  }

  #weatherSearchPlaces(q: string): WeatherPlace[] {
    const term = q.trim();
    const key = term.toLowerCase();
    if (key.startsWith('lisboa')) {
      return [
        {
          name: 'Lisboa',
          admin: 'Lisboa',
          country: 'Portugal',
          latitude: 38.72,
          longitude: -9.14,
          timeZone: 'Europe/Lisbon',
        },
      ];
    }
    const name = term.replace(/(^|\s)\p{L}/gu, (match) => match.toUpperCase());
    return [
      {
        name,
        admin: null,
        country: 'Brasil',
        latitude: -23.55,
        longitude: -46.63,
        timeZone: 'America/Sao_Paulo',
      },
    ];
  }

  #yearSummary(year: number): Reply {
    const currentYear = Number(dayOf(this.now).slice(0, 4));
    if (year < 2000 || year > currentYear) {
      return fail(400, 'validation_error', 'Ano fora do intervalo.');
    }
    const from = `${String(year)}-01-01`;
    const to = year < currentYear ? `${String(year)}-12-31` : dayOf(this.now);
    const startInstant = instantOfDay(from) ?? 0;
    const endInstant = (instantOfDay(to) ?? 0) + DAY_MS;
    const inInstant = (value: number): boolean => value >= startInstant && value < endInstant;
    const areas = this.lifeAreas.map((area) => {
      const tasksDone = this.tasks.filter(
        (item) =>
          item.deletedAt === null &&
          item.status === 'done' &&
          item.lifeAreaId === area.id &&
          item.completedAt !== null &&
          inInstant(item.completedAt),
      ).length;
      const goalsDone = this.goals.filter(
        (item) =>
          item.deletedAt === null &&
          item.lifeAreaId === area.id &&
          item.completedAt !== null &&
          inInstant(item.completedAt),
      ).length;
      const habitDays = this.habits
        .filter((item) => item.deletedAt === null && item.lifeAreaId === area.id)
        .reduce(
          (sum, habit) =>
            sum +
            this.habitLogs.filter(
              (log) =>
                log.habitId === habit.id &&
                log.day >= from &&
                log.day <= to &&
                this.#habitDone(habit, log.value),
            ).length,
          0,
        );
      const dreamsRealized = this.dreams.filter(
        (item) =>
          item.deletedAt === null &&
          item.lifeAreaId === area.id &&
          item.realizedDay !== null &&
          item.realizedDay >= from &&
          item.realizedDay <= to,
      ).length;
      const tripsDone = this.travelTrips.filter((item) => {
        if (item.deletedAt !== null || item.lifeAreaId !== area.id) return false;
        const range = this.#travelRange(item);
        return range !== null && range.endDay >= from && range.endDay <= to;
      }).length;
      const projectIds = new Set(
        this.projectAreas
          .filter((item) => item.userId === FAKE_USER_ID && item.lifeAreaId === area.id)
          .map((item) => item.projectId),
      );
      const projectsClosed = this.projects.filter(
        (item) =>
          item.deletedAt === null &&
          projectIds.has(item.id) &&
          item.closedAt !== null &&
          inInstant(item.closedAt),
      ).length;
      const scores = this.lifeWheelScores.filter(
        (item) => item.lifeAreaId === area.id && item.month.startsWith(String(year)),
      );
      const wheelAverage =
        scores.length === 0
          ? null
          : Math.round((scores.reduce((sum, item) => sum + item.score, 0) / scores.length) * 10) /
            10;
      return {
        lifeAreaId: area.id,
        lifeAreaName: area.name,
        tasksDone,
        goalsDone,
        habitDays,
        dreamsRealized,
        tripsDone,
        projectsClosed,
        wheelAverage,
      };
    });
    const dreams = this.dreams
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.realizedDay !== null &&
          item.realizedDay >= from &&
          item.realizedDay <= to,
      )
      .sort((a, b) => (a.realizedDay ?? '').localeCompare(b.realizedDay ?? ''))
      .map((item) => ({
        id: item.id,
        title: item.title,
        day: item.realizedDay ?? from,
        imageFileId: item.imageFileId,
      }));
    const trips = this.travelTrips
      .flatMap((item) => {
        if (item.deletedAt !== null) return [];
        const range = this.#travelRange(item);
        if (range === null || range.endDay < from || range.endDay > to) return [];
        return [
          {
            id: item.id,
            name: item.name,
            startDay: range.startDay,
            endDay: range.endDay,
            coverFileId: item.coverFileId,
          },
        ];
      })
      .sort((a, b) => a.endDay.localeCompare(b.endDay));
    const goals = this.goals
      .filter(
        (item) =>
          item.deletedAt === null && item.completedAt !== null && inInstant(item.completedAt),
      )
      .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0))
      .map((item) => ({
        id: item.id,
        title: item.title,
        day: dayOf(item.completedAt ?? this.now),
      }));
    const habitStreaks = this.habits
      .filter((item) => item.deletedAt === null)
      .flatMap((habit) => {
        let best = 0;
        let run = 0;
        let cursor = from > habit.startDay ? from : habit.startDay;
        while (cursor <= to) {
          if (this.#habitScheduled(habit, cursor)) {
            if (this.#habitDone(habit, this.#habitValue(habit.id, cursor))) {
              run += 1;
              best = Math.max(best, run);
            } else {
              run = 0;
            }
          }
          cursor = shiftDay(cursor, 1);
        }
        return best === 0 ? [] : [{ habitId: habit.id, title: habit.title, days: best }];
      })
      .sort((a, b) => b.days - a.days || a.title.localeCompare(b.title, 'pt-BR'))
      .slice(0, 3);
    let incomeCents = 0;
    let expenseCents = 0;
    const categoryTotals = new Map<string | null, number>();
    for (const item of this.financeTransactions) {
      if (item.deletedAt !== null || item.status !== 'cleared') continue;
      if (item.day < from || item.day > to) continue;
      if (item.kind === 'income') incomeCents += item.amountCents;
      else if (item.kind === 'expense') {
        expenseCents += item.amountCents;
        categoryTotals.set(
          item.categoryId,
          (categoryTotals.get(item.categoryId) ?? 0) + item.amountCents,
        );
      }
    }
    const topCategories = [...categoryTotals.entries()]
      .map(([categoryId, amountCents]) => ({
        categoryId,
        name:
          categoryId === null
            ? 'Sem categoria'
            : (this.financeCategories.find((item) => item.id === categoryId)?.name ??
              'Sem categoria'),
        amountCents,
      }))
      .sort((a, b) => b.amountCents - a.amountCents || a.name.localeCompare(b.name, 'pt-BR'))
      .slice(0, 3);
    const monthly = Array.from({ length: 12 }, (_, index) => {
      const month = `${String(year)}-${String(index + 1).padStart(2, '0')}`;
      const moods = this.journalDays
        .filter((item) => item.day.startsWith(month) && item.mood !== null)
        .map((item) => item.mood ?? 0);
      return moods.length === 0
        ? null
        : Math.round((moods.reduce((sum, value) => sum + value, 0) / moods.length) * 10) / 10;
    });
    const yearJournal = this.journalDays.filter((item) => item.day >= from && item.day <= to);
    const distribution = [1, 2, 3, 4, 5].map((mood) => ({
      mood,
      count: yearJournal.filter((item) => item.mood === mood).length,
    }));
    const reviewPageIds = new Set(
      this.weeklyReviews.flatMap((item) => (item.pageId === null ? [] : [item.pageId])),
    );
    const journalPageIds = new Set(
      this.journalDays.flatMap((item) => (item.pageId === null ? [] : [item.pageId])),
    );
    const motherIds = new Set(this.specialPages.map((item) => item.pageId));
    const written = this.pages.filter(
      (item) =>
        item.deletedAt === null &&
        inInstant(item.createdAt) &&
        !reviewPageIds.has(item.id) &&
        !journalPageIds.has(item.id) &&
        !motherIds.has(item.id),
    ).length;
    const reviews = this.weeklyReviews.filter(
      (item) => item.status === 'done' && item.weekStart >= from && item.weekStart <= to,
    ).length;
    const highlights = [
      ...this.weeklyReviews.flatMap((item) =>
        item.status === 'done' &&
        item.highlight !== null &&
        item.weekStart >= from &&
        item.weekStart <= to
          ? [{ day: item.weekStart, text: item.highlight }]
          : [],
      ),
      ...yearJournal.flatMap((item) =>
        item.starred ? [{ day: item.day, text: item.highlight ?? '' }] : [],
      ),
    ].sort((a, b) => a.day.localeCompare(b.day));
    return ok({
      year,
      from,
      to,
      areas,
      dreams,
      trips,
      goals,
      habitStreaks,
      finance: {
        incomeCents,
        expenseCents,
        balanceCents: incomeCents - expenseCents,
        topCategories,
      },
      mood: { monthly, distribution },
      notes: {
        written,
        journalDays: yearJournal.filter((item) => item.pageId !== null).length,
        reviews,
      },
      highlights,
    });
  }

  #homeFinance(): Reply {
    const accounts = this.financeAccounts.filter(
      (item) => item.deletedAt === null && item.archivedAt === null,
    );
    if (accounts.length === 0) return { status: 204, body: null };
    const today = dayOf(this.now);
    const month = today.slice(0, 7);
    const budget = this.#financeBudgetMonth(month);
    const spentCents = this.financeTransactions
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.kind === 'expense' &&
          item.status === 'cleared' &&
          this.#financeBudgetMonthOf(item) === month,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
    const categories = [...budget.items]
      .filter((item) => item.budgetCents > 0)
      .sort(
        (a, b) => b.percent - a.percent || a.categoryName.localeCompare(b.categoryName, 'pt-BR'),
      )
      .slice(0, 3);
    const upcoming = this.#financeUpcomingBills(today, shiftDay(today, 7))
      .filter((item) => item.kind === 'expense')
      .slice(0, 3);
    return ok({
      month,
      spentCents,
      budgetCents: budget.totalBudgetCents,
      categories,
      upcoming,
    });
  }

  #weekStartOf(day: string): string {
    return shiftDay(day, -((weekdayOf(day) + 6) % 7));
  }

  #isMonday(day: string): boolean {
    return instantOfDay(day) !== null && weekdayOf(day) === 1;
  }

  #journalRecord(day: string): FakeJournalDayRecord | undefined {
    return this.journalDays.find((item) => item.day === day);
  }

  #journalOutput(
    day: string,
    record?: FakeJournalDayRecord,
  ): {
    day: string;
    pageId: string | null;
    mood: number | null;
    starred: boolean;
    highlight: string | null;
  } {
    return {
      day,
      pageId: record?.pageId ?? null,
      mood: record?.mood ?? null,
      starred: record?.starred ?? false,
      highlight: record?.highlight ?? null,
    };
  }

  #ensureJournalRecord(day: string): FakeJournalDayRecord {
    const existing = this.#journalRecord(day);
    if (existing !== undefined) return existing;
    const record: FakeJournalDayRecord = {
      id: this.id(),
      day,
      pageId: null,
      mood: null,
      starred: false,
      highlight: null,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.journalDays.push(record);
    return record;
  }

  #specialPage(kind: 'journal' | 'reviews'): FakePageRecord | undefined {
    const mapping = this.specialPages.find((item) => item.kind === kind);
    return mapping === undefined ? undefined : this.#alive(mapping.pageId);
  }

  #ensureSpecialPage(kind: 'journal' | 'reviews', title: string): FakePageRecord {
    const existing = this.#specialPage(kind);
    if (existing !== undefined) return existing;
    const created = this.addPage(title);
    const record = this.#record(created.id);
    if (record === undefined) throw new Error('Página-mãe não criada no fake.');
    const mapping = this.specialPages.find((item) => item.kind === kind);
    if (mapping === undefined) this.specialPages.push({ kind, pageId: record.id });
    else mapping.pageId = record.id;
    return record;
  }

  #longDay(day: string): string {
    const [year, month, date] = day.split('-');
    const index = Number(month) - 1;
    return `${Number(date)} de ${MONTH_NAMES[index] ?? ''} de ${year ?? ''}`;
  }

  #shortDay(day: string): string {
    const [, month, date] = day.split('-');
    const index = Number(month) - 1;
    return `${Number(date)} de ${SHORT_MONTH_NAMES[index] ?? ''}`;
  }

  #homeGoals(): Reply {
    const items = this.goals
      .filter(
        (item) => item.deletedAt === null && item.completedAt === null && item.archivedAt === null,
      )
      .sort((a, b) => {
        if (a.dueDay === null && b.dueDay === null) return b.updatedAt - a.updatedAt;
        if (a.dueDay === null) return 1;
        if (b.dueDay === null) return -1;
        return a.dueDay.localeCompare(b.dueDay) || b.updatedAt - a.updatedAt;
      })
      .slice(0, 3)
      .map((item) => this.#goalSummary(item));
    return ok({ items });
  }

  #financeUpcomingBills(fromDay: string, toDay: string): FinanceOverview['upcomingBills'] {
    const bills: FinanceOverview['upcomingBills'] = [];
    for (const item of this.financeTransactions) {
      if (item.deletedAt !== null || item.status !== 'planned') continue;
      if (item.day < fromDay || item.day > toDay) continue;
      if (item.kind !== 'income' && item.kind !== 'expense') continue;
      bills.push({
        day: item.day,
        description: item.description,
        amountCents: Math.abs(item.amountCents),
        accountId: item.accountId,
        kind: item.kind,
      });
    }
    for (const item of this.financeRecurrences) {
      if (item.deletedAt !== null || item.paused) continue;
      if (item.kind !== 'income' && item.kind !== 'expense') continue;
      for (const day of this.#financeRecurrenceDays(item, fromDay, toDay)) {
        const materialized = this.financeTransactions.some(
          (entry) =>
            entry.deletedAt === null &&
            entry.recurrenceId === item.id &&
            entry.occurrenceDay === day,
        );
        if (materialized) continue;
        bills.push({
          day,
          description: item.description,
          amountCents: item.amountCents,
          accountId: item.accountId,
          kind: item.kind,
        });
      }
    }
    return bills
      .sort((a, b) => a.day.localeCompare(b.day) || a.description.localeCompare(b.description))
      .slice(0, 50);
  }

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

  connectGoogle(accountEmail = 'dono@exemplo.com'): void {
    this.google.status = 'connected';
    this.google.accountEmail = accountEmail;
    this.google.connectedAt = this.now;
    this.google.scopes = [...FAKE_GRANTED_SCOPES];
    this.google.error = null;
    this.google.nextPollAt = this.now + GOOGLE_LIMITS.pollIntervalMs;
  }

  requireGoogleReconnect(code: GoogleErrorCode = 'unauthorized'): void {
    this.google.status = 'reconnect_required';
    this.google.error = { code, at: this.now };
    this.google.lastSyncResult = 'error';
    this.google.nextPollAt = null;
  }

  setGoogleError(code: GoogleErrorCode): void {
    this.google.error = { code, at: this.now };
    this.google.lastSyncResult = 'error';
  }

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

  holdAiReads(): () => void {
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.#aiReadsGate = { promise, release };
    return () => {
      if (this.#aiReadsGate?.promise === promise) this.#aiReadsGate = null;
      release();
    };
  }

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
        readOnly: this.google.calendars.filter((item) => item.accessRole !== 'owner').length,
      },
      pendingPushes: this.google.pendingPushes,
      unsupportedSeries: this.google.unsupportedSeries,
      nextPollAt: this.google.nextPollAt,
    };
  }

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
      cupolaId: record.cupolaId,
      myRole:
        record.cupolaId === null
          ? null
          : (this.#memberRecord(record.cupolaId, FAKE_USER_ID)?.role ?? null),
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

  #calendarList(): Calendar[] {
    return this.calendars
      .filter((item) => item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
      .map((item) => this.#calendarSummary(item));
  }

  #eventRecord(id: string): FakeEventRecord | undefined {
    return this.events.find((item) => item.id === id && item.deletedAt === null);
  }

  #vcardUnescape(value: string): string {
    return value.replace(/\\([\\,;nN])/g, (_match, character: string) =>
      character === 'n' || character === 'N' ? ' ' : character,
    );
  }

  #vcardBirthday(value: string): { month: number; day: number; year: number | null } | null {
    const clean = value.trim().split('T')[0] ?? '';
    const full = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(clean);
    if (full !== null) {
      return {
        year: Number(full[1]),
        month: Number(full[2]),
        day: Number(full[3]),
      };
    }
    const partial = /^--(\d{2})-?(\d{2})$/.exec(clean);
    if (partial !== null) {
      return { year: null, month: Number(partial[1]), day: Number(partial[2]) };
    }
    return null;
  }

  #parseVCardCards(text: string): {
    name: string | null;
    nickname: string | null;
    company: string | null;
    emails: string[];
    phones: string[];
    birthday: { month: number; day: number; year: number | null } | null;
    photo: boolean;
  }[] {
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    const unfolded: string[] = [];
    for (const line of lines) {
      if ((line.startsWith(' ') || line.startsWith('\t')) && unfolded.length > 0) {
        const last = unfolded[unfolded.length - 1] ?? '';
        unfolded[unfolded.length - 1] = last + line.slice(1);
      } else {
        unfolded.push(line);
      }
    }
    const cards: {
      name: string | null;
      nickname: string | null;
      company: string | null;
      emails: string[];
      phones: string[];
      birthday: { month: number; day: number; year: number | null } | null;
      photo: boolean;
    }[] = [];
    let current: {
      fullName: string | null;
      fallbackName: string | null;
      nickname: string | null;
      company: string | null;
      emails: string[];
      phones: string[];
      birthday: { month: number; day: number; year: number | null } | null;
      photo: boolean;
    } | null = null;

    for (const line of unfolded) {
      const trimmed = line.trim();
      if (trimmed === '') continue;
      if (/^BEGIN:VCARD$/i.test(trimmed)) {
        current = {
          fullName: null,
          fallbackName: null,
          nickname: null,
          company: null,
          emails: [],
          phones: [],
          birthday: null,
          photo: false,
        };
        continue;
      }
      if (/^END:VCARD$/i.test(trimmed)) {
        if (current !== null) {
          cards.push({
            name: current.fullName ?? current.fallbackName,
            nickname: current.nickname,
            company: current.company,
            emails: current.emails,
            phones: current.phones,
            birthday: current.birthday,
            photo: current.photo,
          });
        }
        current = null;
        continue;
      }
      if (current === null) continue;
      const separator = line.indexOf(':');
      if (separator <= 0) continue;
      const property = line.slice(0, separator);
      const value = line.slice(separator + 1);
      const key = (property.split(';')[0] ?? '').split('.').pop()?.toUpperCase() ?? '';
      if (key === 'FN') {
        current.fullName = this.#vcardUnescape(value).trim();
      } else if (key === 'N') {
        const parts = value.split(';').map((part) => this.#vcardUnescape(part).trim());
        const given = parts[0] ?? '';
        const family = parts[1] ?? '';
        current.fallbackName = `${given} ${family}`.replace(/\s+/g, ' ').trim();
      } else if (key === 'NICKNAME') {
        if (current.nickname === null) {
          const first = value.split(',')[0] ?? '';
          current.nickname = this.#vcardUnescape(first).trim();
        }
      } else if (key === 'EMAIL') {
        current.emails.push(value.trim());
      } else if (key === 'TEL') {
        current.phones.push(value.trim().replace(/^tel:/i, ''));
      } else if (key === 'BDAY') {
        current.birthday = this.#vcardBirthday(value);
      } else if (key === 'ORG') {
        if (current.company === null) {
          const first = value.split(';')[0] ?? '';
          current.company = this.#vcardUnescape(first).trim();
        }
      } else if (key === 'PHOTO') {
        current.photo = value.trim() !== '';
      }
    }
    return cards;
  }

  #classifyVCard(
    card: { name: string | null; emails: string[]; phones: string[] },
    seen: {
      emails: Map<string, { line: number }>;
      phones: Map<string, { line: number }>;
      names: Map<string, { line: number }>;
    },
  ): { duplicate: 'none' | 'email' | 'phone' | 'name'; duplicateOf: unknown } {
    for (const email of card.emails) {
      const key = email.trim().toLowerCase();
      const inFile = seen.emails.get(key);
      if (inFile !== undefined) return { duplicate: 'email', duplicateOf: inFile };
      const existing = this.people.find(
        (person) =>
          person.deletedAt === null &&
          this.personEmails.some(
            (item) =>
              item.personId === person.id && item.deletedAt === null && item.addressKey === key,
          ),
      );
      if (existing !== undefined) {
        return { duplicate: 'email', duplicateOf: { personId: existing.id, name: existing.name } };
      }
    }
    for (const phone of card.phones) {
      const key = phone.replace(/\D/g, '');
      const inFile = seen.phones.get(key);
      if (inFile !== undefined) return { duplicate: 'phone', duplicateOf: inFile };
      const existing = this.people.find(
        (person) =>
          person.deletedAt === null &&
          this.personPhones.some(
            (item) =>
              item.personId === person.id && item.deletedAt === null && item.numberKey === key,
          ),
      );
      if (existing !== undefined) {
        return { duplicate: 'phone', duplicateOf: { personId: existing.id, name: existing.name } };
      }
    }
    const nameKey = noteTitleKey(card.name ?? '');
    if (nameKey !== '') {
      const inFile = seen.names.get(nameKey);
      if (inFile !== undefined) return { duplicate: 'name', duplicateOf: inFile };
      const existing = this.people.find(
        (person) => person.deletedAt === null && person.nameKey === nameKey,
      );
      if (existing !== undefined) {
        return { duplicate: 'name', duplicateOf: { personId: existing.id, name: existing.name } };
      }
    }
    return { duplicate: 'none', duplicateOf: null };
  }

  #peopleImportPreview(form: FormData, call: FakeCall): Promise<Response> {
    const route = 'POST /people/imports/preview';
    const forced = this.forced.get(route);
    if (forced) return Promise.resolve(this.#respond(forced));
    const conditional = this.forcedWhen.get(route)?.find((entry) => entry.when(call));
    if (conditional) return Promise.resolve(this.#respond(conditional.reply));
    if (call.headers.get('X-Cupula-Request') !== '1') {
      return Promise.resolve(this.#respond(fail(403, 'forbidden', 'Requisição recusada.')));
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      return Promise.resolve(
        this.#respond(fail(400, 'validation_error', 'Envie o arquivo .vcf no campo "file".')),
      );
    }
    if (file.size > PEOPLE_IMPORT_MAX_BYTES) {
      return Promise.resolve(
        this.#respond(fail(413, 'payload_too_large', 'O arquivo passa de 10 MB.')),
      );
    }
    const fileName = file.name.split(/[\\/]/).pop() ?? 'contatos.vcf';
    return file.text().then((text) => {
      const cards = this.#parseVCardCards(text);
      if (cards.length === 0) {
        return this.#respond(fail(400, 'validation_error', 'O arquivo não tem cartões vCard.'));
      }
      if (cards.length > PEOPLE_IMPORT_CARDS) {
        return this.#respond(fail(409, 'conflict', 'O arquivo passa de 2 000 cartões.'));
      }
      const seen = {
        emails: new Map<string, { line: number }>(),
        phones: new Map<string, { line: number }>(),
        names: new Map<string, { line: number }>(),
      };
      const rows: PeopleImportPreviewRow[] = cards.map((card, index) => {
        const line = index + 1;
        const classification = this.#classifyVCard(card, seen);
        for (const email of card.emails) {
          seen.emails.set(email.trim().toLowerCase(), { line });
        }
        for (const phone of card.phones) {
          seen.phones.set(phone.replace(/\D/g, ''), { line });
        }
        if ((card.name ?? '').trim() !== '')
          seen.names.set(noteTitleKey(card.name ?? ''), { line });
        const error =
          (card.name ?? '').trim() === ''
            ? 'no_name'
            : (card.name ?? '').length > LIMITS.peopleName
              ? 'invalid_name'
              : null;
        return {
          line,
          name: card.name,
          nickname: card.nickname,
          company: card.company,
          emails: card.emails,
          phones: card.phones,
          birthday: card.birthday,
          duplicate: classification.duplicate,
          duplicateOf: classification.duplicateOf as PeopleImportPreviewRow['duplicateOf'],
          photo: card.photo ? 'ignored' : 'none',
          photoReason: card.photo ? 'not_image' : null,
          error,
          include: error === null && classification.duplicate === 'none',
        };
      });
      this.#peoplePreviewOrder += 1;
      const previewToken = `preview_${String(this.#peoplePreviewOrder)}_${this.id().replaceAll('-', '')}`;
      const preview: PeopleImportPreview = {
        previewToken,
        fileName,
        totalCards: rows.length,
        duplicateCount: rows.filter((row) => row.duplicate !== 'none').length,
        errorCount: rows.filter((row) => row.error !== null).length,
        ignoredPhotoCount: rows.filter((row) => row.photo === 'ignored').length,
        rows,
      };
      this.#peoplePreviews.set(previewToken, { fileName, rows, body: text });
      return this.#respond(ok(preview));
    });
  }

  #alivePerson(id: string): FakePersonRecord | undefined {
    return this.people.find((item) => item.id === id && item.deletedAt === null);
  }

  #personRecord(id: string): FakePersonRecord | undefined {
    return this.people.find((item) => item.id === id);
  }

  #aliveCircle(id: string): FakeCircleRecord | undefined {
    return this.circles.find((item) => item.id === id && item.deletedAt === null);
  }

  #circleOutput(record: FakeCircleRecord): Circle {
    return {
      id: record.id,
      name: record.name,
      palette: record.palette,
      position: record.position,
      personCount: this.personCircles.filter(
        (item) => item.circleId === record.id && item.deletedAt === null,
      ).length,
      revision: record.revision,
    };
  }

  #personTagIds(personId: string): string[] {
    return (
      this.taggings.find((item) => item.entityType === 'person' && item.entityId === personId)
        ?.tagIds ?? []
    );
  }

  #personCirclesOf(personId: string): CircleRef[] {
    const ids = new Set(
      this.personCircles
        .filter((item) => item.personId === personId && item.deletedAt === null)
        .map((item) => item.circleId),
    );
    return this.circles
      .filter((item) => item.deletedAt === null && ids.has(item.id))
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        id: item.id,
        name: item.name,
        palette: item.palette,
      }));
  }

  #setPersonCircles(personId: string, circleIds: readonly string[]): void {
    const wanted = new Set(circleIds);
    for (const link of this.personCircles) {
      if (link.personId === personId && link.deletedAt === null && !wanted.has(link.circleId)) {
        link.deletedAt = this.now;
      }
    }
    for (const circleId of circleIds) {
      const existing = this.personCircles.find(
        (item) => item.personId === personId && item.circleId === circleId,
      );
      if (existing === undefined) {
        this.personCircles.push({ personId, circleId, revision: 1, deletedAt: null });
      } else if (existing.deletedAt !== null) {
        existing.deletedAt = null;
        existing.revision += 1;
      }
    }
  }

  #setEventPeople(eventId: string, personIds: readonly string[]): void {
    const wanted = new Set(personIds);
    for (const link of this.eventPeople) {
      if (link.eventId === eventId && link.deletedAt === null && !wanted.has(link.personId)) {
        link.deletedAt = this.now;
      }
    }
    for (const personId of personIds) {
      const existing = this.eventPeople.find(
        (item) => item.eventId === eventId && item.personId === personId,
      );
      if (existing === undefined) {
        this.eventPeople.push({ eventId, personId, revision: 1, deletedAt: null });
      } else if (existing.deletedAt !== null) {
        existing.deletedAt = null;
        existing.revision += 1;
      }
    }
  }

  #eventPeopleIds(eventId: string): string[] {
    return this.eventPeople
      .filter((item) => item.eventId === eventId && item.deletedAt === null)
      .map((item) => item.personId);
  }

  #eventPeopleRefs(eventId: string) {
    return this.#eventPeopleIds(eventId).flatMap((personId) => {
      const person = this.#alivePerson(personId);
      return person === undefined
        ? []
        : [
            {
              id: person.id,
              name: person.name,
              nickname: person.nickname,
              photoFileId: person.photoFileId,
            },
          ];
    });
  }

  #setTaskPeople(taskId: string, personIds: readonly string[]): void {
    const wanted = new Set(personIds);
    for (const link of this.taskPeople) {
      if (link.taskId === taskId && link.deletedAt === null && !wanted.has(link.personId)) {
        link.deletedAt = this.now;
      }
    }
    for (const personId of personIds) {
      const existing = this.taskPeople.find(
        (item) => item.taskId === taskId && item.personId === personId,
      );
      if (existing === undefined) {
        this.taskPeople.push({ taskId, personId, revision: 1, deletedAt: null });
      } else if (existing.deletedAt !== null) {
        existing.deletedAt = null;
        existing.revision += 1;
      }
    }
  }

  #taskPeopleIds(taskId: string): string[] {
    return this.taskPeople
      .filter((item) => item.taskId === taskId && item.deletedAt === null)
      .map((item) => item.personId);
  }

  #taskPeopleRefs(taskId: string) {
    return this.#taskPeopleIds(taskId).flatMap((personId) => {
      const person = this.#alivePerson(personId);
      return person === undefined
        ? []
        : [
            {
              id: person.id,
              name: person.name,
              nickname: person.nickname,
              photoFileId: person.photoFileId,
            },
          ];
    });
  }

  #derivedMeetings(personId: string): { event: FakeEventRecord; day: string }[] {
    const linked = new Set(
      this.eventPeople
        .filter((item) => item.personId === personId && item.deletedAt === null)
        .map((item) => item.eventId),
    );
    return this.events
      .filter(
        (event) =>
          linked.has(event.id) &&
          event.deletedAt === null &&
          event.origin === 'local' &&
          event.rrule === null &&
          event.status !== 'cancelled' &&
          event.startAt <= this.now,
      )
      .map((event) => ({ event, day: dayOf(event.startAt) }));
  }

  #lastContactDay(personId: string): string | null {
    const days = [
      ...this.personInteractions
        .filter((item) => item.personId === personId && item.deletedAt === null)
        .map((item) => item.occurredOn),
      ...this.#derivedMeetings(personId).map((item) => item.day),
    ].sort();
    return days.length === 0 ? null : (days[days.length - 1] ?? null);
  }

  #cadenceOf(person: FakePersonRecord): { nextDueDay: string | null; isDue: boolean } {
    const every = person.contactEveryDays;
    if (every === null) return { nextDueDay: null, isDue: false };
    const anchor =
      this.#lastContactDay(person.id) ?? person.cadenceStartedDay ?? dayOf(person.createdAt);
    const base = shiftDay(anchor, every);
    const snoozed = person.contactSnoozedUntil;
    const nextDueDay = snoozed !== null && snoozed > base ? snoozed : base;
    return { nextDueDay, isDue: dayOf(this.now) >= nextDueDay };
  }

  #birthdayOccurrence(year: number, month: number, day: number): number {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return Date.UTC(year, month - 1, Math.min(day, lastDay));
  }

  #nextBirthdayOf(
    person: FakePersonRecord,
  ): { day: string; occurrenceDay: string; year: number } | null {
    if (person.birthMonth === null || person.birthDay === null) return null;
    const today = dayOf(this.now);
    const todayYear = Number(today.slice(0, 4));
    let year = todayYear;
    let occurrence = this.#birthdayOccurrence(year, person.birthMonth, person.birthDay);
    if (dayOf(occurrence) < today) {
      year += 1;
      occurrence = this.#birthdayOccurrence(year, person.birthMonth, person.birthDay);
    }
    return { day: dayOf(occurrence).slice(5), occurrenceDay: dayOf(occurrence), year };
  }

  #personSummary(record: FakePersonRecord): PersonSummary {
    const next = this.#nextBirthdayOf(record);
    const cadence = this.#cadenceOf(record);
    return {
      id: record.id,
      name: record.name,
      nickname: record.nickname,
      photoFileId: record.photoFileId,
      company: record.company,
      role: record.role,
      circles: this.#personCirclesOf(record.id),
      tagIds: this.#personTagIds(record.id),
      lifeAreaId: record.lifeAreaId,
      birthday:
        record.birthMonth === null || record.birthDay === null
          ? null
          : { month: record.birthMonth, day: record.birthDay, year: record.birthYear },
      nextBirthday:
        next === null
          ? null
          : {
              day: next.day,
              age: record.birthYear === null ? null : next.year - record.birthYear,
            },
      lastContactDay: this.#lastContactDay(record.id),
      contactEveryDays: record.contactEveryDays,
      nextDueDay: cadence.nextDueDay,
      isDue: cadence.isDue,
      revision: record.revision,
    };
  }

  #personEmailsOf(personId: string) {
    return this.personEmails
      .filter((item) => item.personId === personId && item.deletedAt === null)
      .map((item) => ({ id: item.id, label: item.label, address: item.address }));
  }

  #personPhonesOf(personId: string) {
    return this.personPhones
      .filter((item) => item.personId === personId && item.deletedAt === null)
      .map((item) => ({ id: item.id, label: item.label, number: item.number }));
  }

  #personLinksOf(personId: string) {
    return this.personLinks
      .filter((item) => item.personId === personId && item.deletedAt === null)
      .map((item) => ({ id: item.id, label: item.label, url: item.url }));
  }

  #personDatesOf(personId: string): PersonDate[] {
    return this.personDates
      .filter((item) => item.personId === personId && item.deletedAt === null)
      .sort((a, b) => a.month - b.month || a.day - b.day || a.id.localeCompare(b.id))
      .map((item) => this.#personDateOutput(item));
  }

  #personDateOutput(record: FakePersonDateRecord): PersonDate {
    return {
      id: record.id,
      personId: record.personId,
      label: record.label,
      month: record.month,
      day: record.day,
      year: record.year,
      yearly: record.yearly,
      revision: record.revision,
    };
  }

  #manualInteraction(record: FakePersonInteractionRecord): PersonInteraction {
    return {
      id: record.id,
      personId: record.personId,
      kind: record.kind,
      occurredOn: record.occurredOn,
      summary: record.summary,
      derived: false,
      revision: record.revision,
    };
  }

  #mentionRefsOf(doc: EditorDoc): { personId: string; name: string }[] {
    const refs = new Map<string, string>();
    const visit = (node: unknown): void => {
      if (!isRecord(node)) return;
      if (node['type'] === 'personMention') {
        const attrs = node['attrs'];
        if (isRecord(attrs)) {
          const personId = attrs['personId'];
          const name = attrs['name'];
          if (typeof personId === 'string' && typeof name === 'string') {
            refs.set(personId, name);
          }
        }
      }
      const content = node['content'];
      if (Array.isArray(content)) {
        for (const child of content) visit(child);
      }
    };
    for (const block of doc.content) visit(block);
    return [...refs].map(([personId, name]) => ({ personId, name }));
  }

  #mentionLinkId(pageId: string, personId: string): string {
    const key = `${pageId}:${personId}`;
    const existing = this.#mentionLinks.get(key);
    if (existing !== undefined) return existing;
    const id = this.id();
    this.#mentionLinks.set(key, id);
    return id;
  }

  #pageTakenByPerson(pageId: string, exceptPersonId?: string): boolean {
    return this.people.some(
      (person) =>
        person.deletedAt === null && person.pageId === pageId && person.id !== exceptPersonId,
    );
  }

  #pagesMentioning(personId: string): FakePageRecord[] {
    return this.pages
      .filter(
        (page) =>
          page.deletedAt === null &&
          page.cupolaId === null &&
          this.#mentionRefsOf(page.doc).some((ref) => ref.personId === personId),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  #aliveTasksOfPerson(personId: string): FakeTaskRecord[] {
    const ids = new Set(
      this.taskPeople
        .filter((item) => item.personId === personId && item.deletedAt === null)
        .map((item) => item.taskId),
    );
    return this.tasks.filter((item) => item.deletedAt === null && ids.has(item.id));
  }

  #aliveEventsOfPerson(personId: string): FakeEventRecord[] {
    const ids = new Set(
      this.eventPeople
        .filter((item) => item.personId === personId && item.deletedAt === null)
        .map((item) => item.eventId),
    );
    return this.events.filter((item) => item.deletedAt === null && ids.has(item.id));
  }

  #personCounters(personId: string) {
    const notes = this.#pagesMentioning(personId);
    return {
      interactions: this.personInteractions.filter(
        (item) => item.personId === personId && item.deletedAt === null,
      ).length,
      mentions: notes.reduce((total, page) => total + this.#mentionRefsOf(page.doc).length, 0),
      notes: notes.length,
      events: this.#aliveEventsOfPerson(personId).length,
      tasks: this.#aliveTasksOfPerson(personId).length,
    };
  }

  #personDetail(record: FakePersonRecord): PersonDetail {
    const page = record.pageId === null ? undefined : this.#record(record.pageId);
    const tasks = this.#aliveTasksOfPerson(record.id)
      .filter((item) => item.status === 'open')
      .sort((a, b) => (dueOf(a) ?? Number.MAX_SAFE_INTEGER) - (dueOf(b) ?? Number.MAX_SAFE_INTEGER))
      .slice(0, 5)
      .map((item) => this.#taskSummary(item));
    const events = this.#aliveEventsOfPerson(record.id)
      .sort((a, b) => b.startAt - a.startAt)
      .slice(0, 5)
      .map((item) => this.#eventSummary(item));
    return {
      ...this.#personSummary(record),
      metWhere: record.metWhere,
      emails: this.#personEmailsOf(record.id),
      phones: this.#personPhonesOf(record.id),
      links: this.#personLinksOf(record.id),
      page:
        page === undefined ? null : { id: page.id, title: page.title, deletedAt: page.deletedAt },
      dates: this.#personDatesOf(record.id),
      cadence: {
        startedDay: record.cadenceStartedDay,
        snoozedUntil: record.contactSnoozedUntil,
      },
      remindDaysBefore: record.remindDaysBefore,
      counters: this.#personCounters(record.id),
      importBatchId: record.importBatchId,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      recentTasks: tasks,
      recentEvents: events,
    };
  }

  #newPersonEmail(
    personId: string,
    input: { label: string; address: string },
  ): FakePersonEmailRecord {
    return {
      id: this.id(),
      personId,
      label: input.label,
      address: input.address,
      addressKey: input.address.trim().toLowerCase(),
      revision: 1,
      deletedAt: null,
    };
  }

  #newPersonPhone(
    personId: string,
    input: { label: string; number: string },
  ): FakePersonPhoneRecord {
    return {
      id: this.id(),
      personId,
      label: input.label,
      number: input.number,
      numberKey: input.number.replace(/\D/g, ''),
      revision: 1,
      deletedAt: null,
    };
  }

  #newPersonLink(personId: string, input: { label: string; url: string }): FakePersonLinkRecord {
    return {
      id: this.id(),
      personId,
      label: input.label,
      url: input.url,
      revision: 1,
      deletedAt: null,
    };
  }

  #peopleMatching(
    query: {
      q?: string | undefined;
      circleId?: string | undefined;
      tagId?: string | undefined;
      areaId?: string | undefined;
      cadence?: 'due' | 'on' | 'off' | undefined;
    },
    exclude?: string,
  ): FakePersonRecord[] {
    const term = noteTitleKey(query.q ?? '');
    const digits = (query.q ?? '').replace(/\D/g, '');
    return this.people.filter((person) => {
      if (person.deletedAt !== null || person.id === exclude) return false;
      if (
        query.circleId !== undefined &&
        !this.personCircles.some(
          (link) =>
            link.personId === person.id &&
            link.circleId === query.circleId &&
            link.deletedAt === null,
        )
      ) {
        return false;
      }
      if (query.tagId !== undefined && !this.#personTagIds(person.id).includes(query.tagId)) {
        return false;
      }
      if (query.areaId !== undefined && person.lifeAreaId !== query.areaId) return false;
      const cadence = this.#cadenceOf(person);
      if (query.cadence === 'due' && !cadence.isDue) return false;
      if (query.cadence === 'on' && person.contactEveryDays === null) return false;
      if (query.cadence === 'off' && person.contactEveryDays !== null) return false;
      if (term === '' && digits.length === 0) return true;
      const haystack = [
        noteTitleKey(person.name),
        noteTitleKey(person.nickname ?? ''),
        noteTitleKey(person.company ?? ''),
        noteTitleKey(person.role ?? ''),
        ...this.personEmails
          .filter((item) => item.personId === person.id && item.deletedAt === null)
          .map((item) => item.addressKey),
        ...this.personPhones
          .filter((item) => item.personId === person.id && item.deletedAt === null)
          .map((item) => item.numberKey),
      ];
      if (haystack.some((value) => value.includes(term))) return true;
      if (digits.length >= 3) {
        return this.personPhones.some(
          (item) =>
            item.personId === person.id &&
            item.deletedAt === null &&
            item.numberKey.includes(digits),
        );
      }
      return false;
    });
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
      taskId: record.taskId,
      taskOccurrenceAt: record.taskOccurrenceAt,
      exceptions: this.#exceptionsOf(record.id),
      people: this.#eventPeopleRefs(record.id),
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

  #occurrences(
    record: FakeEventRecord,
    from: number,
    to: number,
  ): { occurrenceAt: number; start: number; end: number; allDay: boolean; title: string }[] {
    const span = Math.max(1, record.endAt - record.startAt);
    const instants = new Set(
      expandFakeSeries(parseFakeRule(record.rrule), record.startAt, from - span, to),
    );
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

  #isOccurrence(record: FakeEventRecord, occurrence: number): boolean {
    if (record.rrule === null) return occurrence === record.startAt;
    return (
      expandFakeSeries(parseFakeRule(record.rrule), record.startAt, occurrence, occurrence + 1)
        .length > 0
    );
  }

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
      milestoneId: record.milestoneId,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #nextTaskPosition(
    group: {
      readonly parentId?: string | null;
      readonly projectId?: string | null;
      readonly milestoneId?: string | null;
    } = {},
  ): number {
    const parentId = group.parentId ?? null;
    const projectId = group.projectId ?? null;
    const milestoneId = group.milestoneId ?? null;
    return this.tasks.filter(
      (item) =>
        item.deletedAt === null &&
        item.parentId === parentId &&
        item.projectId === projectId &&
        item.milestoneId === milestoneId,
    ).length;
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
      ...(record.userId === FAKE_USER_ID ? { people: this.#taskPeopleRefs(record.id) } : {}),
    };
  }

  #aliveTask(id: string): FakeTaskRecord | undefined {
    return this.tasks.find((item) => item.id === id && item.deletedAt === null);
  }

  #tasksInView(
    view: 'today' | 'upcoming' | 'overdue' | 'no_date' | 'all',
    day: string,
    filters: { tagId?: string; pageId?: string; parentId?: string; q?: string } = {},
  ): FakeTaskRecord[] {
    const start = instantOfDay(day) ?? dayStartOf(this.now);
    const end = start + DAY_MS;
    const needle = filters.q === undefined ? '' : searchKeyOf(filters.q);
    const candidates = this.tasks.filter((item) => {
      if (item.deletedAt !== null || item.status === 'cancelled') return false;
      if (view !== 'all' && item.status !== 'open') return false;
      if (needle !== '' && !searchKeyOf(item.title).includes(needle)) return false;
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

  #habitScheduled(record: FakeHabitRecord, day: string): boolean {
    if (instantOfDay(day) === null) return false;
    if (day < record.startDay) return false;
    if (record.archivedAt !== null && day > dayOf(record.archivedAt)) return false;
    if (record.frequency === 'weekdays') return (record.daysOfWeek ?? []).includes(weekdayOf(day));
    return true;
  }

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
        const covered = daysBetween(weekFrom, weekTo) + 1;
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
    const today = dayOf(this.now);
    const anchor = query.to < today ? query.to : today;
    const weekStart = shiftDay(anchor, -weekdayOf(anchor));
    const rates: HabitStats['rates'] = {
      week: this.#habitPeriod(record, weekStart, anchor),
      month: this.#habitPeriod(record, `${anchor.slice(0, 7)}-01`, anchor),
      year: this.#habitPeriod(record, `${anchor.slice(0, 4)}-01-01`, anchor),
    };
    const previousTo = shiftDay(query.from, -1);
    const previousFrom = shiftDay(query.from, -(daysBetween(query.from, query.to) + 1));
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
    if (record.source === 'finance') return this.#goalFinanceValue(record, dayOf(this.now));
    const last = [...checkins]
      .sort((a, b) => a.day.localeCompare(b.day) || a.createdAt - b.createdAt)
      .at(-1);
    return last?.value ?? start;
  }

  #goalHabitRemoved(record: FakeGoalRecord): boolean {
    if (record.source !== 'habit' || record.habitId === null) return false;
    const habit = this.habits.find((item) => item.id === record.habitId);
    return habit !== undefined && habit.deletedAt !== null;
  }

  #goalProjectFlags(record: FakeGoalRecord): {
    projectRemoved: boolean;
    projectCancelled: boolean;
  } {
    if (record.source !== 'project' || record.projectId === null) {
      return { projectRemoved: false, projectCancelled: false };
    }
    const project = this.#projectRecord(record.projectId);
    if (project === undefined) return { projectRemoved: true, projectCancelled: false };
    return {
      projectRemoved: false,
      projectCancelled: this.#statusRecord(project.statusId)?.kind === 'cancelled',
    };
  }

  #goalFinanceAccountWarning(record: FakeGoalRecord): boolean {
    if (record.source !== 'finance') return false;
    return record.financeAccountIds.some((id) => {
      const account = this.financeAccounts.find((item) => item.id === id);
      return account === undefined || account.deletedAt !== null || account.archivedAt !== null;
    });
  }

  #goalFinanceValue(record: FakeGoalRecord, day: string): number {
    let cents = 0;
    for (const id of record.financeAccountIds) {
      const account = this.#financeAccountRecord(id);
      if (account === undefined || account.deletedAt !== null) continue;
      cents +=
        record.financeMetric === 'saved'
          ? this.#financeMovement(account, record.startDay, day)
          : this.#financeBalance(account, day);
    }
    return cents / 100;
  }

  #goalFinanceSeries(record: FakeGoalRecord): GoalProgress['real'] {
    const today = dayOf(this.now);
    const endMonth = today.slice(0, 7);
    const points: { day: string; value: number }[] = [];
    for (let month = record.startDay.slice(0, 7); month <= endMonth; month = shiftMonth(month, 1)) {
      const last =
        month === endMonth
          ? today
          : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
              .toISOString()
              .slice(0, 10);
      points.push({ day: last, value: this.#goalFinanceValue(record, last) });
    }
    return points;
  }

  #goalStatus(record: FakeGoalRecord, percent: number, today: string): GoalStatus {
    if (record.completedAt !== null || percent >= 100) return 'completed';
    if (record.dueDay === null) return 'no_due';
    if (record.dueDay < today) return 'behind';
    if (record.kind === 'numeric' && record.startValue !== null && record.targetValue !== null) {
      const span = daysBetween(record.startDay, record.dueDay);
      const elapsed = Math.max(0, daysBetween(record.startDay, today));
      const ideal = span <= 0 ? 100 : Math.min(100, (elapsed / span) * 100);
      if (percent < ideal - 5) return 'behind';
    }
    return 'on_track';
  }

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
          : record.source === 'finance'
            ? this.#goalFinanceSeries(record)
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
      const elapsed = daysBetween(record.startDay, today);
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
    const projectFlags = this.#goalProjectFlags(record);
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
      financeMetric: record.financeMetric,
      financeAccountIds: [...record.financeAccountIds],
      startDay: record.startDay,
      dueDay: record.dueDay,
      completedAt: record.completedAt,
      archivedAt: record.archivedAt,
      pageId: record.pageId,
      projectId: record.projectId,
      projectRemoved: projectFlags.projectRemoved,
      projectCancelled: projectFlags.projectCancelled,
      position: record.position,
      revision: record.revision,
      habitRemoved: this.#goalHabitRemoved(record),
      financeAccountWarning: this.#goalFinanceAccountWarning(record),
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
      dream: this.#dreamOfTarget('goal', record.id),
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

  #agendaSources(): AgendaSource[] {
    const items: AgendaSource[] = [
      { id: 'events', label: 'Eventos', icon: 'calendar-days', palettes: [...CALENDAR_PALETTES] },
      { id: 'tasks', label: 'Tarefas', icon: 'square-check', palettes: ['green'] },
      { id: 'routines', label: 'Rotinas', icon: 'list-checks', palettes: ['orange'] },
      { id: 'reminders', label: 'Lembretes', icon: 'alarm-clock', palettes: ['violet'] },
      { id: 'habits', label: 'Hábitos', icon: 'list-checks', palettes: ['orange'] },
    ];
    if (
      this.financeAccounts.some((item) => item.deletedAt === null) ||
      this.financeTransactions.some((item) => item.deletedAt === null) ||
      this.financeRecurrences.some((item) => item.deletedAt === null)
    ) {
      items.push({ id: 'finance', label: 'Finanças', icon: 'wallet', palettes: ['green'] });
    }
    if (this.projects.some((item) => item.deletedAt === null)) {
      items.push({
        id: 'projects',
        label: 'Projetos',
        icon: 'folder-kanban',
        palettes: ['violet'],
      });
    }
    return items;
  }

  #agendaTimeZone(): string {
    return this.settings.calendar.timeZone ?? 'America/Sao_Paulo';
  }

  #eventFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const record of this.events) {
      if (record.deletedAt !== null) continue;
      const calendar = this.#aliveCalendar(record.calendarId);
      if (calendar === undefined) continue;
      const task = record.taskId === null ? undefined : this.#aliveTask(record.taskId);
      const project =
        task?.projectId === null || task?.projectId === undefined
          ? undefined
          : this.#projectRecord(task.projectId);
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
            ...(task === undefined
              ? {}
              : {
                  taskId: task.id,
                  status: task.status === 'done' ? ('done' as const) : ('open' as const),
                }),
            ...(project === undefined
              ? {}
              : {
                  projectId: project.id,
                  projectName: project.name,
                  projectPalette: project.palette,
                }),
          },
        });
      }
    }
    return items;
  }

  #taskFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.#agendaTimeZone();
    for (const record of this.tasks) {
      if (record.deletedAt !== null || record.status === 'cancelled') continue;
      const due = dueOf(record);
      if (due === null) continue;
      const allDayDay = record.dueAt === null ? record.dueDate : null;
      const start = allDayDay === null ? due : travelZonedInstant(allDayDay, '00:00', timeZone);
      const end =
        allDayDay === null
          ? due + Math.max(1, record.estimateMinutes ?? 30) * 60_000
          : travelZonedInstant(shiftDay(allDayDay, 1), '00:00', timeZone);
      const allDay = allDayDay !== null;
      if (start >= to || end <= from) continue;
      const project = record.projectId === null ? undefined : this.#projectRecord(record.projectId);
      items.push({
        kind: 'task',
        id: record.id,
        occurrenceAt: start,
        title: record.title,
        start,
        end,
        allDay,
        timeZone,
        palette: project?.palette ?? 'green',
        icon: 'square-check',
        sourceId: null,
        navigable: true,
        meta: {
          status: record.status === 'done' ? 'done' : 'open',
          priority: record.priority,
          taskId: record.id,
          pageId: record.pageId,
          ...(project === undefined
            ? {}
            : {
                projectId: project.id,
                projectName: project.name,
                projectPalette: project.palette,
              }),
        },
      });
    }
    return items;
  }

  #projectMarkerItems(record: FakeProjectRecord, from: number, to: number): AgendaOccurrence[] {
    const status = this.#statusRecord(record.statusId);
    if (status?.kind === 'cancelled') return [];
    const items: AgendaOccurrence[] = [];
    const timeZone = this.#agendaTimeZone();
    const marker = (
      id: string,
      title: string,
      day: string,
      meta: { projectItem: 'deadline' | 'milestone'; milestoneId?: string },
    ): void => {
      if (instantOfDay(day) === null) return;
      const start = travelZonedInstant(day, '00:00', timeZone);
      const end = travelZonedInstant(shiftDay(day, 1), '00:00', timeZone);
      if (start >= to || end <= from) return;
      items.push({
        kind: 'project',
        id,
        occurrenceAt: start,
        title,
        start,
        end,
        allDay: true,
        timeZone,
        palette: record.palette,
        icon: 'folder-kanban',
        sourceId: 'projects',
        navigable: true,
        meta: {
          projectId: record.id,
          projectName: record.name,
          ...meta,
        },
      });
    };
    if (record.dueDay !== null) {
      marker(record.id, record.name, record.dueDay, { projectItem: 'deadline' });
    }
    for (const milestone of this.#milestonesOf(record.id)) {
      marker(milestone.id, `${record.name} · ${milestone.title}`, milestone.day, {
        projectItem: 'milestone',
        milestoneId: milestone.id,
      });
    }
    return items;
  }

  #projectTaskFeedItems(record: FakeProjectRecord, from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.#agendaTimeZone();
    for (const task of this.#projectTasksOf(record.id)) {
      if (task.status === 'cancelled') continue;
      const due = dueOf(task);
      if (due === null) continue;
      const allDayDay = task.dueAt === null ? task.dueDate : null;
      const start = allDayDay === null ? due : travelZonedInstant(allDayDay, '00:00', timeZone);
      const end =
        allDayDay === null
          ? due + Math.max(1, task.estimateMinutes ?? 30) * 60_000
          : travelZonedInstant(shiftDay(allDayDay, 1), '00:00', timeZone);
      const allDay = allDayDay !== null;
      if (start >= to || end <= from) continue;
      items.push({
        kind: 'task',
        id: task.id,
        occurrenceAt: start,
        title: task.title,
        start,
        end,
        allDay,
        timeZone,
        palette: record.palette,
        icon: 'square-check',
        sourceId: null,
        navigable: true,
        meta: {
          status: task.status === 'done' ? 'done' : 'open',
          priority: task.priority,
          taskId: task.id,
          pageId: task.pageId,
          projectId: record.id,
          projectName: record.name,
          projectPalette: record.palette,
        },
      });
    }
    return items;
  }

  #blockFeedItems(
    project: FakeProjectRecord,
    taskIds: ReadonlySet<string>,
    from: number,
    to: number,
  ): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const record of this.events) {
      if (record.deletedAt !== null || record.taskId === null) continue;
      if (!taskIds.has(record.taskId)) continue;
      const calendar = this.#aliveCalendar(record.calendarId);
      if (calendar === undefined) continue;
      if (record.startAt >= to || record.endAt <= from) continue;
      const task = this.#aliveTask(record.taskId);
      items.push({
        kind: 'event',
        id: record.id,
        occurrenceAt: record.startAt,
        title: record.title,
        start: record.startAt,
        end: record.endAt,
        allDay: false,
        timeZone: record.timeZone,
        palette: calendar.palette,
        icon: 'calendar-days',
        sourceId: calendar.id,
        navigable: true,
        meta: {
          eventId: record.id,
          calendarId: calendar.id,
          origin: record.origin,
          taskId: record.taskId,
          status: task?.status === 'done' ? 'done' : 'open',
          projectId: project.id,
          projectName: project.name,
          projectPalette: project.palette,
        },
      });
    }
    return items;
  }

  #projectAgendaItems(record: FakeProjectRecord, from: number, to: number): AgendaOccurrence[] {
    const tasks = this.#projectTasksOf(record.id);
    const taskIds = new Set(tasks.map((item) => item.id));
    return [
      ...this.#projectMarkerItems(record, from, to),
      ...this.#projectTaskFeedItems(record, from, to),
      ...this.#blockFeedItems(record, taskIds, from, to),
    ].sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  }

  #projectOverview(): ProjectOverview {
    const today = dayOf(this.now);
    const horizon = shiftDay(today, 30);
    const live = this.projects
      .filter((item) => item.deletedAt === null)
      .filter((item) => this.#statusRecord(item.statusId)?.kind !== 'cancelled');
    const active = live
      .filter((item) => this.#statusRecord(item.statusId)?.kind === 'active')
      .sort(
        (a, b) =>
          (a.dueDay ?? '9999-12-31').localeCompare(b.dueDay ?? '9999-12-31') ||
          a.name.localeCompare(b.name, 'pt-BR') ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 3)
      .map((item) => this.#projectCard(item));
    const upcoming: ProjectOverview['upcoming'] = [];
    for (const item of live) {
      if (item.dueDay !== null && item.dueDay >= today && item.dueDay <= horizon) {
        upcoming.push({
          projectId: item.id,
          projectName: item.name,
          palette: item.palette,
          kind: 'deadline',
          title: item.name,
          day: item.dueDay,
          milestoneId: null,
        });
      }
      for (const milestone of this.#milestonesOf(item.id)) {
        if (milestone.day < today || milestone.day > horizon) continue;
        upcoming.push({
          projectId: item.id,
          projectName: item.name,
          palette: item.palette,
          kind: 'milestone',
          title: milestone.title,
          day: milestone.day,
          milestoneId: milestone.id,
        });
      }
    }
    upcoming.sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.projectName.localeCompare(b.projectName, 'pt-BR') ||
        a.title.localeCompare(b.title, 'pt-BR'),
    );
    return { active, upcoming };
  }

  #routineFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.settings.calendar.timeZone ?? 'America/Sao_Paulo';
    const firstDay = shiftDay(travelZonedDay(from, timeZone), -1);
    const lastDay = shiftDay(travelZonedDay(to, timeZone), 1);
    for (const record of this.routines) {
      if (record.deletedAt !== null || !record.isActive) continue;
      for (let day = firstDay; day <= lastDay; day = shiftDay(day, 1)) {
        if (!record.daysOfWeek.includes(weekdayOf(day))) continue;
        const start = travelZonedInstant(day, record.startTime, timeZone);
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
          timeZone,
          palette: 'green',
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

  #reminderFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.settings.calendar.timeZone ?? 'America/Sao_Paulo';
    for (const reminder of this.reminders) {
      const standalone = reminder.entityType === null;
      if (!standalone && reminder.entityType !== 'page') continue;
      if (reminder.dueAt < from || reminder.dueAt >= to) continue;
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
        end: reminder.dueAt + 60_000,
        allDay: false,
        timeZone,
        palette: 'amber',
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

  #habitFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.#agendaTimeZone();
    const firstDay = travelZonedDay(from, timeZone);
    const lastDay = travelZonedDay(to - 1, timeZone);
    for (let day = firstDay; day <= lastDay; day = shiftDay(day, 1)) {
      const start = travelZonedInstant(day, '00:00', timeZone);
      const end = travelZonedInstant(shiftDay(day, 1), '00:00', timeZone);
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
          timeZone,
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

  #financeFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    const timeZone = this.#agendaTimeZone();
    const firstDay = travelZonedDay(from, timeZone);
    const lastDay = travelZonedDay(Math.max(from, to - 1), timeZone);
    for (let day = firstDay; day <= lastDay; day = shiftDay(day, 1)) {
      const start = travelZonedInstant(day, '00:00', timeZone);
      const end = travelZonedInstant(shiftDay(day, 1), '00:00', timeZone);
      if (start >= to || end <= from) continue;

      for (const record of this.financeTransactions) {
        if (record.deletedAt !== null || record.status !== 'planned') continue;
        if (record.day !== day) continue;
        if (record.kind !== 'income' && record.kind !== 'expense') continue;
        items.push({
          kind: 'bill',
          id: record.id,
          occurrenceAt: start,
          title: record.description,
          start,
          end,
          allDay: true,
          timeZone,
          palette: 'green',
          icon: 'wallet',
          sourceId: null,
          navigable: true,
          meta: {
            billOrigin: 'planned',
            transactionId: record.id,
            accountId: record.accountId,
            amountCents: Math.abs(record.amountCents),
            kind: record.kind,
          },
        });
      }

      for (const record of this.financeRecurrences) {
        if (record.deletedAt !== null || record.paused) continue;
        if (record.kind !== 'income' && record.kind !== 'expense') continue;
        if (!this.#financeRecurrenceDays(record, day, day).includes(day)) continue;
        const materialized = this.financeTransactions.some(
          (item) =>
            item.deletedAt === null &&
            item.recurrenceId === record.id &&
            item.occurrenceDay === day,
        );
        if (materialized) continue;
        items.push({
          kind: 'bill',
          id: record.id,
          occurrenceAt: start,
          title: record.description,
          start,
          end,
          allDay: true,
          timeZone,
          palette: 'green',
          icon: 'wallet',
          sourceId: null,
          navigable: true,
          meta: {
            billOrigin: 'recurrence',
            recurrenceId: record.id,
            accountId: record.accountId,
            amountCents: record.amountCents,
            kind: record.kind,
          },
        });
      }
    }

    for (const card of this.financeAccounts) {
      if (card.deletedAt !== null || card.kind !== 'credit_card') continue;
      for (
        let month = firstDay.slice(0, 7);
        month <= lastDay.slice(0, 7);
        month = shiftMonth(month, 1)
      ) {
        const statement = this.#financeStatement(card, month);
        if (instantOfDay(statement.dueDate) === null) continue;
        const dueStart = travelZonedInstant(statement.dueDate, '00:00', timeZone);
        const dueEnd = travelZonedInstant(shiftDay(statement.dueDate, 1), '00:00', timeZone);
        if (dueStart >= to || dueEnd <= from) continue;
        if (statement.totalCents === 0 || statement.paidCents >= statement.totalCents) continue;
        items.push({
          kind: 'bill',
          id: card.id,
          occurrenceAt: dueStart,
          title: `Fatura ${card.name}`,
          start: dueStart,
          end: dueEnd,
          allDay: true,
          timeZone,
          palette: 'green',
          icon: 'wallet',
          sourceId: null,
          navigable: true,
          meta: {
            billOrigin: 'statement',
            accountId: card.id,
            amountCents: statement.totalCents - statement.paidCents,
            kind: 'expense',
          },
        });
      }
    }

    return items;
  }

  #financeDuplicateState(
    accountId: string,
    day: string,
    amountCents: number,
    description: string,
    externalId: string | null,
  ): FinanceImportPreviewRow['duplicate'] {
    const alive = this.financeTransactions.filter(
      (item) => item.deletedAt === null && item.accountId === accountId,
    );
    if (
      externalId !== null &&
      alive.some((item) => item.externalId !== null && item.externalId === externalId)
    ) {
      return 'certain';
    }
    const key = financeNormalizeDescription(description);
    const probable = alive.some(
      (item) =>
        item.day === day &&
        Math.abs(item.amountCents) === Math.abs(amountCents) &&
        financeNormalizeDescription(item.description) === key,
    );
    return probable ? 'probable' : 'none';
  }

  #financeSuggestedCategory(description: string): string | null {
    const key = financeNormalizeDescription(description);
    const match = [...this.financeTransactions]
      .filter(
        (item) =>
          item.deletedAt === null &&
          item.categoryId !== null &&
          financeNormalizeDescription(item.description) === key,
      )
      .sort((a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt)[0];
    return match?.categoryId ?? null;
  }

  #financeCsvRows(
    text: string,
    mapping: FinanceCsvMapping,
  ): Omit<FinanceImportPreviewRow, 'duplicate' | 'suggestedCategoryId'>[] {
    const lines = text
      .replace(/^\uFEFF/, '')
      .split(/\r\n|\n|\r/)
      .slice(0, FINANCE_IMPORT_MAX_ROWS * 2);
    const rows: Omit<FinanceImportPreviewRow, 'duplicate' | 'suggestedCategoryId'>[] = [];
    for (const [index, line] of lines.entries()) {
      const lineNumber = index + 1;
      if (index < mapping.headerRows || line.trim() === '') continue;
      if (rows.length >= FINANCE_IMPORT_MAX_ROWS) break;
      const cells = financeCsvCells(line, mapping.separator);
      if (cells.length > 200) {
        rows.push({
          line: lineNumber,
          day: null,
          description: null,
          amountCents: null,
          error: 'too_many_columns',
        });
        continue;
      }
      const rawDay = cells[mapping.dateColumn]?.trim() ?? '';
      const day =
        mapping.dateFormat === 'DD/MM/AAAA'
          ? rawDay.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1')
          : rawDay;
      const description = cells[mapping.descriptionColumn]?.trim() ?? '';
      const amount =
        mapping.amountColumn !== undefined && mapping.amountColumn !== null
          ? financeCentsFromText(cells[mapping.amountColumn] ?? '', mapping.decimal)
          : (financeCentsFromText(cells[mapping.creditColumn ?? 0] ?? '', mapping.decimal) ?? 0) -
            (financeCentsFromText(cells[mapping.debitColumn ?? 0] ?? '', mapping.decimal) ?? 0);
      const error = !financeValidDay(day)
        ? 'invalid_date'
        : amount === null || amount === 0
          ? 'invalid_amount'
          : description === ''
            ? 'missing_description'
            : null;
      rows.push({
        line: lineNumber,
        day: error === 'invalid_date' ? null : day,
        description: error === 'missing_description' ? null : description,
        amountCents: error === 'invalid_amount' ? null : amount,
        error,
      });
    }
    return rows;
  }

  #financeOfxRows(
    text: string,
  ): Omit<FinanceImportPreviewRow, 'duplicate' | 'suggestedCategoryId'>[] {
    const rows: Omit<FinanceImportPreviewRow, 'duplicate' | 'suggestedCategoryId'>[] = [];
    const blocks = text.match(/<STMTTRN>[\s\S]*?<\/STMTTRN>/gi) ?? [];
    for (const [index, block] of blocks.slice(0, FINANCE_IMPORT_MAX_ROWS).entries()) {
      const field = (name: string): string => {
        const match = new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block);
        return match?.[1]?.trim() ?? '';
      };
      const stamp = field('DTPOSTED');
      const day =
        stamp.length >= 8 ? `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}` : '';
      const amount = financeCentsFromText(field('TRNAMT'), 'dot');
      const description = field('NAME') || field('MEMO');
      const externalId = field('FITID');
      const error = !financeValidDay(day)
        ? 'invalid_date'
        : amount === null || amount === 0
          ? 'invalid_amount'
          : description === ''
            ? 'missing_description'
            : null;
      rows.push({
        line: index + 1,
        day: error === 'invalid_date' ? null : day,
        description: error === 'missing_description' ? null : description,
        amountCents: error === 'invalid_amount' ? null : amount,
        externalId: externalId === '' ? null : externalId,
        error,
      });
    }
    return rows;
  }

  #financePreviewReply(
    account: FakeFinanceAccountRecord,
    format: FinanceImportFormat,
    fileName: string,
    mapping: FinanceCsvMapping | null,
    rawRows: Omit<FinanceImportPreviewRow, 'duplicate' | 'suggestedCategoryId'>[],
  ): Reply {
    const rows: FinanceImportPreviewRow[] = rawRows.map((row) => ({
      ...row,
      duplicate:
        row.error !== null || row.day === null || row.amountCents === null
          ? 'none'
          : this.#financeDuplicateState(
              account.id,
              row.day,
              row.amountCents,
              row.description ?? '',
              row.externalId ?? null,
            ),
      suggestedCategoryId:
        row.error === null && row.description !== null
          ? (this.#financeSuggestedCategory(row.description) ?? undefined)
          : undefined,
    }));
    const preview: FinanceImportPreview = {
      previewToken: `preview_${String(this.#nextPreview).padStart(4, '0')}_${this.id().replaceAll('-', '')}`,
      accountId: account.id,
      format,
      fileName,
      mapping,
      rows,
      totalRows: rows.length,
      duplicateCount: rows.filter((row) => row.duplicate !== 'none').length,
      errorCount: rows.filter((row) => row.error !== null).length,
    };
    this.#nextPreview += 1;
    this.#financePreviews.set(preview.previewToken, {
      accountId: account.id,
      format,
      fileName,
      mapping,
      rows,
      duplicateCount: preview.duplicateCount,
    });
    return ok(preview);
  }

  #financePreview(form: FormData, call: FakeCall): Promise<Response> {
    const route = 'POST /finance/imports/preview';
    const forced = this.forced.get(route);
    if (forced) return Promise.resolve(this.#respond(forced));
    const conditional = this.forcedWhen.get(route)?.find((entry) => entry.when(call));
    if (conditional) return Promise.resolve(this.#respond(conditional.reply));
    if (call.headers.get('X-Cupula-Request') !== '1') {
      return Promise.resolve(this.#respond(fail(403, 'forbidden', 'Requisição recusada.')));
    }

    const accountIdValue = form.get('accountId');
    const formatValue = form.get('format');
    const mappingValue = form.get('mapping');
    let mappingRaw: unknown;
    if (typeof mappingValue === 'string') {
      try {
        mappingRaw = JSON.parse(mappingValue);
      } catch {
        return Promise.resolve(
          this.#respond(fail(400, 'validation_error', 'Mapeamento de colunas inválido.')),
        );
      }
    }
    const parsed = financeImportPreviewInputSchema.safeParse({
      accountId: typeof accountIdValue === 'string' ? accountIdValue : '',
      format: typeof formatValue === 'string' ? formatValue : '',
      ...(mappingRaw === undefined ? {} : { mapping: mappingRaw }),
    });
    if (!parsed.success) {
      return Promise.resolve(
        this.#respond(fail(400, 'validation_error', 'Envio de extrato inválido.')),
      );
    }
    const account = this.#financeAccountRecord(parsed.data.accountId);
    if (!account) {
      return Promise.resolve(this.#respond(fail(404, 'not_found', 'Conta não encontrada.')));
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      return Promise.resolve(
        this.#respond(fail(400, 'validation_error', 'Envie o arquivo do extrato.')),
      );
    }
    if (file.size > FINANCE_IMPORT_MAX_BYTES) {
      return Promise.resolve(
        this.#respond(fail(400, 'validation_error', 'O arquivo passa de 5 MB.')),
      );
    }
    const fileName = file.name.split(/[\\/]/).pop() ?? 'extrato';
    if (parsed.data.format === 'ofx') {
      return file
        .text()
        .then((text) =>
          this.#respond(
            this.#financePreviewReply(account, 'ofx', fileName, null, this.#financeOfxRows(text)),
          ),
        );
    }
    const mapping = parsed.data.mapping ?? account.csvMapping ?? FAKE_CSV_MAPPING;
    return file
      .text()
      .then((text) =>
        this.#respond(
          this.#financePreviewReply(
            account,
            'csv',
            fileName,
            mapping,
            this.#financeCsvRows(text, mapping),
          ),
        ),
      );
  }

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
    const sources = parsed.data.sources ?? [
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
      'finance',
      'projects',
      'people',
      'travel',
    ];
    const wanted = new Set(sources);
    const items: AgendaOccurrence[] = [
      ...(wanted.has('events') ? this.#eventFeedItems(from, to) : []),
      ...(wanted.has('tasks') ? this.#taskFeedItems(from, to) : []),
      ...(wanted.has('routines') ? this.#routineFeedItems(from, to) : []),
      ...(wanted.has('reminders') ? this.#reminderFeedItems(from, to) : []),
      ...(wanted.has('habits') ? this.#habitFeedItems(from, to) : []),
      ...(wanted.has('finance') ? this.#financeFeedItems(from, to) : []),
      ...(wanted.has('projects')
        ? this.projects
            .filter((item) => item.deletedAt === null)
            .flatMap((item) => this.#projectMarkerItems(item, from, to))
        : []),
      ...(wanted.has('people')
        ? this.personFeedItems.filter((item) => item.start < to && item.end > from)
        : []),
      ...(wanted.has('travel') ? this.#travelFeedItems(from, to) : []),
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

  #travelTrip(id: string): FakeTravelTripRecord | undefined {
    return this.travelTrips.find((item) => item.id === id && item.deletedAt === null);
  }

  #travelStops(tripId: string): FakeTravelStopRecord[] {
    return this.travelStops
      .filter((item) => item.tripId === tripId && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #travelReservations(tripId: string): FakeTravelReservationRecord[] {
    return this.travelReservations
      .filter((item) => item.tripId === tripId && item.deletedAt === null)
      .sort((a, b) => a.startAt - b.startAt || a.id.localeCompare(b.id));
  }

  #travelRange(trip: FakeTravelTripRecord): { startDay: string; endDay: string } | null {
    return travelEffectiveRange(trip, this.#travelStops(trip.id));
  }

  #travelTripDays(trip: FakeTravelTripRecord): string[] {
    const range = this.#travelRange(trip);
    return range === null ? [] : travelRangeDays(range.startDay, range.endDay);
  }

  #travelStatus(trip: FakeTravelTripRecord): TravelStatus {
    return travelStatusOf({
      stored: trip.status,
      range: this.#travelRange(trip),
      hasConfirmedReservation: this.#travelReservations(trip.id).some(
        (item) => item.status === 'confirmed',
      ),
      today: dayOf(this.now),
    });
  }

  #travelTripOutput(trip: FakeTravelTripRecord): TravelTrip {
    const range = this.#travelRange(trip);
    const page = trip.pageId === null ? undefined : this.#alive(trip.pageId);
    const stops = this.#travelStops(trip.id);
    const firstStop = stops[0];
    const reservations = this.#travelReservations(trip.id).filter(
      (item) => item.status !== 'cancelled',
    );
    const upcoming = reservations.find((item) => item.startAt >= this.now) ?? reservations[0];
    const checklists = this.travelChecklists
      .filter((item) => item.tripId === trip.id && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const checklist =
      checklists.find(
        (item) =>
          item.name
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase() === 'mala',
      ) ?? checklists[0];
    return {
      id: trip.id,
      name: trip.name,
      cupolaId: trip.cupolaId,
      myRole: trip.cupolaId === null ? null : (trip.myRole ?? 'owner'),
      status: this.#travelStatus(trip),
      startDay: range?.startDay ?? null,
      endDay: range?.endDay ?? null,
      days: range === null ? 0 : travelDayDistance(range.startDay, range.endDay) + 1,
      timeZone: trip.timeZone,
      coverFileId: trip.coverFileId,
      lifeAreaId: trip.lifeAreaId,
      tagIds: this.taggings
        .filter((item) => item.entityType === 'travel_trip' && item.entityId === trip.id)
        .flatMap((item) => item.tagIds),
      page: page === undefined ? null : { id: page.id, title: page.title },
      defaultAccountId: trip.defaultAccountId,
      budgetTotalCents: trip.budgetTotalCents,
      remindEnabled: trip.remindEnabled,
      goalId: trip.goalId,
      destination:
        firstStop === undefined ? null : { city: firstStop.city, country: firstStop.country },
      nextReservation:
        upcoming === undefined
          ? null
          : {
              type: upcoming.type,
              title: upcoming.title,
              startAt: upcoming.startAt,
              timeZone: upcoming.timeZone,
            },
      checklist:
        checklist === undefined
          ? null
          : (() => {
              const output = this.#travelChecklistOutput(checklist);
              return {
                name: output.name,
                checkedCount: output.checkedCount,
                itemCount: output.itemCount,
              };
            })(),
      counts: {
        stops: this.#travelStops(trip.id).length,
        reservations: this.#travelReservations(trip.id).length,
        expenses: this.travelExpenses.filter(
          (item) => item.tripId === trip.id && item.deletedAt === null,
        ).length,
        photos: this.travelPhotos.filter(
          (item) => item.tripId === trip.id && item.deletedAt === null,
        ).length,
      },
      revision: trip.revision,
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
    };
  }

  #travelTripRef(trip: FakeTravelTripRecord): TravelTripRef {
    const range = this.#travelRange(trip);
    return {
      id: trip.id,
      name: trip.name,
      startDay: range?.startDay ?? null,
      endDay: range?.endDay ?? null,
      status: this.#travelStatus(trip),
      coverFileId: trip.coverFileId,
    };
  }

  #travelTripDetail(trip: FakeTravelTripRecord): TravelTripDetail {
    const wishPlace =
      trip.wishPlaceId === null
        ? undefined
        : this.travelPlaces.find((item) => item.id === trip.wishPlaceId && item.deletedAt === null);
    return {
      ...this.#travelTripOutput(trip),
      stops: this.#travelStops(trip.id).map((item) => this.#travelStopOutput(item)),
      budget: this.#travelBudget(trip),
      checklists: this.travelChecklists
        .filter((item) => item.tripId === trip.id && item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
        .map((item) => this.#travelChecklistOutput(item)),
      nextReservation: (() => {
        const alive = this.#travelReservations(trip.id).filter(
          (item) => item.status !== 'cancelled',
        );
        const next = alive.find((item) => item.startAt >= this.now) ?? alive[0];
        return next === undefined ? null : this.#travelReservationOutput(next);
      })(),
      companions: this.travelCompanions
        .filter((item) => item.tripId === trip.id && item.deletedAt === null)
        .map((item) => this.#travelCompanionOutput(item))
        .flatMap((item) => (item.person === null ? [] : [item.person])),
      wishPlace: wishPlace === undefined ? null : this.#travelPlaceOutput(wishPlace),
      dream: this.#dreamOfTarget('travel_trip', trip.id),
    };
  }

  #travelStopOutput(record: FakeTravelStopRecord): TravelStop {
    return {
      id: record.id,
      tripId: record.tripId,
      city: record.city,
      country: record.country,
      countryCode: record.countryCode as TravelStop['countryCode'],
      startDay: record.startDay,
      endDay: record.endDay,
      timeZone: record.timeZone,
      lat: record.lat,
      lon: record.lon,
      position: record.position,
      revision: record.revision,
    };
  }

  #travelAddStop(tripId: string, options: FakeTravelStopOptions): FakeTravelStopRecord {
    const record: FakeTravelStopRecord = {
      id: this.id(),
      tripId,
      city: options.city,
      country: options.country,
      countryCode: options.countryCode ?? null,
      startDay: options.startDay,
      endDay: options.endDay,
      timeZone: options.timeZone ?? null,
      lat: options.lat ?? null,
      lon: options.lon ?? null,
      position: this.#travelStops(tripId).length,
      revision: 1,
      deletedAt: null,
    };
    this.travelStops.push(record);
    return record;
  }

  #travelItemOutput(record: FakeTravelItineraryRecord): TravelItineraryItem {
    return {
      id: record.id,
      day: record.day,
      position: record.position,
      title: record.title,
      time: record.time,
      place: record.place,
      note: record.note,
      link: record.link,
      derived: false,
      revision: record.revision,
    };
  }

  #travelDerivedItem(record: FakeTravelReservationRecord): TravelItineraryItem {
    return {
      id: `${record.id}:r`,
      derived: true,
      reservationId: record.id,
      day: travelZonedDay(record.startAt, record.timeZone),
      time: travelZonedClock(record.startAt, record.timeZone),
      title: record.title,
      type: record.type,
      place: record.place,
      status: record.status,
    };
  }

  #travelDayItems(tripId: string, day: string | null): TravelItineraryItem[] {
    const manual = this.travelItinerary
      .filter((item) => item.tripId === tripId && item.day === day && item.deletedAt === null)
      .sort(
        (a, b) =>
          (a.time === null ? 1 : 0) - (b.time === null ? 1 : 0) ||
          (a.time ?? '').localeCompare(b.time ?? '') ||
          a.position - b.position ||
          a.id.localeCompare(b.id),
      )
      .map((item) => this.#travelItemOutput(item));
    if (day === null) return manual;
    const derived = this.#travelReservations(tripId)
      .filter(
        (item) =>
          item.status !== 'cancelled' && travelZonedDay(item.startAt, item.timeZone) === day,
      )
      .map((item) => this.#travelDerivedItem(item));
    return [...derived, ...manual];
  }

  #travelItinerary(trip: FakeTravelTripRecord): TravelItinerary {
    const days: TravelItineraryDay[] = this.#travelTripDays(trip).map((day) => ({
      day,
      items: this.#travelDayItems(trip.id, day),
    }));
    return {
      days,
      undated: { day: null, items: this.#travelDayItems(trip.id, null) },
    };
  }

  #travelBudget(trip: FakeTravelTripRecord): TravelBudgetSummary {
    const budgets = this.travelBudgets.filter((item) => item.tripId === trip.id);
    const plannedOf = (category: TravelBudgetCategory): number =>
      budgets.find((item) => item.category === category)?.plannedCents ?? 0;
    const expenses = this.travelExpenses.filter(
      (item) => item.tripId === trip.id && item.deletedAt === null,
    );
    const reservations = this.#travelReservations(trip.id).filter(
      (item) => item.status !== 'cancelled' && !item.paid && item.amountMinor !== null,
    );
    const predictedOf = (category: TravelBudgetCategory): number =>
      reservations
        .filter((item) => FAKE_TRAVEL_RESERVATION_CATEGORY[item.type] === category)
        .reduce((sum, item) => sum + this.#travelReservationBrl(item), 0);
    const realizedOf = (category: TravelBudgetCategory): number =>
      expenses
        .filter((item) => item.category === category)
        .reduce((sum, item) => sum + item.brlCents, 0);
    const categories = FAKE_TRAVEL_BUDGET_CATEGORIES.map((category) => {
      const plannedCents = plannedOf(category);
      const realizedCents = realizedOf(category);
      return {
        category,
        plannedCents,
        predictedCents: predictedOf(category),
        realizedCents,
        percent: plannedCents === 0 ? 0 : Math.round((realizedCents * 100) / plannedCents),
      };
    });
    const plannedCents = categories.reduce((sum, item) => sum + item.plannedCents, 0);
    const realizedCents = categories.reduce((sum, item) => sum + item.realizedCents, 0);
    const payers = new Map<string, number>();
    for (const item of expenses) {
      payers.set(item.paidByUserId, (payers.get(item.paidByUserId) ?? 0) + item.brlCents);
    }
    const goal = trip.goalId === null ? undefined : this.#goalRecord(trip.goalId);
    return {
      totalCents: trip.budgetTotalCents,
      plannedCents,
      predictedCents: categories.reduce((sum, item) => sum + item.predictedCents, 0),
      realizedCents,
      remainingCents: plannedCents - realizedCents,
      percent: plannedCents === 0 ? 0 : Math.round((realizedCents * 100) / plannedCents),
      categories,
      payers: [...payers.entries()].map(([userId, brlCents]) => ({
        userId,
        name: userId === FAKE_USER_ID ? FAKE_USER_NAME : 'Você',
        brlCents,
      })),
      goal:
        goal === undefined || goal.kind !== 'numeric'
          ? null
          : {
              id: goal.id,
              title: goal.title,
              percent: this.#travelGoalPercent(goal),
              currentValue: this.#travelGoalCurrentValue(goal),
              targetValue: goal.targetValue ?? 0,
            },
    };
  }

  #travelGoalCurrentValue(goal: FakeGoalRecord): number {
    const last = this.goalCheckins
      .filter((item) => item.goalId === goal.id && item.deletedAt === null)
      .sort((a, b) => b.day.localeCompare(a.day) || b.createdAt - a.createdAt)[0];
    return last?.value ?? goal.startValue ?? 0;
  }

  #travelGoalPercent(goal: FakeGoalRecord): number {
    const start = goal.startValue ?? 0;
    const target = goal.targetValue ?? 0;
    if (target === start) return 100;
    const current = this.#travelGoalCurrentValue(goal);
    return Math.max(0, Math.min(100, Math.round(((current - start) * 100) / (target - start))));
  }

  #travelReservationBrl(record: FakeTravelReservationRecord): number {
    if (record.amountMinor === null || record.currency === null) return 0;
    const day = travelZonedDay(record.startAt, record.timeZone);
    const rate =
      record.currency === 'BRL'
        ? RATE_SCALE
        : (travelPickRate(
            this.travelRates.filter((item) => item.currency === record.currency),
            day,
          )?.rateScaled ?? fakeTravelRate(record.currency));
    const converted = convertToBrlCents({
      amountMinor: record.amountMinor,
      currency: record.currency,
      rateScaled: rate,
    });
    return converted.ok ? converted.brlCents : 0;
  }

  #travelReservationOutput(record: FakeTravelReservationRecord): TravelReservation {
    return {
      id: record.id,
      tripId: record.tripId,
      type: record.type,
      title: record.title,
      startAt: record.startAt,
      endAt: record.endAt,
      timeZone: record.timeZone,
      place: record.place,
      confirmationCode: record.confirmationCode,
      amountMinor: record.amountMinor,
      currency: record.currency as TravelReservation['currency'],
      amountBrlCents:
        record.amountMinor === null || record.currency === null
          ? null
          : this.#travelReservationBrl(record),
      status: record.status,
      paid: record.paid,
      paidExpenseId: record.paidExpenseId,
      remindMinutes: record.remindMinutes,
      note: record.note,
      flight:
        record.type === 'flight'
          ? {
              airline: record.airline,
              number: record.flightNumber,
              origin: record.origin,
              destination: record.destination,
            }
          : null,
      stay:
        record.type === 'stay'
          ? { address: record.address, checkIn: record.checkIn, checkOut: record.checkOut }
          : null,
      files: record.fileIds.flatMap((fileId) => {
        const file = this.files.find((item) => item.id === fileId);
        return file === undefined
          ? []
          : [{ id: file.id, name: file.originalName, size: file.size, mime: file.mime }];
      }),
      revision: record.revision,
    };
  }

  #travelAddReservation(
    tripId: string,
    options: FakeTravelReservationOptions,
  ): FakeTravelReservationRecord {
    const type = options.type ?? 'other';
    const record: FakeTravelReservationRecord = {
      id: this.id(),
      tripId,
      type,
      title: options.title ?? 'Reserva',
      startAt: options.startAt,
      endAt: options.endAt,
      timeZone: options.timeZone ?? 'America/Sao_Paulo',
      place: options.place ?? null,
      confirmationCode: options.confirmationCode ?? null,
      amountMinor: options.amountMinor ?? null,
      currency: options.currency ?? null,
      status: options.status ?? 'pending',
      paid: options.paid ?? false,
      paidExpenseId: null,
      remindMinutes: options.remindMinutes ?? null,
      note: options.note ?? null,
      airline: options.flight?.airline ?? null,
      flightNumber: options.flight?.number ?? null,
      origin: options.flight?.origin ?? null,
      destination: options.flight?.destination ?? null,
      address: options.stay?.address ?? null,
      checkIn: options.stay?.checkIn ?? null,
      checkOut: options.stay?.checkOut ?? null,
      fileIds: [],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.travelReservations.push(record);
    return record;
  }

  #travelExpenseOutput(record: FakeTravelExpenseRecord): TravelExpense {
    return {
      id: record.id,
      tripId: record.tripId,
      category: record.category,
      description: record.description,
      day: record.day,
      amountMinor: record.amountMinor,
      currency: record.currency as TravelExpense['currency'],
      rateScaled: record.rateScaled,
      rateSource: record.rateSource,
      rateDay: record.rateDay,
      brlCents: record.brlCents,
      accountId: record.accountId,
      paidByUserId: record.paidByUserId,
      paidByName: record.paidByUserId === FAKE_USER_ID ? FAKE_USER_NAME : 'Você',
      reservationId: record.reservationId,
      transactionId: record.transactionId,
      revision: record.revision,
    };
  }

  #travelChecklistOutput(record: FakeTravelChecklistRecord): TravelChecklist {
    const items = this.travelChecklistItems
      .filter((item) => item.checklistId === record.id && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    return {
      id: record.id,
      tripId: record.tripId,
      name: record.name,
      templateId: record.templateId,
      position: record.position,
      checkedCount: items.filter((item) => item.checked).length,
      itemCount: items.length,
      revision: record.revision,
      items: items.map((item) => ({
        id: item.id,
        title: item.title,
        checked: item.checked,
        position: item.position,
        taskId: item.taskId,
        revision: item.revision,
      })),
    };
  }

  #travelTemplateOutput(record: FakeTravelChecklistTemplateRecord): TravelChecklistTemplate {
    return {
      id: record.id,
      name: record.name,
      position: record.position,
      items: this.travelChecklistTemplateItems
        .filter((item) => item.templateId === record.id && item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
        .map((item) => ({ id: item.id, title: item.title, position: item.position })),
      revision: record.revision,
    };
  }

  #travelPlaceOutput(record: FakeTravelPlaceRecord): TravelPlace {
    return {
      id: record.id,
      name: record.name,
      city: record.city,
      country: record.country,
      countryCode: record.countryCode as TravelPlace['countryCode'],
      lat: record.lat,
      lon: record.lon,
      note: record.note,
      kind: record.kind,
      tripId: record.tripId,
      itineraryItemId: record.itineraryItemId,
      visitedDay: record.visitedDay,
      revision: record.revision,
      dream: this.#dreamOfTarget('travel_place', record.id),
    };
  }

  #travelCompanionOutput(record: FakeTravelCompanionRecord): TravelCompanion {
    const person = this.#alivePerson(record.personId);
    const ref: PersonRef | null =
      person === undefined
        ? null
        : {
            id: person.id,
            name: person.name,
            nickname: person.nickname,
            photoFileId: person.photoFileId,
          };
    return { personId: record.personId, person: ref, revision: record.revision };
  }

  #travelEnsureTemplates(): void {
    if (this.#travelTemplatesSeeded) return;
    const templates: readonly [string, readonly string[]][] = [
      ['Mala', ['Documentos', 'Remédios', 'Carregadores', 'Roupas', 'Necessaire']],
      [
        'Antes de sair',
        ['Reservas conferidas', 'Check-in feito', 'Documentos à mão', 'Casa fechada'],
      ],
    ];
    for (const [name, items] of templates) {
      const record: FakeTravelChecklistTemplateRecord = {
        id: this.id(),
        name,
        position: this.travelChecklistTemplates.filter((item) => item.deletedAt === null).length,
        revision: 1,
        deletedAt: null,
      };
      this.travelChecklistTemplates.push(record);
      for (const [index, title] of items.entries()) {
        this.travelChecklistTemplateItems.push({
          id: this.id(),
          templateId: record.id,
          title,
          position: index,
          deletedAt: null,
        });
      }
    }
    this.#travelTemplatesSeeded = true;
  }

  #travelSeedTripChecklists(trip: FakeTravelTripRecord): void {
    this.#travelEnsureTemplates();
    for (const template of this.travelChecklistTemplates.filter(
      (item) => item.deletedAt === null,
    )) {
      this.#travelApplyTemplate(trip, template);
    }
  }

  #travelApplyTemplate(
    trip: FakeTravelTripRecord,
    template: FakeTravelChecklistTemplateRecord,
  ): FakeTravelChecklistRecord {
    const checklist: FakeTravelChecklistRecord = {
      id: this.id(),
      tripId: trip.id,
      templateId: template.id,
      name: template.name,
      position: this.travelChecklists.filter(
        (item) => item.tripId === trip.id && item.deletedAt === null,
      ).length,
      revision: 1,
      deletedAt: null,
    };
    this.travelChecklists.push(checklist);
    const items = this.travelChecklistTemplateItems
      .filter((item) => item.templateId === template.id && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    for (const [index, item] of items.entries()) {
      this.travelChecklistItems.push({
        id: this.id(),
        checklistId: checklist.id,
        title: item.title,
        checked: false,
        position: index,
        taskId: null,
        revision: 1,
        deletedAt: null,
      });
    }
    return checklist;
  }

  #travelAddPhoto(tripId: string, fileName: string, size: number): FakeTravelPhotoRecord {
    const meta: FileMeta = {
      id: this.id(),
      mime: 'image/jpeg',
      size,
      sha256: 'a'.repeat(64),
      originalName: fileName,
      safeName: fileName.replace(/[^\w.\- ]/g, '_'),
      disposition: 'inline',
      width: 2560,
      height: 1440,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.files.push(meta);
    const record: FakeTravelPhotoRecord = {
      id: this.id(),
      tripId,
      fileId: meta.id,
      position: this.travelPhotos.filter(
        (item) => item.tripId === tripId && item.deletedAt === null,
      ).length,
      caption: null,
      takenDay: null,
      revision: 1,
      deletedAt: null,
    };
    this.travelPhotos.push(record);
    const trip = this.#travelTrip(tripId);
    if (trip !== undefined && trip.coverFileId === null) {
      trip.coverFileId = meta.id;
      trip.revision += 1;
      trip.updatedAt = this.now;
    }
    return record;
  }

  #travelPhotoOutput(record: FakeTravelPhotoRecord): TravelPhoto {
    return {
      id: record.id,
      fileId: record.fileId,
      caption: record.caption,
      takenDay: record.takenDay,
      position: record.position,
      revision: record.revision,
    };
  }

  #travelRateFor(
    currency: string,
    day: string,
  ): { record: FakeTravelRateRecord; stale: boolean } | null {
    const rows = this.travelRates.filter((item) => item.currency === currency);
    const picked = travelPickRate(rows, day);
    return picked === undefined ? null : { record: picked, stale: picked.day !== day };
  }

  #travelRateOutput(currency: string, day: string): TravelRate | null {
    const picked = this.#travelRateFor(currency, day);
    if (picked === null) return null;
    return {
      currency: picked.record.currency as TravelRate['currency'],
      day: picked.record.day,
      rateScaled: picked.record.rateScaled,
      source: picked.record.source,
      stale: picked.stale,
      fetchedAt: picked.record.fetchedAt,
    };
  }

  #travelStoreRate(currency: string, day: string): FakeTravelRateRecord {
    const record: FakeTravelRateRecord = {
      currency,
      day,
      rateScaled: fakeTravelRate(currency),
      source: 'awesomeapi',
      fetchedAt: this.now,
    };
    this.travelRates = this.travelRates.filter(
      (item) => !(item.currency === currency && item.day === day),
    );
    this.travelRates.push(record);
    return record;
  }

  #travelEnsureCategories(): void {
    let parent = this.financeCategories.find(
      (item) => item.deletedAt === null && item.parentId === null && item.name === 'Viagem',
    );
    if (parent === undefined) {
      parent = {
        id: this.id(),
        name: 'Viagem',
        kind: 'expense',
        parentId: null,
        color: FAKE_FINANCE_COLOR,
        icon: null,
        position: this.#financeCategoryRoots().length,
        deletedAt: null,
      };
      this.financeCategories.push(parent);
    }
    for (const category of FAKE_TRAVEL_BUDGET_CATEGORIES) {
      const name = FAKE_TRAVEL_CATEGORY_NAME[category];
      const exists = this.financeCategories.some(
        (item) => item.deletedAt === null && item.parentId === parent.id && item.name === name,
      );
      if (!exists) {
        this.financeCategories.push({
          id: this.id(),
          name,
          kind: 'expense',
          parentId: parent.id,
          color: FAKE_FINANCE_COLOR,
          icon: null,
          position: 0,
          deletedAt: null,
        });
      }
    }
  }

  #travelCategoryId(category: TravelBudgetCategory): string | null {
    this.#travelEnsureCategories();
    const parent = this.financeCategories.find(
      (item) => item.deletedAt === null && item.parentId === null && item.name === 'Viagem',
    );
    if (parent === undefined) return null;
    return (
      this.financeCategories.find(
        (item) =>
          item.deletedAt === null &&
          item.parentId === parent.id &&
          item.name === FAKE_TRAVEL_CATEGORY_NAME[category],
      )?.id ?? null
    );
  }

  #travelCreateExpense(
    trip: FakeTravelTripRecord,
    input: {
      category: TravelBudgetCategory;
      description: string;
      day: string;
      amountMinor: number;
      currency: string;
      rateScaled: number;
      rateSource: 'api' | 'manual';
      rateDay: string;
      accountId?: string;
      paidByUserId: string;
      reservationId: string | null;
    },
  ): FakeTravelExpenseRecord {
    const accountId = input.accountId ?? trip.defaultAccountId;
    if (accountId === null) throw new Error('Viagem sem conta no fake.');
    const converted = convertToBrlCents({
      amountMinor: input.amountMinor,
      currency: input.currency,
      rateScaled: input.rateScaled,
    });
    if (!converted.ok) throw new Error('Conversão inválida no fake.');
    const record: FakeTravelExpenseRecord = {
      id: this.id(),
      tripId: trip.id,
      category: input.category,
      description: input.description,
      day: input.day,
      amountMinor: input.amountMinor,
      currency: input.currency,
      rateScaled: input.rateScaled,
      rateSource: input.rateSource,
      rateDay: input.rateDay,
      brlCents: converted.brlCents,
      accountId,
      paidByUserId: input.paidByUserId,
      reservationId: input.reservationId,
      transactionId: null,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.travelExpenses.push(record);
    const transaction: FakeFinanceTransactionRecord = {
      id: this.id(),
      kind: 'expense',
      day: record.day,
      amountCents: record.brlCents,
      accountId: record.accountId,
      transferAccountId: null,
      categoryId: this.#travelCategoryId(record.category),
      description: record.description,
      note: `Viagem: ${trip.name}`,
      paymentMethod: null,
      status: 'cleared',
      statementMonth: null,
      installmentGroupId: null,
      installmentIndex: null,
      installmentCount: null,
      recurrenceId: null,
      occurrenceDay: null,
      importBatchId: null,
      externalId: null,
      autoClear: false,
      pageId: null,
      travelExpenseId: record.id,
      tagIds: [],
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.financeTransactions.push(transaction);
    record.transactionId = transaction.id;
    return record;
  }

  #travelUpdateExpenseTransaction(record: FakeTravelExpenseRecord): void {
    const transaction = this.financeTransactions.find(
      (item) => item.id === record.transactionId && item.deletedAt === null,
    );
    if (transaction === undefined) return;
    const trip = this.#travelTrip(record.tripId);
    transaction.day = record.day;
    transaction.amountCents = record.brlCents;
    transaction.accountId = record.accountId;
    transaction.categoryId = this.#travelCategoryId(record.category);
    transaction.description = record.description;
    transaction.note = trip === undefined ? transaction.note : `Viagem: ${trip.name}`;
    transaction.updatedAt = this.now;
  }

  #travelDeleteExpense(record: FakeTravelExpenseRecord): void {
    record.deletedAt = this.now;
    if (record.transactionId !== null) {
      const transaction = this.financeTransactions.find((item) => item.id === record.transactionId);
      if (transaction !== undefined) transaction.deletedAt = this.now;
    }
  }

  #travelRateForExpense(currency: string, day: string): { rateScaled: number; rateDay: string } {
    if (currency === 'BRL') return { rateScaled: RATE_SCALE, rateDay: day };
    const picked = this.#travelRateFor(currency, day);
    if (picked === null) return { rateScaled: fakeTravelRate(currency), rateDay: day };
    return { rateScaled: picked.record.rateScaled, rateDay: picked.record.day };
  }

  #travelSyncStoredStatus(trip: FakeTravelTripRecord): void {
    if (trip.status === 'cancelled') return;
    trip.status = this.#travelRange(trip) === null ? 'dream' : 'planning';
  }

  #travelUndateItemsOutsideRange(trip: FakeTravelTripRecord): void {
    const range = this.#travelRange(trip);
    for (const item of this.travelItinerary) {
      if (item.tripId !== trip.id || item.deletedAt !== null || item.day === null) continue;
      if (range === null || item.day < range.startDay || item.day > range.endDay) {
        item.day = null;
        item.revision += 1;
      }
    }
  }

  #travelSearchHits(term: string): FakeSearchHit[] {
    const needle = term.trim().toLowerCase();
    if (needle === '') return [];
    const hits: FakeSearchHit[] = [];
    for (const trip of this.travelTrips.filter((item) => item.deletedAt === null)) {
      const stops = this.#travelStops(trip.id);
      const haystack = [trip.name, ...stops.map((stop) => `${stop.city} ${stop.country}`)]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(needle)) {
        hits.push({
          entityType: 'travel_trip',
          entityId: trip.id,
          title: trip.name,
          snippet: stops.map((stop) => stop.city).join(' · '),
          day: this.#travelRange(trip)?.startDay ?? null,
          lifeAreaId: trip.lifeAreaId,
          cupolaId: trip.cupolaId,
          updatedAt: trip.updatedAt,
        });
      }
    }
    for (const reservation of this.travelReservations.filter((item) => item.deletedAt === null)) {
      const trip = this.#travelTrip(reservation.tripId);
      if (trip === undefined) continue;
      const haystack = [
        reservation.title,
        reservation.place ?? '',
        reservation.confirmationCode ?? '',
        reservation.airline ?? '',
        reservation.flightNumber ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.includes(needle)) {
        hits.push({
          entityType: 'travel_reservation',
          entityId: reservation.id,
          title: reservation.title,
          snippet: [reservation.place, reservation.confirmationCode]
            .filter((value): value is string => value !== null)
            .join(' · '),
          day: travelZonedDay(reservation.startAt, reservation.timeZone),
          tripId: reservation.tripId,
        });
      }
    }
    for (const place of this.travelPlaces.filter((item) => item.deletedAt === null)) {
      const haystack = [place.name, place.city, place.country, place.note ?? '']
        .join(' ')
        .toLowerCase();
      if (haystack.includes(needle)) {
        hits.push({
          entityType: 'travel_place',
          entityId: place.id,
          title: place.name,
          snippet: `${place.city}, ${place.country}`,
          day: place.visitedDay,
        });
      }
    }
    return hits;
  }

  #travelFeedItems(from: number, to: number): AgendaOccurrence[] {
    const items: AgendaOccurrence[] = [];
    for (const trip of this.travelTrips.filter((item) => item.deletedAt === null)) {
      const range = this.#travelRange(trip);
      const status = this.#travelStatus(trip);
      if (range === null || status === 'cancelled' || status === 'dream') continue;
      const start = travelZonedInstant(range.startDay, '00:00', trip.timeZone);
      const end = travelZonedInstant(shiftDay(range.endDay, 1), '00:00', trip.timeZone);
      if (start >= to || end <= from) continue;
      items.push({
        kind: 'trip',
        id: trip.id,
        occurrenceAt: start,
        title: trip.name,
        start,
        end,
        allDay: true,
        timeZone: trip.timeZone,
        palette: 'teal',
        icon: 'plane',
        sourceId: 'travel',
        navigable: true,
        meta: { tripId: trip.id, tripName: trip.name, tripStatus: status },
      });
      for (const reservation of this.#travelReservations(trip.id)) {
        if (reservation.status === 'cancelled') continue;
        if (reservation.startAt >= to || reservation.endAt <= from) continue;
        items.push({
          kind: 'trip_reservation',
          id: reservation.id,
          occurrenceAt: reservation.startAt,
          title:
            reservation.place === null
              ? reservation.title
              : `${reservation.title} · ${reservation.place}`,
          start: reservation.startAt,
          end: reservation.endAt,
          allDay: false,
          timeZone: reservation.timeZone,
          palette: 'teal',
          icon: reservation.type === 'flight' ? 'plane' : 'ticket',
          sourceId: 'travel',
          navigable: true,
          meta: {
            tripId: trip.id,
            reservationId: reservation.id,
            reservationType: reservation.type,
            ...(reservation.place === null ? {} : { place: reservation.place }),
            ...(reservation.confirmationCode === null
              ? {}
              : { confirmationCode: reservation.confirmationCode }),
          },
        });
      }
      for (const item of this.travelItinerary) {
        if (
          item.tripId !== trip.id ||
          item.deletedAt !== null ||
          item.day === null ||
          item.time === null
        ) {
          continue;
        }
        const start = travelZonedInstant(item.day, item.time, trip.timeZone);
        const end = start + 3_600_000;
        if (start >= to || end <= from) continue;
        items.push({
          kind: 'trip_item',
          id: item.id,
          occurrenceAt: start,
          title: item.title,
          start,
          end,
          allDay: false,
          timeZone: trip.timeZone,
          palette: 'teal',
          icon: 'map-pin',
          sourceId: 'travel',
          navigable: true,
          meta: {
            tripId: trip.id,
            itemId: item.id,
            ...(item.place === null ? {} : { place: item.place }),
          },
        });
      }
    }
    return items;
  }

  #travelOverview(): TravelOverview {
    const today = dayOf(this.now);
    const candidates = this.travelTrips.filter(
      (item) => item.deletedAt === null && this.#travelRange(item) !== null,
    );
    const currentTrip = candidates.find((item) => {
      const range = this.#travelRange(item);
      if (range === null) return false;
      return (
        this.#travelStatus(item) === 'ongoing' && range.startDay <= today && today <= range.endDay
      );
    });
    const nextTrip = candidates
      .filter((item) => {
        const range = this.#travelRange(item);
        return range !== null && range.startDay > today && this.#travelStatus(item) !== 'cancelled';
      })
      .sort((a, b) => {
        const rangeA = this.#travelRange(a);
        const rangeB = this.#travelRange(b);
        return (rangeA?.startDay ?? '').localeCompare(rangeB?.startDay ?? '');
      })[0];
    const wish =
      currentTrip === undefined && nextTrip === undefined
        ? this.travelPlaces
            .filter((item) => item.deletedAt === null && item.kind === 'wish')
            .sort((a, b) => a.id.localeCompare(b.id))[0]
        : undefined;
    return {
      next: nextTrip === undefined ? null : this.#travelOverviewTrip(nextTrip, 'next'),
      current: currentTrip === undefined ? null : this.#travelOverviewTrip(currentTrip, 'current'),
      wish: wish === undefined ? null : this.#travelPlaceOutput(wish),
    };
  }

  #travelOverviewTrip(trip: FakeTravelTripRecord, mode: 'next' | 'current'): TravelOverviewTrip {
    const range = this.#travelRange(trip);
    const today = dayOf(this.now);
    const stops = this.#travelStops(trip.id);
    const reservations = this.#travelReservations(trip.id).filter(
      (item) => item.status !== 'cancelled',
    );
    const flight = reservations.find((item) => item.type === 'flight');
    const nextReservation = reservations[0];
    const checklists = this.travelChecklists
      .filter((item) => item.tripId === trip.id && item.deletedAt === null)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
    const checklist = checklists.find((item) => item.name === 'Mala') ?? checklists[0];
    const todayItems =
      mode === 'current'
        ? this.#travelDayItems(trip.id, today)
            .filter((item) => item.time !== null)
            .slice(0, 4)
            .map((item) => ({ time: item.time ?? null, title: item.title }))
        : [];
    return {
      tripId: trip.id,
      name: trip.name,
      coverFileId: trip.coverFileId,
      startDay: range?.startDay ?? null,
      endDay: range?.endDay ?? null,
      status: this.#travelStatus(trip),
      daysUntil:
        mode === 'next' && range !== null ? travelDayDistance(today, range.startDay) : null,
      dayNumber:
        mode === 'current' && range !== null ? travelDayDistance(range.startDay, today) + 1 : null,
      totalDays: range === null ? 0 : travelDayDistance(range.startDay, range.endDay) + 1,
      destinationCode:
        flight?.destination ??
        (stops[0] === undefined ? null : stops[0].city.slice(0, 3).toUpperCase()),
      originCode: flight?.origin ?? null,
      todayItems,
      nextReservation:
        nextReservation === undefined
          ? null
          : {
              type: nextReservation.type,
              title: nextReservation.title,
              startAt: nextReservation.startAt,
              timeZone: nextReservation.timeZone,
            },
      checklist:
        checklist === undefined
          ? null
          : {
              name: checklist.name,
              checkedCount: this.travelChecklistItems.filter(
                (item) =>
                  item.checklistId === checklist.id && item.deletedAt === null && item.checked,
              ).length,
              itemCount: this.travelChecklistItems.filter(
                (item) => item.checklistId === checklist.id && item.deletedAt === null,
              ).length,
            },
    };
  }

  #travelImpact(trip: FakeTravelTripRecord): TravelTripImpact {
    const expenses = this.travelExpenses.filter(
      (item) => item.tripId === trip.id && item.deletedAt === null,
    );
    return {
      stops: this.#travelStops(trip.id).length,
      reservations: this.#travelReservations(trip.id).length,
      expenses: expenses.length,
      expensesCents: expenses.reduce((sum, item) => sum + item.brlCents, 0),
      photos: this.travelPhotos.filter((item) => item.tripId === trip.id && item.deletedAt === null)
        .length,
      itineraryItems: this.travelItinerary.filter(
        (item) => item.tripId === trip.id && item.deletedAt === null,
      ).length,
      checklists: this.travelChecklists.filter(
        (item) => item.tripId === trip.id && item.deletedAt === null,
      ).length,
    };
  }

  #travelConflict(entity: { revision: number; updatedAt?: number }): Reply {
    return failWithDetails(409, 'conflict', 'A viagem mudou em outra aba.', {
      currentRevision: entity.revision,
      updatedAt: entity.updatedAt ?? this.now,
    });
  }

  #travelPayReservation(
    trip: FakeTravelTripRecord,
    record: FakeTravelReservationRecord,
    requestedAccountId?: string,
  ): { ok: true } | { ok: false; reply: Reply } {
    if (record.paid) return { ok: true };
    if (record.amountMinor === null || record.currency === null) {
      return {
        ok: false,
        reply: fail(400, 'validation_error', 'Marcar como pago exige o valor da reserva.'),
      };
    }
    const accountId =
      requestedAccountId ??
      trip.defaultAccountId ??
      this.financeAccounts.find((item) => item.deletedAt === null && item.archivedAt === null)
        ?.id ??
      null;
    if (accountId === null) {
      return { ok: false, reply: fail(409, 'conflict', 'Escolha uma conta para a viagem.') };
    }
    if (
      !this.financeAccounts.some(
        (item) => item.id === accountId && item.deletedAt === null && item.archivedAt === null,
      )
    ) {
      return { ok: false, reply: fail(404, 'not_found', 'Conta não encontrada.') };
    }
    const day = travelZonedDay(record.startAt, record.timeZone);
    const rate = this.#travelRateForExpense(record.currency, day);
    const expense = this.#travelCreateExpense(trip, {
      category: FAKE_TRAVEL_RESERVATION_CATEGORY[record.type],
      description: record.title,
      day,
      amountMinor: record.amountMinor,
      currency: record.currency,
      rateScaled: rate.rateScaled,
      rateSource: 'api',
      rateDay: rate.rateDay,
      accountId,
      paidByUserId: FAKE_USER_ID,
      reservationId: record.id,
    });
    record.paid = true;
    record.paidExpenseId = expense.id;
    return { ok: true };
  }

  #dreamBoardReadable(cupolaId: string | null): boolean {
    if (cupolaId === null) return true;
    return this.#memberRecord(cupolaId, FAKE_USER_ID) !== undefined;
  }

  #dreamRole(cupolaId: string | null): CupolaRole | null {
    if (cupolaId === null) return null;
    return this.#memberRecord(cupolaId, FAKE_USER_ID)?.role ?? null;
  }

  #dreamCanEdit(cupolaId: string | null): boolean {
    if (cupolaId === null) return true;
    const role = this.#memberRecord(cupolaId, FAKE_USER_ID)?.role;
    return role === 'owner' || role === 'editor';
  }

  #dreamCanOwn(cupolaId: string | null): boolean {
    if (cupolaId === null) return true;
    return this.#memberRecord(cupolaId, FAKE_USER_ID)?.role === 'owner';
  }

  #createDreamRecord(
    title: string,
    options: FakeDreamOptions & { credit?: FakeDreamCreditRecord | null } = {},
  ): FakeDreamRecord {
    const cupolaId = options.cupolaId ?? null;
    const status = options.status ?? 'dreaming';
    const record: FakeDreamRecord = {
      id: this.id(),
      cupolaId,
      title,
      phrase: options.phrase ?? null,
      imageFileId: options.image?.fileId ?? null,
      imageThumbFileId: options.image?.thumbFileId ?? null,
      imageSource: options.image?.source ?? null,
      credit: options.credit ?? options.image?.credit ?? null,
      lifeAreaId: options.lifeAreaId ?? null,
      horizonKind: options.horizon?.kind ?? 'someday',
      horizonYear: options.horizon?.year ?? null,
      horizonDay: options.horizon?.day ?? null,
      status,
      pageId: options.pageId ?? null,
      realizedDay: status === 'realized' ? (options.realized?.day ?? dayOf(this.now)) : null,
      realizedNote: status === 'realized' ? (options.realized?.note ?? null) : null,
      realizedFileId: null,
      realizedThumbFileId: null,
      position:
        options.position ??
        this.dreams.filter((item) => item.deletedAt === null && item.cupolaId === cupolaId).length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    this.dreams.push(record);
    if (options.tagIds !== undefined && options.tagIds.length > 0) {
      this.#setDreamTags(record.id, options.tagIds);
    }
    return record;
  }

  addDream(title: string, options: FakeDreamOptions = {}): Dream {
    return this.#dreamOutput(this.#createDreamRecord(title, options));
  }

  addDreamBoard(name: string, options: FakeDreamBoardOptions = {}): DreamBoard {
    const record = this.#createDreamBoardRecord(name, options);
    return this.#dreamBoardOutput(record);
  }

  ensureMainDreamBoard(cupolaId: string | null = null): DreamBoard {
    return this.#dreamBoardOutput(this.#dreamEnsureMain(cupolaId));
  }

  addDreamMention(pageId: string, dreamId: string): void {
    const page = this.pages.find((item) => item.id === pageId && item.deletedAt === null);
    const dream = this.dreams.find((item) => item.id === dreamId && item.deletedAt === null);
    if (page === undefined || dream === undefined) return;
    page.doc = {
      ...page.doc,
      content: [
        ...page.doc.content,
        {
          type: 'paragraph',
          attrs: { blockId: this.id() },
          content: [{ type: 'dreamMention', attrs: { dreamId, title: dream.title } }],
        },
      ],
    };
  }

  addDreamBoardItem(boardId: string, options: FakeDreamBoardItemOptions): DreamBoardItem {
    const board = this.#aliveDreamBoard(boardId);
    if (board === undefined) throw new Error('Quadro inexistente no fake.');
    const geometry = options.geometry ?? {};
    const record: FakeDreamBoardItemRecord = {
      id: this.id(),
      boardId,
      kind: options.kind,
      dreamId: options.kind === 'dream' ? (options.dreamId ?? null) : null,
      text: options.kind === 'text' ? (options.text ?? null) : null,
      textStyle: options.kind === 'text' ? (options.textStyle ?? 'phrase') : null,
      imageFileId: options.kind === 'image' ? (options.image?.fileId ?? null) : null,
      imageThumbFileId: options.kind === 'image' ? (options.image?.thumbFileId ?? null) : null,
      imageSource: options.kind === 'image' ? (options.image?.source ?? null) : null,
      credit: options.kind === 'image' ? (options.image?.credit ?? null) : null,
      x: geometry.x ?? 80,
      y: geometry.y ?? 80,
      width: geometry.width ?? 240,
      height: geometry.height ?? 320,
      rotation: geometry.rotation ?? 0,
      z: geometry.z ?? this.#dreamNextZ(boardId),
      mosaicPosition: this.#dreamItemsOf(boardId).length,
      revision: 1,
      deletedAt: null,
    };
    this.dreamBoardItems.push(record);
    return this.#dreamItemOutput(record);
  }

  #createDreamBoardRecord(name: string, options: FakeDreamBoardOptions = {}): FakeDreamBoardRecord {
    const cupolaId = options.cupolaId ?? null;
    const alive = this.#dreamBoardsOf(cupolaId);
    const record: FakeDreamBoardRecord = {
      id: this.id(),
      cupolaId,
      name,
      isMain: options.isMain ?? alive.every((item) => !item.isMain),
      background: options.background ?? 'paper',
      backgroundFileId: options.backgroundFileId ?? null,
      backgroundThumbFileId: options.backgroundThumbFileId ?? null,
      layoutRevision: 1,
      position: options.position ?? alive.length,
      revision: 1,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
    };
    if (record.isMain) {
      for (const board of alive) board.isMain = false;
    }
    this.dreamBoards.push(record);
    return record;
  }

  #aliveDreamBoard(id: string): FakeDreamBoardRecord | undefined {
    return this.dreamBoards.find((item) => item.id === id && item.deletedAt === null);
  }

  #dreamBoardsOf(cupolaId: string | null): FakeDreamBoardRecord[] {
    return this.dreamBoards
      .filter((item) => item.deletedAt === null && item.cupolaId === cupolaId)
      .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  }

  #dreamEnsureMain(cupolaId: string | null): FakeDreamBoardRecord {
    const alive = this.#dreamBoardsOf(cupolaId);
    const current = alive.find((item) => item.isMain);
    if (current !== undefined) return current;
    const oldest = alive[0];
    if (oldest !== undefined) {
      oldest.isMain = true;
      oldest.revision += 1;
      oldest.updatedAt = this.now;
      return oldest;
    }
    return this.#createDreamBoardRecord('Meu quadro', { cupolaId, isMain: true });
  }

  #dreamItemsOf(boardId: string): FakeDreamBoardItemRecord[] {
    return this.dreamBoardItems
      .filter((item) => item.boardId === boardId && item.deletedAt === null)
      .sort((a, b) => a.mosaicPosition - b.mosaicPosition || a.id.localeCompare(b.id));
  }

  #dreamNextZ(boardId: string): number {
    return this.#dreamItemsOf(boardId).reduce((max, item) => Math.max(max, item.z + 1), 0);
  }

  #dreamCreditOutput(credit: FakeDreamCreditRecord | null): DreamCredit | null {
    if (credit === null) return null;
    return {
      creator: credit.creator,
      creatorUrl: credit.creatorUrl,
      license: credit.license,
      licenseVersion: credit.licenseVersion,
      licenseUrl: credit.licenseUrl,
      landingUrl: credit.landingUrl,
      sourceId: credit.sourceId,
    };
  }

  #dreamTagIds(dreamId: string): string[] {
    return (
      this.taggings.find((item) => item.entityType === 'dream' && item.entityId === dreamId)
        ?.tagIds ?? []
    );
  }

  #setDreamTags(dreamId: string, tagIds: readonly string[]): void {
    this.taggings = this.taggings.filter(
      (item) => !(item.entityType === 'dream' && item.entityId === dreamId),
    );
    this.taggings.push({ entityType: 'dream', entityId: dreamId, tagIds: [...tagIds] });
  }

  #dreamLinksOf(dreamId: string): FakeDreamLinkRecord[] {
    return this.dreamLinks.filter((item) => item.dreamId === dreamId && item.deletedAt === null);
  }

  #dreamBoardsOfDream(dreamId: string): FakeDreamBoardRecord[] {
    const ids = new Set(
      this.dreamBoardItems
        .filter((item) => item.dreamId === dreamId && item.deletedAt === null)
        .map((item) => item.boardId),
    );
    return this.dreamBoards.filter(
      (item) =>
        item.deletedAt === null && ids.has(item.id) && this.#dreamBoardReadable(item.cupolaId),
    );
  }

  #dreamImageRef(record: FakeDreamRecord): DreamImageRef | null {
    if (record.imageFileId === null || record.imageThumbFileId === null) return null;
    return {
      fileId: record.imageFileId,
      thumbFileId: record.imageThumbFileId,
      source: record.imageSource ?? 'upload',
    };
  }

  #dreamTravelLabel(status: TravelStatus): string {
    const labels: Record<TravelStatus, string> = {
      dream: 'viagem: sonho',
      planning: 'viagem: planejando',
      booked: 'viagem: reservada',
      ongoing: 'viagem: em andamento',
      done: 'viagem: concluída',
      cancelled: 'viagem: cancelada',
    };
    return labels[status];
  }

  #dreamReading(link: FakeDreamLinkRecord): {
    title: string;
    label: string;
    percent: number | null;
    fulfilled: boolean;
  } | null {
    if (link.targetType === 'goal') {
      const goal = this.#goalRecord(link.targetId);
      if (goal === undefined) return null;
      const percent = Math.round(this.#goalProgressOf(goal).percent);
      return {
        title: goal.title,
        label: `meta ${String(percent)}%`,
        percent,
        fulfilled: goal.completedAt !== null,
      };
    }
    if (link.targetType === 'project') {
      const project = this.#projectRecord(link.targetId);
      if (project === undefined) return null;
      const percent = this.#projectCard(project).progress.percent;
      return {
        title: project.name,
        label: `projeto ${String(percent)}%`,
        percent,
        fulfilled: project.closedAt !== null,
      };
    }
    if (link.targetType === 'travel_trip') {
      const trip = this.#travelTrip(link.targetId);
      if (trip === undefined) return null;
      const status = this.#travelStatus(trip);
      return {
        title: trip.name,
        label: this.#dreamTravelLabel(status),
        percent: null,
        fulfilled: status === 'done',
      };
    }
    const place = this.travelPlaces.find(
      (item) => item.id === link.targetId && item.deletedAt === null,
    );
    if (place === undefined) return null;
    if (place.kind === 'visited') {
      return {
        title: place.name,
        label: `visitado em ${place.visitedDay ?? ''}`.trim(),
        percent: null,
        fulfilled: true,
      };
    }
    return { title: place.name, label: 'quero conhecer', percent: null, fulfilled: false };
  }

  #dreamProgressOf(record: FakeDreamRecord): DreamProgress[] {
    return this.#dreamLinksOf(record.id).flatMap((link) => {
      const reading = this.#dreamReading(link);
      if (reading === null) return [];
      return [
        {
          linkId: link.id,
          targetType: link.targetType,
          targetId: link.targetId,
          title: reading.title,
          label: reading.label,
          percent: reading.percent,
          fulfilled: reading.fulfilled,
        },
      ];
    });
  }

  #dreamSuggestion(record: FakeDreamRecord): Dream['realizedSuggestion'] {
    if (record.status === 'realized') return null;
    for (const link of this.#dreamLinksOf(record.id)) {
      if (link.suggestionDismissedAt !== null) continue;
      const reading = this.#dreamReading(link);
      if (reading === null || !reading.fulfilled) continue;
      return { targetType: link.targetType, targetId: link.targetId, title: reading.title };
    }
    return null;
  }

  #dreamOutput(record: FakeDreamRecord): Dream {
    const page =
      record.pageId === null
        ? undefined
        : this.pages.find((item) => item.id === record.pageId && item.deletedAt === null);
    const realizedPhoto =
      record.realizedFileId === null || record.realizedThumbFileId === null
        ? null
        : { fileId: record.realizedFileId, thumbFileId: record.realizedThumbFileId };
    return {
      id: record.id,
      title: record.title,
      phrase: record.phrase,
      cupolaId: record.cupolaId,
      myRole: this.#dreamRole(record.cupolaId),
      status: record.status,
      horizon: {
        kind: record.horizonKind,
        year: record.horizonYear,
        day: record.horizonDay,
      },
      image: this.#dreamImageRef(record),
      credit: this.#dreamCreditOutput(record.credit),
      lifeAreaId: record.lifeAreaId,
      tagIds: this.#dreamTagIds(record.id),
      page: page === undefined ? null : { id: page.id, title: page.title },
      boardIds: this.#dreamBoardsOfDream(record.id).map((item) => item.id),
      progress: this.#dreamProgressOf(record),
      realizedSuggestion: this.#dreamSuggestion(record),
      realized:
        record.realizedDay === null
          ? null
          : { day: record.realizedDay, note: record.realizedNote, photo: realizedPhoto },
      position: record.position,
      revision: record.revision,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #dreamDetail(record: FakeDreamRecord): DreamDetail {
    return {
      ...this.#dreamOutput(record),
      boards: this.#dreamBoardsOfDream(record.id).map((item) => ({
        id: item.id,
        name: item.name,
        isMain: item.isMain,
      })),
    };
  }

  #dreamItemOutput(record: FakeDreamBoardItemRecord): DreamBoardItem {
    const base = {
      id: record.id,
      x: record.x,
      y: record.y,
      width: record.width,
      height: record.height,
      rotation: record.rotation,
      z: record.z,
      mosaicPosition: record.mosaicPosition,
      revision: record.revision,
    };
    if (record.kind === 'dream') {
      return { ...base, kind: 'dream', dreamId: record.dreamId ?? '' };
    }
    if (record.kind === 'text') {
      return {
        ...base,
        kind: 'text',
        text: record.text ?? '',
        textStyle: record.textStyle ?? 'phrase',
      };
    }
    return {
      ...base,
      kind: 'image',
      image: {
        fileId: record.imageFileId ?? '',
        thumbFileId: record.imageThumbFileId ?? '',
        source: record.imageSource ?? 'upload',
      },
      credit: this.#dreamCreditOutput(record.credit),
    };
  }

  #dreamBoardOutput(record: FakeDreamBoardRecord): DreamBoard {
    const items = this.#dreamItemsOf(record.id);
    return {
      id: record.id,
      name: record.name,
      cupolaId: record.cupolaId,
      myRole: this.#dreamRole(record.cupolaId),
      isMain: record.isMain,
      background: record.background,
      backgroundImage:
        record.background === 'image' &&
        record.backgroundFileId !== null &&
        record.backgroundThumbFileId !== null
          ? { fileId: record.backgroundFileId, thumbFileId: record.backgroundThumbFileId }
          : null,
      layoutRevision: record.layoutRevision,
      position: record.position,
      counts: {
        dreams: items.filter((item) => item.kind === 'dream' && item.dreamId !== null).length,
        items: items.length,
      },
      revision: record.revision,
    };
  }

  #dreamBoardActiveDreams(record: FakeDreamBoardRecord): FakeDreamRecord[] {
    const ids = new Set(
      this.#dreamItemsOf(record.id)
        .filter((item) => item.kind === 'dream' && item.dreamId !== null)
        .map((item) => item.dreamId as string),
    );
    return this.dreams.filter(
      (item) =>
        ids.has(item.id) &&
        item.deletedAt === null &&
        item.status !== 'realized' &&
        this.#dreamBoardReadable(item.cupolaId),
    );
  }

  #dreamBoardDetail(record: FakeDreamBoardRecord): DreamBoardDetail {
    const activeDreamIds = new Set(this.#dreamBoardActiveDreams(record).map((item) => item.id));
    return {
      ...this.#dreamBoardOutput(record),
      items: this.#dreamItemsOf(record.id)
        .filter((item) => item.kind !== 'dream' || activeDreamIds.has(item.dreamId ?? ''))
        .map((item) => this.#dreamItemOutput(item)),
      dreams: this.#dreamBoardActiveDreams(record).map((item) => this.#dreamOutput(item)),
    };
  }

  #dreamConflict(): Reply {
    return fail(409, 'conflict', 'O sonho mudou desde que você abriu. Recarregue e tente de novo.');
  }

  #dreamGeometryOf(options: Partial<DreamGeometry> | undefined, boardId: string): DreamGeometry {
    return {
      x: options?.x ?? 80,
      y: options?.y ?? 80,
      width: options?.width ?? 240,
      height: options?.height ?? 320,
      rotation: options?.rotation ?? 0,
      z: options?.z ?? this.#dreamNextZ(boardId),
    };
  }

  #dreamCreditFromInput(
    credit:
      | {
          creator?: string | null | undefined;
          creatorUrl?: string | null | undefined;
          license: 'cc0' | 'by' | 'by-sa';
          licenseVersion?: string | null | undefined;
          licenseUrl?: string | null | undefined;
          landingUrl?: string | null | undefined;
          sourceId: string;
        }
      | null
      | undefined,
  ): FakeDreamCreditRecord | null {
    if (credit === undefined || credit === null) return null;
    return {
      creator: credit.creator ?? null,
      creatorUrl: credit.creatorUrl ?? null,
      license: credit.license,
      licenseVersion: credit.licenseVersion ?? null,
      licenseUrl: credit.licenseUrl ?? null,
      landingUrl: credit.landingUrl ?? null,
      sourceId: credit.sourceId,
    };
  }

  #dreamSetImage(
    record: FakeDreamRecord,
    upload: {
      fileId: string;
      thumbFileId: string;
      source: 'upload' | 'app' | 'openverse';
      credit?:
        | {
            creator?: string | null | undefined;
            creatorUrl?: string | null | undefined;
            license: 'cc0' | 'by' | 'by-sa';
            licenseVersion?: string | null | undefined;
            licenseUrl?: string | null | undefined;
            landingUrl?: string | null | undefined;
            sourceId: string;
          }
        | null
        | undefined;
    } | null,
  ): void {
    if (upload === null) {
      record.imageFileId = null;
      record.imageThumbFileId = null;
      record.imageSource = null;
      record.credit = null;
      return;
    }
    record.imageFileId = upload.fileId;
    record.imageThumbFileId = upload.thumbFileId;
    record.imageSource = upload.source;
    record.credit =
      upload.source === 'openverse' ? this.#dreamCreditFromInput(upload.credit) : null;
  }

  #dreamLinkReadingOr404(targetType: FakeDreamLinkRecord['targetType'], targetId: string) {
    const probe: FakeDreamLinkRecord = {
      id: this.id(),
      dreamId: '',
      targetType,
      targetId,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    };
    return this.#dreamReading(probe);
  }

  #dreamHasLink(dreamId: string, targetType: string, targetId: string): boolean {
    return this.dreamLinks.some(
      (item) =>
        item.dreamId === dreamId &&
        item.targetType === targetType &&
        item.targetId === targetId &&
        item.deletedAt === null,
    );
  }

  #dreamOfScopeWithLink(
    cupolaId: string | null,
    targetType: 'travel_trip' | 'travel_place',
    targetId: string,
  ): FakeDreamRecord | undefined {
    return this.dreams.find(
      (item) =>
        item.deletedAt === null &&
        item.cupolaId === cupolaId &&
        this.#dreamHasLink(item.id, targetType, targetId),
    );
  }

  #dreamFile(name: string, mime: string, size: number, width: number, height: number): FileMeta {
    const meta: FileMeta = {
      id: this.id(),
      mime,
      size,
      sha256: 'a'.repeat(64),
      originalName: name,
      safeName: name.replace(/[^\w.\- ]/g, '_'),
      disposition: 'inline',
      width,
      height,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.files.push(meta);
    return meta;
  }

  #dreamImageFromUpload(upload: {
    fileId: string;
    thumbFileId: string;
    source: 'upload' | 'app' | 'openverse';
    credit?:
      | {
          creator?: string | null | undefined;
          creatorUrl?: string | null | undefined;
          license: 'cc0' | 'by' | 'by-sa';
          licenseVersion?: string | null | undefined;
          licenseUrl?: string | null | undefined;
          landingUrl?: string | null | undefined;
          sourceId: string;
        }
      | null
      | undefined;
  }): DreamImageRef & { credit: FakeDreamCreditRecord | null } {
    return {
      fileId: upload.fileId,
      thumbFileId: upload.thumbFileId,
      source: upload.source,
      credit: upload.source === 'openverse' ? this.#dreamCreditFromInput(upload.credit) : null,
    };
  }

  #dreamTravelScope(cupolaId: string | null): boolean {
    return this.#dreamBoardReadable(cupolaId);
  }

  #dreamTodayCandidate(): FakeDreamRecord | null {
    const board = this.#dreamEnsureMain(null);
    const candidates = this.#dreamBoardActiveDreams(board).filter(
      (item) =>
        item.imageFileId !== null || (item.phrase !== null && item.phrase.trim().length > 0),
    );
    const sorted = [...candidates].sort((a, b) => a.id.localeCompare(b.id));
    if (sorted.length === 0) return null;
    const key = `${dayOf(this.now)}:${FAKE_USER_ID}`;
    let hash = 0;
    for (const char of key) {
      const code = char.codePointAt(0) ?? 0;
      hash = (hash * 31 + code) >>> 0;
    }
    return sorted[hash % sorted.length] ?? null;
  }

  #dreamOfTarget(
    targetType: FakeDreamLinkRecord['targetType'],
    targetId: string,
  ): { id: string; title: string } | null {
    const link = this.dreamLinks.find(
      (item) =>
        item.targetType === targetType && item.targetId === targetId && item.deletedAt === null,
    );
    if (link === undefined) return null;
    const dream = this.dreams.find(
      (item) =>
        item.id === link.dreamId &&
        item.deletedAt === null &&
        this.#dreamBoardReadable(item.cupolaId),
    );
    return dream === undefined ? null : { id: dream.id, title: dream.title };
  }

  #dreamSearchHits(term: string): FakeSearchHit[] {
    const needle = term.trim().toLowerCase();
    if (needle === '') return [];
    const hits: FakeSearchHit[] = [];
    for (const dream of this.dreams.filter(
      (item) => item.deletedAt === null && this.#dreamBoardReadable(item.cupolaId),
    )) {
      const tagNames = this.#dreamTagIds(dream.id).flatMap((id) => {
        const tag = this.tags.find((item) => item.id === id);
        return tag === undefined ? [] : [tag.name];
      });
      const haystack = [dream.title, dream.phrase ?? '', ...tagNames].join(' ').toLowerCase();
      if (haystack.includes(needle)) {
        hits.push({
          entityType: 'dream',
          entityId: dream.id,
          title: dream.title,
          snippet: dream.phrase ?? '',
          day: dream.horizonDay,
          lifeAreaId: dream.lifeAreaId,
          cupolaId: dream.cupolaId,
          updatedAt: dream.updatedAt,
        });
      }
    }
    for (const board of this.dreamBoards.filter(
      (item) => item.deletedAt === null && this.#dreamBoardReadable(item.cupolaId),
    )) {
      if (board.name.toLowerCase().includes(needle)) {
        hits.push({
          entityType: 'dream_board',
          entityId: board.id,
          title: board.name,
          snippet: '',
          day: null,
        });
      }
    }
    return hits;
  }

  #dreamMentionIds(doc: EditorDoc): string[] {
    const ids = new Set<string>();
    const visit = (node: unknown): void => {
      if (!isRecord(node)) return;
      if (node['type'] === 'dreamMention') {
        const attrs = node['attrs'];
        if (isRecord(attrs) && typeof attrs['dreamId'] === 'string') ids.add(attrs['dreamId']);
      }
      const content = node['content'];
      if (Array.isArray(content)) {
        for (const child of content) visit(child);
      }
    };
    for (const block of doc.content) visit(block);
    return [...ids];
  }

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
      form: init.body instanceof FormData ? init.body : null,
    };
    this.calls.push(call);
    if (this.offline) return Promise.reject(new TypeError('Failed to fetch'));

    const aiGate = this.#aiReadsGate;
    if (method === 'GET' && path.startsWith('/ai/') && aiGate !== null) {
      return aiGate.promise.then(() =>
        this.#reply(method, path, url, body, headers, init.body, call),
      );
    }

    const gate = this.#googleSyncGate;
    if (method === 'POST' && path === '/integrations/google/sync' && gate !== null) {
      return gate.promise.then(() =>
        this.#reply(method, path, url, body, headers, init.body, call),
      );
    }
    if (method === 'POST' && path === '/finance/imports/preview' && init.body instanceof FormData) {
      return this.#financePreview(init.body, call);
    }
    if (method === 'POST' && path === '/people/imports/preview' && init.body instanceof FormData) {
      return this.#peopleImportPreview(init.body, call);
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
    return this.#respond(
      this.#route(method, path, url.searchParams, body, headers, requestBody, call),
    );
  }

  #respond(reply: Reply): Response {
    if (reply.status === 204) return new Response(null, { status: 204 });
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

  #aiToken(): string {
    const serial = String(this.aiClients.length + 1).padStart(6, '0');
    return `cmcp_${`FakeToken${serial}`.padEnd(43, 'x')}`;
  }

  #aiApprovalExpire(approval: McpApproval): boolean {
    if (approval.status === 'pending' && this.now >= approval.expiresAt) {
      approval.status = 'expired';
      approval.decidedAt = this.now;
      this.#readApprovalNotification(approval);
      return true;
    }
    return false;
  }

  #readApprovalNotification(approval: McpApproval): void {
    for (const notification of this.notifications) {
      if (
        notification.link === `/ia/pedidos?pedido=${approval.id}` &&
        notification.readAt === null
      ) {
        notification.readAt = this.now;
      }
    }
  }

  #ai(method: string, path: string, query: URLSearchParams, body: unknown): Reply | null {
    const route = `${method} ${path}`;
    if (route === 'GET /ai/connection') {
      return ok({ ...this.aiConnection });
    }

    if (route === 'GET /ai/clients') {
      return ok({
        items: [...this.aiClients].sort((a, b) => b.createdAt - a.createdAt),
      });
    }
    if (route === 'POST /ai/clients') {
      const parsed = mcpClientCreateInputSchema.safeParse(body);
      if (!parsed.success) {
        return fail(400, 'validation_error', parsed.error.issues[0]?.message ?? 'Pedido inválido.');
      }
      const denied = this.#password(body);
      if (denied) return denied;
      if (
        this.aiClients.filter((item) => item.revokedAt === null).length >= MCP_LIMITS.maxClients
      ) {
        return fail(
          400,
          'validation_error',
          `Você já tem ${String(MCP_LIMITS.maxClients)} clientes da IA. Revogue um para criar outro.`,
        );
      }
      const client = this.addAiClient(parsed.data.name, parsed.data.scope);
      return ok({ ...client, token: this.#aiToken() }, 201);
    }
    const clientMatch = /^\/ai\/clients\/([^/]+)(\/revoke)?$/.exec(path);
    if (clientMatch !== null && method !== 'GET') {
      const client = this.aiClients.find((item) => item.id === clientMatch[1]);
      if (clientMatch[2] === '/revoke' && method === 'POST') {
        if (!client) return fail(404, 'not_found', 'Cliente da IA não encontrado.');
        if (client.revokedAt === null) {
          client.revokedAt = this.now;
          for (const approval of this.aiApprovals) {
            if (approval.clientId === client.id && approval.status === 'pending') {
              approval.status = 'rejected';
              approval.decidedAt = this.now;
              this.#readApprovalNotification(approval);
            }
          }
        }
        return ok(client);
      }
      if (clientMatch[2] === undefined && method === 'PATCH') {
        const parsed = mcpClientPatchInputSchema.safeParse(body);
        if (!parsed.success) {
          return fail(
            400,
            'validation_error',
            parsed.error.issues[0]?.message ?? 'Pedido inválido.',
          );
        }
        if (parsed.data.password !== undefined) {
          const denied = this.#password(body);
          if (denied) return denied;
        }
        if (!client) return fail(404, 'not_found', 'Cliente da IA não encontrado.');
        if (parsed.data.name !== undefined) client.name = parsed.data.name;
        if (parsed.data.scope !== undefined) client.scope = parsed.data.scope;
        return ok(client);
      }
    }
    if (route === 'GET /ai/approvals') {
      const status = query.get('status');
      const items = this.aiApprovals
        .filter((item) => status === null || item.status === status)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((item) => semPrevia(item));
      return ok({ items });
    }
    const approvalMatch = /^\/ai\/approvals\/([^/]+)\/(approve|reject)$/.exec(path);
    if (approvalMatch !== null && method === 'POST') {
      const approval = this.aiApprovals.find((item) => item.id === approvalMatch[1]);
      if (!approval) return fail(404, 'not_found', 'Pedido da IA não encontrado.');
      if (this.#aiApprovalExpire(approval) || approval.status !== 'pending')
        return ok(semPrevia(approval));
      approval.decidedAt = this.now;
      if (approvalMatch[2] === 'reject') {
        approval.status = 'rejected';
        this.#readApprovalNotification(approval);
        return ok(semPrevia(approval));
      }
      const outcome = this.aiApprovalEffects.get(approval.id)?.() ?? { ok: true as const };
      if (outcome.ok) {
        approval.status = 'executed';
        approval.result = {};
      } else {
        approval.status = 'failed';
        approval.result = { reason: outcome.reason };
      }
      this.#readApprovalNotification(approval);
      return ok(semPrevia(approval));
    }
    if (route === 'GET /ai/activity') {
      const clientId = query.get('clientId');
      const kind = query.get('kind');
      const approvalItems: McpActivityItem[] = this.aiApprovals.map((approval) => ({
        id: approval.id,
        kind: 'approval',
        clientId: approval.clientId,
        clientName: approval.clientName,
        tool: approval.tool,
        summary: approval.summary,
        title: null,
        entityType: null,
        entityId: null,
        linkable: false,
        outcome: null,
        undoable: false,
        createdAt: approval.createdAt,
      }));
      const items = [...this.aiActivityItems, ...approvalItems]
        .filter((item) => clientId === null || item.clientId === clientId)
        .filter((item) => kind === null || item.kind === kind)
        .sort((a, b) => b.createdAt - a.createdAt);
      const start = Math.max(0, Number(query.get('cursor') ?? '0'));
      const end = start + this.aiActivityPageSize;
      return ok({
        items: items.slice(start, end),
        nextCursor: end < items.length ? String(end) : null,
      });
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
      const patch = isRecord(body)
        ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'password'))
        : {};
      const backup = isRecord(patch.backup) ? patch.backup : {};
      const calendar = isRecord(patch.calendar) ? patch.calendar : {};
      const dreamsPatch = isRecord(patch.dreams) ? patch.dreams : {};
      const journalPatch = isRecord(patch.journal) ? patch.journal : {};
      const quotesPatch = isRecord(patch.quotes) ? patch.quotes : {};
      const weatherPatch = isRecord(patch.weather) ? patch.weather : {};
      const reviewPatch = isRecord(patch.review) ? patch.review : {};
      const homePatch = isRecord(patch.home) ? patch.home : undefined;
      const yearPatch = isRecord(patch.year) ? patch.year : {};
      const yearTitlesPatch = isRecord(yearPatch.titles) ? yearPatch.titles : {};
      const mergedYearTitles: Record<string, string | null> = { ...this.settings.year.titles };
      for (const [year, text] of Object.entries(yearTitlesPatch)) {
        if (text === null || typeof text === 'string') mergedYearTitles[year] = text;
      }
      const yearTitles = Object.fromEntries(
        Object.entries(mergedYearTitles).filter(
          (entry): entry is [string, string] => entry[1] !== null,
        ),
      );
      if (typeof backup.dir === 'string' && backup.dir.startsWith('\\\\')) {
        return fail(400, 'validation_error', 'A pasta de backup precisa ser um caminho absoluto.');
      }
      if (backup.dir !== undefined && backup.dir !== this.settings.backup.dir) {
        if (!isRecord(body) || body.password === undefined) {
          return fail(403, 'forbidden', 'Confirme a senha mestra para esta mudança.');
        }
        const denied = this.#password(body);
        if (denied) return denied;
      }
      const aiPatch = isRecord(patch.ai) ? patch.ai : {};
      const aiModulesPatch = isRecord(aiPatch.modules) ? aiPatch.modules : {};
      const aiNeedsPassword =
        (aiPatch.enabled === true && !this.settings.ai.enabled) ||
        (['finance', 'people', 'journal'] as const).some(
          (key) => aiModulesPatch[key] === true && !this.settings.ai.modules[key],
        );
      if (aiNeedsPassword) {
        if (!isRecord(body) || body.password === undefined) {
          return fail(403, 'forbidden', 'Confirme a senha mestra para esta mudança.');
        }
        const denied = this.#password(body);
        if (denied) return denied;
      }
      this.settings = settingsSchema.parse({
        ...this.settings,
        ...patch,
        backup: { ...this.settings.backup, ...backup },
        calendar: { ...this.settings.calendar, ...calendar },
        dreams: { ...this.settings.dreams, ...dreamsPatch },
        journal: { ...this.settings.journal, ...journalPatch },
        review: { ...this.settings.review, ...reviewPatch },
        quotes: { ...this.settings.quotes, ...quotesPatch },
        weather: { ...this.settings.weather, ...weatherPatch },
        ai: {
          ...this.settings.ai,
          ...aiPatch,
          modules: { ...this.settings.ai.modules, ...aiModulesPatch },
        },
        home: homePatch ?? this.settings.home,
        year: { titles: yearTitles },
      });
      return ok(this.settings);
    }

    if (route === 'GET /reviews/pending') {
      const weekStart = this.#pendingWeek();
      return this.#reviewRecord(weekStart) === undefined
        ? ok({ weekStart })
        : { status: 204, body: null };
    }

    if (route === 'GET /reviews') {
      const year = query.get('year') ?? '';
      if (!/^\d{4}$/.test(year)) return fail(400, 'validation_error', 'Ano inválido.');
      const items = this.weeklyReviews
        .filter((item) => item.weekStart.startsWith(year))
        .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
        .map((item) => this.#reviewOutput(item));
      return ok({ items });
    }

    const reviewActionMatch = /^\/reviews\/([^/]+)\/(complete|skip|summary)$/.exec(path);
    if (reviewActionMatch !== null) {
      const weekStart = reviewActionMatch[1] ?? '';
      const action = reviewActionMatch[2] ?? '';
      if (!this.#isMonday(weekStart)) {
        return fail(400, 'review_invalid_week', 'A semana começa numa segunda-feira.');
      }
      if (weekStart > this.#weekStartOf(dayOf(this.now))) {
        return fail(400, 'review_future_week', 'A semana ainda não chegou.');
      }
      if (action === 'summary') return this.#reviewSummary(weekStart);
      const existing = this.#reviewRecord(weekStart);
      if (action === 'skip') {
        const record: FakeWeeklyReviewRecord = existing ?? {
          id: this.id(),
          weekStart,
          status: 'skipped',
          pageId: null,
          answers: {},
          highlight: null,
          completedAt: null,
          revision: 0,
        };
        record.status = 'skipped';
        record.pageId = null;
        record.answers = {};
        record.highlight = null;
        record.completedAt = null;
        record.revision += 1;
        if (existing === undefined) this.weeklyReviews.push(record);
        this.log('update', 'review_skip', weekStart, 'Revisão pulada');
        return ok(this.#reviewOutput(record));
      }
      const parsed = reviewCompleteInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Revisão inválida.');
      const record: FakeWeeklyReviewRecord = existing ?? {
        id: this.id(),
        weekStart,
        status: 'done',
        pageId: null,
        answers: {},
        highlight: null,
        completedAt: null,
        revision: 0,
      };
      const limit = this.#applyReviewFocus(weekStart, [
        ...parsed.data.keepFocus,
        ...parsed.data.newFocus,
      ]);
      if (limit !== null) return limit;
      const answers: Record<string, string> = {};
      for (const [id, answer] of Object.entries(parsed.data.answers)) {
        answers[id] = answer;
      }
      record.status = 'done';
      record.answers = answers;
      const highlightAnswer = answers['highlight'];
      record.highlight =
        highlightAnswer === undefined || highlightAnswer.trim() === '' ? null : highlightAnswer;
      record.completedAt = this.now;
      record.revision += 1;
      if (existing === undefined) this.weeklyReviews.push(record);
      this.#upsertReviewNote(record);
      this.log('update', 'review_complete', record.id, 'Revisão concluída');
      return ok(this.#reviewOutput(record));
    }

    const reviewMatch = /^\/reviews\/([^/]+)$/.exec(path);
    if (reviewMatch !== null && method === 'GET') {
      const weekStart = reviewMatch[1] ?? '';
      if (!this.#isMonday(weekStart)) {
        return fail(400, 'review_invalid_week', 'A semana começa numa segunda-feira.');
      }
      if (weekStart > this.#weekStartOf(dayOf(this.now))) {
        return fail(400, 'review_future_week', 'A semana ainda não chegou.');
      }
      const record = this.#reviewRecord(weekStart);
      if (record === undefined) return fail(404, 'not_found', 'Revisão não encontrada.');
      return ok(this.#reviewOutput(record));
    }

    const areaPanelMatch = /^\/life-areas\/([^/]+)\/panel$/.exec(path);
    if (areaPanelMatch !== null && method === 'GET') {
      return this.#lifeAreaPanel(areaPanelMatch[1] ?? '');
    }

    const yearMatch = /^\/year\/(\d{4})$/.exec(path);
    if (yearMatch !== null && method === 'GET') {
      return this.#yearSummary(Number(yearMatch[1]));
    }

    if (route === 'GET /weather/places') {
      const q = (query.get('q') ?? '').trim();
      if (q.length < 2 || q.length > 80) {
        return fail(400, 'validation_error', 'Busque com 2 a 80 caracteres.');
      }
      if (!this.settings.online.enabled) {
        return fail(503, 'online_disabled', 'Os recursos online estão desligados.');
      }
      return ok({ items: this.#weatherSearchPlaces(q) });
    }

    if (route === 'GET /weather') {
      const city = this.settings.weather.city;
      if (city === null) return { status: 204, body: null };
      const latitude = Math.round(city.latitude * 100);
      const longitude = Math.round(city.longitude * 100);
      const cache = this.weatherCache;
      const matches =
        cache !== null && cache.latitude === latitude && cache.longitude === longitude;
      if (!this.settings.online.enabled) {
        if (!matches) return { status: 204, body: null };
        return ok(this.#weatherPayload(city, cache.fetchedAt, true));
      }
      const oneHour = 60 * 60 * 1_000;
      if (matches && this.now - cache.fetchedAt < oneHour) {
        return ok(this.#weatherPayload(city, cache.fetchedAt, false));
      }
      this.weatherCache = { latitude, longitude, city, fetchedAt: this.now };
      return ok(this.#weatherPayload(city, this.now, false));
    }

    if (route === 'GET /quotes') {
      const items = this.quotes
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
        .map((item) => ({
          id: item.id,
          text: item.text,
          author: item.author,
          position: item.position,
        }));
      return ok({ items });
    }

    if (route === 'POST /quotes') {
      const parsed = quoteCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Frase inválida.');
      const alive = this.quotes.filter((item) => item.deletedAt === null);
      if (alive.length >= LIMITS.quotes) {
        return fail(400, 'validation_error', 'Teto de frases atingido.');
      }
      const record: FakeQuoteRecord = {
        id: this.id(),
        text: parsed.data.text,
        author: parsed.data.author ?? null,
        position: alive.length,
        deletedAt: null,
      };
      this.quotes.push(record);
      return ok(
        {
          id: record.id,
          text: record.text,
          author: record.author,
          position: record.position,
        },
        201,
      );
    }

    if (route === 'PUT /quotes/order') {
      const parsed = quoteOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de frases inválida.');
      const alive = this.quotes.filter((item) => item.deletedAt === null);
      if (
        parsed.data.ids.length !== alive.length ||
        alive.some((item) => !parsed.data.ids.includes(item.id))
      ) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as frases.');
      }
      for (const [position, id] of parsed.data.ids.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      return ok({
        items: [...alive]
          .sort((a, b) => a.position - b.position)
          .map((item) => ({
            id: item.id,
            text: item.text,
            author: item.author,
            position: item.position,
          })),
      });
    }

    if (route === 'GET /quotes/today') {
      const own = this.quotes
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
        .map((item) => ({
          id: item.id,
          text: item.text,
          author: item.author,
          position: item.position,
        }));
      const source = this.settings.quotes.builtIn ? [...own, ...FAKE_BUILTIN_QUOTES] : own;
      if (source.length === 0) return { status: 204, body: null };
      const index = quoteHash(`${FAKE_USER_ID}:${dayOf(this.now)}`) % source.length;
      return ok(source[index]);
    }

    const quoteMatch = /^\/quotes\/([^/]+)$/.exec(path);
    if (quoteMatch !== null) {
      const id = quoteMatch[1] ?? '';
      const record = this.quotes.find((item) => item.id === id && item.deletedAt === null);
      if (!record) return fail(404, 'not_found', 'Frase não encontrada.');
      if (method === 'PATCH') {
        const parsed = quoteUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Frase inválida.');
        if (parsed.data.text !== undefined) record.text = parsed.data.text;
        if (parsed.data.author !== undefined) record.author = parsed.data.author;
        return ok({
          id: record.id,
          text: record.text,
          author: record.author,
          position: record.position,
        });
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        return ok({ ok: true });
      }
    }

    if (route === 'GET /home/finance') return this.#homeFinance();
    if (route === 'GET /home/goals') return this.#homeGoals();

    if (route === 'GET /journal') {
      const month = query.get('month') ?? '';
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        return fail(400, 'validation_error', 'Mês inválido.');
      }
      const items = this.journalDays
        .filter((item) => item.day.startsWith(month))
        .sort((a, b) => a.day.localeCompare(b.day))
        .map((item) => this.#journalOutput(item.day, item));
      return ok({ items });
    }

    const journalOpenMatch = /^\/journal\/([^/]+)\/open$/.exec(path);
    if (journalOpenMatch !== null && method === 'POST') {
      const day = journalOpenMatch[1] ?? '';
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      if (day > dayOf(this.now)) {
        return fail(400, 'journal_future_day', 'O diário do futuro ainda não existe.');
      }
      const collection = this.#ensureSpecialPage('journal', 'Diário');
      const record = this.#ensureJournalRecord(day);
      const linked = record.pageId === null ? undefined : this.#alive(record.pageId);
      if (linked !== undefined) return ok({ pageId: linked.id, day });
      const created = this.addPage(`Diário: ${this.#longDay(day)}`, {
        parentId: collection.id,
      });
      record.pageId = created.id;
      record.updatedAt = this.now;
      this.log('create', 'journal_open', created.id, 'Diário aberto');
      return ok({ pageId: created.id, day }, 201);
    }

    const journalSummaryMatch = /^\/journal\/([^/]+)\/summary$/.exec(path);
    if (journalSummaryMatch !== null && method === 'GET') {
      const day = journalSummaryMatch[1] ?? '';
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      return this.#journalSummary(day);
    }

    const journalDayMatch = /^\/journal\/([^/]+)$/.exec(path);
    if (journalDayMatch !== null) {
      const day = journalDayMatch[1] ?? '';
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      if (method === 'GET') {
        return ok(this.#journalOutput(day, this.#journalRecord(day)));
      }
      if (method === 'PUT') {
        const parsed = journalDayUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Diário inválido.');
        if (day > dayOf(this.now)) {
          return fail(400, 'journal_future_day', 'O diário do futuro ainda não existe.');
        }
        const record = this.#ensureJournalRecord(day);
        if (parsed.data.mood !== undefined) record.mood = parsed.data.mood;
        if (parsed.data.starred !== undefined) record.starred = parsed.data.starred;
        if (parsed.data.highlight !== undefined) record.highlight = parsed.data.highlight;
        record.updatedAt = this.now;
        if (parsed.data.starred === true || parsed.data.highlight !== undefined) {
          this.log('update', 'journal_star', record.id, 'Destaque do dia');
        }
        return ok(this.#journalOutput(day, record));
      }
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

    if (route === 'GET /pages') {
      const parentId = query.get('parentId');
      if (parentId !== null && !this.#alive(parentId)) {
        return fail(404, 'not_found', 'Página mãe não encontrada.');
      }
      const items = this.pages
        .filter(
          (page) => page.deletedAt === null && page.cupolaId === null && page.parentId === parentId,
        )
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/favorites') {
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.cupolaId === null && page.isFavorite)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/recent') {
      const limit = Math.max(1, Number(query.get('limit') ?? '20'));
      const items = this.pages
        .filter(
          (page) =>
            page.deletedAt === null && page.cupolaId === null && page.contentUpdatedAt !== null,
        )
        .sort((a, b) => (b.contentUpdatedAt ?? 0) - (a.contentUpdatedAt ?? 0))
        .slice(0, limit)
        .map((page) => this.#summary(page));
      return ok({ items, nextCursor: null });
    }
    if (route === 'GET /pages/inbox') {
      const items = this.pages
        .filter(
          (page) => page.deletedAt === null && page.cupolaId === null && page.inboxedAt !== null,
        )
        .sort((a, b) => (b.inboxedAt ?? 0) - (a.inboxedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/trash') {
      const items = this.pages
        .filter((page) => page.deletedAt !== null && page.cupolaId === null)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/graph') {
      const taggedId = query.get('tagId');
      if (taggedId !== null) {
        return ok({ nodes: [], edges: [], truncated: false });
      }
      const aliveIds = new Set(
        this.pages
          .filter((page) => page.deletedAt === null && page.cupolaId === null)
          .map((page) => page.id),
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
      const cupolaId = query.get('cupolaId');
      const items: PageLinkTarget[] = this.pages
        .filter(
          (page) =>
            page.deletedAt === null &&
            term !== '' &&
            noteTitleKey(page.title).includes(term) &&
            (cupolaId === null ? page.cupolaId === null : page.cupolaId === cupolaId),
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
      const trashed = this.pages.filter(
        (page) => page.deletedAt !== null && page.cupolaId === null,
      );
      const idsSet = new Set(trashed.map((page) => page.id));
      const links = this.noteLinks.filter(
        (link) =>
          idsSet.has(link.sourceId) || (link.targetId !== null && idsSet.has(link.targetId)),
      ).length;
      this.pages = this.pages.filter((page) => page.deletedAt === null || page.cupolaId !== null);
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

    const versionSessionEndMatch = /^\/pages\/([^/]+)\/versions\/session-end$/.exec(path);
    if (versionSessionEndMatch && method === 'POST') {
      const pageId = versionSessionEndMatch[1];
      const record = pageId === undefined ? undefined : this.#alive(pageId);
      if (!pageId || !record) return fail(404, 'not_found', 'Página não encontrada.');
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
      const transactionIdValue = form.get('transactionId');
      const transactionId = typeof transactionIdValue === 'string' ? transactionIdValue : null;
      if (pageId !== null && transactionId !== null) {
        return fail(
          400,
          'validation_error',
          'O arquivo entra em uma nota ou em um lançamento, não nos dois.',
        );
      }
      if (transactionId !== null) {
        if (!this.#financeTransactionRecord(transactionId)) {
          return fail(404, 'not_found', 'Lançamento não encontrado.');
        }
        const used = this.financeAttachments.filter(
          (item) => item.transactionId === transactionId,
        ).length;
        if (used >= LIMITS.financeAttachmentsPerTransaction) {
          return fail(409, 'conflict', 'Teto de anexos do lançamento atingido.');
        }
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
      if (transactionId !== null) {
        this.financeAttachments.push({ fileId: meta.id, transactionId });
      }
      return ok(meta, 201);
    }

    const pageMentionsMatch = /^\/pages\/([^/]+)\/mentions$/.exec(path);
    if (pageMentionsMatch && method === 'GET') {
      const id = pageMentionsMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const items: PersonMentionResolved[] = this.#mentionRefsOf(record.doc)
        .slice(0, LIMITS.personMentionsPerPage)
        .map((ref) => {
          const person = this.#alivePerson(ref.personId);
          return person === undefined
            ? {
                personId: ref.personId,
                name: ref.name,
                photoFileId: null,
                deleted: true,
              }
            : {
                personId: person.id,
                name: person.name,
                photoFileId: person.photoFileId,
                deleted: false,
              };
        });
      return ok({ items });
    }

    const pageAttachedMatch = /^\/pages\/([^/]+)\/attached$/.exec(path);
    if (pageAttachedMatch && method === 'GET') {
      const id = pageAttachedMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const linkedProject = this.projects.find(
        (item) => item.deletedAt === null && item.pageId === record.id,
      );
      const mentionedDreams = new Set(this.#dreamMentionIds(record.doc));
      for (const dream of this.dreams) {
        if (dream.deletedAt === null && dream.pageId === record.id) mentionedDreams.add(dream.id);
      }
      return ok({
        dreams: [...mentionedDreams]
          .flatMap((dreamId) => {
            const dream = this.dreams.find(
              (item) =>
                item.id === dreamId &&
                item.deletedAt === null &&
                this.#dreamBoardReadable(item.cupolaId),
            );
            return dream === undefined ? [] : [{ id: dream.id, title: dream.title }];
          })
          .slice(0, PAGE_ATTACHED_LIMIT),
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
        project:
          linkedProject === undefined
            ? null
            : {
                id: linkedProject.id,
                cupolaId: linkedProject.cupolaId,
                name: linkedProject.name,
                palette: linkedProject.palette,
              },
      });
    }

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
      if (stored.deletedAt !== null) return fail(404, 'not_found', 'Página não encontrada.');
      const record = stored;
      if (method === 'GET') return ok(this.#detail(record));
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        const cupolaValue = body['cupolaId'];
        if (cupolaValue !== undefined) {
          if (cupolaValue !== null && typeof cupolaValue !== 'string') {
            return fail(400, 'validation_error', 'Cúpula inválida.');
          }
          const mother = this.specialPages.find((item) => item.pageId === record.id);
          const journalLinked = this.journalDays.some((item) => item.pageId === record.id);
          const reviewLinked = this.weeklyReviews.some((item) => item.pageId === record.id);
          if (mother !== undefined || journalLinked || reviewLinked) {
            return fail(400, 'special_page_personal', 'Diário e revisões são sempre pessoais.');
          }
          record.cupolaId = cupolaValue;
        }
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

    if (route === 'GET /circles') {
      const items = this.circles
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((item) => this.#circleOutput(item));
      return ok({ items });
    }

    if (route === 'POST /circles') {
      const parsed = circleCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Círculo inválido.');
      const alive = this.circles.filter((item) => item.deletedAt === null);
      if (alive.length >= LIMITS.circles)
        return fail(409, 'conflict', 'Teto de círculos atingido.');
      const key = noteTitleKey(parsed.data.name);
      if (alive.some((item) => item.nameKey === key)) {
        return fail(409, 'conflict', 'Já existe um círculo com esse nome.');
      }
      const created = this.addCircle(parsed.data.name, { palette: parsed.data.palette });
      return ok(created, 201);
    }

    if (route === 'PUT /circles/order') {
      const parsed = circleOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de círculos inválida.');
      const alive = this.circles.filter((item) => item.deletedAt === null);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todos os círculos.');
      }
      for (const [position, id] of ids.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      return ok({
        items: ids.flatMap((id) => {
          const record = alive.find((item) => item.id === id);
          return record === undefined ? [] : [this.#circleOutput(record)];
        }),
      });
    }

    const circleMatch = /^\/circles\/([^/]+)$/.exec(path);
    if (circleMatch !== null) {
      const circle = circleMatch[1] === undefined ? undefined : this.#aliveCircle(circleMatch[1]);
      if (!circle) return fail(404, 'not_found', 'Círculo não encontrado.');
      if (method === 'PATCH') {
        const parsed = circleUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Círculo inválido.');
        if (parsed.data.baseRevision !== circle.revision) {
          return failWithDetails(409, 'conflict', 'O círculo mudou em outra aba.', {
            currentRevision: circle.revision,
            updatedAt: circle.updatedAt,
          });
        }
        if (parsed.data.name !== undefined) {
          const key = noteTitleKey(parsed.data.name);
          const duplicate = this.circles.some(
            (item) => item.id !== circle.id && item.deletedAt === null && item.nameKey === key,
          );
          if (duplicate) return fail(409, 'conflict', 'Já existe um círculo com esse nome.');
          circle.name = parsed.data.name;
          circle.nameKey = key;
        }
        if (parsed.data.palette !== undefined) circle.palette = parsed.data.palette;
        circle.revision += 1;
        circle.updatedAt = this.now;
        return ok(this.#circleOutput(circle));
      }
      if (method === 'DELETE') {
        const personCount = this.personCircles.filter(
          (item) => item.circleId === circle.id && item.deletedAt === null,
        ).length;
        const unlinked = this.personCircles.filter(
          (item) => item.circleId === circle.id && item.deletedAt === null,
        );
        for (const link of unlinked) link.deletedAt = this.now;
        circle.deletedAt = this.now;
        circle.updatedAt = this.now;
        this.#logPersonUndo('delete', 'circle_delete', circle.id, 'Círculo apagado', () => {
          circle.deletedAt = null;
          circle.updatedAt = this.now;
          for (const link of unlinked) link.deletedAt = null;
        });
        return ok({ ok: true, personCount });
      }
    }

    if (route === 'GET /people') {
      const raw: Record<string, unknown> = {};
      for (const key of ['q', 'circleId', 'tagId', 'areaId', 'cadence', 'sort', 'cursor']) {
        const value = query.get(key);
        if (value !== null) raw[key] = value;
      }
      const limit = query.get('limit');
      if (limit !== null) raw['limit'] = limit;
      const parsed = peopleListQuerySchema.safeParse(raw);
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de pessoas inválido.');
      const data = parsed.data;
      const items = this.#peopleMatching(data);
      if (data.sort === 'lastContact') {
        items.sort(
          (a, b) =>
            (this.#lastContactDay(b.id) ?? '').localeCompare(this.#lastContactDay(a.id) ?? '') ||
            a.nameKey.localeCompare(b.nameKey),
        );
      } else if (data.sort === 'due') {
        items.sort(
          (a, b) =>
            (this.#cadenceOf(a).nextDueDay ?? '9999-12-31').localeCompare(
              this.#cadenceOf(b).nextDueDay ?? '9999-12-31',
            ) || a.nameKey.localeCompare(b.nameKey),
        );
      } else {
        items.sort((a, b) => a.nameKey.localeCompare(b.nameKey) || a.id.localeCompare(b.id));
      }
      const summaries = items.map((item) => this.#personSummary(item));
      return ok(paginate(summaries, query));
    }

    if (route === 'GET /people/overview') {
      const today = dayOf(this.now);
      const birthdays = this.#peopleMatching({})
        .flatMap((person) => {
          const next = this.#nextBirthdayOf(person);
          if (next === null) return [];
          const daysUntil = daysBetween(today, next.occurrenceDay);
          if (daysUntil < 0 || daysUntil > 30) return [];
          return [
            {
              personId: person.id,
              name: person.name,
              photoFileId: person.photoFileId,
              day: next.day,
              age: person.birthYear === null ? null : next.year - person.birthYear,
              daysUntil,
            },
          ];
        })
        .sort((a, b) => a.daysUntil - b.daysUntil || a.name.localeCompare(b.name))
        .slice(0, 3);
      const toContact = this.#peopleMatching({})
        .filter((person) => this.#cadenceOf(person).isDue)
        .sort(
          (a, b) =>
            (this.#cadenceOf(a).nextDueDay ?? '').localeCompare(
              this.#cadenceOf(b).nextDueDay ?? '',
            ) || a.nameKey.localeCompare(b.nameKey),
        )
        .slice(0, 3)
        .map((person) => {
          const nextDueDay = this.#cadenceOf(person).nextDueDay ?? today;
          return {
            personId: person.id,
            name: person.name,
            photoFileId: person.photoFileId,
            lastContactDay: this.#lastContactDay(person.id),
            nextDueDay,
            daysOverdue: Math.max(0, daysBetween(nextDueDay, today)),
          };
        });
      return ok({ birthdays, toContact });
    }

    if (route === 'GET /people/to-contact') {
      const items = this.#peopleMatching({})
        .filter((person) => this.#cadenceOf(person).isDue)
        .sort(
          (a, b) =>
            (this.#cadenceOf(a).nextDueDay ?? '').localeCompare(
              this.#cadenceOf(b).nextDueDay ?? '',
            ) || a.nameKey.localeCompare(b.nameKey),
        )
        .map((person) => this.#personSummary(person));
      return ok({ items, nextCursor: null });
    }

    if (route === 'GET /people/birthdays') {
      const month = Number(query.get('month'));
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        return fail(400, 'validation_error', 'Mês inválido.');
      }
      const items = this.#peopleMatching({})
        .filter((person) => person.birthMonth === month)
        .flatMap((person) => {
          const next = this.#nextBirthdayOf(person);
          if (next === null) return [];
          return [
            {
              personId: person.id,
              name: person.name,
              photoFileId: person.photoFileId,
              day: next.day,
              age: person.birthYear === null ? null : next.year - person.birthYear,
            },
          ];
        })
        .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));
      return ok({ month, items });
    }

    if (route === 'GET /people/mention-targets') {
      const term = (query.get('q') ?? '').trim();
      if (term === '') return fail(400, 'validation_error', 'Digite o que procurar.');
      const limit = Math.min(8, Math.max(1, Number(query.get('limit') ?? '8')));
      const key = noteTitleKey(term);
      const items = this.#peopleMatching({})
        .filter(
          (person) =>
            noteTitleKey(person.name).includes(key) ||
            noteTitleKey(person.nickname ?? '').includes(key),
        )
        .sort((a, b) => a.nameKey.localeCompare(b.nameKey))
        .slice(0, limit)
        .map((person) => ({
          id: person.id,
          name: person.name,
          nickname: person.nickname,
          photoFileId: person.photoFileId,
        }));
      return ok({ items });
    }

    const personCollectionMatch =
      /^\/people\/([^/]+)\/(impact|notes|tasks|events|interactions|dates)$/.exec(path);
    if (personCollectionMatch !== null && method === 'GET') {
      const personId = personCollectionMatch[1] ?? '';
      const collection = personCollectionMatch[2];
      const person = this.#alivePerson(personId);
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');

      if (collection === 'impact') {
        const counters = this.#personCounters(person.id);
        return ok({
          mentions: counters.mentions,
          notes: counters.notes,
          events: counters.events,
          tasks: counters.tasks,
          interactions: counters.interactions,
        });
      }

      if (collection === 'dates') {
        return ok({ items: this.#personDatesOf(person.id) });
      }

      if (collection === 'interactions') {
        const manual: PersonInteraction[] = this.personInteractions
          .filter((item) => item.personId === person.id && item.deletedAt === null)
          .map((item) => this.#manualInteraction(item));
        const derived: PersonInteraction[] = this.#derivedMeetings(person.id).map((item) => ({
          id: item.event.id,
          derived: true,
          eventId: item.event.id,
          kind: 'meeting',
          occurredOn: item.day,
          summary: item.event.title,
        }));
        const items = [...manual, ...derived].sort(
          (a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.id.localeCompare(a.id),
        );
        return ok(paginate(items, query));
      }

      if (collection === 'tasks') {
        const status = query.get('status') ?? 'all';
        if (status !== 'open' && status !== 'all') {
          return fail(400, 'validation_error', 'Filtro de tarefas inválido.');
        }
        const items = this.#aliveTasksOfPerson(person.id)
          .filter((item) => status === 'all' || item.status === 'open')
          .sort(
            (a, b) =>
              (dueOf(a) ?? Number.MAX_SAFE_INTEGER) - (dueOf(b) ?? Number.MAX_SAFE_INTEGER) ||
              a.position - b.position ||
              a.id.localeCompare(b.id),
          )
          .map((item) => ({
            ...this.#taskSummary(item),
            parentTitle:
              item.parentId === null ? null : (this.#aliveTask(item.parentId)?.title ?? null),
          }));
        return ok(paginate(items, query));
      }

      if (collection === 'events') {
        const from = Number(query.get('from') ?? '');
        const to = Number(query.get('to') ?? '');
        if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from) {
          return fail(400, 'validation_error', 'Intervalo inválido.');
        }
        if (to - from > 62 * DAY_MS) {
          return fail(400, 'validation_error', 'A janela de eventos passa de 62 dias.');
        }
        const items = this.#aliveEventsOfPerson(person.id)
          .filter((event) => event.startAt < to && (event.rrule !== null || event.endAt > from))
          .sort((a, b) => a.startAt - b.startAt || a.id.localeCompare(b.id))
          .map((event) => this.#eventSummary(event));
        return ok({ items });
      }

      const notes = this.#pagesMentioning(person.id);
      const items = notes.map((page) => ({
        linkId: this.#mentionLinkId(page.id, person.id),
        pageId: page.id,
        title: page.title,
        icon: page.icon,
        updatedAt: page.updatedAt,
      }));
      return ok(paginate(items, query));
    }

    if (route === 'POST /people/imports') {
      const parsed = peopleImportCommitInputSchema.safeParse(body);
      if (!parsed.success)
        return fail(400, 'validation_error', 'Confirmação de importação inválida.');
      const preview = this.#peoplePreviews.get(parsed.data.previewToken);
      if (preview === undefined) {
        return this.#consumedPeoplePreviews.has(parsed.data.previewToken)
          ? fail(409, 'invalid_state', 'A prévia expirou. Envie o arquivo de novo.')
          : fail(404, 'not_found', 'Prévia não encontrada.');
      }
      const includeByLine = new Map(
        parsed.data.rows.map((row) => [row.line, row.include] as const),
      );
      const seen = {
        emails: new Map<string, { line: number }>(),
        phones: new Map<string, { line: number }>(),
        names: new Map<string, { line: number }>(),
      };
      const batch: FakePersonImportBatchRecord = {
        id: this.id(),
        fileName: preview.fileName,
        contactCount: preview.rows.length,
        importedCount: 0,
        duplicateCount: 0,
        skippedCount: 0,
        createdAt: this.now,
        deletedAt: null,
      };
      for (const row of preview.rows) {
        const classification = this.#classifyVCard(
          { name: row.name, emails: row.emails, phones: row.phones },
          seen,
        );
        for (const email of row.emails) {
          seen.emails.set(email.trim().toLowerCase(), { line: row.line });
        }
        for (const phone of row.phones) {
          seen.phones.set(phone.replace(/\D/g, ''), { line: row.line });
        }
        if ((row.name ?? '').trim() !== '')
          seen.names.set(noteTitleKey(row.name ?? ''), { line: row.line });
        if (classification.duplicate !== 'none') batch.duplicateCount += 1;
        if (includeByLine.get(row.line) !== true || row.error !== null) continue;
        if ((row.name ?? '').trim() === '') continue;
        this.addPerson(row.name ?? '', {
          nickname: row.nickname,
          company: row.company,
          birthMonth: row.birthday?.month ?? null,
          birthDay: row.birthday?.day ?? null,
          birthYear: row.birthday?.year ?? null,
          emails: row.emails.map((address) => ({ label: 'Pessoal', address })),
          phones: row.phones.map((number) => ({ label: 'Celular', number })),
          importBatchId: batch.id,
        });
        batch.importedCount += 1;
      }
      batch.skippedCount = batch.contactCount - batch.importedCount;
      this.personImportBatches.push(batch);
      this.#peoplePreviews.delete(parsed.data.previewToken);
      this.#consumedPeoplePreviews.add(parsed.data.previewToken);
      return ok(
        {
          id: batch.id,
          fileName: batch.fileName,
          contactCount: batch.contactCount,
          importedCount: batch.importedCount,
          duplicateCount: batch.duplicateCount,
          skippedCount: batch.skippedCount,
          createdAt: batch.createdAt,
        },
        201,
      );
    }

    const peopleImportMatch = /^\/people\/imports\/([^/]+)$/.exec(path);
    if (peopleImportMatch !== null && method === 'DELETE') {
      const batch = this.personImportBatches.find(
        (item) => item.id === peopleImportMatch[1] && item.deletedAt === null,
      );
      if (batch === undefined) return fail(404, 'not_found', 'Lote não encontrado.');
      batch.deletedAt = this.now;
      for (const person of this.people) {
        if (person.importBatchId === batch.id && person.deletedAt === null) {
          person.deletedAt = this.now;
          person.updatedAt = this.now;
        }
      }
      return ok({ ok: true });
    }

    if (/^\/people\/export\.vcf$/.test(path) && method === 'GET') {
      const photos = query.get('photos') !== '0';
      const filters: {
        circleId?: string;
        tagId?: string;
        areaId?: string;
      } = {};
      const circleId = query.get('circleId');
      const tagId = query.get('tagId');
      const areaId = query.get('areaId');
      if (circleId !== null) filters.circleId = circleId;
      if (tagId !== null) filters.tagId = tagId;
      if (areaId !== null) filters.areaId = areaId;
      const selected = this.#peopleMatching(filters).sort(
        (a, b) => a.nameKey.localeCompare(b.nameKey) || a.id.localeCompare(b.id),
      );
      if (selected.length > LIMITS.peopleExportPeople) {
        return fail(409, 'conflict', 'Use um filtro ou exporte sem fotos.');
      }
      const escape = (value: string): string =>
        value
          .replace(/\\/g, '\\\\')
          .replace(/\r/g, '')
          .replace(/\n/g, '\\n')
          .replace(/;/g, '\\;')
          .replace(/,/g, '\\,');
      const pad = (value: number): string => String(value).padStart(2, '0');
      const lines: string[] = [];
      for (const person of selected) {
        lines.push('BEGIN:VCARD', 'VERSION:3.0');
        lines.push(`FN:${escape(person.name)}`);
        lines.push(`N:${escape(person.name)};;;;`);
        if (person.nickname !== null) lines.push(`NICKNAME:${escape(person.nickname)}`);
        if (person.birthMonth !== null && person.birthDay !== null) {
          lines.push(
            `BDAY:${
              person.birthYear === null
                ? `--${pad(person.birthMonth)}${pad(person.birthDay)}`
                : `${String(person.birthYear)}-${pad(person.birthMonth)}-${pad(person.birthDay)}`
            }`,
          );
        }
        for (const email of this.personEmails.filter(
          (item) => item.personId === person.id && item.deletedAt === null,
        )) {
          lines.push(`EMAIL;TYPE=${escape(email.label)}:${escape(email.address)}`);
        }
        for (const phone of this.personPhones.filter(
          (item) => item.personId === person.id && item.deletedAt === null,
        )) {
          lines.push(`TEL;TYPE=${escape(phone.label)}:${escape(phone.number)}`);
        }
        if (person.company !== null) lines.push(`ORG:${escape(person.company)}`);
        if (person.role !== null) lines.push(`TITLE:${escape(person.role)}`);
        for (const link of this.personLinks.filter(
          (item) => item.personId === person.id && item.deletedAt === null,
        )) {
          lines.push(`URL;TYPE=${escape(link.label)}:${escape(link.url)}`);
        }
        if (person.metWhere !== null) lines.push(`NOTE:${escape(person.metWhere)}`);
        if (photos && person.photoFileId !== null) {
          lines.push('PHOTO;ENCODING=b;TYPE=PNG:iVBORw0KGgo=');
        }
        lines.push('END:VCARD');
      }
      return {
        status: 200,
        body: null,
        headers: {
          'Content-Disposition': 'attachment; filename="pessoas.vcf"',
        },
        raw: { text: `${lines.join('\r\n')}\r\n`, contentType: 'text/vcard; charset=utf-8' },
      };
    }

    const personMatch = /^\/people\/([^/]+)$/.exec(path);
    if (personMatch !== null && method === 'GET') {
      const personId = personMatch[1] ?? '';
      const person = this.#alivePerson(personId);
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      return ok(this.#personDetail(person));
    }

    if (route === 'POST /people') {
      const parsed = personCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pessoa inválida.');
      const data = parsed.data;
      if (data.circleIds !== undefined) {
        for (const circleId of data.circleIds) {
          if (this.#aliveCircle(circleId) === undefined) {
            return fail(404, 'not_found', 'Círculo não encontrado.');
          }
        }
      }
      if (data.pageId !== undefined && data.pageId !== null) {
        const page = this.#alive(data.pageId);
        if (page === undefined) return fail(404, 'not_found', 'Página não encontrada.');
        const taken = this.#pageTakenByPerson(page.id);
        if (page.cupolaId !== null || taken) {
          return fail(409, 'conflict', 'A página já está ligada a outra pessoa.');
        }
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      const created = this.addPerson(data.name, {
        nickname: data.nickname ?? null,
        company: data.company ?? null,
        role: data.role ?? null,
        metWhere: data.metWhere ?? null,
        birthMonth: data.birthday?.month ?? null,
        birthDay: data.birthday?.day ?? null,
        birthYear: data.birthday?.year ?? null,
        emails: data.emails ?? [],
        phones: data.phones ?? [],
        links: data.links ?? [],
        circleIds: data.circleIds ?? [],
        tagIds: data.tagIds ?? [],
        lifeAreaId: data.lifeAreaId ?? null,
        pageId: data.pageId ?? null,
        remindDaysBefore: data.remindDaysBefore ?? 3,
        contactEveryDays: data.contactEveryDays ?? null,
        cadenceStartedDay:
          data.contactEveryDays === null || data.contactEveryDays === undefined
            ? null
            : dayOf(this.now),
      });
      for (const date of data.dates ?? []) {
        this.personDates.push({
          id: this.id(),
          personId: created.id,
          label: date.label,
          month: date.month,
          day: date.day,
          year: date.year ?? null,
          yearly: date.yearly,
          revision: 1,
          deletedAt: null,
        });
      }
      const record = this.people.find((item) => item.id === created.id);
      if (record === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      return ok(this.#personDetail(record), 201);
    }

    const personActionMatch = /^\/people\/([^/]+)\/(photo|contact|snooze|cadence|note)$/.exec(path);
    if (personActionMatch !== null) {
      const personId = personActionMatch[1] ?? '';
      const action = personActionMatch[2];
      const person = this.#alivePerson(personId);
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');

      const expectRevision = (revision: number): Reply | null =>
        revision === person.revision
          ? null
          : failWithDetails(409, 'conflict', 'A pessoa mudou em outra aba.', {
              currentRevision: person.revision,
              updatedAt: person.updatedAt,
            });

      if (action === 'photo' && method === 'PUT') {
        const form = requestBody instanceof FormData ? requestBody : null;
        if (form === null) return fail(400, 'validation_error', 'Envie multipart/form-data.');
        const file = form.get('file');
        if (!(file instanceof File)) {
          return fail(400, 'validation_error', 'Envie exatamente um arquivo no campo "file".');
        }
        const revision = Number(form.get('baseRevision'));
        const conflict = expectRevision(revision);
        if (conflict !== null) return conflict;
        if (file.size > PERSON_PHOTO_MAX_BYTES) {
          return fail(413, 'payload_too_large', 'A foto passa de 5 MB.');
        }
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          return fail(400, 'validation_error', 'A foto precisa ser PNG, JPG ou WEBP.');
        }
        const meta: FileMeta = {
          id: this.id(),
          mime: file.type,
          size: file.size,
          sha256: 'a'.repeat(64),
          originalName: file.name,
          safeName: file.name.replace(/[^\w.\- ]/g, '_'),
          disposition: 'inline',
          width: 512,
          height: 512,
          createdAt: this.now,
          updatedAt: this.now,
        };
        this.files.push(meta);
        const previousPhoto = person.photoFileId;
        person.photoFileId = meta.id;
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo('update', 'person_photo', person.id, 'Foto atualizada', () => {
          person.photoFileId = previousPhoto;
        });
        return ok(this.#personDetail(person));
      }

      if (action === 'photo' && method === 'DELETE') {
        const revision = Number(query.get('baseRevision'));
        const conflict = expectRevision(revision);
        if (conflict !== null) return conflict;
        const previousPhoto = person.photoFileId;
        person.photoFileId = null;
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo('delete', 'person_photo', person.id, 'Foto removida', () => {
          person.photoFileId = previousPhoto;
        });
        return ok(this.#personDetail(person));
      }

      if (action === 'contact' && method === 'POST') {
        const createdInteraction: FakePersonInteractionRecord = {
          id: this.id(),
          personId: person.id,
          kind: 'other',
          occurredOn: dayOf(this.now),
          summary: 'Já falei',
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
        };
        this.personInteractions.push(createdInteraction);
        const previousSnooze = person.contactSnoozedUntil;
        person.contactSnoozedUntil = null;
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo('update', 'person_contact', person.id, 'Contato registrado', () => {
          createdInteraction.deletedAt = this.now;
          person.contactSnoozedUntil = previousSnooze;
        });
        return ok(this.#personDetail(person));
      }

      if (action === 'snooze' && method === 'POST') {
        const parsed = personSnoozeInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Adiamento inválido.');
        const today = dayOf(this.now);
        const base = this.#cadenceOf(person).nextDueDay;
        const target = shiftDay(today, parsed.data.days);
        const previousSnooze = person.contactSnoozedUntil;
        person.contactSnoozedUntil = base !== null && base > target ? base : target;
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo('update', 'person_cadence', person.id, 'Contato adiado', () => {
          person.contactSnoozedUntil = previousSnooze;
        });
        return ok(this.#personDetail(person));
      }

      if (action === 'cadence' && method === 'PUT') {
        const parsed = personCadenceInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Cadência inválida.');
        const conflict = expectRevision(parsed.data.baseRevision);
        if (conflict !== null) return conflict;
        const previousEvery = person.contactEveryDays;
        const previousStarted = person.cadenceStartedDay;
        if (parsed.data.everyDays === null) {
          person.contactEveryDays = null;
          person.cadenceStartedDay = null;
        } else {
          if (person.contactEveryDays === null) person.cadenceStartedDay = dayOf(this.now);
          person.contactEveryDays = parsed.data.everyDays;
        }
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo('update', 'person_cadence', person.id, 'Cadência alterada', () => {
          person.contactEveryDays = previousEvery;
          person.cadenceStartedDay = previousStarted;
        });
        return ok(this.#personDetail(person));
      }

      if (action === 'note' && method === 'PUT') {
        const parsed = personNoteInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Nota inválida.');
        const conflict = expectRevision(parsed.data.baseRevision);
        if (conflict !== null) return conflict;
        if (parsed.data.pageId !== null) {
          const page = this.#alive(parsed.data.pageId);
          if (page === undefined) return fail(404, 'not_found', 'Página não encontrada.');
          if (page.cupolaId !== null || this.#pageTakenByPerson(page.id, person.id)) {
            return fail(409, 'conflict', 'A página já está ligada a outra pessoa.');
          }
        }
        const beforePageId = person.pageId;
        person.pageId = parsed.data.pageId;
        person.revision += 1;
        person.updatedAt = this.now;
        this.#logPersonUndo(
          'update',
          'person_note',
          person.id,
          parsed.data.pageId === null ? 'Nota desvinculada' : 'Nota ligada',
          () => {
            person.pageId = beforePageId;
          },
        );
        return ok(this.#personDetail(person));
      }
    }

    const personInteractionMatch = /^\/people\/([^/]+)\/interactions\/([^/]+)$/.exec(path);
    if (personInteractionMatch !== null) {
      const personId = personInteractionMatch[1] ?? '';
      const interactionId = personInteractionMatch[2] ?? '';
      const person = this.#alivePerson(personId);
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const interaction = this.personInteractions.find(
        (item) =>
          item.id === interactionId && item.personId === person.id && item.deletedAt === null,
      );
      if (interaction === undefined) {
        return fail(404, 'not_found', 'Interação não encontrada.');
      }
      if (method === 'PATCH') {
        const parsed = personInteractionUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Interação inválida.');
        if (parsed.data.baseRevision !== interaction.revision) {
          return failWithDetails(409, 'conflict', 'A interação mudou em outra aba.', {
            currentRevision: interaction.revision,
            updatedAt: interaction.updatedAt,
          });
        }
        if (parsed.data.kind !== undefined) interaction.kind = parsed.data.kind;
        if (parsed.data.occurredOn !== undefined) interaction.occurredOn = parsed.data.occurredOn;
        if (parsed.data.summary !== undefined) interaction.summary = parsed.data.summary;
        interaction.revision += 1;
        interaction.updatedAt = this.now;
        return ok(this.#manualInteraction(interaction));
      }
      if (method === 'DELETE') {
        interaction.deletedAt = this.now;
        this.#logPersonUndo(
          'delete',
          'person_interaction_delete',
          interaction.id,
          'Interação apagada',
          () => {
            interaction.deletedAt = null;
          },
        );
        return ok({ ok: true });
      }
    }

    const personDateMatch = /^\/people\/([^/]+)\/dates\/([^/]+)$/.exec(path);
    if (personDateMatch !== null) {
      const personId = personDateMatch[1] ?? '';
      const dateId = personDateMatch[2] ?? '';
      const person = this.#alivePerson(personId);
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const date = this.personDates.find(
        (item) => item.id === dateId && item.personId === person.id && item.deletedAt === null,
      );
      if (date === undefined) return fail(404, 'not_found', 'Data não encontrada.');
      if (method === 'PATCH') {
        const parsed = personDateUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Data inválida.');
        if (parsed.data.baseRevision !== date.revision) {
          return failWithDetails(409, 'conflict', 'A data mudou em outra aba.', {
            currentRevision: date.revision,
            updatedAt: this.now,
          });
        }
        if (parsed.data.label !== undefined) date.label = parsed.data.label;
        if (parsed.data.month !== undefined) date.month = parsed.data.month;
        if (parsed.data.day !== undefined) date.day = parsed.data.day;
        if (parsed.data.year !== undefined) date.year = parsed.data.year;
        if (parsed.data.yearly !== undefined) date.yearly = parsed.data.yearly;
        date.revision += 1;
        return ok(this.#personDateOutput(date));
      }
      if (method === 'DELETE') {
        date.deletedAt = this.now;
        this.#logPersonUndo('delete', 'person_date_delete', date.id, 'Data apagada', () => {
          date.deletedAt = null;
        });
        return ok({ ok: true });
      }
    }

    const personDatesMatch = /^\/people\/([^/]+)\/dates$/.exec(path);
    if (personDatesMatch !== null && method === 'POST') {
      const person = this.#alivePerson(personDatesMatch[1] ?? '');
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const parsed = personDateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Data inválida.');
      if (this.#personDatesOf(person.id).length >= LIMITS.personDates) {
        return fail(409, 'conflict', 'Teto de datas atingido.');
      }
      const created: FakePersonDateRecord = {
        id: this.id(),
        personId: person.id,
        label: parsed.data.label,
        month: parsed.data.month,
        day: parsed.data.day,
        year: parsed.data.year ?? null,
        yearly: parsed.data.yearly,
        revision: 1,
        deletedAt: null,
      };
      this.personDates.push(created);
      return ok(this.#personDateOutput(created), 201);
    }

    const personInteractionsMatch = /^\/people\/([^/]+)\/interactions$/.exec(path);
    if (personInteractionsMatch !== null && method === 'POST') {
      const person = this.#alivePerson(personInteractionsMatch[1] ?? '');
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const parsed = personInteractionCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Interação inválida.');
      if (
        this.personInteractions.filter(
          (item) => item.personId === person.id && item.deletedAt === null,
        ).length >= LIMITS.personInteractions
      ) {
        return fail(409, 'conflict', 'Teto de interações atingido.');
      }
      const created: FakePersonInteractionRecord = {
        id: this.id(),
        personId: person.id,
        kind: parsed.data.kind,
        occurredOn: parsed.data.occurredOn,
        summary: parsed.data.summary,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.personInteractions.push(created);
      return ok(this.#manualInteraction(created), 201);
    }

    if (personMatch !== null && method === 'PATCH') {
      const person = this.#alivePerson(personMatch[1] ?? '');
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const parsed = personUpdateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pessoa inválida.');
      const data = parsed.data;
      if (data.baseRevision !== person.revision) {
        return failWithDetails(409, 'conflict', 'A pessoa mudou em outra aba.', {
          currentRevision: person.revision,
          updatedAt: person.updatedAt,
        });
      }
      if (data.circleIds !== undefined) {
        for (const circleId of data.circleIds) {
          if (this.#aliveCircle(circleId) === undefined) {
            return fail(404, 'not_found', 'Círculo não encontrado.');
          }
        }
      }
      if (data.pageId !== undefined && data.pageId !== null) {
        const page = this.#alive(data.pageId);
        if (page === undefined) return fail(404, 'not_found', 'Página não encontrada.');
        if (page.cupolaId !== null || this.#pageTakenByPerson(page.id, person.id)) {
          return fail(409, 'conflict', 'A página já está ligada a outra pessoa.');
        }
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((area) => area.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      if (data.name !== undefined) {
        person.name = data.name;
        person.nameKey = noteTitleKey(data.name);
      }
      if (data.nickname !== undefined) person.nickname = data.nickname;
      if (data.company !== undefined) person.company = data.company;
      if (data.role !== undefined) person.role = data.role;
      if (data.metWhere !== undefined) person.metWhere = data.metWhere;
      if (data.birthday !== undefined) {
        person.birthMonth = data.birthday?.month ?? null;
        person.birthDay = data.birthday?.day ?? null;
        person.birthYear = data.birthday?.year ?? null;
      }
      if (data.remindDaysBefore !== undefined) person.remindDaysBefore = data.remindDaysBefore;
      if (data.contactEveryDays !== undefined) {
        if (data.contactEveryDays === null) {
          person.contactEveryDays = null;
          person.cadenceStartedDay = null;
        } else {
          if (person.contactEveryDays === null) person.cadenceStartedDay = dayOf(this.now);
          person.contactEveryDays = data.contactEveryDays;
        }
      }
      if (data.lifeAreaId !== undefined) person.lifeAreaId = data.lifeAreaId;
      if (data.pageId !== undefined) person.pageId = data.pageId;
      if (data.emails !== undefined) {
        for (const item of this.personEmails) {
          if (item.personId === person.id && item.deletedAt === null) item.deletedAt = this.now;
        }
        for (const email of data.emails) {
          this.personEmails.push(this.#newPersonEmail(person.id, email));
        }
      }
      if (data.phones !== undefined) {
        for (const item of this.personPhones) {
          if (item.personId === person.id && item.deletedAt === null) item.deletedAt = this.now;
        }
        for (const phone of data.phones) {
          this.personPhones.push(this.#newPersonPhone(person.id, phone));
        }
      }
      if (data.links !== undefined) {
        for (const item of this.personLinks) {
          if (item.personId === person.id && item.deletedAt === null) item.deletedAt = this.now;
        }
        for (const link of data.links) {
          this.personLinks.push(this.#newPersonLink(person.id, link));
        }
      }
      if (data.dates !== undefined) {
        for (const item of this.personDates) {
          if (item.personId === person.id && item.deletedAt === null) item.deletedAt = this.now;
        }
        for (const date of data.dates) {
          this.personDates.push({
            id: this.id(),
            personId: person.id,
            label: date.label,
            month: date.month,
            day: date.day,
            year: date.year ?? null,
            yearly: date.yearly,
            revision: 1,
            deletedAt: null,
          });
        }
      }
      if (data.circleIds !== undefined) this.#setPersonCircles(person.id, data.circleIds);
      if (data.tagIds !== undefined) {
        this.taggings = this.taggings.filter(
          (item) => !(item.entityType === 'person' && item.entityId === person.id),
        );
        this.taggings.push({ entityType: 'person', entityId: person.id, tagIds: [...data.tagIds] });
      }
      person.revision += 1;
      person.updatedAt = this.now;
      return ok(this.#personDetail(person));
    }

    if (personMatch !== null && method === 'DELETE') {
      const person = this.#alivePerson(personMatch[1] ?? '');
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const counters = this.#personCounters(person.id);
      const previousPage = person.pageId;
      const previousPhoto = person.photoFileId;
      const aliveEmails = this.personEmails.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const alivePhones = this.personPhones.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveLinks = this.personLinks.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveCircles = this.personCircles.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveDates = this.personDates.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveInteractions = this.personInteractions.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveEventLinks = this.eventPeople.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      const aliveTaskLinks = this.taskPeople.filter(
        (item) => item.personId === person.id && item.deletedAt === null,
      );
      for (const item of this.personEmails) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.personPhones) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.personLinks) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.personCircles) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.personDates) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.personInteractions) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.eventPeople) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      for (const item of this.taskPeople) {
        if (item.personId === person.id) item.deletedAt = this.now;
      }
      person.pageId = null;
      person.photoFileId = null;
      person.deletedAt = this.now;
      person.updatedAt = this.now;
      this.#logPersonUndo('delete', 'person_delete', person.id, 'Pessoa apagada', () => {
        person.deletedAt = null;
        person.pageId = previousPage;
        person.photoFileId = previousPhoto;
        person.updatedAt = this.now;
        for (const item of aliveEmails) item.deletedAt = null;
        for (const item of alivePhones) item.deletedAt = null;
        for (const item of aliveLinks) item.deletedAt = null;
        for (const item of aliveCircles) item.deletedAt = null;
        for (const item of aliveDates) item.deletedAt = null;
        for (const item of aliveInteractions) item.deletedAt = null;
        for (const item of aliveEventLinks) item.deletedAt = null;
        for (const item of aliveTaskLinks) item.deletedAt = null;
      });
      return ok({
        ok: true,
        impact: {
          mentions: counters.mentions,
          notes: counters.notes,
          events: counters.events,
          tasks: counters.tasks,
          interactions: counters.interactions,
        },
      });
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

    const aiReply = this.#ai(method, path, query, body);
    if (aiReply !== null) return aiReply;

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
      const aiWrite = this.aiActivityItems.find((item) => item.id === entry.id);
      if (aiWrite !== undefined) {
        aiWrite.undoable = false;
        aiWrite.linkable = false;
      }
      const personRestore = this.#personUndo.get(entry.id);
      if (personRestore !== undefined) personRestore();
      if (entry.action === 'create' && entry.entityType === 'reminder') {
        this.reminders = this.reminders.filter((item) => item.id !== entry.entityId);
      }
      if (entry.action === 'create' && entry.entityType === 'tag') {
        this.tags = this.tags.filter((item) => item.id !== entry.entityId);
      }
      if (entry.action === 'delete' && entry.entityType === 'habit') {
        const record = this.habits.find((item) => item.id === entry.entityId);
        if (record !== undefined) record.deletedAt = null;
      }
      if (entry.entityType === 'goal') {
        const record = this.goals.find((item) => item.id === entry.entityId);
        if (record !== undefined) {
          record.deletedAt = entry.action === 'create' ? this.now : null;
        }
      }
      if (entry.entityType === 'goal_delete' && entry.action === 'delete') {
        const saved = this.#goalDeleteUndo.get(entry.id);
        const record = this.goals.find((item) => item.id === entry.entityId);
        if (record !== undefined) record.deletedAt = null;
        if (saved !== undefined) {
          for (const link of this.dreamLinks) {
            if (saved.linkIds.includes(link.id)) link.deletedAt = null;
          }
        }
      }
      if (entry.entityType === 'goal_checkin') {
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
        const before = this.#lifeWheelUndo.get(entry.id);
        if (before !== undefined) {
          this.lifeWheelScores = [
            ...this.lifeWheelScores.filter((item) => item.month !== entry.entityId),
            ...before.map((item) => ({ ...item })),
          ];
        }
      }
      if (entry.entityType === 'task_move') {
        const saved = this.#taskMoveUndo.get(entry.id);
        if (saved !== undefined) {
          for (const item of saved.positions) {
            const task = this.tasks.find((row) => row.id === item.id);
            if (task !== undefined) task.position = item.position;
          }
          const moved = this.tasks.find((row) => row.id === entry.entityId);
          if (moved !== undefined) moved.milestoneId = saved.milestoneId;
        }
      }
      if (entry.entityType === 'finance_transaction_edit' && entry.action === 'delete') {
        const record = this.financeTransactions.find((item) => item.id === entry.entityId);
        if (record !== undefined) {
          record.deletedAt = null;
          if (record.installmentGroupId !== null) {
            for (const item of this.financeTransactions) {
              if (
                item.installmentGroupId === record.installmentGroupId &&
                item.deletedAt === entry.createdAt
              ) {
                item.deletedAt = null;
              }
            }
          }
        }
      }
      if (entry.entityType === 'finance_recurrence' && entry.action === 'delete') {
        const record = this.financeRecurrences.find((item) => item.id === entry.entityId);
        if (record !== undefined) record.deletedAt = null;
      }
      if (entry.entityType === 'event_occurrence') {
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
      if (entry.entityType === 'travel_trip_delete' && entry.action === 'delete') {
        const saved = this.#travelTripDeleteUndo.get(entry.id);
        const trip = this.travelTrips.find((item) => item.id === entry.entityId);
        if (saved !== undefined && trip !== undefined) {
          trip.deletedAt = null;
          const restore = (
            rows: readonly { id: string; deletedAt: number | null }[],
            ids: readonly string[],
          ) => {
            for (const row of rows) {
              if (ids.includes(row.id)) row.deletedAt = null;
            }
          };
          restore(this.travelStops, saved.stopIds);
          restore(this.travelItinerary, saved.itemIds);
          restore(this.travelReservations, saved.reservationIds);
          restore(this.travelPhotos, saved.photoIds);
          restore(this.travelChecklists, saved.checklistIds);
          restore(this.travelChecklistItems, saved.checklistItemIds);
          for (const companion of this.travelCompanions) {
            if (
              companion.tripId === trip.id &&
              saved.companionPersonIds.includes(companion.personId)
            ) {
              companion.deletedAt = null;
            }
          }
          for (const expense of this.travelExpenses) {
            if (saved.expenseIds.includes(expense.id)) expense.deletedAt = null;
          }
          for (const transaction of this.financeTransactions) {
            if (saved.transactionIds.includes(transaction.id)) transaction.deletedAt = null;
          }
          for (const budget of saved.budgets) {
            if (
              !this.travelBudgets.some(
                (item) => item.tripId === budget.tripId && item.category === budget.category,
              )
            ) {
              this.travelBudgets.push({ ...budget });
            }
          }
        }
      }
      if (entry.entityType === 'travel_place_delete' && entry.action === 'delete') {
        const saved = this.#travelPlaceDeleteUndo.get(entry.id);
        const place = this.travelPlaces.find((item) => item.id === entry.entityId);
        if (place !== undefined) place.deletedAt = null;
        if (saved !== undefined) {
          for (const link of this.dreamLinks) {
            if (saved.linkIds.includes(link.id)) link.deletedAt = null;
          }
        }
      }
      if (entry.entityType === 'travel_expense_delete' && entry.action === 'delete') {
        const saved = this.#travelExpenseDeleteUndo.get(entry.id);
        if (saved !== undefined) {
          const expense = this.travelExpenses.find((item) => item.id === saved.expenseId);
          if (expense !== undefined) expense.deletedAt = null;
          if (saved.transactionId !== null) {
            const transaction = this.financeTransactions.find(
              (item) => item.id === saved.transactionId,
            );
            if (transaction !== undefined) transaction.deletedAt = null;
          }
        }
      }
      if (entry.entityType === 'travel_cover' && entry.action === 'update') {
        const saved = this.#travelCoverUndo.get(entry.id);
        if (saved !== undefined) {
          const trip = this.travelTrips.find((item) => item.id === saved.tripId);
          if (trip !== undefined) trip.coverFileId = saved.previousCoverFileId;
        }
      }
      if (entry.entityType === 'travel_photo' && entry.action === 'delete') {
        const saved = this.#travelPhotoDeleteUndo.get(entry.id);
        if (saved !== undefined) {
          const photo = this.travelPhotos.find((item) => item.id === saved.photoId);
          if (photo !== undefined) photo.deletedAt = null;
          const trip = this.travelTrips.find((item) => item.id === saved.tripId);
          if (trip !== undefined && saved.previousCoverFileId !== null) {
            trip.coverFileId = saved.previousCoverFileId;
          }
        }
      }
      if (entry.entityType === 'dream_board_item_delete' && entry.action === 'delete') {
        const item = this.dreamBoardItems.find((row) => row.id === entry.entityId);
        if (item !== undefined) item.deletedAt = null;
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
      const parsed = searchQuerySchema.safeParse({
        q: query.get('q') ?? '',
        ...(query.get('limit') === null ? {} : { limit: query.get('limit') ?? '' }),
        ...(query.get('entityTypes') === null
          ? {}
          : { entityTypes: query.get('entityTypes') ?? '' }),
        ...(query.get('lifeAreaId') === null ? {} : { lifeAreaId: query.get('lifeAreaId') ?? '' }),
        ...(query.get('from') === null ? {} : { from: query.get('from') ?? '' }),
        ...(query.get('to') === null ? {} : { to: query.get('to') ?? '' }),
        ...(query.get('scope') === null ? {} : { scope: query.get('scope') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Busca inválida.');
      const term = parsed.data.q.toLowerCase();
      const entityTypes = parsed.data.entityTypes;
      const scope = parsed.data.scope;
      const fromDay = parsed.data.from;
      const toDay = parsed.data.to;
      const areaId = parsed.data.lifeAreaId;
      const matches = (item: FakeSearchHit): boolean => {
        if (entityTypes !== undefined && !entityTypes.includes(item.entityType)) return false;
        if (areaId !== undefined && item.lifeAreaId !== areaId) return false;
        const day = dayOf(item.updatedAt ?? this.now);
        if (fromDay !== undefined && day < fromDay) return false;
        if (toDay !== undefined && day > toDay) return false;
        const cupolaId = item.cupolaId ?? null;
        if (scope === 'personal') return cupolaId === null;
        if (scope !== undefined && scope !== 'all') return cupolaId === scope;
        return true;
      };
      const items = [
        ...this.searchHits.filter(
          (item) => item.title.toLowerCase().includes(term) && matches(item),
        ),
        ...this.#travelSearchHits(parsed.data.q).filter(matches),
        ...this.#dreamSearchHits(parsed.data.q).filter(matches),
        ...this.#searchSpecialHits(parsed.data.q).filter(matches),
      ].slice(0, parsed.data.limit);
      return ok({ items });
    }

    if (route === 'GET /search/recents') {
      const items = [...this.searchRecents]
        .sort((a, b) => b.usedAt - a.usedAt)
        .slice(0, LIMITS.searchRecents)
        .map((item) => ({ id: item.id, query: item.query, usedAt: item.usedAt }));
      return ok({ items });
    }

    if (route === 'POST /search/recents') {
      const parsed = searchRecentCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Busca inválida.');
      const queryKey = searchKeyOf(parsed.data.query);
      const usedAt = this.now + this.#recentTick;
      this.#recentTick += 1;
      const existing = this.searchRecents.find((item) => item.queryKey === queryKey);
      let recent: FakeSearchRecentRecord;
      if (existing === undefined) {
        recent = { id: this.id(), query: parsed.data.query, queryKey, usedAt };
        this.searchRecents.push(recent);
      } else {
        existing.query = parsed.data.query;
        existing.usedAt = usedAt;
        recent = existing;
      }
      this.searchRecents = [...this.searchRecents]
        .sort((a, b) => b.usedAt - a.usedAt)
        .slice(0, LIMITS.searchRecents);
      return ok({ id: recent.id, query: recent.query, usedAt: recent.usedAt });
    }

    if (route === 'DELETE /search/recents') {
      this.searchRecents = [];
      return ok({ ok: true });
    }

    const recentMatch = /^\/search\/recents\/([^/]+)$/.exec(path);
    if (recentMatch !== null && method === 'DELETE') {
      const id = recentMatch[1] ?? '';
      if (!this.searchRecents.some((item) => item.id === id)) {
        return fail(404, 'not_found', 'Busca recente não encontrada.');
      }
      this.searchRecents = this.searchRecents.filter((item) => item.id !== id);
      return ok({ ok: true });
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

    if (route === 'GET /calendars') {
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
        taskId: null,
        taskOccurrenceAt: null,
        status: data.status ?? 'confirmed',
        revision: 1,
        origin: 'local',
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.events.push(record);
      this.#setEventPeople(record.id, data.personIds ?? []);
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
        const personIds = isRecord(body) ? body['personIds'] : undefined;
        const reply = this.#writeEvent(record, scope, occurrence, patch);
        if (reply.status === 200 && Array.isArray(personIds)) {
          const ids = personIds.filter((id): id is string => typeof id === 'string');
          const eventId =
            isRecord(reply.body) && typeof reply.body['eventId'] === 'string'
              ? reply.body['eventId']
              : record.id;
          this.#setEventPeople(eventId, ids);
          const split = isRecord(reply.body) ? reply.body['split'] : null;
          if (isRecord(split) && typeof split['newEventId'] === 'string') {
            this.#setEventPeople(split['newEventId'], ids);
          }
        }
        return reply;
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

    if (route === 'GET /cupolas') {
      this.#personalCupola();
      const items = this.cupolas
        .filter((item) => item.deletedAt === null)
        .sort(
          (a, b) =>
            Number(b.isPersonal) - Number(a.isPersonal) ||
            a.name.localeCompare(b.name, 'pt-BR') ||
            a.id.localeCompare(b.id),
        )
        .map((item) => this.#cupolaSummary(item));
      return ok({ items });
    }

    if (route === 'POST /cupolas') {
      const parsed = cupolaCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Cúpula inválida.');
      this.#personalCupola();
      if (this.cupolas.filter((item) => item.deletedAt === null).length >= LIMITS.cupolas) {
        return fail(409, 'conflict', 'Teto de cúpulas atingido.');
      }
      const record = this.#createCupolaRecord(parsed.data.name, false);
      this.log('create', 'cupola', record.id, 'Cúpula criada');
      return ok(this.#cupolaSummary(record), 201);
    }

    const cupolaMemberMatch = /^\/cupolas\/([^/]+)\/members(?:\/([^/]+))?$/.exec(path);
    if (cupolaMemberMatch !== null) {
      const cupola =
        cupolaMemberMatch[1] === undefined ? undefined : this.#cupolaRecord(cupolaMemberMatch[1]);
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');

      if (method === 'GET' && cupolaMemberMatch[2] === undefined) {
        return ok({ items: this.#membersOf(cupola.id).map((item) => this.#memberOutput(item)) });
      }

      if (method === 'PATCH' && cupolaMemberMatch[2] !== undefined) {
        const member = this.#memberRecord(cupola.id, cupolaMemberMatch[2]);
        if (!member) return fail(404, 'not_found', 'Membro não encontrado.');
        const parsed = cupolaMemberRoleInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Papel inválido.');
        if (parsed.data.baseRevision !== member.revision) {
          return failWithDetails(409, 'conflict', 'O membro mudou em outra aba.', {
            currentRevision: member.revision,
            updatedAt: member.updatedAt,
          });
        }
        if (member.role === 'owner') {
          return fail(403, 'forbidden', 'O dono da cúpula não muda de papel.');
        }
        member.role = parsed.data.role;
        member.revision += 1;
        member.updatedAt = this.now;
        this.log('update', 'cupola_member', member.userId, 'Papel do membro alterado');
        return ok(this.#memberOutput(member));
      }

      if (method === 'DELETE' && cupolaMemberMatch[2] !== undefined) {
        const member = this.#memberRecord(cupola.id, cupolaMemberMatch[2]);
        if (!member) return fail(404, 'not_found', 'Membro não encontrado.');
        if (member.role === 'owner') {
          return fail(403, 'forbidden', 'O dono da cúpula não pode ser removido.');
        }
        member.deletedAt = this.now;
        for (const project of this.#projectsOf(cupola.id)) {
          for (const task of this.tasks) {
            if (task.projectId === project.id && task.deletedAt === null) {
              task.projectId = null;
              task.milestoneId = null;
            }
          }
          for (let index = this.projectAreas.length - 1; index >= 0; index -= 1) {
            const area = this.projectAreas[index];
            if (area?.projectId === project.id && area.userId === member.userId) {
              this.projectAreas.splice(index, 1);
            }
          }
        }
        this.log('custom', 'cupola_member_remove', member.userId, 'Membro removido');
        return ok({ ok: true });
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const cupolaMatch = /^\/cupolas\/([^/]+)$/.exec(path);
    if (cupolaMatch !== null) {
      const record = cupolaMatch[1] === undefined ? undefined : this.#cupolaRecord(cupolaMatch[1]);
      if (!record) return fail(404, 'not_found', 'Cúpula não encontrada.');

      if (method === 'GET') return ok(this.#cupolaSummary(record));

      if (method === 'PATCH') {
        const parsed = cupolaRenameInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Cúpula inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A cúpula mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        record.name = parsed.data.name;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'cupola', record.id, 'Cúpula renomeada');
        return ok(this.#cupolaSummary(record));
      }

      if (method === 'DELETE') {
        if (record.isPersonal) {
          return fail(409, 'invalid_state', 'A cúpula pessoal não pode ser apagada.');
        }
        if (this.#projectsOf(record.id).length > 0) {
          return fail(409, 'conflict', 'A cúpula ainda tem projetos.');
        }
        record.deletedAt = this.now;
        for (const member of this.cupolaMembers) {
          if (member.cupolaId === record.id) member.deletedAt = this.now;
        }
        for (const status of this.projectStatuses) {
          if (status.cupolaId === record.id) status.deletedAt = this.now;
        }
        this.log('custom', 'cupola_delete', record.id, 'Cúpula excluída');
        return ok({ ok: true });
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    if (route === 'PUT /projects/statuses/order') {
      const parsed = projectStatusOrderInputSchema.safeParse({
        ids: isRecord(body) ? body.ids : undefined,
        ...(body !== null && isRecord(body) && body.cupolaId !== undefined
          ? { cupolaId: body.cupolaId }
          : {}),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de status inválida.');
      const cupola = this.#cupolaOrDefault(parsed.data.cupolaId);
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');
      const alive = this.#statusesOf(cupola.id);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todos os status.');
      }
      for (const [position, id] of ids.entries()) {
        const status = alive.find((item) => item.id === id);
        if (status !== undefined) {
          status.position = position;
          status.revision += 1;
          status.updatedAt = this.now;
        }
      }
      this.log('custom', 'project_status_order', cupola.id, 'Ordem dos status alterada', false);
      return ok({
        items: this.#statusesOf(cupola.id).map((item) => this.#projectStatusOutput(item)),
      });
    }

    if (route === 'GET /projects/statuses') {
      const cupola = this.#cupolaOrDefault(query.get('cupolaId'));
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');
      return ok({
        items: this.#statusesOf(cupola.id).map((item) => this.#projectStatusOutput(item)),
      });
    }

    if (route === 'POST /projects/statuses') {
      const parsed = projectStatusCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Status inválido.');
      const cupola = this.#cupolaOrDefault(parsed.data.cupolaId);
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');
      const alive = this.#statusesOf(cupola.id);
      if (alive.length >= LIMITS.projectStatuses) {
        return fail(409, 'conflict', 'Teto de status atingido.');
      }
      const key = parsed.data.name.toLocaleLowerCase('pt-BR');
      if (alive.some((item) => item.name.toLocaleLowerCase('pt-BR') === key)) {
        return fail(400, 'validation_error', 'Já existe um status com esse nome.');
      }
      const record: FakeProjectStatusRecord = {
        id: this.id(),
        cupolaId: cupola.id,
        name: parsed.data.name,
        kind: parsed.data.kind,
        palette: parsed.data.palette,
        position: alive.length,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.projectStatuses.push(record);
      this.log('create', 'project_status', record.id, 'Status criado');
      return ok(this.#projectStatusOutput(record), 201);
    }

    const projectStatusMatch = /^\/projects\/statuses\/([^/]+)$/.exec(path);
    if (projectStatusMatch !== null) {
      const record =
        projectStatusMatch[1] === undefined ? undefined : this.#statusRecord(projectStatusMatch[1]);
      if (!record) return fail(404, 'not_found', 'Status não encontrado.');

      if (method === 'PATCH') {
        const parsed = projectStatusUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Status inválido.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O status mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        if (parsed.data.name !== undefined) {
          const key = parsed.data.name.toLocaleLowerCase('pt-BR');
          const duplicate = this.#statusesOf(record.cupolaId).some(
            (item) => item.id !== record.id && item.name.toLocaleLowerCase('pt-BR') === key,
          );
          if (duplicate) return fail(400, 'validation_error', 'Já existe um status com esse nome.');
          record.name = parsed.data.name;
        }
        if (parsed.data.palette !== undefined) record.palette = parsed.data.palette;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'project_status', record.id, 'Status alterado');
        return ok(this.#projectStatusOutput(record));
      }

      if (method === 'DELETE') {
        const alive = this.#statusesOf(record.cupolaId);
        if (alive.length <= 1) {
          return fail(409, 'invalid_state', 'A cúpula precisa de pelo menos um status.');
        }
        const affected = this.#projectsOf(record.cupolaId).filter(
          (item) => item.statusId === record.id,
        );
        let moveTo: FakeProjectStatusRecord | undefined;
        if (affected.length > 0) {
          const moveToId = query.get('moveTo');
          if (moveToId === null || moveToId === '') {
            return fail(400, 'validation_error', 'Escolha para onde mover os projetos.');
          }
          moveTo = this.#statusRecord(moveToId);
          if (
            moveTo === undefined ||
            moveTo.cupolaId !== record.cupolaId ||
            moveTo.id === record.id
          ) {
            return fail(404, 'not_found', 'Status de destino não encontrado.');
          }
          for (const project of affected) {
            project.statusId = moveTo.id;
            project.closedAt = this.#closedAtFor(moveTo.kind, null);
            project.revision += 1;
            project.updatedAt = this.now;
          }
        }
        record.deletedAt = this.now;
        this.log('custom', 'project_status_delete', record.id, 'Status excluído');
        return ok({
          items: this.#statusesOf(record.cupolaId).map((item) => this.#projectStatusOutput(item)),
        });
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    if (route === 'GET /projects/overview') return ok(this.#projectOverview());

    if (route === 'GET /projects/tasks') {
      const parsed = projectTasksQuerySchema.safeParse({
        ...(query.get('limit') === null ? {} : { limit: query.get('limit') ?? '' }),
        ...(query.get('cupolaId') === null ? {} : { cupolaId: query.get('cupolaId') ?? '' }),
        ...(query.get('projectId') === null ? {} : { projectId: query.get('projectId') ?? '' }),
        ...(query.get('statusKind') === null ? {} : { statusKind: query.get('statusKind') ?? '' }),
        ...(query.get('areaId') === null ? {} : { areaId: query.get('areaId') ?? '' }),
        ...(query.get('due') === null ? {} : { due: query.get('due') ?? '' }),
        ...(query.get('cursor') === null ? {} : { cursor: query.get('cursor') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de tarefas inválido.');
      const filters = parsed.data;
      const cupola =
        filters.cupolaId === undefined ? undefined : this.#cupolaRecord(filters.cupolaId);
      if (filters.cupolaId !== undefined && cupola === undefined) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      const today = dayOf(this.now);
      const matchesProject = (record: FakeProjectRecord): boolean => {
        if (filters.projectId !== undefined && record.id !== filters.projectId) return false;
        if (cupola !== undefined && record.cupolaId !== cupola.id) return false;
        const status = this.#statusRecord(record.statusId);
        if (filters.statusKind !== undefined && status?.kind !== filters.statusKind) return false;
        if (
          filters.areaId !== undefined &&
          this.#areaOf(record.id)?.lifeAreaId !== filters.areaId
        ) {
          return false;
        }
        if (filters.due !== undefined) {
          const card = this.#projectCard(record, today);
          if (filters.due === 'overdue' && !card.isOverdue) return false;
          if (filters.due === 'none' && record.dueDay !== null) return false;
          if (filters.due === 'week') {
            if (record.dueDay === null || record.dueDay < today) return false;
            if (record.dueDay > shiftDay(today, 7)) return false;
          }
          if (filters.due === 'month') {
            if (record.dueDay === null || record.dueDay < today) return false;
            if (record.dueDay > shiftDay(today, 30)) return false;
          }
        }
        return true;
      };
      const projectIds = new Set(
        this.projects
          .filter((item) => item.deletedAt === null && matchesProject(item))
          .map((item) => item.id),
      );
      const rows: { task: FakeTaskRecord; project: FakeProjectRecord | null }[] = [];
      for (const task of this.tasks) {
        if (task.deletedAt !== null || task.parentId !== null) continue;
        if (task.projectId === null) {
          if (cupola !== undefined) continue;
          if (
            filters.projectId !== undefined ||
            filters.statusKind !== undefined ||
            filters.areaId !== undefined ||
            filters.due !== undefined
          ) {
            continue;
          }
          rows.push({ task, project: null });
          continue;
        }
        if (!projectIds.has(task.projectId)) continue;
        const project = this.#projectRecord(task.projectId);
        if (project === undefined) continue;
        rows.push({ task, project });
      }
      rows.sort((a, b) => {
        if (a.project === null && b.project !== null) return 1;
        if (a.project !== null && b.project === null) return -1;
        const nameA = a.project?.name ?? '';
        const nameB = b.project?.name ?? '';
        return (
          nameA.localeCompare(nameB, 'pt-BR') ||
          a.task.position - b.task.position ||
          a.task.id.localeCompare(b.task.id)
        );
      });
      const limit = Math.max(1, filters.limit);
      const start = Math.max(0, Number(filters.cursor ?? '0'));
      const page = rows.slice(start, start + limit);
      const next = start + limit;
      return ok({
        items: page.map((row) => ({
          ...this.#taskSummary(row.task),
          projectName: row.project?.name ?? null,
          projectPalette: row.project?.palette ?? null,
        })),
        nextCursor: next < rows.length ? String(next) : null,
      });
    }

    if (route === 'GET /projects') {
      const parsed = projectListQuerySchema.safeParse({
        ...(query.get('cupolaId') === null ? {} : { cupolaId: query.get('cupolaId') ?? '' }),
        ...(query.get('view') === null ? {} : { view: query.get('view') ?? '' }),
        ...(query.get('statusKind') === null ? {} : { statusKind: query.get('statusKind') ?? '' }),
        ...(query.get('areaId') === null ? {} : { areaId: query.get('areaId') ?? '' }),
        ...(query.get('due') === null ? {} : { due: query.get('due') ?? '' }),
        ...(query.get('q') === null ? {} : { q: query.get('q') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de projetos inválido.');
      const filters = parsed.data;
      const cupola = this.#cupolaOrDefault(filters.cupolaId);
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');
      const today = dayOf(this.now);
      const query_ = filters.q?.toLocaleLowerCase('pt-BR');
      const matches = (record: FakeProjectRecord): boolean => {
        const status = this.#statusRecord(record.statusId);
        if (status === undefined) return false;
        if (filters.statusKind !== undefined && status.kind !== filters.statusKind) return false;
        if (
          filters.areaId !== undefined &&
          this.#areaOf(record.id)?.lifeAreaId !== filters.areaId
        ) {
          return false;
        }
        if (query_ !== undefined && query_ !== '') {
          const haystack = `${record.name} ${record.description ?? ''}`.toLocaleLowerCase('pt-BR');
          if (!haystack.includes(query_)) return false;
        }
        if (filters.due !== undefined) {
          if (filters.due === 'none' && record.dueDay !== null) return false;
          if (filters.due === 'overdue') {
            if (!this.#isOverdue(record, status.kind, today)) return false;
          }
          if (filters.due === 'week' || filters.due === 'month') {
            if (record.dueDay === null || record.dueDay < today) return false;
            if (record.dueDay > shiftDay(today, filters.due === 'week' ? 7 : 30)) return false;
          }
        }
        return true;
      };
      const projects = this.#projectsOf(cupola.id);

      if (filters.view === 'board') {
        const statuses = this.#statusesOf(cupola.id)
          .filter((status) => status.kind !== 'cancelled')
          .map((status) => ({
            status: this.#projectStatusOutput(status),
            projects: projects
              .filter((project) => project.statusId === status.id && matches(project))
              .sort(
                (a, b) =>
                  (a.dueDay ?? '9999-12-31').localeCompare(b.dueDay ?? '9999-12-31') ||
                  a.name.localeCompare(b.name, 'pt-BR') ||
                  a.id.localeCompare(b.id),
              )
              .map((project) => this.#projectCard(project, today)),
          }));
        const archiveCount = projects.filter(
          (project) => this.#statusRecord(project.statusId)?.kind === 'cancelled',
        ).length;
        return ok({ cupola: this.#cupolaSummary(cupola), statuses, archiveCount });
      }

      const sortCards = (items: FakeProjectRecord[]): FakeProjectRecord[] =>
        [...items].sort((a, b) => {
          const positionA = this.#statusRecord(a.statusId)?.position ?? 0;
          const positionB = this.#statusRecord(b.statusId)?.position ?? 0;
          return (
            positionA - positionB ||
            a.name.localeCompare(b.name, 'pt-BR') ||
            a.id.localeCompare(b.id)
          );
        });

      if (filters.view === 'archive') {
        const items = sortCards(
          projects.filter(
            (project) =>
              this.#statusRecord(project.statusId)?.kind === 'cancelled' && matches(project),
          ),
        );
        return ok({ items: items.map((project) => this.#projectCard(project, today)) });
      }

      const items = sortCards(
        projects.filter(
          (project) =>
            this.#statusRecord(project.statusId)?.kind !== 'cancelled' && matches(project),
        ),
      );
      return ok({ items: items.map((project) => this.#projectCard(project, today)) });
    }

    if (route === 'POST /projects') {
      const parsed = projectCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Projeto inválido.');
      const data = parsed.data;
      const cupola = this.#cupolaOrDefault(data.cupolaId);
      if (!cupola) return fail(404, 'not_found', 'Cúpula não encontrada.');
      if (this.#projectsOf(cupola.id).length >= LIMITS.projectsPerCupola) {
        return fail(409, 'conflict', 'Teto de projetos da cúpula atingido.');
      }
      if (this.projects.filter((item) => item.deletedAt === null).length >= LIMITS.projects) {
        return fail(409, 'conflict', 'Teto de projetos atingido.');
      }
      const statuses = this.#statusesOf(cupola.id);
      const status =
        data.statusId === undefined
          ? (statuses.find((item) => item.kind === 'not_started') ?? statuses[0])
          : this.#statusRecord(data.statusId);
      if (status === undefined || status.cupolaId !== cupola.id) {
        return fail(404, 'not_found', 'Status não encontrado.');
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((item) => item.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      const record: FakeProjectRecord = {
        id: this.id(),
        cupolaId: cupola.id,
        statusId: status.id,
        name: data.name,
        description: data.description ?? null,
        icon: data.icon ?? null,
        palette: data.palette ?? 'violet',
        priority: data.priority ?? 'none',
        startDay: data.startDay ?? null,
        dueDay: data.dueDay ?? null,
        pageId: null,
        remindEnabled: data.remindEnabled ?? true,
        manualProgress: data.manualProgress ?? null,
        closedAt: this.#closedAtFor(status.kind, null),
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.projects.push(record);
      if (data.pageId !== undefined && data.pageId !== null) {
        const error = this.#linkProjectPage(record, data.pageId);
        if (error !== null) {
          this.projects.pop();
          return fail(404, error.startsWith('Página não') ? 'not_found' : 'conflict', error);
        }
        record.pageId = data.pageId;
      }
      if (data.lifeAreaId !== undefined && data.lifeAreaId !== null) {
        this.projectAreas.push({
          projectId: record.id,
          userId: FAKE_USER_ID,
          lifeAreaId: data.lifeAreaId,
          revision: 1,
        });
      }
      this.log('create', 'project', record.id, 'Projeto criado');
      return ok(this.#projectDetail(record), 201);
    }

    const projectAreaMatch = /^\/projects\/([^/]+)\/area$/.exec(path);
    if (projectAreaMatch !== null && method === 'PUT') {
      const record =
        projectAreaMatch[1] === undefined ? undefined : this.#projectRecord(projectAreaMatch[1]);
      if (!record) return fail(404, 'not_found', 'Projeto não encontrado.');
      const parsed = projectAreaInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Área inválida.');
      if (
        parsed.data.lifeAreaId !== null &&
        !this.lifeAreas.some((item) => item.id === parsed.data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      const existing = this.#areaOf(record.id);
      if (existing === undefined) {
        this.projectAreas.push({
          projectId: record.id,
          userId: FAKE_USER_ID,
          lifeAreaId: parsed.data.lifeAreaId,
          revision: 1,
        });
      } else {
        existing.lifeAreaId = parsed.data.lifeAreaId;
        existing.revision += 1;
      }
      this.log('custom', 'project_area', record.id, 'Área do projeto alterada');
      return ok(this.#projectDetail(record));
    }

    const projectMilestoneMatch = /^\/projects\/([^/]+)\/milestones(?:\/([^/]+))?$/.exec(path);
    if (projectMilestoneMatch !== null) {
      const project =
        projectMilestoneMatch[1] === undefined
          ? undefined
          : this.#projectRecord(projectMilestoneMatch[1]);
      if (!project) return fail(404, 'not_found', 'Projeto não encontrado.');

      if (method === 'POST' && projectMilestoneMatch[2] === undefined) {
        const parsed = projectMilestoneCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Marco inválido.');
        if (this.#milestonesOf(project.id).length >= LIMITS.projectMilestones) {
          return fail(409, 'conflict', 'Teto de marcos atingido.');
        }
        const record: FakeProjectMilestoneRecord = {
          id: this.id(),
          projectId: project.id,
          title: parsed.data.title,
          day: parsed.data.day,
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
        };
        this.projectMilestones.push(record);
        project.updatedAt = this.now;
        this.log('create', 'project_milestone', record.id, 'Marco criado');
        return ok(this.#projectDetail(project));
      }

      if (method === 'PATCH' && projectMilestoneMatch[2] !== undefined) {
        const milestone = this.projectMilestones.find(
          (item) =>
            item.id === projectMilestoneMatch[2] &&
            item.projectId === project.id &&
            item.deletedAt === null,
        );
        if (!milestone) return fail(404, 'not_found', 'Marco não encontrado.');
        const parsed = projectMilestoneUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Marco inválido.');
        if (parsed.data.baseRevision !== milestone.revision) {
          return failWithDetails(409, 'conflict', 'O marco mudou em outra aba.', {
            currentRevision: milestone.revision,
            updatedAt: milestone.updatedAt,
          });
        }
        if (parsed.data.title !== undefined) milestone.title = parsed.data.title;
        if (parsed.data.day !== undefined) milestone.day = parsed.data.day;
        milestone.revision += 1;
        milestone.updatedAt = this.now;
        this.log('update', 'project_milestone', milestone.id, 'Marco alterado');
        return ok(this.#projectDetail(project));
      }

      if (method === 'DELETE' && projectMilestoneMatch[2] !== undefined) {
        const milestone = this.projectMilestones.find(
          (item) =>
            item.id === projectMilestoneMatch[2] &&
            item.projectId === project.id &&
            item.deletedAt === null,
        );
        if (!milestone) return fail(404, 'not_found', 'Marco não encontrado.');
        for (const task of this.tasks) {
          if (task.milestoneId === milestone.id && task.deletedAt === null) {
            task.milestoneId = null;
            task.position = this.#nextTaskPosition({
              parentId: task.parentId,
              projectId: task.projectId,
              milestoneId: null,
            });
          }
        }
        milestone.deletedAt = this.now;
        this.log('custom', 'project_milestone_delete', milestone.id, 'Marco excluído');
        return ok(this.#projectDetail(project));
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const projectTasksMatch = /^\/projects\/([^/]+)\/tasks$/.exec(path);
    if (projectTasksMatch !== null && method === 'GET') {
      const project =
        projectTasksMatch[1] === undefined ? undefined : this.#projectRecord(projectTasksMatch[1]);
      if (!project) return fail(404, 'not_found', 'Projeto não encontrado.');
      const tasks = this.#projectTasksOf(project.id);
      const groups: ProjectTaskGroup[] = this.#milestonesOf(project.id).map((milestone) => ({
        milestone: this.#milestoneOutput(milestone),
        tasks: tasks
          .filter((task) => task.milestoneId === milestone.id)
          .map((task) => this.#taskSummary(task)),
      }));
      groups.push({
        milestone: null,
        tasks: tasks
          .filter((task) => task.milestoneId === null)
          .map((task) => this.#taskSummary(task)),
      });
      const result: ProjectTasks = { groups };
      return ok(result);
    }

    const projectAgendaMatch = /^\/projects\/([^/]+)\/agenda$/.exec(path);
    if (projectAgendaMatch !== null && method === 'GET') {
      const project =
        projectAgendaMatch[1] === undefined
          ? undefined
          : this.#projectRecord(projectAgendaMatch[1]);
      if (!project) return fail(404, 'not_found', 'Projeto não encontrado.');
      const parsed = projectAgendaQuerySchema.safeParse({
        from: Number(query.get('from') ?? ''),
        to: Number(query.get('to') ?? ''),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Intervalo da agenda inválido.');
      return ok({ items: this.#projectAgendaItems(project, parsed.data.from, parsed.data.to) });
    }

    const projectMatch = /^\/projects\/([^/]+)$/.exec(path);
    if (projectMatch !== null) {
      const record =
        projectMatch[1] === undefined ? undefined : this.#projectRecord(projectMatch[1]);
      if (!record) return fail(404, 'not_found', 'Projeto não encontrado.');

      if (method === 'GET') return ok(this.#projectDetail(record));

      if (method === 'PATCH') {
        const parsed = projectUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Projeto inválido.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O projeto mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        let status = this.#statusRecord(record.statusId);
        if (data.statusId !== undefined) {
          const next = this.#statusRecord(data.statusId);
          if (next === undefined || next.cupolaId !== record.cupolaId) {
            return fail(404, 'not_found', 'Status não encontrado.');
          }
          status = next;
        }
        if (data.manualProgress !== undefined && data.manualProgress !== null) {
          if (this.#projectProgress(record).progress.total > 0) {
            return fail(
              400,
              'validation_error',
              'O progresso manual só vale quando não há tarefa contável.',
            );
          }
        }
        if (data.pageId !== undefined && data.pageId !== null) {
          if (data.pageId !== record.pageId) {
            const previousPageId = record.pageId;
            const error = this.#linkProjectPage(record, data.pageId);
            if (error !== null) {
              return fail(404, error.startsWith('Página não') ? 'not_found' : 'conflict', error);
            }
            record.pageId = data.pageId;
            if (previousPageId !== null) {
              const previous = this.pages.find((item) => item.id === previousPageId);
              if (previous !== undefined) {
                previous.cupolaId = null;
                previous.parentId = null;
                previous.revision += 1;
                previous.updatedAt = this.now;
              }
            }
          }
        } else if (data.pageId === null && record.pageId !== null) {
          this.#unlinkProjectPage(record);
        }
        if (data.name !== undefined) record.name = data.name;
        if (data.description !== undefined) record.description = data.description;
        if (data.icon !== undefined) record.icon = data.icon;
        if (data.palette !== undefined) record.palette = data.palette;
        if (data.priority !== undefined) record.priority = data.priority;
        if (data.startDay !== undefined) record.startDay = data.startDay;
        if (data.dueDay !== undefined) record.dueDay = data.dueDay;
        if (data.remindEnabled !== undefined) record.remindEnabled = data.remindEnabled;
        if (data.manualProgress !== undefined) record.manualProgress = data.manualProgress;
        if (data.statusId !== undefined && status !== undefined) record.statusId = status.id;
        if (status !== undefined) {
          record.closedAt = this.#closedAtFor(status.kind, record.closedAt);
        }
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'project', record.id, 'Projeto atualizado');
        return ok(this.#projectDetail(record));
      }

      if (method === 'DELETE') {
        for (const task of this.tasks) {
          if (task.projectId === record.id && task.deletedAt === null) {
            task.projectId = null;
            task.milestoneId = null;
          }
        }
        for (const milestone of this.projectMilestones) {
          if (milestone.projectId === record.id) milestone.deletedAt = this.now;
        }
        for (let index = this.projectAreas.length - 1; index >= 0; index -= 1) {
          if (this.projectAreas[index]?.projectId === record.id) {
            this.projectAreas.splice(index, 1);
          }
        }
        this.#unlinkProjectPage(record);
        record.deletedAt = this.now;
        this.log('custom', 'project_delete', record.id, 'Projeto excluído');
        return ok({ ok: true });
      }

      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    if (route === 'GET /tasks') {
      const view = TASK_VIEWS.find((item) => item === (query.get('view') ?? 'all'));
      if (view === undefined) return fail(400, 'validation_error', 'View de tarefa inválida.');
      const day = query.get('date') ?? dayOf(this.now);
      if (instantOfDay(day) === null) return fail(400, 'validation_error', 'Data inválida.');
      const tagId = query.get('tagId');
      const pageId = query.get('pageId');
      const parentId = query.get('parentId');
      const focusWeek = query.get('focusWeek');
      const q = query.get('q');
      if (focusWeek !== null && !this.#isMonday(focusWeek)) {
        return fail(400, 'validation_error', 'A semana começa numa segunda-feira.');
      }
      const focused =
        focusWeek === null
          ? null
          : new Set(
              this.taskFocus
                .filter((item) => item.weekStart === focusWeek)
                .map((item) => item.taskId),
            );
      const items = this.#tasksInView(view, day, {
        ...(tagId === null ? {} : { tagId }),
        ...(pageId === null ? {} : { pageId }),
        ...(parentId === null ? {} : { parentId }),
        ...(q === null ? {} : { q }),
      })
        .filter((item) => focused === null || focused.has(item.id))
        .map((item) => this.#taskSummary(item));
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
      const projectId = data.projectId ?? null;
      const milestoneId = data.milestoneId ?? null;
      if (projectId !== null) {
        const project = this.#projectRecord(projectId);
        if (!project) return fail(404, 'not_found', 'Projeto não encontrado.');
        if (data.parentId !== undefined && data.parentId !== null) {
          return fail(400, 'validation_error', 'Subtarefa não entra em projeto.');
        }
        if (
          milestoneId !== null &&
          !this.#milestonesOf(projectId).some((item) => item.id === milestoneId)
        ) {
          return fail(404, 'not_found', 'Marco não encontrado.');
        }
      } else if (milestoneId !== null) {
        return fail(400, 'validation_error', 'Marco só existe com projeto.');
      }
      const record: FakeTaskRecord = {
        id: this.id(),
        userId: FAKE_USER_ID,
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
        position: this.#nextTaskPosition({
          parentId: data.parentId ?? null,
          projectId,
          milestoneId,
        }),
        pageId: data.pageId ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        projectId,
        milestoneId,
        notes: data.notes ?? null,
        tagIds: data.tagIds === undefined ? [] : [...data.tagIds],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.tasks.push(record);
      this.#setTaskPeople(record.id, data.personIds ?? []);
      if (projectId !== null && record.rrule === null) {
        const project = this.#projectRecord(projectId);
        if (project !== undefined) project.manualProgress = null;
      }
      return ok(this.#taskDetail(record), 201);
    }

    if (route === 'POST /tasks/from-checklist') {
      const parsed = taskFromChecklistInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Tarefa inválida.');
      if (!this.#alive(parsed.data.pageId)) return fail(404, 'not_found', 'Página não encontrada.');
      const record: FakeTaskRecord = {
        id: this.id(),
        userId: FAKE_USER_ID,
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
        milestoneId: null,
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

    const timeBlockMatch = /^\/tasks\/([^/]+)\/time-blocks$/.exec(path);
    if (timeBlockMatch !== null && method === 'POST') {
      const task = timeBlockMatch[1] === undefined ? undefined : this.#aliveTask(timeBlockMatch[1]);
      if (!task) return fail(404, 'not_found', 'Tarefa não encontrada.');
      const parsed = taskTimeBlockInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Bloco de tempo inválido.');
      const data = parsed.data;
      let calendar: FakeCalendarRecord | undefined;
      if (data.calendarId !== undefined) {
        calendar = this.#aliveCalendar(data.calendarId);
        if (calendar === undefined) return fail(404, 'not_found', 'Calendário não encontrado.');
        if (calendar.origin !== 'local') {
          return fail(400, 'validation_error', 'O bloco só entra em calendário local.');
        }
      } else {
        const preferred = this.settings.calendar.defaultCalendarId;
        const byDefault = preferred === null ? undefined : this.#aliveCalendar(preferred);
        calendar =
          byDefault?.origin === 'local'
            ? byDefault
            : this.calendars.find((item) => item.deletedAt === null && item.origin === 'local');
        if (calendar === undefined) {
          const created = this.addCalendar('Pessoal');
          calendar = this.#aliveCalendar(created.id);
        }
      }
      if (calendar === undefined) return fail(409, 'conflict', 'Nenhum calendário local.');
      if (dayOf(data.startAt) !== dayOf(data.endAt)) {
        return fail(400, 'validation_error', 'O bloco precisa começar e terminar no mesmo dia.');
      }
      const occurrence = task.dueAt ?? (task.dueDate === null ? null : instantOfDay(task.dueDate));
      const record: FakeEventRecord = {
        id: this.id(),
        calendarId: calendar.id,
        title: task.title,
        description: null,
        location: null,
        linkUrl: null,
        allDay: false,
        startAt: data.startAt,
        endAt: data.endAt,
        startDate: null,
        endDate: null,
        timeZone: this.settings.calendar.timeZone ?? 'America/Sao_Paulo',
        travelMinutes: null,
        rrule: null,
        reminderMinutes: null,
        pageId: null,
        taskId: task.id,
        taskOccurrenceAt: occurrence,
        status: 'confirmed',
        revision: 1,
        origin: 'local',
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.events.push(record);
      this.log('create', 'event', record.id, 'Bloco de tempo criado');
      return ok(this.#eventDetail(record), 201);
    }

    if (route === 'GET /tasks/focus') {
      const weekStart = query.get('weekStart') ?? this.#weekStartOf(dayOf(this.now));
      if (!this.#isMonday(weekStart)) {
        return fail(400, 'validation_error', 'A semana começa numa segunda-feira.');
      }
      const items = this.#focusItems(weekStart);
      return ok({ items, count: items.length });
    }

    const taskFocusMatch = /^\/tasks\/([^/]+)\/focus$/.exec(path);
    if (taskFocusMatch !== null) {
      const task = this.#aliveTask(taskFocusMatch[1] ?? '');
      if (!task) return fail(404, 'not_found', 'Tarefa não encontrada.');
      if (method === 'PUT') {
        const parsed = focusMarkInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Foco inválido.');
        if (task.status !== 'open') {
          return fail(400, 'focus_task_closed', 'Só uma tarefa aberta entra no foco.');
        }
        const weekStart = parsed.data.weekStart;
        const existing = this.taskFocus.filter((item) => item.weekStart === weekStart);
        if (!existing.some((item) => item.taskId === task.id)) {
          if (existing.length >= LIMITS.focusPerWeek) {
            return fail(400, 'focus_limit', 'O foco da semana chegou ao limite.');
          }
          this.taskFocus.push({ id: this.id(), taskId: task.id, weekStart });
          this.log('create', 'task_focus', task.id, 'Tarefa em foco');
        }
        return ok({ ok: true });
      }
      if (method === 'DELETE') {
        const weekStart = query.get('weekStart') ?? '';
        if (!this.#isMonday(weekStart)) {
          return fail(400, 'validation_error', 'A semana começa numa segunda-feira.');
        }
        this.taskFocus = this.taskFocus.filter(
          (item) => !(item.taskId === task.id && item.weekStart === weekStart),
        );
        this.log('delete', 'task_unfocus', task.id, 'Foco solto');
        return ok({ ok: true });
      }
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

      const beforeId = body['beforeId'];
      if (beforeId !== null && typeof beforeId !== 'string') {
        return fail(400, 'validation_error', 'Referência inválida.');
      }
      const milestoneValue = body['milestoneId'];
      if (
        milestoneValue !== undefined &&
        milestoneValue !== null &&
        typeof milestoneValue !== 'string'
      ) {
        return fail(400, 'validation_error', 'Marco inválido.');
      }
      const milestoneId = milestoneValue === undefined ? record.milestoneId : milestoneValue;
      if (milestoneId !== null && record.projectId === null) {
        return fail(400, 'validation_error', 'Marco só existe com projeto.');
      }
      if (
        milestoneId !== null &&
        !this.#milestonesOf(record.projectId ?? '').some((item) => item.id === milestoneId)
      ) {
        return fail(404, 'not_found', 'Marco não encontrado.');
      }
      if (beforeId === record.id) {
        return fail(400, 'validation_error', 'A tarefa não pode ir antes dela mesma.');
      }
      const inTargetGroup = (item: FakeTaskRecord): boolean =>
        item.parentId === record.parentId &&
        item.projectId === record.projectId &&
        item.milestoneId === milestoneId;
      const siblings = this.tasks
        .filter((item) => item.deletedAt === null && item.id !== record.id && inTargetGroup(item))
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      let index = siblings.length;
      if (beforeId !== null) {
        const before = this.#aliveTask(beforeId);
        if (before === undefined) {
          return fail(404, 'not_found', 'Tarefa de referência não encontrada.');
        }
        if (!inTargetGroup(before)) {
          return fail(400, 'validation_error', 'As duas tarefas precisam estar na mesma lista.');
        }
        index = siblings.findIndex((item) => item.id === beforeId);
        if (index < 0) return fail(404, 'not_found', 'Tarefa de referência não encontrada.');
      }
      const groupChanged = record.milestoneId !== milestoneId;
      const previousGroup = [...this.tasks]
        .filter(
          (item) =>
            item.deletedAt === null &&
            item.id !== record.id &&
            item.parentId === record.parentId &&
            item.projectId === record.projectId &&
            item.milestoneId === record.milestoneId,
        )
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      siblings.splice(index, 0, record);
      const previousOrder = [...previousGroup, record]
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
        .map((item) => ({ id: item.id, position: item.position }));
      const previousMilestoneId = record.milestoneId;
      for (const [position, item] of siblings.entries()) item.position = position;
      record.milestoneId = milestoneId;
      record.revision += 1;
      record.updatedAt = this.now;
      if (groupChanged) {
        for (const [position, item] of previousGroup.entries()) item.position = position;
      }
      const entry = this.log('update', 'task_move', record.id, 'Tarefa reordenada');
      this.#taskMoveUndo.set(entry.id, {
        positions: previousOrder,
        milestoneId: previousMilestoneId,
      });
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
        if (data.personIds !== undefined) this.#setTaskPeople(record.id, data.personIds);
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
        if (data.projectId !== undefined) {
          if (data.projectId !== null && !this.#projectRecord(data.projectId)) {
            return fail(404, 'not_found', 'Projeto não encontrado.');
          }
          record.projectId = data.projectId;
          if (
            record.milestoneId !== null &&
            !this.#milestonesOf(data.projectId ?? '').some((item) => item.id === record.milestoneId)
          ) {
            record.milestoneId = null;
          }
        }
        if (data.milestoneId !== undefined) {
          if (data.milestoneId !== null) {
            if (record.projectId === null) {
              return fail(400, 'validation_error', 'Marco só existe com projeto.');
            }
            if (
              !this.#milestonesOf(record.projectId).some((item) => item.id === data.milestoneId)
            ) {
              return fail(404, 'not_found', 'Marco não encontrado.');
            }
          }
          record.milestoneId = data.milestoneId;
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
        for (const event of this.events) {
          if (event.taskId === record.id && event.deletedAt === null) event.deletedAt = this.now;
        }
        return ok({ ok: true });
      }
    }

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
        for (const item of this.routineSteps) {
          if (item.routineId === record.id && item.deletedAt === null && !kept.includes(item)) {
            item.deletedAt = this.now;
          }
        }
        record.revision += 1;
        record.updatedAt = this.now;
        return ok(this.#routineDetail(record));
      }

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
      if (
        data.projectId !== undefined &&
        data.projectId !== null &&
        !this.#projectRecord(data.projectId)
      ) {
        return fail(404, 'not_found', 'Projeto não encontrado.');
      }
      const source = data.source ?? 'manual';
      if (source === 'finance') {
        for (const id of data.financeAccountIds ?? []) {
          if (this.#financeAccountRecord(id) === undefined) {
            return fail(404, 'not_found', 'Conta não encontrada.');
          }
        }
      }
      const record: FakeGoalRecord = {
        id: this.id(),
        title: data.title,
        description: data.description ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        kind: data.kind,
        unit: data.kind === 'numeric' ? (source === 'finance' ? 'R$' : (data.unit ?? null)) : null,
        startValue: data.kind === 'numeric' ? (data.startValue ?? null) : null,
        targetValue: data.kind === 'numeric' ? (data.targetValue ?? null) : null,
        source,
        habitId: source === 'habit' ? (data.habitId ?? null) : null,
        habitMetric: source === 'habit' ? (data.habitMetric ?? null) : null,
        financeMetric: source === 'finance' ? (data.financeMetric ?? null) : null,
        financeAccountIds: source === 'finance' ? [...(data.financeAccountIds ?? [])] : [],
        startDay: data.startDay ?? dayOf(this.now),
        dueDay: data.dueDay ?? null,
        completedAt: null,
        archivedAt: null,
        pageId: data.pageId ?? null,
        projectId: data.projectId ?? null,
        position: data.position ?? this.goals.filter((item) => item.deletedAt === null).length,
        revision: 1,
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
        if (
          data.projectId !== undefined &&
          data.projectId !== null &&
          !this.#projectRecord(data.projectId)
        ) {
          return fail(404, 'not_found', 'Projeto não encontrado.');
        }
        if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
          return fail(404, 'not_found', 'Página não encontrada.');
        }
        if (data.financeAccountIds !== undefined && data.financeAccountIds !== null) {
          for (const accountId of data.financeAccountIds) {
            if (this.#financeAccountRecord(accountId) === undefined) {
              return fail(404, 'not_found', 'Conta não encontrada.');
            }
          }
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
        if (data.financeMetric !== undefined) record.financeMetric = data.financeMetric;
        if (data.financeAccountIds !== undefined && data.financeAccountIds !== null) {
          record.financeAccountIds = [...data.financeAccountIds];
        }
        if (data.projectId !== undefined) record.projectId = data.projectId;
        if (data.startDay !== undefined) record.startDay = data.startDay;
        if (data.dueDay !== undefined) record.dueDay = data.dueDay;
        if (data.position !== undefined) record.position = data.position;
        if (data.pageId !== undefined) record.pageId = data.pageId;
        if (record.kind !== 'numeric') {
          record.startValue = null;
          record.targetValue = null;
          record.unit = null;
        }
        if (record.source !== 'habit') {
          record.habitId = null;
          record.habitMetric = null;
        }
        if (record.source !== 'finance') {
          record.financeMetric = null;
          record.financeAccountIds = [];
        }
        if (record.source !== 'project') {
          record.projectId = null;
        }
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'goal', record.id, 'Meta atualizada');
        return ok(this.#goalDetail(record));
      }
      if (method === 'DELETE') {
        const linkIds = this.dreamLinks
          .filter(
            (link) =>
              link.targetType === 'goal' && link.targetId === record.id && link.deletedAt === null,
          )
          .map((link) => link.id);
        for (const link of this.dreamLinks) {
          if (linkIds.includes(link.id)) link.deletedAt = this.now;
        }
        record.deletedAt = this.now;
        const entry = this.log('delete', 'goal_delete', record.id, 'Meta excluída');
        this.#goalDeleteUndo.set(entry.id, { linkIds });
        return ok({ ok: true });
      }
    }

    if (route === 'GET /life-wheel') {
      const parsed = lifeWheelRangeQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Intervalo da Roda inválido.');
      const items: LifeWheelMonth[] = [];
      for (let month = parsed.data.from; month <= parsed.data.to; month = shiftMonth(month, 1)) {
        items.push(this.#lifeWheelMonth(month));
      }
      const counts = new Map<string, { active: number; realized: number }>();
      for (const dream of this.dreams) {
        if (dream.deletedAt !== null || dream.lifeAreaId === null) continue;
        const current = counts.get(dream.lifeAreaId) ?? { active: 0, realized: 0 };
        if (dream.status === 'realized') current.realized += 1;
        else current.active += 1;
        counts.set(dream.lifeAreaId, current);
      }
      const dreamCounts = [...this.lifeAreas]
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .filter((area) => counts.has(area.id))
        .map((area) => ({
          lifeAreaId: area.id,
          active: counts.get(area.id)?.active ?? 0,
          realized: counts.get(area.id)?.realized ?? 0,
        }));
      return ok({ items, dreamCounts });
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

    if (route === 'GET /agenda/sources') return ok({ items: this.#agendaSources() });
    if (route === 'GET /agenda/feed') return this.#agendaFeed(query);

    if (route === 'GET /finance/accounts') {
      const parsed = financeAccountListQuerySchema.safeParse({
        ...(query.get('archived') === null ? {} : { archived: query.get('archived') ?? 'false' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de contas inválido.');
      const items = this.financeAccounts
        .filter(
          (item) =>
            item.deletedAt === null && (parsed.data.archived ? true : item.archivedAt === null),
        )
        .sort(
          (a, b) =>
            a.position - b.position || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
        )
        .map((item) => this.#financeAccountOutput(item));
      return ok({ items });
    }

    if (route === 'POST /finance/accounts') {
      const parsed = financeAccountCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Conta inválida.');
      const data = parsed.data;
      if (
        this.financeAccounts.filter((item) => item.deletedAt === null).length >=
        LIMITS.financeAccounts
      ) {
        return fail(409, 'conflict', 'Teto de contas atingido.');
      }
      if (data.pageId !== undefined && data.pageId !== null && !this.#alive(data.pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const record: FakeFinanceAccountRecord = {
        id: this.id(),
        name: data.name,
        kind: data.kind,
        openingBalanceCents: data.openingBalanceCents,
        openingDay: data.openingDay,
        color: data.color ?? FAKE_FINANCE_COLOR,
        icon: data.icon ?? null,
        closingDay: data.kind === 'credit_card' ? (data.closingDay ?? null) : null,
        dueDay: data.kind === 'credit_card' ? (data.dueDay ?? null) : null,
        creditLimitCents: data.kind === 'credit_card' ? (data.creditLimitCents ?? null) : null,
        csvMapping: data.csvMapping ?? null,
        archivedAt: null,
        pageId: data.pageId ?? null,
        position:
          data.position ?? this.financeAccounts.filter((item) => item.deletedAt === null).length,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.financeAccounts.push(record);
      this.log('create', 'finance_account', record.id, 'Conta criada');
      return ok(this.#financeAccountOutput(record), 201);
    }

    if (route === 'PUT /finance/accounts/order') {
      const parsed = financeAccountOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de contas inválida.');
      const alive = this.financeAccounts.filter((item) => item.deletedAt === null);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as contas.');
      }
      for (const [position, id] of ids.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      this.log('custom', 'finance_account', 'finance_accounts', 'Ordem das contas alterada', false);
      return ok({ items: alive.map((item) => this.#financeAccountOutput(item)) });
    }

    const financeAccountActionMatch =
      /^\/finance\/accounts\/([^/]+)\/(archive|unarchive|adjust)$/.exec(path);
    if (financeAccountActionMatch !== null) {
      const record =
        financeAccountActionMatch[1] === undefined
          ? undefined
          : this.#financeAccountRecord(financeAccountActionMatch[1]);
      if (!record) return fail(404, 'not_found', 'Conta não encontrada.');
      const action = financeAccountActionMatch[2];

      if (action === 'archive' && method === 'POST') {
        record.archivedAt = this.now;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_account', record.id, 'Conta arquivada');
        return ok(this.#financeAccountOutput(record));
      }
      if (action === 'unarchive' && method === 'POST') {
        record.archivedAt = null;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_account', record.id, 'Conta desarquivada');
        return ok(this.#financeAccountOutput(record));
      }
      if (action === 'adjust' && method === 'POST') {
        const parsed = financeAccountAdjustInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Ajuste de saldo inválido.');
        const difference =
          parsed.data.targetBalanceCents - this.#financeBalance(record, parsed.data.day);
        if (difference === 0) {
          return fail(400, 'validation_error', 'O saldo já é o valor informado.');
        }
        const transaction: FakeFinanceTransactionRecord = {
          id: this.id(),
          kind: 'adjustment',
          day: parsed.data.day,
          amountCents: difference,
          accountId: record.id,
          transferAccountId: null,
          categoryId: null,
          description: 'Ajuste de saldo',
          note: null,
          paymentMethod: null,
          status: 'cleared',
          statementMonth: null,
          installmentGroupId: null,
          installmentIndex: null,
          installmentCount: null,
          recurrenceId: null,
          occurrenceDay: null,
          importBatchId: null,
          externalId: null,
          autoClear: false,
          pageId: null,
          tagIds: [],
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
        };
        this.financeTransactions.push(transaction);
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_account', record.id, 'Saldo ajustado');
        return ok(this.#financeAccountOutput(record));
      }
      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const financeAccountMatch = /^\/finance\/accounts\/([^/]+)$/.exec(path);
    if (financeAccountMatch !== null) {
      const record =
        financeAccountMatch[1] === undefined
          ? undefined
          : this.#financeAccountRecord(financeAccountMatch[1]);
      if (!record) return fail(404, 'not_found', 'Conta não encontrada.');

      if (method === 'GET') return ok(this.#financeAccountOutput(record));

      if (method === 'PATCH') {
        const parsed = financeAccountUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Conta inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A conta mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (data.name !== undefined) record.name = data.name;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.openingBalanceCents !== undefined)
          record.openingBalanceCents = data.openingBalanceCents;
        if (data.openingDay !== undefined) record.openingDay = data.openingDay;
        if (data.color !== undefined) record.color = data.color;
        if (data.icon !== undefined) record.icon = data.icon;
        if (data.closingDay !== undefined) record.closingDay = data.closingDay;
        if (data.dueDay !== undefined) record.dueDay = data.dueDay;
        if (data.creditLimitCents !== undefined) record.creditLimitCents = data.creditLimitCents;
        if (data.csvMapping !== undefined) record.csvMapping = data.csvMapping;
        if (data.pageId !== undefined) record.pageId = data.pageId;
        if (data.position !== undefined) record.position = data.position;
        if (record.kind !== 'credit_card') {
          record.closingDay = null;
          record.dueDay = null;
          record.creditLimitCents = null;
        }
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_account', record.id, 'Conta atualizada');
        return ok(this.#financeAccountOutput(record));
      }

      if (method === 'DELETE') {
        const used = this.financeTransactions.some(
          (item) =>
            item.deletedAt === null &&
            (item.accountId === record.id || item.transferAccountId === record.id),
        );
        if (used) {
          return fail(409, 'conflict', 'Conta com lançamentos: arquive em vez de apagar.');
        }
        record.deletedAt = this.now;
        this.log('delete', 'finance_account', record.id, 'Conta excluída');
        return ok({ ok: true });
      }
      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    if (route === 'GET /finance/categories') return ok({ items: this.#financeCategoryRoots() });

    if (route === 'POST /finance/categories') {
      const parsed = financeCategoryCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Categoria inválida.');
      const data = parsed.data;
      if (
        this.financeCategories.filter((item) => item.deletedAt === null).length >=
        LIMITS.financeCategories
      ) {
        return fail(409, 'conflict', 'Teto de categorias atingido.');
      }
      const parentId = data.parentId ?? null;
      if (parentId !== null) {
        const parent = this.#financeCategoryRecord(parentId);
        if (!parent || parent.parentId !== null || parent.kind !== data.kind) {
          return fail(
            400,
            'validation_error',
            'A subcategoria precisa de uma categoria mãe do mesmo tipo.',
          );
        }
      }
      const record: FakeFinanceCategoryRecord = {
        id: this.id(),
        name: data.name,
        kind: data.kind,
        parentId,
        color: data.color ?? FAKE_FINANCE_COLOR,
        icon: data.icon ?? null,
        position:
          data.position ??
          this.financeCategories.filter(
            (item) => item.deletedAt === null && item.parentId === parentId,
          ).length,
        deletedAt: null,
      };
      this.financeCategories.push(record);
      this.log('create', 'finance_category', record.id, 'Categoria criada');
      return ok(this.#financeCategoryOutput(record), 201);
    }

    if (route === 'PUT /finance/categories/order') {
      const parsed = financeCategoryOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de categorias inválida.');
      const alive = this.financeCategories.filter((item) => item.deletedAt === null);
      const ids = parsed.data.ids;
      if (ids.length !== alive.length || alive.some((item) => !ids.includes(item.id))) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as categorias.');
      }
      for (const [position, id] of ids.entries()) {
        const record = alive.find((item) => item.id === id);
        if (record !== undefined) record.position = position;
      }
      this.log(
        'custom',
        'finance_category',
        'finance_categories',
        'Ordem das categorias alterada',
        false,
      );
      return ok({ items: this.#financeCategoryRoots() });
    }

    const financeCategoryMatch = /^\/finance\/categories\/([^/]+)$/.exec(path);
    if (financeCategoryMatch !== null) {
      const record =
        financeCategoryMatch[1] === undefined
          ? undefined
          : this.#financeCategoryRecord(financeCategoryMatch[1]);
      if (!record) return fail(404, 'not_found', 'Categoria não encontrada.');

      if (method === 'PATCH') {
        const parsed = financeCategoryUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Categoria inválida.');
        const data = parsed.data;
        if (data.name !== undefined) record.name = data.name;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.parentId !== undefined) record.parentId = data.parentId;
        if (data.color !== undefined) record.color = data.color;
        if (data.icon !== undefined) record.icon = data.icon;
        if (data.position !== undefined) record.position = data.position;
        this.log('update', 'finance_category', record.id, 'Categoria atualizada');
        return ok(this.#financeCategoryOutput(record));
      }

      if (method === 'DELETE') {
        const moveTo = query.get('moveTo');
        if (moveTo !== null) {
          if (!this.#financeCategoryRecord(moveTo)) {
            return fail(404, 'not_found', 'Categoria de destino não encontrada.');
          }
          for (const item of this.financeTransactions) {
            if (item.deletedAt === null && item.categoryId === record.id) item.categoryId = moveTo;
          }
          for (const child of this.financeCategories) {
            if (child.deletedAt === null && child.parentId === record.id) child.parentId = moveTo;
          }
        } else if (
          this.financeTransactions.some(
            (item) => item.deletedAt === null && item.categoryId === record.id,
          )
        ) {
          return fail(409, 'conflict', 'Escolha outra categoria para receber os lançamentos.');
        }
        record.deletedAt = this.now;
        this.log('delete', 'finance_category', record.id, 'Categoria excluída');
        return ok({ ok: true });
      }
      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    if (route === 'GET /finance/transactions') {
      const parsed = financeTransactionListQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
        ...(query.get('accountId') === null ? {} : { accountId: query.get('accountId') ?? '' }),
        ...(query.get('categoryId') === null ? {} : { categoryId: query.get('categoryId') ?? '' }),
        ...(query.get('tagId') === null ? {} : { tagId: query.get('tagId') ?? '' }),
        ...(query.get('status') === null ? {} : { status: query.get('status') ?? '' }),
        ...(query.get('kind') === null ? {} : { kind: query.get('kind') ?? '' }),
        ...(query.get('q') === null ? {} : { q: query.get('q') ?? '' }),
        ...(query.get('travel') === null ? {} : { travel: query.get('travel') ?? '' }),
        ...(query.get('travelTripId') === null
          ? {}
          : { travelTripId: query.get('travelTripId') ?? '' }),
        ...(query.get('cursor') === null ? {} : { cursor: query.get('cursor') ?? '' }),
        ...(query.get('limit') === null ? {} : { limit: query.get('limit') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de lançamentos inválido.');
      const data = parsed.data;
      const categoryIds =
        data.categoryId === undefined ? null : new Set(this.#financeCategoryTree(data.categoryId));
      const needle = data.q === undefined ? null : financeNormalizeDescription(data.q);
      const candidates = this.financeTransactions
        .filter((item) => {
          if (item.deletedAt !== null) return false;
          if (item.day < data.from || item.day > data.to) return false;
          if (data.travel === true && (item.travelExpenseId ?? null) === null) return false;
          if (data.travelTripId !== undefined) {
            const expense = this.travelExpenses.find((entry) => entry.id === item.travelExpenseId);
            if (expense === undefined || expense.tripId !== data.travelTripId) return false;
          }
          if (
            data.accountId !== undefined &&
            item.accountId !== data.accountId &&
            item.transferAccountId !== data.accountId
          )
            return false;
          if (
            categoryIds !== null &&
            (item.categoryId === null || !categoryIds.has(item.categoryId))
          )
            return false;
          if (data.tagId !== undefined && !item.tagIds.includes(data.tagId)) return false;
          if (data.status !== undefined && item.status !== data.status) return false;
          if (data.kind !== undefined && item.kind !== data.kind) return false;
          if (needle !== null) {
            const haystack = financeNormalizeDescription(`${item.description} ${item.note ?? ''}`);
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .sort(
          (a, b) =>
            b.day.localeCompare(a.day) || b.createdAt - a.createdAt || a.id.localeCompare(b.id),
        );
      const start = Math.max(0, Number(data.cursor ?? '0') || 0);
      const page = candidates.slice(start, start + data.limit);
      const next = start + data.limit;
      const incomeCents = candidates
        .filter((item) => item.kind === 'income')
        .reduce((sum, item) => sum + item.amountCents, 0);
      const expenseCents = candidates
        .filter((item) => item.kind === 'expense')
        .reduce((sum, item) => sum + item.amountCents, 0);
      return ok({
        items: page.map((item) => this.#financeTransactionOutput(item)),
        nextCursor: next < candidates.length ? String(next) : null,
        totals: { incomeCents, expenseCents, netCents: incomeCents - expenseCents },
      });
    }

    if (route === 'POST /finance/transactions') {
      const parsed = financeTransactionCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Lançamento inválido.');
      const data = parsed.data;
      const account = this.#financeAccountRecord(data.accountId);
      if (!account) return fail(404, 'not_found', 'Conta não encontrada.');
      const transferAccount =
        data.transferAccountId === undefined || data.transferAccountId === null
          ? undefined
          : this.#financeAccountRecord(data.transferAccountId);
      if (
        data.transferAccountId !== undefined &&
        data.transferAccountId !== null &&
        !transferAccount
      ) {
        return fail(404, 'not_found', 'Conta de destino não encontrada.');
      }
      if (data.categoryId !== undefined && data.categoryId !== null) {
        const category = this.#financeCategoryRecord(data.categoryId);
        if (!category) return fail(404, 'not_found', 'Categoria não encontrada.');
        if (data.kind !== 'transfer' && data.kind !== 'adjustment' && category.kind !== data.kind) {
          return fail(
            400,
            'validation_error',
            'A categoria precisa ser do mesmo tipo do lançamento.',
          );
        }
      }
      if (
        this.financeTransactions.filter((item) => item.deletedAt === null).length >=
        LIMITS.financeTransactions
      ) {
        return fail(409, 'conflict', 'Teto de lançamentos atingido.');
      }
      const status = data.status ?? (data.day > dayOf(this.now) ? 'planned' : 'cleared');
      if ((data.installmentCount ?? 0) > 1 && account.kind !== 'credit_card') {
        return fail(400, 'validation_error', 'Só compra no cartão pode ser parcelada.');
      }
      const statementMonth =
        data.statementMonth !== undefined
          ? data.statementMonth
          : account.kind === 'credit_card' &&
              data.kind === 'expense' &&
              account.closingDay !== null &&
              account.dueDay !== null
            ? financeStatementMonth(data.day, account.closingDay, account.dueDay)
            : null;
      const installments = data.installmentCount ?? null;
      const records: FakeFinanceTransactionRecord[] = [];
      const count = installments !== null && installments >= 2 ? installments : 1;
      const groupId = count > 1 ? this.id() : null;
      const base = Math.floor(data.amountCents / count);
      const remainder = data.amountCents - base * count;
      const installmentMonths =
        count > 1 && statementMonth !== null
          ? financeInstallmentMonths(statementMonth, count)
          : null;
      for (let index = 1; index <= count; index += 1) {
        const amountCents = base + (index === 1 ? remainder : 0);
        const day = data.day;
        records.push({
          id: this.id(),
          kind: data.kind,
          day,
          amountCents: data.kind === 'adjustment' ? data.amountCents : amountCents,
          accountId: data.accountId,
          transferAccountId: data.transferAccountId ?? null,
          categoryId: data.categoryId ?? null,
          description: data.description,
          note: data.note ?? null,
          paymentMethod: data.paymentMethod ?? null,
          status: count > 1 ? 'cleared' : status,
          statementMonth:
            installmentMonths === null ? statementMonth : (installmentMonths[index - 1] ?? null),
          installmentGroupId: groupId,
          installmentIndex: count > 1 ? index : null,
          installmentCount: count > 1 ? count : null,
          recurrenceId: null,
          occurrenceDay: null,
          importBatchId: null,
          externalId: null,
          autoClear: data.autoClear ?? false,
          pageId: data.pageId ?? null,
          tagIds: [...(data.tagIds ?? [])],
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
        });
      }
      this.financeTransactions.push(...records);
      this.log(
        'create',
        'finance_transaction_edit',
        records[0]?.id ?? data.accountId,
        'Lançamento criado',
      );
      return ok(this.#financeTransactionOutput(records[0] as FakeFinanceTransactionRecord), 201);
    }

    if (route === 'GET /finance/transactions/export.csv') {
      const parsed = financeTransactionExportQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
        ...(query.get('accountId') === null ? {} : { accountId: query.get('accountId') ?? '' }),
        ...(query.get('categoryId') === null ? {} : { categoryId: query.get('categoryId') ?? '' }),
        ...(query.get('tagId') === null ? {} : { tagId: query.get('tagId') ?? '' }),
        ...(query.get('status') === null ? {} : { status: query.get('status') ?? '' }),
        ...(query.get('kind') === null ? {} : { kind: query.get('kind') ?? '' }),
        ...(query.get('q') === null ? {} : { q: query.get('q') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro da exportação inválido.');
      const data = parsed.data;
      const categoryIds =
        data.categoryId === undefined ? null : new Set(this.#financeCategoryTree(data.categoryId));
      const needle = data.q === undefined ? null : financeNormalizeDescription(data.q);
      const rows = this.financeTransactions
        .filter((item) => {
          if (item.deletedAt !== null) return false;
          if (item.day < data.from || item.day > data.to) return false;
          if (
            data.accountId !== undefined &&
            item.accountId !== data.accountId &&
            item.transferAccountId !== data.accountId
          ) {
            return false;
          }
          if (
            categoryIds !== null &&
            (item.categoryId === null || !categoryIds.has(item.categoryId))
          ) {
            return false;
          }
          if (data.tagId !== undefined && !item.tagIds.includes(data.tagId)) return false;
          if (data.status !== undefined && item.status !== data.status) return false;
          if (data.kind !== undefined && item.kind !== data.kind) return false;
          if (needle !== null) {
            const haystack = financeNormalizeDescription(`${item.description} ${item.note ?? ''}`);
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .sort(
          (a, b) =>
            a.day.localeCompare(b.day) || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
        );
      const dangerous = /^[=+\-@\t\r]/;
      const quote = (value: string): string =>
        /[";\r\n\t]/.test(value) || value !== value.trim()
          ? `"${value.replaceAll('"', '""')}"`
          : value;
      const textCell = (value: string): string =>
        quote(dangerous.test(value) ? `'${value}` : value);
      const amountCell = (cents: number): string => {
        const sign = cents < 0 ? '-' : '';
        const magnitude = Math.abs(cents);
        const reais = String(Math.floor(magnitude / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
        return `${sign}${reais},${String(magnitude % 100).padStart(2, '0')}`;
      };
      const kinds: Readonly<Record<FinanceTransactionKind, string>> = {
        income: 'Receita',
        expense: 'Despesa',
        transfer: 'Transferência',
        adjustment: 'Ajuste',
      };
      const statuses: Readonly<Record<FinanceStatus, string>> = {
        cleared: 'Efetivado',
        planned: 'Previsto',
      };
      const lines = [
        ['Data', 'Descrição', 'Categoria', 'Conta', 'Tipo', 'Valor', 'Situação', 'Nota'].join(';'),
        ...rows.map((item) =>
          [
            textCell(item.day),
            textCell(item.description),
            textCell(
              this.financeCategories.find((entry) => entry.id === item.categoryId)?.name ?? '',
            ),
            textCell(
              this.financeAccounts.find((account) => account.id === item.accountId)?.name ?? '',
            ),
            textCell(kinds[item.kind]),
            amountCell(item.amountCents),
            textCell(statuses[item.status]),
            textCell(item.note ?? ''),
          ].join(';'),
        ),
      ];
      return {
        status: 200,
        body: null,
        headers: { 'Content-Disposition': 'attachment; filename="lancamentos.csv"' },
        raw: { text: `\uFEFF${lines.join('\r\n')}\r\n`, contentType: 'text/csv; charset=utf-8' },
      };
    }

    const financeStatementMatch = /^\/finance\/cards\/([^/]+)\/statements\/([^/]+)\/pay$/.exec(
      path,
    );
    if (financeStatementMatch !== null && method === 'POST') {
      const card =
        financeStatementMatch[1] === undefined
          ? undefined
          : this.#financeAccountRecord(financeStatementMatch[1]);
      if (!card || card.kind !== 'credit_card') {
        return fail(404, 'not_found', 'Cartão não encontrado.');
      }
      const month = financeStatementMatch[2] ?? '';
      const parsed = financeStatementPayInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pagamento de fatura inválido.');
      const fromAccount = this.#financeAccountRecord(parsed.data.fromAccountId);
      if (!fromAccount) return fail(404, 'not_found', 'Conta pagadora não encontrada.');
      if (fromAccount.id === card.id) {
        return fail(400, 'validation_error', 'A conta de destino precisa ser diferente da origem.');
      }
      const record: FakeFinanceTransactionRecord = {
        id: this.id(),
        kind: 'transfer',
        day: parsed.data.day,
        amountCents: parsed.data.amountCents,
        accountId: fromAccount.id,
        transferAccountId: card.id,
        categoryId: null,
        description: `Pagamento da fatura ${month}`,
        note: null,
        paymentMethod: 'transfer',
        status: 'cleared',
        statementMonth: month,
        installmentGroupId: null,
        installmentIndex: null,
        installmentCount: null,
        recurrenceId: null,
        occurrenceDay: null,
        importBatchId: null,
        externalId: null,
        autoClear: false,
        pageId: null,
        tagIds: [],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.financeTransactions.push(record);
      this.log('create', 'finance_transaction_edit', record.id, 'Fatura paga');
      return ok(
        {
          transaction: this.#financeTransactionOutput(record),
          statement: this.#financeStatement(card, month),
        },
        200,
      );
    }

    const financeCardStatementsMatch = /^\/finance\/cards\/([^/]+)\/statements$/.exec(path);
    if (financeCardStatementsMatch !== null && method === 'GET') {
      const card =
        financeCardStatementsMatch[1] === undefined
          ? undefined
          : this.#financeAccountRecord(financeCardStatementsMatch[1]);
      if (!card || card.kind !== 'credit_card') {
        return fail(404, 'not_found', 'Cartão não encontrado.');
      }
      const parsed = financeCardStatementsQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Intervalo de faturas inválido.');
      const items: FinanceStatementSummary[] = [];
      for (let month = parsed.data.from; month <= parsed.data.to; month = shiftMonth(month, 1)) {
        items.push(this.#financeStatementSummary(this.#financeStatement(card, month)));
      }
      return ok({ items });
    }

    const financeCardStatementMatch = /^\/finance\/cards\/([^/]+)\/statements\/([^/]+)$/.exec(path);
    if (financeCardStatementMatch !== null && method === 'GET') {
      const card =
        financeCardStatementMatch[1] === undefined
          ? undefined
          : this.#financeAccountRecord(financeCardStatementMatch[1]);
      if (!card || card.kind !== 'credit_card') {
        return fail(404, 'not_found', 'Cartão não encontrado.');
      }
      const month = financeCardStatementMatch[2] ?? '';
      if (!/^\d{4}-\d{2}$/.test(month)) return fail(400, 'validation_error', 'Mês inválido.');
      return ok(this.#financeStatement(card, month));
    }

    if (route === 'GET /finance/recurrences') {
      const items = this.financeRecurrences
        .filter((item) => item.deletedAt === null)
        .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
        .map((item) => this.#financeRecurrenceOutput(item));
      return ok({ items });
    }

    if (route === 'POST /finance/recurrences') {
      const parsed = financeRecurrenceCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Recorrência inválida.');
      const data = parsed.data;
      const account = this.#financeAccountRecord(data.accountId);
      if (!account) return fail(404, 'not_found', 'Conta não encontrada.');
      if (data.categoryId !== undefined && data.categoryId !== null) {
        const category = this.#financeCategoryRecord(data.categoryId);
        if (!category) return fail(404, 'not_found', 'Categoria não encontrada.');
        if (data.kind !== 'transfer' && data.kind !== 'adjustment' && category.kind !== data.kind) {
          return fail(
            400,
            'validation_error',
            'A categoria precisa ser do mesmo tipo da recorrência.',
          );
        }
      }
      if (
        this.financeRecurrences.filter((item) => item.deletedAt === null).length >=
        LIMITS.financeRecurrences
      ) {
        return fail(409, 'conflict', 'Teto de recorrências atingido.');
      }
      const record: FakeFinanceRecurrenceRecord = {
        id: this.id(),
        kind: data.kind,
        amountCents: data.amountCents,
        accountId: data.accountId,
        transferAccountId: data.transferAccountId ?? null,
        categoryId: data.categoryId ?? null,
        description: data.description,
        note: data.note ?? null,
        paymentMethod: data.paymentMethod ?? null,
        rrule: data.rrule,
        startDay: data.startDay,
        endDay: data.endDay ?? null,
        remindDaysBefore: data.remindDaysBefore,
        autoClear: data.autoClear ?? false,
        isSubscription: data.isSubscription ?? false,
        paused: false,
        exceptions: [],
        pageId: data.pageId ?? null,
        tagIds: [...(data.tagIds ?? [])],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.financeRecurrences.push(record);
      this.log('create', 'finance_recurrence', record.id, 'Recorrência criada');
      return ok(this.#financeRecurrenceOutput(record), 201);
    }

    if (route === 'GET /finance/subscriptions') return ok(this.#financeSubscriptions());

    const financeRecurrenceActionMatch =
      /^\/finance\/recurrences\/([^/]+)\/(pause|resume|skip)$/.exec(path);
    if (financeRecurrenceActionMatch !== null && method === 'POST') {
      const record =
        financeRecurrenceActionMatch[1] === undefined
          ? undefined
          : this.#financeRecurrenceRecord(financeRecurrenceActionMatch[1]);
      if (!record) return fail(404, 'not_found', 'Recorrência não encontrada.');
      const action = financeRecurrenceActionMatch[2];
      if (action === 'pause') record.paused = true;
      else if (action === 'resume') record.paused = false;
      else if (action === 'skip') {
        const parsed = financeRecurrenceSkipInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Dia para pular inválido.');
        if (!record.exceptions.includes(parsed.data.day)) record.exceptions.push(parsed.data.day);
        for (const item of this.financeTransactions) {
          if (
            item.deletedAt === null &&
            item.recurrenceId === record.id &&
            item.occurrenceDay === parsed.data.day &&
            item.status === 'planned'
          ) {
            item.deletedAt = this.now;
          }
        }
      }
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('update', 'finance_recurrence', record.id, 'Recorrência alterada');
      return ok(this.#financeRecurrenceOutput(record));
    }

    const financeRecurrenceMatch = /^\/finance\/recurrences\/([^/]+)$/.exec(path);
    if (financeRecurrenceMatch !== null) {
      const record =
        financeRecurrenceMatch[1] === undefined
          ? undefined
          : this.#financeRecurrenceRecord(financeRecurrenceMatch[1]);
      if (!record) return fail(404, 'not_found', 'Recorrência não encontrada.');

      if (method === 'GET') return ok(this.#financeRecurrenceOutput(record));

      if (method === 'PATCH') {
        const parsed = financeRecurrenceUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Recorrência inválida.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'A recorrência mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.amountCents !== undefined) record.amountCents = data.amountCents;
        if (data.accountId !== undefined) record.accountId = data.accountId;
        if (data.transferAccountId !== undefined) record.transferAccountId = data.transferAccountId;
        if (data.categoryId !== undefined) record.categoryId = data.categoryId;
        if (data.description !== undefined) record.description = data.description;
        if (data.note !== undefined) record.note = data.note;
        if (data.paymentMethod !== undefined) record.paymentMethod = data.paymentMethod;
        if (data.rrule !== undefined) record.rrule = data.rrule;
        if (data.startDay !== undefined) record.startDay = data.startDay;
        if (data.endDay !== undefined) record.endDay = data.endDay;
        if (data.remindDaysBefore !== undefined) record.remindDaysBefore = data.remindDaysBefore;
        if (data.autoClear !== undefined) record.autoClear = data.autoClear;
        if (data.isSubscription !== undefined) record.isSubscription = data.isSubscription;
        if (data.tagIds !== undefined) record.tagIds = [...data.tagIds];
        if (data.pageId !== undefined) record.pageId = data.pageId;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_recurrence', record.id, 'Recorrência atualizada');
        return ok(this.#financeRecurrenceOutput(record));
      }

      if (method === 'DELETE') {
        record.deletedAt = this.now;
        for (const item of this.financeTransactions) {
          if (
            item.deletedAt === null &&
            item.recurrenceId === record.id &&
            item.status === 'planned'
          ) {
            item.deletedAt = this.now;
          }
        }
        this.log('delete', 'finance_recurrence', record.id, 'Recorrência excluída');
        return ok({ ok: true });
      }
      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const financeTransactionClearMatch = /^\/finance\/transactions\/([^/]+)\/clear$/.exec(path);
    if (financeTransactionClearMatch !== null && method === 'POST') {
      const record =
        financeTransactionClearMatch[1] === undefined
          ? undefined
          : this.#financeTransactionRecord(financeTransactionClearMatch[1]);
      if (!record) return fail(404, 'not_found', 'Lançamento não encontrado.');
      const parsed = financeTransactionClearInputSchema.safeParse(body ?? {});
      if (!parsed.success) return fail(400, 'validation_error', 'Confirmação inválida.');
      if (parsed.data.amountCents !== undefined) record.amountCents = parsed.data.amountCents;
      record.status = 'cleared';
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('update', 'finance_transaction_edit', record.id, 'Lançamento efetivado');
      return ok(this.#financeTransactionOutput(record));
    }

    const financeTransactionMatch = /^\/finance\/transactions\/([^/]+)$/.exec(path);
    if (financeTransactionMatch !== null) {
      const record =
        financeTransactionMatch[1] === undefined
          ? undefined
          : this.#financeTransactionRecord(financeTransactionMatch[1]);
      if (!record) return fail(404, 'not_found', 'Lançamento não encontrado.');

      if (method === 'GET') return ok(this.#financeTransactionOutput(record));

      if (record.travelExpenseId !== undefined && record.travelExpenseId !== null) {
        if (method === 'PATCH' || method === 'DELETE') {
          const expense = this.travelExpenses.find((item) => item.id === record.travelExpenseId);
          return failWithDetails(
            409,
            'conflict',
            'Edite esse gasto na viagem.',
            expense === undefined ? {} : { tripId: expense.tripId },
          );
        }
      }

      if (method === 'PATCH') {
        const parsed = financeTransactionUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Lançamento inválido.');
        if (parsed.data.baseRevision !== record.revision) {
          return failWithDetails(409, 'conflict', 'O lançamento mudou em outra aba.', {
            currentRevision: record.revision,
            updatedAt: record.updatedAt,
          });
        }
        const data = parsed.data;
        if (data.kind !== undefined) record.kind = data.kind;
        if (data.day !== undefined) record.day = data.day;
        if (data.amountCents !== undefined) record.amountCents = data.amountCents;
        if (data.accountId !== undefined) record.accountId = data.accountId;
        if (data.transferAccountId !== undefined) record.transferAccountId = data.transferAccountId;
        if (data.categoryId !== undefined) record.categoryId = data.categoryId;
        if (data.description !== undefined) record.description = data.description;
        if (data.note !== undefined) record.note = data.note;
        if (data.paymentMethod !== undefined) record.paymentMethod = data.paymentMethod;
        if (data.status !== undefined) record.status = data.status;
        if (data.autoClear !== undefined) record.autoClear = data.autoClear;
        if (data.statementMonth !== undefined) record.statementMonth = data.statementMonth;
        if (data.tagIds !== undefined) record.tagIds = [...data.tagIds];
        if (data.pageId !== undefined) record.pageId = data.pageId;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'finance_transaction_edit', record.id, 'Lançamento atualizado');
        return ok(this.#financeTransactionOutput(record));
      }

      if (method === 'DELETE') {
        const scope = financeTransactionScopeQuerySchema.safeParse({
          ...(query.get('scope') === null ? {} : { scope: query.get('scope') ?? 'one' }),
        });
        if (!scope.success) return fail(400, 'validation_error', 'Escopo inválido.');
        record.deletedAt = this.now;
        if (
          scope.data.scope === 'following' &&
          record.installmentGroupId !== null &&
          record.installmentIndex !== null
        ) {
          for (const item of this.financeTransactions) {
            if (
              item.deletedAt === null &&
              item.installmentGroupId === record.installmentGroupId &&
              item.installmentIndex !== null &&
              item.installmentIndex > record.installmentIndex
            ) {
              item.deletedAt = this.now;
            }
          }
        }
        this.log('delete', 'finance_transaction_edit', record.id, 'Lançamento excluído');
        return ok({ ok: true });
      }
      return fail(404, 'not_found', 'Rota não encontrada.');
    }

    const financeBudgetDefaultMatch = /^\/finance\/budgets\/default\/([^/]+)$/.exec(path);
    if (financeBudgetDefaultMatch !== null && method === 'PUT') {
      const category =
        financeBudgetDefaultMatch[1] === undefined
          ? undefined
          : this.#financeCategoryRecord(financeBudgetDefaultMatch[1]);
      if (!category || category.kind !== 'expense') {
        return fail(404, 'not_found', 'Categoria de despesa não encontrada.');
      }
      const parsed = financeBudgetDefaultInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Orçamento inválido.');
      const existing = this.financeBudgets.find(
        (item) => item.categoryId === category.id && item.month === null,
      );
      if (existing === undefined) {
        this.financeBudgets.push({
          id: this.id(),
          categoryId: category.id,
          month: null,
          startMonth: parsed.data.startMonth,
          amountCents: parsed.data.amountCents,
        });
      } else {
        existing.startMonth = parsed.data.startMonth;
        existing.amountCents = parsed.data.amountCents;
      }
      this.log('update', 'finance_budget', category.id, 'Orçamento padrão definido');
      return ok(this.#financeBudgetMonth(parsed.data.startMonth));
    }

    const financeBudgetMonthMatch = /^\/finance\/budgets\/([^/]+)\/([^/]+)$/.exec(path);
    if (financeBudgetMonthMatch !== null && method === 'PUT') {
      const month = financeBudgetMonthMatch[1] ?? '';
      if (!/^\d{4}-\d{2}$/.test(month)) return fail(400, 'validation_error', 'Mês inválido.');
      const category =
        financeBudgetMonthMatch[2] === undefined
          ? undefined
          : this.#financeCategoryRecord(financeBudgetMonthMatch[2]);
      if (!category || category.kind !== 'expense') {
        return fail(404, 'not_found', 'Categoria de despesa não encontrada.');
      }
      const parsed = financeBudgetMonthInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Orçamento inválido.');
      this.financeBudgets = this.financeBudgets.filter(
        (item) => !(item.categoryId === category.id && item.month === month),
      );
      if (parsed.data.amountCents !== null) {
        this.financeBudgets.push({
          id: this.id(),
          categoryId: category.id,
          month,
          startMonth: `${month}-01`,
          amountCents: parsed.data.amountCents,
        });
      }
      this.log('update', 'finance_budget', category.id, 'Orçamento do mês ajustado');
      return ok(this.#financeBudgetMonth(month));
    }

    const financeBudgetMatch = /^\/finance\/budgets\/([^/]+)$/.exec(path);
    if (financeBudgetMatch !== null && method === 'GET') {
      const month = financeBudgetMatch[1] ?? '';
      if (!/^\d{4}-\d{2}$/.test(month)) return fail(400, 'validation_error', 'Mês inválido.');
      return ok(this.#financeBudgetMonth(month));
    }

    if (route === 'GET /finance/reports/categories') {
      const parsed = financeCategoriesReportQuerySchema.safeParse({
        month: query.get('month') ?? '',
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Mês inválido.');
      const month = parsed.data.month;
      const expenses = this.financeTransactions.filter((item) =>
        item.deletedAt !== null
          ? false
          : item.kind === 'expense' &&
            item.status === 'cleared' &&
            this.#financeBudgetMonthOf(item) === month,
      );
      const totalCents = expenses.reduce((sum, item) => sum + item.amountCents, 0);
      const groups = new Map<
        string,
        { category: FakeFinanceCategoryRecord; total: number; children: Map<string, number> }
      >();
      for (const item of expenses) {
        if (item.categoryId === null) continue;
        const category = this.financeCategories.find(
          (entry) => entry.id === item.categoryId && entry.deletedAt === null,
        );
        if (category === undefined) continue;
        const root =
          category.parentId === null
            ? category
            : this.financeCategories.find(
                (entry) => entry.id === category.parentId && entry.deletedAt === null,
              );
        if (root === undefined) continue;
        const group = groups.get(root.id) ?? {
          category: root,
          total: 0,
          children: new Map<string, number>(),
        };
        group.total += item.amountCents;
        if (category.id !== root.id) {
          group.children.set(
            category.id,
            (group.children.get(category.id) ?? 0) + item.amountCents,
          );
        }
        groups.set(root.id, group);
      }
      const items = [...groups.values()]
        .sort(
          (a, b) => b.total - a.total || a.category.name.localeCompare(b.category.name, 'pt-BR'),
        )
        .map((group) => ({
          categoryId: group.category.id,
          categoryName: group.category.name,
          totalCents: group.total,
          percent: totalCents === 0 ? 0 : Math.min(100, (group.total / totalCents) * 100),
          children: [...group.children.entries()]
            .map(([categoryId, total]) => ({
              categoryId,
              categoryName:
                this.financeCategories.find((item) => item.id === categoryId)?.name ?? '',
              totalCents: total,
            }))
            .sort((a, b) => b.totalCents - a.totalCents),
        }));
      return ok({ month, totalCents, items });
    }

    if (route === 'GET /finance/reports/income-expense') {
      const parsed = financeIncomeExpenseQuerySchema.safeParse({
        ...(query.get('months') === null ? {} : { months: Number(query.get('months')) }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Janela do painel inválida.');
      const endMonth = dayOf(this.now).slice(0, 7);
      const items = [];
      for (let offset = parsed.data.months - 1; offset >= 0; offset -= 1) {
        const month = shiftMonth(endMonth, -offset);
        let incomeCents = 0;
        let expenseCents = 0;
        for (const item of this.financeTransactions) {
          if (item.deletedAt !== null || item.status !== 'cleared') continue;
          if (this.#financeBudgetMonthOf(item) !== month) continue;
          if (item.kind === 'income') incomeCents += item.amountCents;
          else if (item.kind === 'expense') expenseCents += item.amountCents;
        }
        items.push({
          month,
          incomeCents,
          expenseCents,
          netCents: incomeCents - expenseCents,
        });
      }
      return ok({ items });
    }

    if (route === 'GET /finance/reports/net-worth') {
      const parsed = financeNetWorthQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
      });
      if (!parsed.success)
        return fail(400, 'validation_error', 'Intervalo do patrimônio inválido.');
      const items = [];
      for (let month = parsed.data.from; month <= parsed.data.to; month = shiftMonth(month, 1)) {
        const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
          .toISOString()
          .slice(0, 10);
        const day = last > dayOf(this.now) ? dayOf(this.now) : last;
        let balanceCents = 0;
        for (const account of this.financeAccounts) {
          if (account.deletedAt !== null || !this.#financeActiveAt(account, day)) continue;
          balanceCents += this.#financeBalance(account, day);
        }
        items.push({ month, balanceCents });
      }
      return ok({ items });
    }

    if (route === 'GET /finance/reports/month-projection') {
      const parsed = financeMonthProjectionQuerySchema.safeParse({
        ...(query.get('month') === null ? {} : { month: query.get('month') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Mês inválido.');
      const today = dayOf(this.now);
      const month = parsed.data.month ?? today.slice(0, 7);
      const monthStart = `${month}-01`;
      const monthEnd = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0))
        .toISOString()
        .slice(0, 10);
      let incomeCents = 0;
      let expenseCents = 0;
      let plannedIncomeCents = 0;
      let plannedExpenseCents = 0;
      for (const item of this.financeTransactions) {
        if (item.deletedAt !== null || this.#financeBudgetMonthOf(item) !== month) continue;
        if (item.kind !== 'income' && item.kind !== 'expense') continue;
        if (item.status === 'cleared') {
          if (item.kind === 'income') incomeCents += item.amountCents;
          else expenseCents += item.amountCents;
        } else if (item.kind === 'income') plannedIncomeCents += item.amountCents;
        else plannedExpenseCents += item.amountCents;
      }
      for (const record of this.financeRecurrences) {
        if (record.deletedAt !== null || record.paused) continue;
        if (record.kind !== 'income' && record.kind !== 'expense') continue;
        for (const day of this.#financeRecurrenceDays(record, monthStart, monthEnd)) {
          const materialized = this.financeTransactions.some(
            (item) =>
              item.deletedAt === null &&
              item.recurrenceId === record.id &&
              item.occurrenceDay === day,
          );
          if (materialized) continue;
          if (record.kind === 'income') plannedIncomeCents += record.amountCents;
          else plannedExpenseCents += record.amountCents;
        }
      }
      const daysInMonth = Number(monthEnd.slice(8, 10));
      const remaining =
        today < monthStart
          ? daysInMonth
          : today > monthEnd
            ? 0
            : daysInMonth - Number(today.slice(8, 10));
      let previousExpense = 0;
      let historyDays = 0;
      for (let offset = 3; offset >= 1; offset -= 1) {
        const previousMonth = shiftMonth(month, -offset);
        const previousEnd = new Date(
          Date.UTC(Number(previousMonth.slice(0, 4)), Number(previousMonth.slice(5, 7)), 0),
        ).toISOString();
        historyDays += Number(previousEnd.slice(8, 10));
        previousExpense += this.financeTransactions
          .filter(
            (item) =>
              item.deletedAt === null &&
              item.kind === 'expense' &&
              item.status === 'cleared' &&
              this.#financeBudgetMonthOf(item) === previousMonth,
          )
          .reduce((sum, item) => sum + item.amountCents, 0);
      }
      const perDay = historyDays === 0 ? 0 : Math.round(previousExpense / historyDays);
      const variableExpenseCents = perDay * remaining;
      const projectedExpenseCents = expenseCents + plannedExpenseCents + variableExpenseCents;
      return ok({
        month,
        today,
        incomeCents,
        expenseCents,
        plannedIncomeCents,
        plannedExpenseCents,
        variableExpenseCents,
        projectedExpenseCents,
        projectedBalanceCents: incomeCents + plannedIncomeCents - projectedExpenseCents,
      });
    }

    if (route === 'GET /finance/reports/top-expenses') {
      const parsed = financeTopExpensesQuerySchema.safeParse({
        from: query.get('from') ?? '',
        to: query.get('to') ?? '',
        ...(query.get('limit') === null ? {} : { limit: Number(query.get('limit')) }),
      });
      if (!parsed.success)
        return fail(400, 'validation_error', 'Intervalo dos maiores gastos inválido.');
      const items = this.financeTransactions
        .filter(
          (item) =>
            item.deletedAt === null &&
            item.kind === 'expense' &&
            item.status === 'cleared' &&
            item.day >= parsed.data.from &&
            item.day <= parsed.data.to,
        )
        .sort((a, b) => b.amountCents - a.amountCents || a.day.localeCompare(b.day))
        .slice(0, parsed.data.limit)
        .map((item) => ({
          transactionId: item.id,
          day: item.day,
          description: item.description,
          amountCents: Math.abs(item.amountCents),
          categoryId: item.categoryId,
          accountId: item.accountId,
        }));
      return ok({ from: parsed.data.from, to: parsed.data.to, items });
    }

    if (route === 'GET /finance/reports/cash-flow') {
      const parsed = financeCashFlowQuerySchema.safeParse({
        ...(query.get('from') === null ? {} : { from: query.get('from') ?? '' }),
        ...(query.get('to') === null ? {} : { to: query.get('to') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Janela do fluxo inválida.');
      const from = parsed.data.from ?? dayOf(this.now);
      const to = parsed.data.to ?? shiftDay(from, 89);
      const cash = this.financeAccounts.filter(
        (account) =>
          account.deletedAt === null &&
          account.archivedAt === null &&
          account.kind !== 'credit_card',
      );
      let balanceCents = cash.reduce(
        (sum, account) => sum + this.#financeBalance(account, shiftDay(from, -1)),
        0,
      );
      const initialBalanceCents = balanceCents;
      const items = [];
      for (let day = from; day <= to; day = shiftDay(day, 1)) {
        let inflowCents = 0;
        let outflowCents = 0;
        for (const item of this.financeTransactions) {
          if (
            item.deletedAt !== null ||
            item.status !== 'planned' ||
            item.day !== day ||
            (item.kind !== 'income' && item.kind !== 'expense')
          ) {
            continue;
          }
          if (!cash.some((account) => account.id === item.accountId)) continue;
          if (item.kind === 'income') inflowCents += item.amountCents;
          else outflowCents += item.amountCents;
        }
        for (const record of this.financeRecurrences) {
          if (record.deletedAt !== null || record.paused) continue;
          if (record.kind !== 'income' && record.kind !== 'expense') continue;
          if (!cash.some((account) => account.id === record.accountId)) continue;
          if (!this.#financeRecurrenceDays(record, day, day).includes(day)) continue;
          const materialized = this.financeTransactions.some(
            (item) =>
              item.deletedAt === null &&
              item.recurrenceId === record.id &&
              item.occurrenceDay === day,
          );
          if (materialized) continue;
          if (record.kind === 'income') inflowCents += record.amountCents;
          else outflowCents += record.amountCents;
        }
        for (const card of this.financeAccounts) {
          if (card.deletedAt !== null || card.kind !== 'credit_card') continue;
          const month = day.slice(0, 7);
          const statement = this.#financeStatement(card, month);
          if (statement.dueDate !== day) continue;
          if (statement.totalCents === 0 || statement.paidCents >= statement.totalCents) continue;
          outflowCents += statement.totalCents - statement.paidCents;
        }
        balanceCents += inflowCents - outflowCents;
        items.push({ day, balanceCents, inflowCents, outflowCents });
      }
      return ok({ from, to, initialBalanceCents, items });
    }

    if (route === 'GET /finance/overview') {
      const parsed = financeOverviewQuerySchema.safeParse({
        ...(query.get('month') === null ? {} : { month: query.get('month') ?? '' }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Mês inválido.');
      const today = dayOf(this.now);
      const month = parsed.data.month ?? today.slice(0, 7);
      let incomeCents = 0;
      let expenseCents = 0;
      for (const item of this.financeTransactions) {
        if (
          item.deletedAt !== null ||
          item.status !== 'cleared' ||
          this.#financeBudgetMonthOf(item) !== month
        ) {
          continue;
        }
        if (item.kind === 'income') incomeCents += item.amountCents;
        else if (item.kind === 'expense') expenseCents += item.amountCents;
      }
      const accounts = this.financeAccounts
        .filter((item) => item.deletedAt === null && item.archivedAt === null)
        .sort(
          (a, b) =>
            a.position - b.position || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
        )
        .map((item) => this.#financeAccountOutput(item));
      const currentMonth = today.slice(0, 7);
      const statements: FinanceOverviewStatement[] = [];
      const cards = [...this.financeAccounts].sort(
        (a, b) => a.position - b.position || a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      );
      for (const card of cards) {
        if (card.deletedAt !== null || card.archivedAt !== null || card.kind !== 'credit_card') {
          continue;
        }
        if (card.closingDay === null || card.dueDay === null) continue;
        for (let offset = 0; offset <= 1; offset += 1) {
          const statementMonth = shiftMonth(currentMonth, offset);
          const statement = this.#financeStatement(card, statementMonth);
          if (offset > 0 && statement.totalCents === 0 && statement.paidCents === 0) continue;
          statements.push(this.#financeOverviewStatement(card, statementMonth));
        }
      }
      return ok({
        today,
        month,
        netWorthCents: accounts.reduce((sum, account) => sum + account.balanceCents, 0),
        accounts,
        incomeCents,
        expenseCents,
        budgets: this.#financeBudgetMonth(month).items,
        upcomingBills: this.#financeUpcomingBills(today, shiftDay(today, 30)),
        statements: statements.slice(0, LIMITS.financeStatements),
      });
    }

    if (route === 'POST /finance/imports/commit') {
      const parsed = financeImportCommitInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Importação inválida.');
      const preview = this.#financePreviews.get(parsed.data.previewToken);
      if (preview === undefined) {
        return fail(409, 'invalid_state', 'A prévia expirou; envie o arquivo de novo.');
      }
      const account = this.#financeAccountRecord(preview.accountId);
      if (!account) return fail(404, 'not_found', 'Conta não encontrada.');
      const rowsByLine = new Map(preview.rows.map((row) => [row.line, row]));
      const batch: FakeFinanceImportBatchRecord = {
        id: this.id(),
        accountId: preview.accountId,
        format: preview.format,
        fileName: preview.fileName,
        rowCount: preview.rows.length,
        importedCount: 0,
        duplicateCount: preview.duplicateCount,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      const created: FakeFinanceTransactionRecord[] = [];
      for (const choice of parsed.data.rows) {
        if (!choice.include) continue;
        const row = rowsByLine.get(choice.line);
        if (
          row === undefined ||
          row.error !== null ||
          row.amountCents === null ||
          row.day === null
        ) {
          return fail(
            400,
            'validation_error',
            `Linha ${String(choice.line)} não pode ser importada.`,
          );
        }
        const isExpense = row.amountCents < 0;
        const kind: FinanceTransactionKind = isExpense ? 'expense' : 'income';
        const description = choice.description ?? row.description ?? '';
        const categoryId =
          choice.categoryId ??
          row.suggestedCategoryId ??
          this.financeCategories.find(
            (item) => item.deletedAt === null && item.parentId === null && item.kind === kind,
          )?.id ??
          null;
        const statementMonth =
          account.kind === 'credit_card' &&
          account.closingDay !== null &&
          account.dueDay !== null &&
          kind === 'expense'
            ? financeStatementMonth(row.day, account.closingDay, account.dueDay)
            : null;
        created.push({
          id: this.id(),
          kind,
          day: row.day,
          amountCents: Math.abs(row.amountCents),
          accountId: account.id,
          transferAccountId: null,
          categoryId,
          description,
          note: null,
          paymentMethod: null,
          status: row.day > dayOf(this.now) ? 'planned' : 'cleared',
          statementMonth,
          installmentGroupId: null,
          installmentIndex: null,
          installmentCount: null,
          recurrenceId: null,
          occurrenceDay: null,
          importBatchId: batch.id,
          externalId: row.externalId ?? null,
          autoClear: false,
          pageId: null,
          tagIds: [],
          revision: 1,
          createdAt: this.now,
          updatedAt: this.now,
          deletedAt: null,
        });
      }
      batch.importedCount = created.length;
      this.financeTransactions.push(...created);
      this.financeImportBatches.push(batch);
      if (preview.format === 'csv' && preview.mapping !== null) {
        account.csvMapping = preview.mapping;
      }
      this.#financePreviews.delete(parsed.data.previewToken);
      this.log('create', 'finance_import_batch', batch.id, 'Extrato importado');
      return ok(
        {
          id: batch.id,
          accountId: batch.accountId,
          format: batch.format,
          fileName: batch.fileName,
          rowCount: batch.rowCount,
          importedCount: batch.importedCount,
          duplicateCount: batch.duplicateCount,
          createdAt: batch.createdAt,
          updatedAt: batch.updatedAt,
        },
        201,
      );
    }

    const financeImportMatch = /^\/finance\/imports\/([^/]+)$/.exec(path);
    if (financeImportMatch !== null && method === 'DELETE') {
      const batch = this.financeImportBatches.find(
        (item) => item.id === financeImportMatch[1] && item.deletedAt === null,
      );
      if (!batch) return fail(404, 'not_found', 'Importação não encontrada.');
      batch.deletedAt = this.now;
      for (const item of this.financeTransactions) {
        if (item.deletedAt === null && item.importBatchId === batch.id) item.deletedAt = this.now;
      }
      this.log('delete', 'finance_import_batch', batch.id, 'Importação desfeita');
      return ok({ ok: true });
    }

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

    if (route === 'GET /dreams/today') {
      const candidate = this.#dreamTodayCandidate();
      if (candidate === null) return ok(null);
      const board = this.#dreamEnsureMain(null);
      return ok({ dream: this.#dreamOutput(candidate), boardId: board.id });
    }

    if (route === 'GET /dreams/realized') {
      const parsed = dreamRealizedQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de realizados inválido.');
      const data = parsed.data;
      const found = this.dreams
        .filter(
          (item) =>
            item.deletedAt === null &&
            item.status === 'realized' &&
            item.realizedDay !== null &&
            this.#dreamBoardReadable(item.cupolaId) &&
            (data.cupolaId === undefined || item.cupolaId === data.cupolaId) &&
            (data.areaId === undefined || item.lifeAreaId === data.areaId),
        )
        .sort(
          (a, b) =>
            (b.realizedDay ?? '').localeCompare(a.realizedDay ?? '') || a.id.localeCompare(b.id),
        );
      const years = new Map<number, FakeDreamRecord[]>();
      for (const dream of found) {
        const year = Number((dream.realizedDay ?? '').slice(0, 4));
        years.set(year, [...(years.get(year) ?? []), dream]);
      }
      return ok({
        total: found.length,
        years: [...years.entries()]
          .sort((a, b) => b[0] - a[0])
          .map(([year, dreams]) => ({
            year,
            dreams: dreams.map((item) => this.#dreamOutput(item)),
          })),
      });
    }

    if (route === 'PUT /dreams/order') {
      const parsed = dreamOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de sonhos inválida.');
      for (const [index, id] of parsed.data.ids.entries()) {
        const dream = this.dreams.find((item) => item.id === id && item.deletedAt === null);
        if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
        dream.position = index;
        dream.updatedAt = this.now;
      }
      return ok({ ok: true });
    }

    if (route === 'POST /dreams/visit') {
      this.dreamsLastVisitAt = this.now;
      return ok({ ok: true });
    }

    if (route === 'GET /dreams/boards') {
      const parsed = dreamBoardListQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de quadros inválido.');
      const cupolaId = parsed.data.cupolaId;
      if (cupolaId !== undefined) {
        if (!this.#dreamBoardReadable(cupolaId)) {
          return fail(404, 'not_found', 'Cúpula não encontrada.');
        }
      } else {
        this.#dreamEnsureMain(null);
      }
      const boards = this.dreamBoards
        .filter(
          (item) =>
            item.deletedAt === null &&
            this.#dreamBoardReadable(item.cupolaId) &&
            (cupolaId === undefined || item.cupolaId === cupolaId),
        )
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      return ok({ items: boards.map((item) => this.#dreamBoardOutput(item)) });
    }

    if (route === 'POST /dreams/boards') {
      const parsed = dreamBoardCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Quadro inválido.');
      const data = parsed.data;
      const cupolaId = data.cupolaId ?? null;
      if (cupolaId !== null && this.#cupolaRecord(cupolaId) === undefined) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      if (!this.#dreamCanEdit(cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      if (this.#dreamBoardsOf(cupolaId).length >= LIMITS.dreamBoards) {
        return fail(409, 'conflict', 'Teto de quadros atingido.');
      }
      const record = this.#createDreamBoardRecord(data.name, {
        cupolaId,
        background: data.background,
        backgroundFileId: data.upload?.fileId ?? null,
        backgroundThumbFileId: data.upload?.thumbFileId ?? null,
      });
      this.log('create', 'dream_board', record.id, 'Quadro criado');
      return ok(this.#dreamBoardDetail(record), 201);
    }

    if (route === 'PUT /dreams/boards/order') {
      const parsed = dreamBoardOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de quadros inválida.');
      for (const [index, id] of parsed.data.ids.entries()) {
        const board = this.#aliveDreamBoard(id);
        if (board === undefined) return fail(404, 'not_found', 'Quadro não encontrado.');
        board.position = index;
        board.updatedAt = this.now;
      }
      return ok({ ok: true });
    }

    if (route === 'GET /dreams/images/app-photos') {
      const rawLimit = Number(query.get('limit') ?? '50');
      const limit = Number.isFinite(rawLimit)
        ? Math.min(50, Math.max(1, Math.trunc(rawLimit)))
        : 50;
      const items: DreamAppPhoto[] = [];
      for (const photo of this.travelPhotos.filter((item) => item.deletedAt === null)) {
        const trip = this.#travelTrip(photo.tripId);
        if (trip === undefined || !this.#dreamTravelScope(trip.cupolaId)) continue;
        items.push({
          fileId: photo.fileId,
          thumbFileId: photo.fileId,
          group: 'travel',
          title: trip.name,
        });
      }
      for (const attachment of this.attachments) {
        if (attachment.pageId === null) continue;
        const page = this.pages.find(
          (item) => item.id === attachment.pageId && item.deletedAt === null,
        );
        if (page === undefined || !this.#dreamBoardReadable(page.cupolaId)) continue;
        const meta = this.files.find((item) => item.id === attachment.fileId);
        if (meta === undefined || !meta.mime.startsWith('image/')) continue;
        items.push({
          fileId: attachment.fileId,
          thumbFileId: attachment.fileId,
          group: 'note',
          title: page.title,
        });
      }
      const start = Math.max(0, Number(query.get('cursor') ?? '0') || 0);
      const pageItems = items.slice(start, start + limit);
      const next = start + limit;
      return ok({
        items: pageItems,
        nextCursor: next < items.length ? String(next) : null,
      });
    }

    if (route === 'POST /dreams/images') {
      const form = call.form ?? null;
      if (form === null) return fail(400, 'validation_error', 'Arquivo inválido.');
      const file = form.get('file');
      const thumb = form.get('thumb');
      if (!(file instanceof Blob) || !(thumb instanceof Blob)) {
        return fail(400, 'validation_error', 'Arquivo inválido.');
      }
      if (file.size > LIMITS.dreamImageMaxBytes) {
        return fail(413, 'payload_too_large', 'A imagem passa de 15 MB.');
      }
      if (thumb.size > LIMITS.dreamThumbMaxBytes) {
        return fail(413, 'payload_too_large', 'A miniatura passa de 1 MB.');
      }
      const rawScope = form.get('scope');
      const scope = typeof rawScope === 'string' ? rawScope : 'personal';
      const cupolaId = scope === 'personal' ? null : scope;
      if (cupolaId !== null && !this.#dreamBoardReadable(cupolaId)) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      const rawSource = form.get('source');
      const source = typeof rawSource === 'string' ? rawSource : 'upload';
      if (source !== 'upload' && source !== 'app' && source !== 'openverse') {
        return fail(400, 'validation_error', 'Fonte de imagem inválida.');
      }
      let credit: FakeDreamCreditRecord | null = null;
      if (source === 'openverse') {
        const rawOpenverseId = form.get('openverseId');
        const openverseId = typeof rawOpenverseId === 'string' ? rawOpenverseId : '';
        const found = FAKE_OPENVERSE_IMAGES.find((item) => item.id === openverseId);
        if (found === undefined) return fail(404, 'not_found', 'Imagem não encontrada.');
        credit = {
          creator: found.creator,
          creatorUrl: null,
          license: found.license,
          licenseVersion: found.licenseVersion,
          licenseUrl: null,
          landingUrl: null,
          sourceId: found.id,
        };
      }
      const fileMeta = this.#dreamFile(
        file instanceof File ? file.name : 'imagem.webp',
        file.type === '' ? 'image/webp' : file.type,
        file.size,
        LIMITS.dreamImageMaxSide,
        1_440,
      );
      const thumbMeta = this.#dreamFile(
        thumb instanceof File ? thumb.name : 'miniatura.webp',
        thumb.type === '' ? 'image/webp' : thumb.type,
        thumb.size,
        LIMITS.dreamThumbSide,
        270,
      );
      const pair: DreamImagePair = {
        fileId: fileMeta.id,
        thumbFileId: thumbMeta.id,
        source,
        credit,
      };
      return ok(pair, 201);
    }

    if (route === 'GET /dreams/openverse') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'A busca de imagens está desligada nos Ajustes.');
      }
      const parsed = dreamOpenverseQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Busca inválida.');
      this.dreamOpenverseSearches += 1;
      return ok({
        items: FAKE_OPENVERSE_IMAGES.map((item) => ({
          id: item.id,
          title: item.title,
          creator: item.creator,
          license: item.license,
          licenseVersion: item.licenseVersion,
          width: item.width,
          height: item.height,
        })),
        page: parsed.data.page,
        hasMore: parsed.data.page < LIMITS.dreamSearchPage,
      });
    }

    const dreamOpenverseImageMatch = /^\/dreams\/openverse\/([^/]+)\/(thumb|image)$/.exec(path);
    if (dreamOpenverseImageMatch !== null && method === 'GET') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'A busca de imagens está desligada nos Ajustes.');
      }
      const found = FAKE_OPENVERSE_IMAGES.find((item) => item.id === dreamOpenverseImageMatch[1]);
      if (found === undefined) return fail(404, 'not_found', 'Imagem não encontrada.');
      return { status: 200, body: null, raw: { text: 'PNG', contentType: 'image/png' } };
    }

    const dreamTravelCandidatesMatch = /^\/dreams\/boards\/([^/]+)\/travel-candidates$/.exec(path);
    if (dreamTravelCandidatesMatch !== null && method === 'GET') {
      const board = this.#aliveDreamBoard(dreamTravelCandidatesMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      const trips = this.travelTrips
        .filter(
          (item) =>
            item.deletedAt === null &&
            item.status === 'dream' &&
            this.#dreamTravelScope(item.cupolaId) &&
            (board.cupolaId === item.cupolaId ||
              (board.cupolaId === null && item.cupolaId === null)) &&
            this.#dreamOfScopeWithLink(board.cupolaId, 'travel_trip', item.id) === undefined,
        )
        .map((item) => {
          const range = this.#travelRange(item);
          return {
            id: item.id,
            name: item.name,
            status: 'dream' as const,
            startDay: range?.startDay ?? null,
            endDay: range?.endDay ?? null,
            coverFileId: item.coverFileId,
          };
        });
      const places =
        board.cupolaId === null
          ? this.travelPlaces
              .filter(
                (item) =>
                  item.deletedAt === null &&
                  item.kind === 'wish' &&
                  this.#dreamOfScopeWithLink(null, 'travel_place', item.id) === undefined,
              )
              .map((item) => ({
                id: item.id,
                name: item.name,
                city: item.city,
                country: item.country,
              }))
          : [];
      const candidates: DreamTravelCandidates = { trips, places };
      return ok(candidates);
    }

    const dreamFromTravelMatch = /^\/dreams\/boards\/([^/]+)\/from-travel$/.exec(path);
    if (dreamFromTravelMatch !== null && method === 'POST') {
      const board = this.#aliveDreamBoard(dreamFromTravelMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamFromTravelInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Escolha inválida.');
      let title: string;
      let lifeAreaId: string | null = null;
      let tagIds: string[] = [];
      let imageFileId: string | null = null;
      let linkType: 'travel_trip' | 'travel_place';
      let linkId: string;
      if ('tripId' in parsed.data) {
        const trip = this.#travelTrip(parsed.data.tripId);
        if (trip === undefined || !this.#dreamTravelScope(trip.cupolaId)) {
          return fail(404, 'not_found', 'Viagem não encontrada.');
        }
        if (trip.cupolaId !== board.cupolaId) {
          return fail(400, 'validation_error', 'A viagem é de outro escopo.');
        }
        if (this.#dreamOfScopeWithLink(board.cupolaId, 'travel_trip', trip.id) !== undefined) {
          return fail(409, 'conflict', 'A viagem já virou sonho neste escopo.');
        }
        title = trip.name;
        lifeAreaId = trip.lifeAreaId;
        tagIds =
          this.taggings.find(
            (item) => item.entityType === 'travel_trip' && item.entityId === trip.id,
          )?.tagIds ?? [];
        imageFileId = trip.coverFileId;
        linkType = 'travel_trip';
        linkId = trip.id;
      } else {
        if (board.cupolaId !== null) {
          return fail(400, 'validation_error', 'Lugares só entram em quadro pessoal.');
        }
        const place = this.travelPlaces.find(
          (item) =>
            'placeId' in parsed.data && item.id === parsed.data.placeId && item.deletedAt === null,
        );
        if (place === undefined || place.kind !== 'wish') {
          return fail(404, 'not_found', 'Lugar não encontrado.');
        }
        if (this.#dreamOfScopeWithLink(null, 'travel_place', place.id) !== undefined) {
          return fail(409, 'conflict', 'O lugar já virou sonho.');
        }
        title = `${place.name}, ${place.country}`;
        linkType = 'travel_place';
        linkId = place.id;
      }
      const dream = this.#createDreamRecord(title, {
        cupolaId: board.cupolaId,
        lifeAreaId,
        tagIds,
        image:
          imageFileId === null
            ? null
            : { fileId: imageFileId, thumbFileId: imageFileId, source: 'app' },
      });
      this.dreamLinks.push({
        id: this.id(),
        dreamId: dream.id,
        targetType: linkType,
        targetId: linkId,
        suggestionDismissedAt: null,
        revision: 1,
        deletedAt: null,
      });
      this.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
      this.log('create', 'dream', dream.id, 'Sonho criado de Viagens');
      return ok(this.#dreamDetail(dream), 201);
    }

    const dreamBoardByIdMatch = /^\/dreams\/boards\/([^/]+)$/.exec(path);
    if (dreamBoardByIdMatch !== null) {
      const board = this.#aliveDreamBoard(dreamBoardByIdMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      if (method === 'GET') return ok(this.#dreamBoardDetail(board));
      if (method === 'PATCH') {
        if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        const parsed = dreamBoardUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Quadro inválido.');
        if (parsed.data.baseRevision !== board.revision) return this.#dreamConflict();
        board.name = parsed.data.name;
        board.revision += 1;
        board.updatedAt = this.now;
        this.log('update', 'dream_board_edit', board.id, 'Quadro renomeado');
        return ok(this.#dreamBoardDetail(board));
      }
      if (method === 'DELETE') {
        if (!this.#dreamCanOwn(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        const wasMain = board.isMain;
        let mainBoardId: string | null = null;
        board.deletedAt = this.now;
        board.isMain = false;
        for (const item of this.dreamBoardItems) {
          if (item.boardId === board.id) item.deletedAt = this.now;
        }
        if (wasMain) {
          const next = this.#dreamBoardsOf(board.cupolaId)[0];
          if (next !== undefined) {
            next.isMain = true;
            next.revision += 1;
            mainBoardId = next.id;
          }
        }
        this.log('delete', 'dream_board_delete', board.id, 'Quadro apagado');
        return ok({ ok: true, mainBoardId });
      }
    }

    const dreamBoardActionMatch = /^\/dreams\/boards\/([^/]+)\/(main|background|layout)$/.exec(
      path,
    );
    if (dreamBoardActionMatch !== null && method === 'PUT') {
      const board = this.#aliveDreamBoard(dreamBoardActionMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      const action = dreamBoardActionMatch[2];
      if (action === 'main') {
        if (!this.#dreamCanOwn(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        for (const item of this.#dreamBoardsOf(board.cupolaId)) item.isMain = false;
        board.isMain = true;
        board.revision += 1;
        board.updatedAt = this.now;
        this.log('update', 'dream_board_main', board.id, 'Quadro principal alterado');
        return ok(this.#dreamBoardDetail(board));
      }
      if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      if (action === 'background') {
        const parsed = dreamBoardBackgroundInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Fundo inválido.');
        board.background = parsed.data.background;
        board.backgroundFileId = parsed.data.upload?.fileId ?? null;
        board.backgroundThumbFileId = parsed.data.upload?.thumbFileId ?? null;
        board.revision += 1;
        board.updatedAt = this.now;
        this.log('update', 'dream_board_edit', board.id, 'Fundo do quadro alterado');
        return ok(this.#dreamBoardDetail(board));
      }
      const parsed = dreamLayoutInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Layout inválido.');
      if (parsed.data.layoutRevision !== board.layoutRevision) {
        return fail(409, 'conflict', 'O quadro foi movido em outro lugar. Recarregue.');
      }
      for (const item of parsed.data.items) {
        const record = this.dreamBoardItems.find(
          (entry) => entry.id === item.id && entry.boardId === board.id && entry.deletedAt === null,
        );
        if (record === undefined) return fail(404, 'not_found', 'Item não encontrado.');
        record.x = item.x;
        record.y = item.y;
        record.width = item.width;
        record.height = item.height;
        record.rotation = item.rotation;
        record.z = item.z;
        record.revision += 1;
      }
      board.layoutRevision += 1;
      board.updatedAt = this.now;
      this.log('update', 'dream_board_layout', board.id, 'Layout do quadro alterado');
      return ok(this.#dreamBoardDetail(board));
    }

    const dreamBoardItemsMatch = /^\/dreams\/boards\/([^/]+)\/items$/.exec(path);
    if (dreamBoardItemsMatch !== null && method === 'POST') {
      const board = this.#aliveDreamBoard(dreamBoardItemsMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamBoardItemCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Item inválido.');
      if (this.#dreamItemsOf(board.id).length >= LIMITS.dreamBoardItems) {
        return fail(409, 'conflict', 'Teto de itens do quadro atingido.');
      }
      const data = parsed.data;
      const geometry = this.#dreamGeometryOf(data.geometry, board.id);
      let record: FakeDreamBoardItemRecord;
      if (data.kind === 'dream') {
        const dream = this.dreams.find(
          (item) => item.id === data.dreamId && item.deletedAt === null,
        );
        if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
        if (dream.cupolaId !== board.cupolaId) {
          return fail(400, 'validation_error', 'Item de outro escopo. Use Copiar para…');
        }
        if (
          this.dreamBoardItems.some(
            (item) =>
              item.boardId === board.id && item.dreamId === dream.id && item.deletedAt === null,
          )
        ) {
          return fail(409, 'conflict', 'O sonho já está no quadro.');
        }
        record = {
          id: this.id(),
          boardId: board.id,
          kind: 'dream',
          dreamId: dream.id,
          text: null,
          textStyle: null,
          imageFileId: null,
          imageThumbFileId: null,
          imageSource: null,
          credit: null,
          ...geometry,
          mosaicPosition: this.#dreamItemsOf(board.id).length,
          revision: 1,
          deletedAt: null,
        };
      } else if (data.kind === 'text') {
        record = {
          id: this.id(),
          boardId: board.id,
          kind: 'text',
          dreamId: null,
          text: data.text,
          textStyle: data.textStyle ?? 'phrase',
          imageFileId: null,
          imageThumbFileId: null,
          imageSource: null,
          credit: null,
          ...geometry,
          mosaicPosition: this.#dreamItemsOf(board.id).length,
          revision: 1,
          deletedAt: null,
        };
      } else {
        const upload = data.upload;
        const image = this.#dreamImageFromUpload(upload);
        if (image.fileId === '') return fail(400, 'validation_error', 'Imagem inválida.');
        record = {
          id: this.id(),
          boardId: board.id,
          kind: 'image',
          dreamId: null,
          text: null,
          textStyle: null,
          imageFileId: image.fileId,
          imageThumbFileId: image.thumbFileId,
          imageSource: image.source,
          credit: image.credit,
          ...geometry,
          mosaicPosition: this.#dreamItemsOf(board.id).length,
          revision: 1,
          deletedAt: null,
        };
      }
      this.dreamBoardItems.push(record);
      board.updatedAt = this.now;
      this.log('create', 'dream_board_item', record.id, 'Item adicionado ao quadro');
      return ok(this.#dreamItemOutput(record), 201);
    }

    const dreamMosaicMoveMatch = /^\/dreams\/boards\/([^/]+)\/items\/([^/]+)\/mosaic-move$/.exec(
      path,
    );
    if (dreamMosaicMoveMatch !== null && method === 'POST') {
      const board = this.#aliveDreamBoard(dreamMosaicMoveMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamMosaicMoveInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Movimento inválido.');
      if (parsed.data.layoutRevision !== board.layoutRevision) {
        return fail(409, 'conflict', 'O quadro mudou em outro lugar. Recarregue.');
      }
      const items = this.#dreamItemsOf(board.id);
      const moving = items.find((item) => item.id === dreamMosaicMoveMatch[2]);
      if (moving === undefined) return fail(404, 'not_found', 'Item não encontrado.');
      const rest = items.filter((item) => item.id !== moving.id);
      let index = rest.length;
      if (parsed.data.beforeId !== null) {
        const before = rest.findIndex((item) => item.id === parsed.data.beforeId);
        if (before < 0) return fail(404, 'not_found', 'Item não encontrado.');
        index = before;
      }
      rest.splice(index, 0, moving);
      for (const [position, item] of rest.entries()) item.mosaicPosition = position;
      board.layoutRevision += 1;
      board.updatedAt = this.now;
      this.log('update', 'dream_board_mosaic', board.id, 'Ordem do mosaico alterada');
      return ok(this.#dreamBoardDetail(board));
    }

    const dreamBoardItemMatch = /^\/dreams\/boards\/([^/]+)\/items\/([^/]+)$/.exec(path);
    if (dreamBoardItemMatch !== null) {
      const board = this.#aliveDreamBoard(dreamBoardItemMatch[1] ?? '');
      if (board === undefined || !this.#dreamBoardReadable(board.cupolaId)) {
        return fail(404, 'not_found', 'Quadro não encontrado.');
      }
      if (!this.#dreamCanEdit(board.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const record = this.dreamBoardItems.find(
        (item) =>
          item.id === dreamBoardItemMatch[2] &&
          item.boardId === board.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Item não encontrado.');
      if (method === 'PATCH') {
        const parsed = dreamBoardItemUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Item inválido.');
        if (parsed.data.baseRevision !== record.revision) return this.#dreamConflict();
        if (parsed.data.text !== undefined) record.text = parsed.data.text;
        if (parsed.data.textStyle !== undefined) record.textStyle = parsed.data.textStyle;
        record.revision += 1;
        board.updatedAt = this.now;
        this.log('update', 'dream_board_item', record.id, 'Item do quadro alterado');
        return ok(this.#dreamItemOutput(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        board.updatedAt = this.now;
        this.log('delete', 'dream_board_item_delete', record.id, 'Item apagado do quadro');
        return ok({ ok: true });
      }
    }

    const dreamImpactMatch = /^\/dreams\/([^/]+)\/impact$/.exec(path);
    if (dreamImpactMatch !== null && method === 'GET') {
      const dream = this.dreams.find(
        (item) => item.id === dreamImpactMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      const mentions = this.pages.filter(
        (page) => page.deletedAt === null && this.#dreamMentionIds(page.doc).includes(dream.id),
      ).length;
      return ok({
        boards: this.#dreamBoardsOfDream(dream.id).length,
        links: this.#dreamLinksOf(dream.id).length,
        mentions,
      });
    }

    const dreamImageMatch = /^\/dreams\/([^/]+)\/image$/.exec(path);
    if (dreamImageMatch !== null && method === 'PUT') {
      const dream = this.dreams.find(
        (item) => item.id === dreamImageMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamImageInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Imagem inválida.');
      this.#dreamSetImage(dream, parsed.data.upload);
      dream.revision += 1;
      dream.updatedAt = this.now;
      this.log('update', 'dream_edit', dream.id, 'Imagem do sonho alterada');
      return ok(this.#dreamDetail(dream));
    }

    const dreamActionMatch = /^\/dreams\/([^/]+)\/(realize|unrealize|copy)$/.exec(path);
    if (dreamActionMatch !== null && method === 'POST') {
      const dream = this.dreams.find(
        (item) => item.id === dreamActionMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      const action = dreamActionMatch[2];
      if (action === 'realize') {
        if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        const parsed = dreamRealizeInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Realizado inválido.');
        if (parsed.data.day > dayOf(this.now)) {
          return fail(400, 'validation_error', 'O dia do realizado não pode estar no futuro.');
        }
        dream.status = 'realized';
        dream.realizedDay = parsed.data.day;
        dream.realizedNote = parsed.data.note ?? null;
        if (parsed.data.photo !== undefined && parsed.data.photo !== null) {
          dream.realizedFileId = parsed.data.photo.fileId;
          dream.realizedThumbFileId = parsed.data.photo.thumbFileId;
        }
        dream.revision += 1;
        dream.updatedAt = this.now;
        this.log('update', 'dream_realize', dream.id, 'Sonho realizado');
        return ok(this.#dreamDetail(dream));
      }
      if (action === 'unrealize') {
        if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        dream.status = this.#dreamLinksOf(dream.id).length > 0 ? 'on_the_way' : 'dreaming';
        dream.realizedDay = null;
        dream.realizedNote = null;
        dream.realizedFileId = null;
        dream.realizedThumbFileId = null;
        dream.revision += 1;
        dream.updatedAt = this.now;
        this.log('update', 'dream_unrealize', dream.id, 'Sonho levado de volta');
        return ok(this.#dreamDetail(dream));
      }
      if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamCopyInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Cópia inválida.');
      const cupolaId = parsed.data.cupolaId;
      if (cupolaId !== null && !this.#dreamBoardReadable(cupolaId)) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      if (!this.#dreamCanEdit(cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const copyImage =
        dream.imageFileId === null || dream.imageThumbFileId === null
          ? null
          : {
              fileId: this.#dreamFile('copia.webp', 'image/webp', 2_048, 2_560, 1_440).id,
              thumbFileId: this.#dreamFile('copia-thumb.webp', 'image/webp', 512, 480, 270).id,
              source: dream.imageSource ?? 'upload',
            };
      const copy = this.#createDreamRecord(dream.title, {
        cupolaId,
        phrase: dream.phrase,
        lifeAreaId: cupolaId === null ? dream.lifeAreaId : null,
        tagIds: this.#dreamTagIds(dream.id),
        horizon: {
          kind: dream.horizonKind,
          year: dream.horizonYear,
          day: dream.horizonDay,
        },
        image: copyImage,
        credit: dream.credit,
      });
      this.log('create', 'dream_copy', copy.id, 'Sonho copiado');
      return ok(this.#dreamDetail(copy), 201);
    }

    const dreamLinksMatch = /^\/dreams\/([^/]+)\/links$/.exec(path);
    if (dreamLinksMatch !== null) {
      const dream = this.dreams.find(
        (item) => item.id === dreamLinksMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined || !this.#dreamBoardReadable(dream.cupolaId)) {
        return fail(404, 'not_found', 'Sonho não encontrado.');
      }
      if (method === 'GET') {
        const items: DreamLink[] = this.#dreamLinksOf(dream.id).flatMap((link) => {
          const reading = this.#dreamReading(link);
          if (reading === null) return [];
          return [
            {
              id: link.id,
              targetType: link.targetType,
              targetId: link.targetId,
              title: reading.title,
              label: reading.label,
              percent: reading.percent,
              fulfilled: reading.fulfilled,
              suggestionDismissedAt: link.suggestionDismissedAt,
            },
          ];
        });
        return ok({ items });
      }
      if (method === 'POST') {
        if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        const parsed = dreamLinkInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Ligação inválida.');
        const reading = this.#dreamLinkReadingOr404(parsed.data.targetType, parsed.data.targetId);
        if (reading === null) return fail(404, 'not_found', 'Alvo não encontrado.');
        if (this.#dreamHasLink(dream.id, parsed.data.targetType, parsed.data.targetId)) {
          return fail(409, 'conflict', 'Essa ligação já existe.');
        }
        if (this.#dreamLinksOf(dream.id).length >= LIMITS.dreamLinksPerDream) {
          return fail(409, 'conflict', 'Teto de ligações atingido.');
        }
        this.dreamLinks.push({
          id: this.id(),
          dreamId: dream.id,
          targetType: parsed.data.targetType,
          targetId: parsed.data.targetId,
          suggestionDismissedAt: null,
          revision: 1,
          deletedAt: null,
        });
        if (dream.status === 'dreaming') dream.status = 'on_the_way';
        dream.revision += 1;
        dream.updatedAt = this.now;
        this.log('update', 'dream_link', dream.id, 'Sonho ligado a um alvo');
        return ok(this.#dreamDetail(dream));
      }
    }

    const dreamLinkMatch = /^\/dreams\/([^/]+)\/links\/([^/]+)$/.exec(path);
    if (dreamLinkMatch !== null && method === 'DELETE') {
      const dream = this.dreams.find(
        (item) => item.id === dreamLinkMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const link = this.#dreamLinksOf(dream.id).find((item) => item.id === dreamLinkMatch[2]);
      if (link === undefined) return fail(404, 'not_found', 'Ligação não encontrada.');
      link.deletedAt = this.now;
      dream.revision += 1;
      dream.updatedAt = this.now;
      this.log('update', 'dream_link', dream.id, 'Ligação desfeita');
      return ok(this.#dreamDetail(dream));
    }

    const dreamDismissMatch = /^\/dreams\/([^/]+)\/links\/([^/]+)\/dismiss$/.exec(path);
    if (dreamDismissMatch !== null && method === 'POST') {
      const dream = this.dreams.find(
        (item) => item.id === dreamDismissMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const link = this.#dreamLinksOf(dream.id).find((item) => item.id === dreamDismissMatch[2]);
      if (link === undefined) return fail(404, 'not_found', 'Ligação não encontrada.');
      link.suggestionDismissedAt = this.now;
      this.log('update', 'dream_link', dream.id, 'Sugestão de realizado dispensada');
      return ok(this.#dreamDetail(dream));
    }

    const dreamTransformMatch = /^\/dreams\/([^/]+)\/transform$/.exec(path);
    if (dreamTransformMatch !== null && method === 'POST') {
      const dream = this.dreams.find(
        (item) => item.id === dreamTransformMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined) return fail(404, 'not_found', 'Sonho não encontrado.');
      if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      const parsed = dreamTransformInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Transformação inválida.');
      const input = parsed.data;
      let targetId: string;
      let targetType: 'goal' | 'project' | 'travel_trip' | 'travel_place';
      if (input.target === 'goal') {
        const goalOptions: FakeGoalOptions = {
          kind: input.fields.kind,
          lifeAreaId: dream.lifeAreaId,
        };
        if (input.fields.unit !== undefined) goalOptions.unit = input.fields.unit;
        if (input.fields.startValue !== undefined) goalOptions.startValue = input.fields.startValue;
        if (input.fields.targetValue !== undefined)
          goalOptions.targetValue = input.fields.targetValue;
        if (input.fields.dueDay !== undefined) goalOptions.dueDay = input.fields.dueDay;
        const goal = this.addGoal(dream.title, goalOptions);
        targetId = goal.id;
        targetType = 'goal';
      } else if (input.target === 'project') {
        const projectOptions: FakeProjectOptions = {};
        if (dream.cupolaId !== null) projectOptions.cupolaId = dream.cupolaId;
        if (dream.lifeAreaId !== null) projectOptions.lifeAreaId = dream.lifeAreaId;
        const project = this.addProject(dream.title, projectOptions);
        targetId = project.id;
        targetType = 'project';
      } else if (input.target === 'travel_trip') {
        const trip = this.addTravelTrip(dream.title, {
          cupolaId: dream.cupolaId,
          lifeAreaId: dream.lifeAreaId,
          tagIds: this.#dreamTagIds(dream.id),
          status: 'dream',
          startDay: input.fields.startDay ?? null,
          endDay: input.fields.endDay ?? null,
          ...(input.fields.timeZone === undefined || input.fields.timeZone === null
            ? {}
            : { timeZone: input.fields.timeZone }),
        });
        targetId = trip.id;
        targetType = 'travel_trip';
      } else {
        const place = this.addTravelPlace(dream.title, {
          city: input.fields.city,
          country: input.fields.country,
          kind: 'wish',
        });
        targetId = place.id;
        targetType = 'travel_place';
      }
      this.dreamLinks.push({
        id: this.id(),
        dreamId: dream.id,
        targetType,
        targetId,
        suggestionDismissedAt: null,
        revision: 1,
        deletedAt: null,
      });
      if (dream.status === 'dreaming') dream.status = 'on_the_way';
      dream.revision += 1;
      dream.updatedAt = this.now;
      this.log('create', 'dream_transform', dream.id, 'Sonho transformado');
      return ok(this.#dreamDetail(dream));
    }

    if (route === 'GET /dreams') {
      const rawQuery = Object.fromEntries(query.entries());
      const parsed = dreamListQuerySchema.safeParse(rawQuery);
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de sonhos inválido.');
      const data = parsed.data;
      const needle = data.q?.toLowerCase() ?? null;
      const candidates = this.dreams
        .filter((item) => {
          if (item.deletedAt !== null) return false;
          if (!this.#dreamBoardReadable(item.cupolaId)) return false;
          if (data.status !== undefined && item.status !== data.status) return false;
          if (data.areaId !== undefined && item.lifeAreaId !== data.areaId) return false;
          if (data.horizon !== undefined && item.horizonKind !== data.horizon) return false;
          if (data.cupolaId !== undefined && item.cupolaId !== data.cupolaId) return false;
          if (data.tagId !== undefined && !this.#dreamTagIds(item.id).includes(data.tagId)) {
            return false;
          }
          if (data.boardId !== undefined) {
            if (data.boardId === 'none') {
              const inAnyBoard = this.dreamBoardItems.some(
                (entry) =>
                  entry.dreamId === item.id &&
                  entry.deletedAt === null &&
                  this.#aliveDreamBoard(entry.boardId) !== undefined,
              );
              if (inAnyBoard) return false;
            } else {
              const board = this.#aliveDreamBoard(data.boardId);
              if (board === undefined) return false;
              if (
                !this.dreamBoardItems.some(
                  (entry) =>
                    entry.boardId === board.id &&
                    entry.dreamId === item.id &&
                    entry.deletedAt === null,
                )
              ) {
                return false;
              }
            }
          }
          if (needle !== null) {
            const haystack = [item.title, item.phrase ?? ''].join(' ').toLowerCase();
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (data.sort === 'name') return a.title.localeCompare(b.title, 'pt-BR');
          if (data.sort === 'created') return b.createdAt - a.createdAt || a.id.localeCompare(b.id);
          if (data.sort === 'horizon') {
            const keyA = a.horizonDay ?? String(a.horizonYear ?? '9999');
            const keyB = b.horizonDay ?? String(b.horizonYear ?? '9999');
            return keyA.localeCompare(keyB) || a.position - b.position;
          }
          return a.position - b.position || a.id.localeCompare(b.id);
        });
      const start = Math.max(0, Number(data.cursor ?? '0') || 0);
      const page = candidates.slice(start, start + data.limit);
      const next = start + data.limit;
      return ok({
        items: page.map((item) => this.#dreamOutput(item)),
        nextCursor: next < candidates.length ? String(next) : null,
      });
    }

    if (route === 'POST /dreams') {
      const parsed = dreamCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Sonho inválido.');
      const data = parsed.data;
      const cupolaId = data.cupolaId ?? null;
      if (cupolaId !== null && this.#cupolaRecord(cupolaId) === undefined) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      if (!this.#dreamCanEdit(cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
      if (
        this.dreams.filter((item) => item.deletedAt === null && item.cupolaId === cupolaId)
          .length >= LIMITS.dreams
      ) {
        return fail(409, 'conflict', 'Teto de sonhos atingido.');
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((item) => item.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      let board: FakeDreamBoardRecord | undefined;
      if (data.boardId !== undefined) {
        board = this.#aliveDreamBoard(data.boardId);
        if (board === undefined) return fail(404, 'not_found', 'Quadro não encontrado.');
        if (board.cupolaId !== cupolaId) {
          return fail(400, 'validation_error', 'Quadro de outro escopo.');
        }
      }
      const dream = this.#createDreamRecord(data.title, {
        cupolaId,
        phrase: data.phrase ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        tagIds: data.tagIds ?? [],
        ...(data.horizon === undefined ? {} : { horizon: data.horizon }),
        ...(data.image === undefined
          ? {}
          : {
              image:
                data.image === null
                  ? null
                  : {
                      fileId: data.image.fileId,
                      thumbFileId: data.image.thumbFileId,
                      source: data.image.source,
                      credit: this.#dreamCreditFromInput(data.image.credit),
                    },
            }),
      });
      if (board !== undefined) {
        const geometry = this.#dreamGeometryOf(data.at, board.id);
        const record: FakeDreamBoardItemRecord = {
          id: this.id(),
          boardId: board.id,
          kind: 'dream',
          dreamId: dream.id,
          text: null,
          textStyle: null,
          imageFileId: null,
          imageThumbFileId: null,
          imageSource: null,
          credit: null,
          ...geometry,
          mosaicPosition: this.#dreamItemsOf(board.id).length,
          revision: 1,
          deletedAt: null,
        };
        this.dreamBoardItems.push(record);
      }
      this.log('create', 'dream', dream.id, 'Sonho criado');
      return ok(this.#dreamDetail(dream), 201);
    }

    const dreamByIdMatch = /^\/dreams\/([^/]+)$/.exec(path);
    if (dreamByIdMatch !== null) {
      const dream = this.dreams.find(
        (item) => item.id === dreamByIdMatch[1] && item.deletedAt === null,
      );
      if (dream === undefined || !this.#dreamBoardReadable(dream.cupolaId)) {
        return fail(404, 'not_found', 'Sonho não encontrado.');
      }
      if (method === 'GET') return ok(this.#dreamDetail(dream));
      if (method === 'PATCH') {
        if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        const parsed = dreamUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Sonho inválido.');
        const data = parsed.data;
        if (data.baseRevision !== dream.revision) return this.#dreamConflict();
        if (data.title !== undefined) dream.title = data.title;
        if (data.phrase !== undefined) dream.phrase = data.phrase;
        if (data.lifeAreaId !== undefined) {
          if (
            data.lifeAreaId !== null &&
            !this.lifeAreas.some((item) => item.id === data.lifeAreaId)
          ) {
            return fail(404, 'not_found', 'Área da vida não encontrada.');
          }
          dream.lifeAreaId = data.lifeAreaId;
        }
        if (data.horizon !== undefined) {
          dream.horizonKind = data.horizon.kind;
          dream.horizonYear = data.horizon.year ?? null;
          dream.horizonDay = data.horizon.day ?? null;
        }
        if (data.tagIds !== undefined) this.#setDreamTags(dream.id, data.tagIds);
        if (data.pageId !== undefined) {
          if (data.pageId !== null) {
            const page = this.pages.find(
              (item) => item.id === data.pageId && item.deletedAt === null,
            );
            if (page === undefined) return fail(404, 'not_found', 'Página não encontrada.');
          }
          dream.pageId = data.pageId;
        }
        if (data.status !== undefined) dream.status = data.status;
        if (data.position !== undefined) dream.position = data.position;
        dream.revision += 1;
        dream.updatedAt = this.now;
        this.log('update', 'dream_edit', dream.id, 'Sonho atualizado');
        return ok(this.#dreamDetail(dream));
      }
      if (method === 'DELETE') {
        if (!this.#dreamCanEdit(dream.cupolaId)) return fail(403, 'forbidden', 'Sem permissão.');
        dream.deletedAt = this.now;
        for (const item of this.dreamBoardItems) {
          if (item.dreamId === dream.id) item.deletedAt = this.now;
        }
        for (const link of this.dreamLinks) {
          if (link.dreamId === dream.id) link.deletedAt = this.now;
        }
        this.log('delete', 'dream_delete', dream.id, 'Sonho apagado');
        return ok({ ok: true });
      }
    }

    if (route === 'GET /travel/trips/overview') return ok(this.#travelOverview());

    if (route === 'PUT /travel/trips/order') {
      const parsed = travelTripOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de viagens inválida.');
      for (const [index, id] of parsed.data.ids.entries()) {
        const trip = this.#travelTrip(id);
        if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
        trip.position = index;
        trip.updatedAt = this.now;
      }
      return ok({ ok: true });
    }

    if (route === 'GET /travel/trips') {
      const rawQuery = Object.fromEntries(query.entries());
      const parsed = travelTripListQuerySchema.safeParse({
        ...rawQuery,
        ...(rawQuery.year === undefined ? {} : { year: Number(rawQuery.year) }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de viagens inválido.');
      const data = parsed.data;
      const needle = data.q?.toLowerCase() ?? null;
      const candidates = this.travelTrips
        .filter((trip) => {
          if (trip.deletedAt !== null) return false;
          if (data.status !== undefined && this.#travelStatus(trip) !== data.status) return false;
          if (data.cupolaId !== undefined && trip.cupolaId !== data.cupolaId) return false;
          if (data.areaId !== undefined && trip.lifeAreaId !== data.areaId) return false;
          if (
            data.tagId !== undefined &&
            !this.taggings.some(
              (item) =>
                item.entityType === 'travel_trip' &&
                item.entityId === trip.id &&
                item.tagIds.includes(data.tagId as string),
            )
          ) {
            return false;
          }
          const range = this.#travelRange(trip);
          if (data.year !== undefined) {
            const year = range === null ? null : Number(range.startDay.slice(0, 4));
            if (year !== data.year) return false;
          }
          if (needle !== null) {
            const stops = this.#travelStops(trip.id);
            const haystack = [trip.name, ...stops.map((stop) => `${stop.city} ${stop.country}`)]
              .join(' ')
              .toLowerCase();
            if (!haystack.includes(needle)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (data.sort === 'name') return a.name.localeCompare(b.name, 'pt-BR');
          if (data.sort === 'created') return b.createdAt - a.createdAt;
          const rangeA = this.#travelRange(a);
          const rangeB = this.#travelRange(b);
          return (
            (rangeA?.startDay ?? '9999-12-31').localeCompare(rangeB?.startDay ?? '9999-12-31') ||
            a.position - b.position ||
            a.id.localeCompare(b.id)
          );
        });
      const start = Math.max(0, Number(data.cursor ?? '0') || 0);
      const page = candidates.slice(start, start + data.limit);
      const next = start + data.limit;
      return ok({
        items: page.map((item) => this.#travelTripOutput(item)),
        nextCursor: next < candidates.length ? String(next) : null,
      });
    }

    if (route === 'POST /travel/trips') {
      const parsed = travelTripCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Viagem inválida.');
      const data = parsed.data;
      if (this.travelTrips.filter((item) => item.deletedAt === null).length >= LIMITS.travelTrips) {
        return fail(409, 'conflict', 'Teto de viagens atingido.');
      }
      if (
        data.cupolaId !== undefined &&
        data.cupolaId !== null &&
        !this.cupolas.some((item) => item.id === data.cupolaId)
      ) {
        return fail(404, 'not_found', 'Cúpula não encontrada.');
      }
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((item) => item.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      const defaultAccountId =
        data.defaultAccountId !== undefined
          ? data.defaultAccountId
          : (this.financeAccounts.find(
              (item) => item.deletedAt === null && item.archivedAt === null,
            )?.id ?? null);
      if (
        defaultAccountId !== null &&
        !this.financeAccounts.some(
          (item) => item.id === defaultAccountId && item.deletedAt === null,
        )
      ) {
        return fail(404, 'not_found', 'Conta não encontrada.');
      }
      const hasDates = data.startDay !== undefined && data.startDay !== null;
      const trip = this.addTravelTrip(data.name, {
        cupolaId: data.cupolaId ?? null,
        lifeAreaId: data.lifeAreaId ?? null,
        tagIds: data.tagIds ?? [],
        status: data.status ?? (hasDates ? 'planning' : 'dream'),
        startDay: data.startDay ?? null,
        endDay: data.endDay ?? null,
        ...(data.timeZone === undefined ? {} : { timeZone: data.timeZone }),
        defaultAccountId,
        budgetTotalCents: data.budgetTotalCents ?? 0,
        remindEnabled: data.remindEnabled ?? true,
        goalId: data.goalId ?? null,
        wishPlaceId: data.wishPlaceId ?? null,
        stops: data.stops ?? [],
        createNote: true,
        seedChecklists: true,
      });
      const record = this.#travelTrip(trip.id);
      if (record === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      this.#travelSyncStoredStatus(record);
      for (const category of FAKE_TRAVEL_BUDGET_CATEGORIES) {
        this.travelBudgets.push({ tripId: record.id, category, plannedCents: 0, revision: 1 });
      }
      this.log('create', 'travel_trip', record.id, 'Viagem criada');
      return ok(this.#travelTripDetail(record), 201);
    }

    const travelTripImpactMatch = /^\/travel\/trips\/([^/]+)\/impact$/.exec(path);
    if (travelTripImpactMatch !== null && method === 'GET') {
      const trip = this.#travelTrip(travelTripImpactMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      return ok(this.#travelImpact(trip));
    }

    const travelTripActionMatch = /^\/travel\/trips\/([^/]+)\/(cover|area|goal|account)$/.exec(
      path,
    );
    if (travelTripActionMatch !== null && method === 'PUT') {
      const trip = this.#travelTrip(travelTripActionMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const action = travelTripActionMatch[2];
      if (action === 'cover') {
        const parsed = travelTripCoverInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Capa inválida.');
        if (parsed.data.baseRevision !== trip.revision) return this.#travelConflict(trip);
        const photo = this.travelPhotos.find(
          (item) =>
            item.id === parsed.data.photoId && item.tripId === trip.id && item.deletedAt === null,
        );
        if (photo === undefined) return fail(404, 'not_found', 'Foto não encontrada.');
        const previousCoverFileId = trip.coverFileId;
        trip.coverFileId = photo.fileId;
        const entry = this.log('update', 'travel_cover', trip.id, 'Capa da viagem alterada');
        this.#travelCoverUndo.set(entry.id, {
          photoId: photo.id,
          tripId: trip.id,
          previousCoverFileId,
        });
      }
      if (action === 'area') {
        const parsed = travelTripAreaInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Área inválida.');
        if (
          parsed.data.lifeAreaId !== null &&
          !this.lifeAreas.some((item) => item.id === parsed.data.lifeAreaId)
        ) {
          return fail(404, 'not_found', 'Área da vida não encontrada.');
        }
        trip.lifeAreaId = parsed.data.lifeAreaId;
      }
      if (action === 'goal') {
        const parsed = travelTripGoalInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Meta inválida.');
        if (
          parsed.data.goalId !== null &&
          !this.goals.some((item) => item.id === parsed.data.goalId && item.deletedAt === null)
        ) {
          return fail(404, 'not_found', 'Meta não encontrada.');
        }
        trip.goalId = parsed.data.goalId;
      }
      if (action === 'account') {
        const parsed = travelTripAccountInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Conta inválida.');
        if (parsed.data.accountId !== null) {
          const account = this.financeAccounts.find(
            (item) => item.id === parsed.data.accountId && item.deletedAt === null,
          );
          if (account === undefined) return fail(404, 'not_found', 'Conta não encontrada.');
          if (account.archivedAt !== null) {
            return fail(409, 'conflict', 'Escolha uma conta ativa para a viagem.');
          }
        }
        trip.defaultAccountId = parsed.data.accountId;
      }
      trip.revision += 1;
      trip.updatedAt = this.now;
      this.log('update', 'travel_trip_edit', trip.id, 'Viagem alterada');
      return ok(this.#travelTripDetail(trip));
    }

    const travelTripMapMatch = /^\/travel\/trips\/([^/]+)\/map$/.exec(path);
    if (travelTripMapMatch !== null && method === 'GET') {
      const trip = this.#travelTrip(travelTripMapMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const places = this.travelPlaces.filter(
        (item) => item.deletedAt === null && (item.tripId === trip.id || item.kind === 'visited'),
      );
      const countries = [
        ...new Set(
          this.travelPlaces
            .filter(
              (item) =>
                item.deletedAt === null && item.kind === 'visited' && item.countryCode !== null,
            )
            .map((item) => item.countryCode as string),
        ),
      ];
      return ok({
        stops: this.#travelStops(trip.id).map((item) => this.#travelStopOutput(item)),
        reservations: this.#travelReservations(trip.id).map((item) =>
          this.#travelReservationOutput(item),
        ),
        places: places.map((item) => this.#travelPlaceOutput(item)),
        visitedCountryCodes: countries as TravelMapData['visitedCountryCodes'],
      });
    }

    const travelTripMatch = /^\/travel\/trips\/([^/]+)$/.exec(path);
    if (travelTripMatch !== null && method === 'GET') {
      const trip = this.#travelTrip(travelTripMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      return ok(this.#travelTripDetail(trip));
    }

    if (travelTripMatch !== null && method === 'PATCH') {
      const trip = this.#travelTrip(travelTripMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const parsed = travelTripUpdateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Viagem inválida.');
      const data = parsed.data;
      if (data.baseRevision !== trip.revision) return this.#travelConflict(trip);
      if (
        data.lifeAreaId !== undefined &&
        data.lifeAreaId !== null &&
        !this.lifeAreas.some((item) => item.id === data.lifeAreaId)
      ) {
        return fail(404, 'not_found', 'Área da vida não encontrada.');
      }
      if (data.name !== undefined) trip.name = data.name;
      if (data.cupolaId !== undefined) {
        if (data.cupolaId !== null && !this.cupolas.some((item) => item.id === data.cupolaId)) {
          return fail(404, 'not_found', 'Cúpula não encontrada.');
        }
        trip.cupolaId = data.cupolaId;
      }
      if (data.lifeAreaId !== undefined) trip.lifeAreaId = data.lifeAreaId;
      if (data.startDay !== undefined) trip.startDay = data.startDay;
      if (data.endDay !== undefined) trip.endDay = data.endDay;
      if (data.timeZone !== undefined) trip.timeZone = data.timeZone;
      if (data.defaultAccountId !== undefined) trip.defaultAccountId = data.defaultAccountId;
      if (data.budgetTotalCents !== undefined) trip.budgetTotalCents = data.budgetTotalCents;
      if (data.remindEnabled !== undefined) trip.remindEnabled = data.remindEnabled;
      if (data.goalId !== undefined) trip.goalId = data.goalId;
      if (data.wishPlaceId !== undefined) trip.wishPlaceId = data.wishPlaceId;
      if (data.pageId !== undefined) {
        if (data.pageId !== null) {
          const page = this.#alive(data.pageId);
          if (page === undefined) return fail(404, 'not_found', 'Nota não encontrada.');
          const other = this.travelTrips.find(
            (item) => item.pageId === data.pageId && item.id !== trip.id && item.deletedAt === null,
          );
          if (other !== undefined) return fail(409, 'conflict', 'A nota já está ligada.');
        }
        trip.pageId = data.pageId;
      }
      if (data.status !== undefined) trip.status = data.status;
      if (data.stops !== undefined) {
        for (const stop of this.travelStops) {
          if (stop.tripId === trip.id && stop.deletedAt === null) stop.deletedAt = this.now;
        }
        for (const stop of data.stops) this.#travelAddStop(trip.id, stop);
      }
      if (data.tagIds !== undefined) {
        this.taggings = this.taggings.filter(
          (item) => !(item.entityType === 'travel_trip' && item.entityId === trip.id),
        );
        this.taggings.push({
          entityType: 'travel_trip',
          entityId: trip.id,
          tagIds: [...data.tagIds],
        });
      }
      this.#travelSyncStoredStatus(trip);
      this.#travelUndateItemsOutsideRange(trip);
      trip.revision += 1;
      trip.updatedAt = this.now;
      this.log('update', 'travel_trip_edit', trip.id, 'Viagem alterada');
      return ok(this.#travelTripDetail(trip));
    }

    if (travelTripMatch !== null && method === 'DELETE') {
      const trip = this.#travelTrip(travelTripMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const snapshot = {
        stopIds: this.travelStops.filter((item) => item.tripId === trip.id).map((item) => item.id),
        itemIds: this.travelItinerary
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.id),
        reservationIds: this.travelReservations
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.id),
        photoIds: this.travelPhotos
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.id),
        checklistIds: this.travelChecklists
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.id),
        checklistItemIds: this.travelChecklistItems
          .filter((item) =>
            this.travelChecklists.some(
              (checklist) => checklist.id === item.checklistId && checklist.tripId === trip.id,
            ),
          )
          .map((item) => item.id),
        companionPersonIds: this.travelCompanions
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.personId),
        expenseIds: this.travelExpenses
          .filter((item) => item.tripId === trip.id)
          .map((item) => item.id),
        transactionIds: this.travelExpenses
          .filter((item) => item.tripId === trip.id && item.transactionId !== null)
          .map((item) => item.transactionId as string),
        budgets: this.travelBudgets
          .filter((item) => item.tripId === trip.id)
          .map((item) => ({ ...item })),
      };
      trip.deletedAt = this.now;
      for (const stop of this.travelStops) if (stop.tripId === trip.id) stop.deletedAt = this.now;
      for (const item of this.travelItinerary) {
        if (item.tripId === trip.id) item.deletedAt = this.now;
      }
      for (const reservation of this.travelReservations) {
        if (reservation.tripId === trip.id) reservation.deletedAt = this.now;
      }
      for (const expense of this.travelExpenses) {
        if (expense.tripId === trip.id && expense.deletedAt === null) {
          this.#travelDeleteExpense(expense);
        }
      }
      for (const photo of this.travelPhotos) {
        if (photo.tripId === trip.id) photo.deletedAt = this.now;
      }
      for (const checklist of this.travelChecklists) {
        if (checklist.tripId === trip.id) checklist.deletedAt = this.now;
      }
      for (const companion of this.travelCompanions) {
        if (companion.tripId === trip.id) companion.deletedAt = this.now;
      }
      this.travelBudgets = this.travelBudgets.filter((item) => item.tripId !== trip.id);
      const entry = this.log('delete', 'travel_trip_delete', trip.id, 'Viagem excluída');
      this.#travelTripDeleteUndo.set(entry.id, snapshot);
      return ok({ ok: true });
    }

    const travelItineraryMatch = /^\/travel\/trips\/([^/]+)\/itinerary$/.exec(path);
    if (travelItineraryMatch !== null) {
      const trip = this.#travelTrip(travelItineraryMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') return ok(this.#travelItinerary(trip));
      if (method === 'POST') {
        const parsed = travelItineraryItemCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Item de roteiro inválido.');
        const range = this.#travelRange(trip);
        if (
          parsed.data.day !== null &&
          (range === null || parsed.data.day < range.startDay || parsed.data.day > range.endDay)
        ) {
          return fail(400, 'validation_error', 'O dia precisa estar dentro das datas da viagem.');
        }
        if (
          this.travelItinerary.filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .length >= LIMITS.travelItineraryItemsPerTrip
        ) {
          return fail(409, 'conflict', 'Teto de itens de roteiro atingido.');
        }
        const record: FakeTravelItineraryRecord = {
          id: this.id(),
          tripId: trip.id,
          day: parsed.data.day,
          position:
            parsed.data.position ??
            this.travelItinerary.filter(
              (item) =>
                item.tripId === trip.id && item.day === parsed.data.day && item.deletedAt === null,
            ).length,
          title: parsed.data.title,
          time: parsed.data.time ?? null,
          place: parsed.data.place ?? null,
          note: parsed.data.note ?? null,
          link: parsed.data.link ?? null,
          revision: 1,
          deletedAt: null,
        };
        this.travelItinerary.push(record);
        this.log('create', 'travel_itinerary_item', record.id, 'Item de roteiro criado');
        return ok(this.#travelItemOutput(record), 201);
      }
    }

    const travelItineraryItemMatch = /^\/travel\/trips\/([^/]+)\/itinerary\/([^/]+)$/.exec(path);
    if (travelItineraryItemMatch !== null) {
      const trip = this.#travelTrip(travelItineraryItemMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const item = this.travelItinerary.find(
        (entry) =>
          entry.id === travelItineraryItemMatch[2] &&
          entry.tripId === trip.id &&
          entry.deletedAt === null,
      );
      if (item === undefined) return fail(404, 'not_found', 'Item de roteiro não encontrado.');
      if (method === 'PATCH') {
        const parsed = travelItineraryItemUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Item de roteiro inválido.');
        if (parsed.data.baseRevision !== item.revision) return this.#travelConflict(item);
        if (parsed.data.day !== undefined && parsed.data.day !== null) {
          const range = this.#travelRange(trip);
          if (
            range === null ||
            parsed.data.day < range.startDay ||
            parsed.data.day > range.endDay
          ) {
            return fail(400, 'validation_error', 'O dia precisa estar dentro das datas da viagem.');
          }
        }
        if (parsed.data.day !== undefined) item.day = parsed.data.day;
        if (parsed.data.title !== undefined) item.title = parsed.data.title;
        if (parsed.data.time !== undefined) item.time = parsed.data.time;
        if (parsed.data.place !== undefined) item.place = parsed.data.place;
        if (parsed.data.note !== undefined) item.note = parsed.data.note;
        if (parsed.data.link !== undefined) item.link = parsed.data.link;
        item.revision += 1;
        this.log('update', 'travel_itinerary_item', item.id, 'Item de roteiro alterado');
        return ok(this.#travelItemOutput(item));
      }
      if (method === 'DELETE') {
        item.deletedAt = this.now;
        this.log('delete', 'travel_itinerary_item', item.id, 'Item de roteiro excluído');
        return ok({ ok: true });
      }
    }

    const travelItineraryMoveMatch = /^\/travel\/trips\/([^/]+)\/itinerary\/([^/]+)\/move$/.exec(
      path,
    );
    if (travelItineraryMoveMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelItineraryMoveMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const item = this.travelItinerary.find(
        (entry) =>
          entry.id === travelItineraryMoveMatch[2] &&
          entry.tripId === trip.id &&
          entry.deletedAt === null,
      );
      if (item === undefined) return fail(404, 'not_found', 'Item de roteiro não encontrado.');
      const parsed = travelItineraryMoveInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Movimento inválido.');
      if (parsed.data.baseRevision !== item.revision) return this.#travelConflict(item);
      if (parsed.data.day !== null) {
        const range = this.#travelRange(trip);
        if (range === null || parsed.data.day < range.startDay || parsed.data.day > range.endDay) {
          return fail(400, 'validation_error', 'O dia precisa estar dentro das datas da viagem.');
        }
      }
      const siblings = this.travelItinerary
        .filter(
          (entry) =>
            entry.tripId === trip.id &&
            entry.day === parsed.data.day &&
            entry.deletedAt === null &&
            entry.id !== item.id,
        )
        .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
      if (
        parsed.data.beforeId !== null &&
        !siblings.some((entry) => entry.id === parsed.data.beforeId)
      ) {
        return fail(400, 'validation_error', 'O item de referência precisa ser do mesmo dia.');
      }
      const previous = this.travelItinerary
        .filter((entry) => entry.tripId === trip.id && entry.deletedAt === null)
        .map((entry) => ({ id: entry.id, day: entry.day, position: entry.position }));
      const index =
        parsed.data.beforeId === null
          ? siblings.length
          : siblings.findIndex((entry) => entry.id === parsed.data.beforeId);
      siblings.splice(index, 0, item);
      item.day = parsed.data.day;
      for (const [position, entry] of siblings.entries()) entry.position = position;
      const undo = this.log('update', 'travel_itinerary_move', item.id, 'Item movido');
      this.#travelMoveUndo.set(undo.id, previous);
      return ok(this.#travelItinerary(trip));
    }

    const travelItineraryTaskMatch = /^\/travel\/trips\/([^/]+)\/itinerary\/([^/]+)\/task$/.exec(
      path,
    );
    if (travelItineraryTaskMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelItineraryTaskMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const item = this.travelItinerary.find(
        (entry) =>
          entry.id === travelItineraryTaskMatch[2] &&
          entry.tripId === trip.id &&
          entry.deletedAt === null,
      );
      if (item === undefined) return fail(404, 'not_found', 'Item de roteiro não encontrado.');
      const task = this.addTask(item.title, trip.pageId === null ? {} : { pageId: trip.pageId });
      this.log('create', 'task', task.id, 'Tarefa criada do roteiro');
      return ok({ taskId: task.id }, 201);
    }

    const travelReservationsMatch = /^\/travel\/trips\/([^/]+)\/reservations$/.exec(path);
    if (travelReservationsMatch !== null) {
      const trip = this.#travelTrip(travelReservationsMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') {
        const parsed = travelReservationListQuerySchema.safeParse(
          Object.fromEntries(query.entries()),
        );
        if (!parsed.success) return fail(400, 'validation_error', 'Filtro de reservas inválido.');
        const items = this.#travelReservations(trip.id).filter(
          (item) =>
            (parsed.data.type === undefined || item.type === parsed.data.type) &&
            (parsed.data.status === undefined || item.status === parsed.data.status) &&
            (parsed.data.paid === undefined || item.paid === parsed.data.paid),
        );
        return ok({ items: items.map((item) => this.#travelReservationOutput(item)) });
      }
      if (method === 'POST') {
        const parsed = travelReservationCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Reserva inválida.');
        if (this.#travelReservations(trip.id).length >= LIMITS.travelReservationsPerTrip) {
          return fail(409, 'conflict', 'Teto de reservas atingido.');
        }
        const data = parsed.data;
        const record = this.#travelAddReservation(trip.id, {
          type: data.type,
          title: data.title,
          startAt: data.startAt,
          endAt: data.endAt,
          timeZone: data.timeZone,
          place: data.place ?? null,
          confirmationCode: data.confirmationCode ?? null,
          amountMinor: data.amountMinor ?? null,
          currency: data.currency ?? null,
          status: data.status ?? 'pending',
          paid: false,
          remindMinutes: data.remindMinutes ?? null,
          note: data.note ?? null,
          ...(data.type === 'flight'
            ? {
                flight: {
                  airline: data.airline ?? null,
                  number: data.flightNumber ?? null,
                  origin: data.origin ?? null,
                  destination: data.destination ?? null,
                },
              }
            : {}),
          ...(data.type === 'stay'
            ? {
                stay: {
                  address: data.address ?? null,
                  checkIn: data.checkIn ?? null,
                  checkOut: data.checkOut ?? null,
                },
              }
            : {}),
        });
        if (data.paid === true) {
          const paid = this.#travelPayReservation(trip, record);
          if (!paid.ok) return paid.reply;
        }
        this.log('create', 'travel_reservation', record.id, 'Reserva criada');
        return ok(this.#travelReservationOutput(record), 201);
      }
    }

    const travelReservationMatch = /^\/travel\/trips\/([^/]+)\/reservations\/([^/]+)$/.exec(path);
    if (travelReservationMatch !== null) {
      const trip = this.#travelTrip(travelReservationMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelReservations.find(
        (item) =>
          item.id === travelReservationMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Reserva não encontrada.');
      if (method === 'GET') return ok(this.#travelReservationOutput(record));
      if (method === 'PATCH') {
        const parsed = travelReservationUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Reserva inválida.');
        if (parsed.data.baseRevision !== record.revision) return this.#travelConflict(record);
        const data = parsed.data;
        if (data.startAt !== undefined || data.endAt !== undefined) {
          const startAt = data.startAt ?? record.startAt;
          const endAt = data.endAt ?? record.endAt;
          if (endAt <= startAt || endAt - startAt > LIMITS.travelReservationMaxDays * DAY_MS) {
            return fail(400, 'validation_error', 'Intervalo da reserva inválido.');
          }
        }
        if (data.type !== undefined) record.type = data.type;
        if (data.title !== undefined) record.title = data.title;
        if (data.startAt !== undefined) record.startAt = data.startAt;
        if (data.endAt !== undefined) record.endAt = data.endAt;
        if (data.timeZone !== undefined) record.timeZone = data.timeZone;
        if (data.place !== undefined) record.place = data.place;
        if (data.confirmationCode !== undefined) record.confirmationCode = data.confirmationCode;
        if (data.amountMinor !== undefined) record.amountMinor = data.amountMinor;
        if (data.currency !== undefined) record.currency = data.currency;
        if (data.status !== undefined) record.status = data.status;
        if (data.remindMinutes !== undefined) record.remindMinutes = data.remindMinutes;
        if (data.note !== undefined) record.note = data.note;
        if (data.airline !== undefined) record.airline = data.airline;
        if (data.flightNumber !== undefined) record.flightNumber = data.flightNumber;
        if (data.origin !== undefined) record.origin = data.origin;
        if (data.destination !== undefined) record.destination = data.destination;
        if (data.address !== undefined) record.address = data.address;
        if (data.checkIn !== undefined) record.checkIn = data.checkIn;
        if (data.checkOut !== undefined) record.checkOut = data.checkOut;
        record.revision += 1;
        record.updatedAt = this.now;
        this.log('update', 'travel_reservation', record.id, 'Reserva alterada');
        return ok(this.#travelReservationOutput(record));
      }
      if (method === 'DELETE') {
        record.deletedAt = this.now;
        for (const expense of this.travelExpenses) {
          if (expense.reservationId === record.id) expense.reservationId = null;
        }
        this.log('delete', 'travel_reservation_delete', record.id, 'Reserva excluída');
        return ok({ ok: true });
      }
    }

    const travelReservationPaidMatch =
      /^\/travel\/trips\/([^/]+)\/reservations\/([^/]+)\/paid$/.exec(path);
    if (travelReservationPaidMatch !== null && method === 'PUT') {
      const trip = this.#travelTrip(travelReservationPaidMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelReservations.find(
        (item) =>
          item.id === travelReservationPaidMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Reserva não encontrada.');
      const parsed = travelReservationPaidAccountInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pedido inválido.');
      if (parsed.data.baseRevision !== record.revision) return this.#travelConflict(record);
      if (parsed.data.paid) {
        const paid = this.#travelPayReservation(trip, record, parsed.data.accountId);
        if (!paid.ok) return paid.reply;
      } else {
        const expense = this.travelExpenses.find(
          (item) => item.id === record.paidExpenseId && item.deletedAt === null,
        );
        if (expense === undefined) return fail(409, 'conflict', 'Apague o gasto na viagem.');
        this.#travelDeleteExpense(expense);
        record.paid = false;
        record.paidExpenseId = null;
      }
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('update', 'travel_reservation', record.id, 'Reserva atualizada');
      return ok(this.#travelReservationOutput(record));
    }

    const travelReservationFilesMatch =
      /^\/travel\/trips\/([^/]+)\/reservations\/([^/]+)\/files$/.exec(path);
    if (travelReservationFilesMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelReservationFilesMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelReservations.find(
        (item) =>
          item.id === travelReservationFilesMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Reserva não encontrada.');
      const form = requestBody instanceof FormData ? requestBody : null;
      if (form === null) return fail(400, 'validation_error', 'Envie multipart/form-data.');
      const file = form.get('file');
      if (!(file instanceof File)) {
        return fail(400, 'validation_error', 'Envie exatamente um arquivo no campo "file".');
      }
      if (file.size > 50 * 1024 * 1024) {
        return fail(413, 'payload_too_large', 'O anexo passa de 50 MB.');
      }
      if (record.fileIds.length >= LIMITS.travelReservationFiles) {
        return fail(409, 'conflict', 'Teto de anexos da reserva atingido.');
      }
      const meta: FileMeta = {
        id: this.id(),
        mime: file.type === '' ? 'application/octet-stream' : file.type,
        size: file.size,
        sha256: 'a'.repeat(64),
        originalName: file.name,
        safeName: file.name.replace(/[^\w.\- ]/g, '_'),
        disposition: 'attachment',
        width: null,
        height: null,
        createdAt: this.now,
        updatedAt: this.now,
      };
      this.files.push(meta);
      record.fileIds.push(meta.id);
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('create', 'travel_reservation_file', meta.id, 'Anexo da reserva enviado');
      return ok(this.#travelReservationOutput(record), 201);
    }

    const travelReservationFileMatch =
      /^\/travel\/trips\/([^/]+)\/reservations\/([^/]+)\/files\/([^/]+)$/.exec(path);
    if (travelReservationFileMatch !== null && method === 'DELETE') {
      const trip = this.#travelTrip(travelReservationFileMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelReservations.find(
        (item) =>
          item.id === travelReservationFileMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Reserva não encontrada.');
      const fileId = travelReservationFileMatch[3] ?? '';
      if (!record.fileIds.includes(fileId)) return fail(404, 'not_found', 'Anexo não encontrado.');
      record.fileIds = record.fileIds.filter((item) => item !== fileId);
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('delete', 'travel_reservation_file', fileId, 'Anexo da reserva excluído');
      return ok(this.#travelReservationOutput(record));
    }

    if (route === 'GET /travel/rates') {
      const parsed = travelRateQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Moeda inválida.');
      const day = parsed.data.day ?? dayOf(this.now);
      const rate = this.#travelRateOutput(parsed.data.currency, day);
      if (rate === null) return fail(404, 'not_found', 'Cotação não encontrada.');
      return ok(rate);
    }

    if (route === 'POST /travel/rates/refresh') {
      const parsed = travelRateRefreshInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Pedido de cotação inválido.');
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      const day = parsed.data.day ?? dayOf(this.now);
      this.#travelStoreRate(parsed.data.currency, day);
      const rate = this.#travelRateOutput(parsed.data.currency, day);
      if (rate === null) return fail(404, 'not_found', 'Cotação não encontrada.');
      return ok(rate);
    }

    const travelBudgetMatch = /^\/travel\/trips\/([^/]+)\/budget$/.exec(path);
    if (travelBudgetMatch !== null) {
      const trip = this.#travelTrip(travelBudgetMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') return ok(this.#travelBudget(trip));
      if (method === 'PUT') {
        const parsed = travelBudgetInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Orçamento inválido.');
        trip.budgetTotalCents = parsed.data.totalCents;
        for (const item of parsed.data.categories) {
          const existing = this.travelBudgets.find(
            (entry) => entry.tripId === trip.id && entry.category === item.category,
          );
          if (existing === undefined) {
            this.travelBudgets.push({
              tripId: trip.id,
              category: item.category,
              plannedCents: item.plannedCents,
              revision: 1,
            });
          } else {
            existing.plannedCents = item.plannedCents;
            existing.revision += 1;
          }
        }
        trip.revision += 1;
        trip.updatedAt = this.now;
        this.log('update', 'travel_budget', trip.id, 'Orçamento alterado');
        return ok(this.#travelBudget(trip));
      }
    }

    const travelExpensesMatch = /^\/travel\/trips\/([^/]+)\/expenses$/.exec(path);
    if (travelExpensesMatch !== null) {
      const trip = this.#travelTrip(travelExpensesMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') {
        const category = query.get('category');
        const items = this.travelExpenses
          .filter(
            (item) =>
              item.tripId === trip.id &&
              item.deletedAt === null &&
              (category === null || item.category === category),
          )
          .sort(
            (a, b) =>
              b.day.localeCompare(a.day) || b.createdAt - a.createdAt || a.id.localeCompare(b.id),
          );
        const limit = Math.max(1, Number(query.get('limit') ?? '50'));
        const start = Math.max(0, Number(query.get('cursor') ?? '0') || 0);
        const page = items.slice(start, start + limit);
        const next = start + limit;
        return ok({
          items: page.map((item) => this.#travelExpenseOutput(item)),
          nextCursor: next < items.length ? String(next) : null,
        });
      }
      if (method === 'POST') {
        const parsed = travelExpenseCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Gasto inválido.');
        const data = parsed.data;
        if (data.day > dayOf(this.now)) {
          return fail(400, 'validation_error', 'O dia do gasto não pode estar no futuro.');
        }
        if (
          this.travelExpenses.filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .length >= LIMITS.travelExpensesPerTrip
        ) {
          return fail(409, 'conflict', 'Teto de gastos atingido.');
        }
        const accountId = data.accountId ?? trip.defaultAccountId;
        if (accountId === null) {
          return fail(409, 'conflict', 'Escolha uma conta para a viagem.');
        }
        const account = this.financeAccounts.find(
          (item) => item.id === accountId && item.deletedAt === null,
        );
        if (account === undefined) return fail(404, 'not_found', 'Conta não encontrada.');
        if (account.archivedAt !== null) {
          return fail(409, 'conflict', 'Escolha uma conta ativa para o gasto.');
        }
        let rateScaled: number;
        let rateSource: 'api' | 'manual';
        let rateDay: string;
        if (data.rateScaled !== undefined) {
          rateScaled = data.rateScaled;
          rateSource = data.rateSource ?? 'manual';
          rateDay = data.day;
        } else if (data.currency === 'BRL') {
          rateScaled = RATE_SCALE;
          rateSource = 'api';
          rateDay = data.day;
        } else {
          if (!this.settings.online.enabled) {
            return fail(
              409,
              'invalid_state',
              'Recursos online desligados nos Ajustes; informe a taxa.',
            );
          }
          const rate = this.#travelRateFor(data.currency, data.day);
          if (rate === null) {
            return fail(409, 'invalid_state', 'Sem cotação para o dia; informe a taxa.');
          }
          rateScaled = rate.record.rateScaled;
          rateSource = 'api';
          rateDay = rate.record.day;
        }
        const converted = convertToBrlCents({
          amountMinor: data.amountMinor,
          currency: data.currency,
          rateScaled,
        });
        if (!converted.ok) return fail(409, 'conflict', 'Valor fora do limite.');
        const record = this.#travelCreateExpense(trip, {
          category: data.category,
          description: data.description,
          day: data.day,
          amountMinor: data.amountMinor,
          currency: data.currency,
          rateScaled,
          rateSource,
          rateDay,
          accountId,
          paidByUserId: FAKE_USER_ID,
          reservationId: null,
        });
        this.log('create', 'travel_expense', record.id, 'Gasto criado');
        return ok(this.#travelExpenseOutput(record), 201);
      }
    }

    const travelExpenseMatch = /^\/travel\/trips\/([^/]+)\/expenses\/([^/]+)$/.exec(path);
    if (travelExpenseMatch !== null) {
      const trip = this.#travelTrip(travelExpenseMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelExpenses.find(
        (item) =>
          item.id === travelExpenseMatch[2] && item.tripId === trip.id && item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Gasto não encontrado.');
      if (method === 'PATCH') {
        const parsed = travelExpenseUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Gasto inválido.');
        if (parsed.data.baseRevision !== record.revision) return this.#travelConflict(record);
        const data = parsed.data;
        const day = data.day ?? record.day;
        if (day > dayOf(this.now)) {
          return fail(400, 'validation_error', 'O dia do gasto não pode estar no futuro.');
        }
        if (data.accountId !== undefined) {
          const account = this.financeAccounts.find(
            (item) => item.id === data.accountId && item.deletedAt === null,
          );
          if (account === undefined) return fail(404, 'not_found', 'Conta não encontrada.');
          if (account.archivedAt !== null) {
            return fail(409, 'conflict', 'Escolha uma conta ativa para o gasto.');
          }
          record.accountId = data.accountId;
        }
        const currency = data.currency ?? record.currency;
        let rateScaled = record.rateScaled;
        let rateSource = record.rateSource;
        let rateDay = record.rateDay;
        if (data.rateScaled !== undefined) {
          rateScaled = data.rateScaled;
          rateSource = data.rateSource ?? 'manual';
          rateDay = day;
        } else if (data.rateSource === 'api') {
          const rate = this.#travelRateForExpense(currency, day);
          rateScaled = rate.rateScaled;
          rateSource = 'api';
          rateDay = rate.rateDay;
        } else if (
          rateSource !== 'manual' &&
          (data.currency !== undefined || data.day !== undefined)
        ) {
          const rate = this.#travelRateForExpense(currency, day);
          rateScaled = rate.rateScaled;
          rateSource = 'api';
          rateDay = rate.rateDay;
        }
        if (data.category !== undefined) record.category = data.category;
        if (data.description !== undefined) record.description = data.description;
        record.day = day;
        if (data.amountMinor !== undefined) record.amountMinor = data.amountMinor;
        record.currency = currency;
        record.rateScaled = rateScaled;
        record.rateSource = rateSource;
        record.rateDay = rateDay;
        const converted = convertToBrlCents({
          amountMinor: record.amountMinor,
          currency: record.currency,
          rateScaled: record.rateScaled,
        });
        if (!converted.ok) return fail(409, 'conflict', 'Valor fora do limite.');
        record.brlCents = converted.brlCents;
        record.revision += 1;
        record.updatedAt = this.now;
        this.#travelUpdateExpenseTransaction(record);
        this.log('update', 'travel_expense', record.id, 'Gasto alterado');
        return ok(this.#travelExpenseOutput(record));
      }
      if (method === 'DELETE') {
        this.#travelDeleteExpense(record);
        const entry = this.log('delete', 'travel_expense_delete', record.id, 'Gasto excluído');
        this.#travelExpenseDeleteUndo.set(entry.id, {
          expenseId: record.id,
          transactionId: record.transactionId,
        });
        return ok({ ok: true });
      }
    }

    const travelExpenseRateMatch = /^\/travel\/trips\/([^/]+)\/expenses\/([^/]+)\/rate$/.exec(path);
    if (travelExpenseRateMatch !== null && method === 'PUT') {
      const trip = this.#travelTrip(travelExpenseRateMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelExpenses.find(
        (item) =>
          item.id === travelExpenseRateMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Gasto não encontrado.');
      const parsed = travelExpenseRateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Taxa inválida.');
      if (parsed.data.baseRevision !== record.revision) return this.#travelConflict(record);
      record.rateScaled = parsed.data.rateScaled;
      record.rateSource = 'manual';
      record.rateDay = record.day;
      const converted = convertToBrlCents({
        amountMinor: record.amountMinor,
        currency: record.currency,
        rateScaled: record.rateScaled,
      });
      if (!converted.ok) return fail(409, 'conflict', 'Valor fora do limite.');
      record.brlCents = converted.brlCents;
      record.revision += 1;
      record.updatedAt = this.now;
      this.#travelUpdateExpenseTransaction(record);
      this.log('update', 'travel_rate_manual', record.id, 'Taxa corrigida');
      return ok(this.#travelExpenseOutput(record));
    }

    const travelExpenseTransactionMatch =
      /^\/travel\/trips\/([^/]+)\/expenses\/([^/]+)\/transaction$/.exec(path);
    if (travelExpenseTransactionMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelExpenseTransactionMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelExpenses.find(
        (item) =>
          item.id === travelExpenseTransactionMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Gasto não encontrado.');
      if (
        record.transactionId !== null &&
        this.financeTransactions.some(
          (item) => item.id === record.transactionId && item.deletedAt === null,
        )
      ) {
        return fail(409, 'conflict', 'O lançamento existe.');
      }
      const transaction: FakeFinanceTransactionRecord = {
        id: this.id(),
        kind: 'expense',
        day: record.day,
        amountCents: record.brlCents,
        accountId: record.accountId,
        transferAccountId: null,
        categoryId: this.#travelCategoryId(record.category),
        description: record.description,
        note: `Viagem: ${trip.name}`,
        paymentMethod: null,
        status: 'cleared',
        statementMonth: null,
        installmentGroupId: null,
        installmentIndex: null,
        installmentCount: null,
        recurrenceId: null,
        occurrenceDay: null,
        importBatchId: null,
        externalId: null,
        autoClear: false,
        pageId: null,
        travelExpenseId: record.id,
        tagIds: [],
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.financeTransactions.push(transaction);
      record.transactionId = transaction.id;
      record.revision += 1;
      record.updatedAt = this.now;
      this.log('update', 'travel_expense', record.id, 'Lançamento recriado');
      return ok(this.#travelExpenseOutput(record));
    }

    if (route === 'GET /travel/checklist-templates') {
      this.#travelEnsureTemplates();
      return ok({
        items: this.travelChecklistTemplates
          .filter((item) => item.deletedAt === null)
          .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
          .map((item) => this.#travelTemplateOutput(item)),
      });
    }

    if (route === 'POST /travel/checklist-templates') {
      const parsed = travelChecklistTemplateCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Modelo inválido.');
      this.#travelEnsureTemplates();
      if (
        this.travelChecklistTemplates.filter((item) => item.deletedAt === null).length >=
        LIMITS.travelChecklistTemplates
      ) {
        return fail(409, 'conflict', 'Teto de modelos atingido.');
      }
      const template: FakeTravelChecklistTemplateRecord = {
        id: this.id(),
        name: parsed.data.name,
        position: this.travelChecklistTemplates.filter((item) => item.deletedAt === null).length,
        revision: 1,
        deletedAt: null,
      };
      this.travelChecklistTemplates.push(template);
      for (const [index, item] of parsed.data.items.entries()) {
        this.travelChecklistTemplateItems.push({
          id: this.id(),
          templateId: template.id,
          title: item.title,
          position: index,
          deletedAt: null,
        });
      }
      this.log('create', 'travel_checklist_template', template.id, 'Modelo criado');
      return ok(this.#travelTemplateOutput(template), 201);
    }

    const travelTemplateMatch = /^\/travel\/checklist-templates\/([^/]+)$/.exec(path);
    if (travelTemplateMatch !== null) {
      const template = this.travelChecklistTemplates.find(
        (item) => item.id === travelTemplateMatch[1] && item.deletedAt === null,
      );
      if (template === undefined) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (method === 'PATCH') {
        const parsed = travelChecklistTemplateUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Modelo inválido.');
        if (parsed.data.baseRevision !== template.revision) return this.#travelConflict(template);
        if (parsed.data.name !== undefined) template.name = parsed.data.name;
        if (parsed.data.position !== undefined) template.position = parsed.data.position;
        if (parsed.data.items !== undefined) {
          for (const item of this.travelChecklistTemplateItems) {
            if (item.templateId === template.id && item.deletedAt === null) {
              item.deletedAt = this.now;
            }
          }
          for (const [index, item] of parsed.data.items.entries()) {
            this.travelChecklistTemplateItems.push({
              id: this.id(),
              templateId: template.id,
              title: item.title,
              position: index,
              deletedAt: null,
            });
          }
        }
        template.revision += 1;
        this.log('update', 'travel_checklist_template', template.id, 'Modelo alterado');
        return ok(this.#travelTemplateOutput(template));
      }
      if (method === 'DELETE') {
        template.deletedAt = this.now;
        for (const item of this.travelChecklistTemplateItems) {
          if (item.templateId === template.id) item.deletedAt = this.now;
        }
        this.log('delete', 'travel_checklist_template', template.id, 'Modelo excluído');
        return ok({ ok: true });
      }
    }

    const travelChecklistsMatch = /^\/travel\/trips\/([^/]+)\/checklists$/.exec(path);
    if (travelChecklistsMatch !== null) {
      const trip = this.#travelTrip(travelChecklistsMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') {
        return ok({
          items: this.travelChecklists
            .filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
            .map((item) => this.#travelChecklistOutput(item)),
        });
      }
      if (method === 'POST') {
        const parsed = travelChecklistCreateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Checklist inválida.');
        if (
          this.travelChecklists.filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .length >= LIMITS.travelChecklistsPerTrip
        ) {
          return fail(409, 'conflict', 'Teto de checklists atingido.');
        }
        const template =
          parsed.data.templateId === undefined || parsed.data.templateId === null
            ? undefined
            : this.travelChecklistTemplates.find(
                (item) => item.id === parsed.data.templateId && item.deletedAt === null,
              );
        if (
          parsed.data.templateId !== undefined &&
          parsed.data.templateId !== null &&
          template === undefined
        ) {
          return fail(404, 'not_found', 'Modelo não encontrado.');
        }
        const checklist: FakeTravelChecklistRecord = {
          id: this.id(),
          tripId: trip.id,
          templateId: template?.id ?? null,
          name: parsed.data.name,
          position: this.travelChecklists.filter(
            (item) => item.tripId === trip.id && item.deletedAt === null,
          ).length,
          revision: 1,
          deletedAt: null,
        };
        this.travelChecklists.push(checklist);
        if (template !== undefined) {
          const items = this.travelChecklistTemplateItems
            .filter((item) => item.templateId === template.id && item.deletedAt === null)
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
          for (const [index, item] of items.entries()) {
            this.travelChecklistItems.push({
              id: this.id(),
              checklistId: checklist.id,
              title: item.title,
              checked: false,
              position: index,
              taskId: null,
              revision: 1,
              deletedAt: null,
            });
          }
        }
        this.log('create', 'travel_checklist_apply', checklist.id, 'Checklist criada');
        return ok(this.#travelChecklistOutput(checklist), 201);
      }
    }

    const travelChecklistApplyMatch = /^\/travel\/trips\/([^/]+)\/checklists\/apply$/.exec(path);
    if (travelChecklistApplyMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelChecklistApplyMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const parsed = travelChecklistApplyInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Modelo inválido.');
      const template = this.travelChecklistTemplates.find(
        (item) => item.id === parsed.data.templateId && item.deletedAt === null,
      );
      if (template === undefined) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (
        this.travelChecklists.filter((item) => item.tripId === trip.id && item.deletedAt === null)
          .length >= LIMITS.travelChecklistsPerTrip
      ) {
        return fail(409, 'conflict', 'Teto de checklists atingido.');
      }
      const checklist = this.#travelApplyTemplate(trip, template);
      this.log('create', 'travel_checklist_apply', checklist.id, 'Modelo aplicado');
      return ok(this.#travelChecklistOutput(checklist), 201);
    }

    const travelChecklistMatch = /^\/travel\/trips\/([^/]+)\/checklists\/([^/]+)$/.exec(path);
    if (travelChecklistMatch !== null) {
      const trip = this.#travelTrip(travelChecklistMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const checklist = this.travelChecklists.find(
        (item) =>
          item.id === travelChecklistMatch[2] && item.tripId === trip.id && item.deletedAt === null,
      );
      if (checklist === undefined) return fail(404, 'not_found', 'Checklist não encontrada.');
      if (method === 'PATCH') {
        const parsed = travelChecklistUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Checklist inválida.');
        if (parsed.data.baseRevision !== checklist.revision) {
          return this.#travelConflict(checklist);
        }
        if (parsed.data.name !== undefined) checklist.name = parsed.data.name;
        if (parsed.data.position !== undefined) checklist.position = parsed.data.position;
        checklist.revision += 1;
        this.log('update', 'travel_checklist_apply', checklist.id, 'Checklist alterada');
        return ok(this.#travelChecklistOutput(checklist));
      }
      if (method === 'DELETE') {
        checklist.deletedAt = this.now;
        for (const item of this.travelChecklistItems) {
          if (item.checklistId === checklist.id) item.deletedAt = this.now;
        }
        this.log('delete', 'travel_checklist_apply', checklist.id, 'Checklist excluída');
        return ok({ ok: true });
      }
    }

    const travelChecklistItemsMatch = /^\/travel\/trips\/([^/]+)\/checklists\/([^/]+)\/items$/.exec(
      path,
    );
    if (travelChecklistItemsMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelChecklistItemsMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const checklist = this.travelChecklists.find(
        (item) =>
          item.id === travelChecklistItemsMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (checklist === undefined) return fail(404, 'not_found', 'Checklist não encontrada.');
      const parsed = travelChecklistItemCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Item inválido.');
      if (
        this.travelChecklistItems.filter(
          (item) => item.checklistId === checklist.id && item.deletedAt === null,
        ).length >= LIMITS.travelChecklistItems
      ) {
        return fail(409, 'conflict', 'Teto de itens da checklist atingido.');
      }
      const item: FakeTravelChecklistItemRecord = {
        id: this.id(),
        checklistId: checklist.id,
        title: parsed.data.title,
        checked: false,
        position:
          parsed.data.position ??
          this.travelChecklistItems.filter(
            (entry) => entry.checklistId === checklist.id && entry.deletedAt === null,
          ).length,
        taskId: null,
        revision: 1,
        deletedAt: null,
      };
      this.travelChecklistItems.push(item);
      this.log('update', 'travel_checklist_apply', checklist.id, 'Item adicionado');
      return ok(
        {
          id: item.id,
          title: item.title,
          checked: item.checked,
          position: item.position,
          taskId: item.taskId,
          revision: item.revision,
        },
        201,
      );
    }

    const travelChecklistItemMatch =
      /^\/travel\/trips\/([^/]+)\/checklists\/([^/]+)\/items\/([^/]+)$/.exec(path);
    if (travelChecklistItemMatch !== null) {
      const trip = this.#travelTrip(travelChecklistItemMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const checklist = this.travelChecklists.find(
        (item) =>
          item.id === travelChecklistItemMatch[2] &&
          item.tripId === trip.id &&
          item.deletedAt === null,
      );
      if (checklist === undefined) return fail(404, 'not_found', 'Checklist não encontrada.');
      const item = this.travelChecklistItems.find(
        (entry) =>
          entry.id === travelChecklistItemMatch[3] &&
          entry.checklistId === checklist.id &&
          entry.deletedAt === null,
      );
      if (item === undefined) return fail(404, 'not_found', 'Item não encontrado.');
      if (method === 'PATCH') {
        const parsed = travelChecklistItemUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Item inválido.');
        if (parsed.data.baseRevision !== item.revision) return this.#travelConflict(item);
        if (parsed.data.title !== undefined) item.title = parsed.data.title;
        if (parsed.data.checked !== undefined) item.checked = parsed.data.checked;
        if (parsed.data.position !== undefined) item.position = parsed.data.position;
        item.revision += 1;
        this.log('update', 'travel_checklist_apply', checklist.id, 'Item alterado');
        return ok({
          id: item.id,
          title: item.title,
          checked: item.checked,
          position: item.position,
          taskId: item.taskId,
          revision: item.revision,
        });
      }
      if (method === 'DELETE') {
        item.deletedAt = this.now;
        this.log('update', 'travel_checklist_apply', checklist.id, 'Item excluído');
        return ok({ ok: true });
      }
    }

    const travelChecklistItemTaskMatch =
      /^\/travel\/trips\/([^/]+)\/checklists\/([^/]+)\/items\/([^/]+)\/task$/.exec(path);
    if (travelChecklistItemTaskMatch !== null && method === 'POST') {
      const trip = this.#travelTrip(travelChecklistItemTaskMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const item = this.travelChecklistItems.find(
        (entry) =>
          entry.id === travelChecklistItemTaskMatch[3] &&
          entry.deletedAt === null &&
          this.travelChecklists.some(
            (checklist) =>
              checklist.id === entry.checklistId &&
              checklist.tripId === trip.id &&
              checklist.deletedAt === null,
          ),
      );
      if (item === undefined) return fail(404, 'not_found', 'Item não encontrado.');
      if (item.taskId !== null) return fail(409, 'conflict', 'O item já virou tarefa.');
      const task = this.addTask(item.title, trip.pageId === null ? {} : { pageId: trip.pageId });
      item.taskId = task.id;
      item.revision += 1;
      this.log('create', 'travel_checklist_item_task', item.id, 'Item virou tarefa');
      return ok({ taskId: task.id }, 201);
    }

    const travelPhotosMatch = /^\/travel\/trips\/([^/]+)\/photos$/.exec(path);
    if (travelPhotosMatch !== null) {
      const trip = this.#travelTrip(travelPhotosMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') {
        return ok({
          items: this.travelPhotos
            .filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .sort((a, b) => a.position - b.position || a.id.localeCompare(b.id))
            .map((item) => this.#travelPhotoOutput(item)),
        });
      }
      if (method === 'POST') {
        const form = requestBody instanceof FormData ? requestBody : null;
        if (form === null) return fail(400, 'validation_error', 'Envie multipart/form-data.');
        const file = form.get('file');
        if (!(file instanceof File)) {
          return fail(400, 'validation_error', 'Envie exatamente um arquivo no campo "file".');
        }
        if (file.size > LIMITS.travelPhotoUploadMaxBytes) {
          return fail(413, 'payload_too_large', 'A foto passa de 10 MB.');
        }
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
          return fail(400, 'validation_error', 'A foto precisa ser PNG, JPG ou WEBP.');
        }
        if (
          this.travelPhotos.filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .length >= LIMITS.travelPhotosPerTrip
        ) {
          return fail(409, 'conflict', 'Teto de fotos atingido.');
        }
        const record = this.#travelAddPhoto(trip.id, file.name, file.size);
        record.caption = null;
        this.log('create', 'travel_photo', record.id, 'Foto adicionada');
        return ok(this.#travelPhotoOutput(record), 201);
      }
    }

    const travelPhotoOrderMatch = /^\/travel\/trips\/([^/]+)\/photos\/order$/.exec(path);
    if (travelPhotoOrderMatch !== null && method === 'PUT') {
      const trip = this.#travelTrip(travelPhotoOrderMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const parsed = travelPhotoOrderInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Ordem de fotos inválida.');
      for (const [index, id] of parsed.data.ids.entries()) {
        const photo = this.travelPhotos.find(
          (item) => item.id === id && item.tripId === trip.id && item.deletedAt === null,
        );
        if (photo === undefined) return fail(404, 'not_found', 'Foto não encontrada.');
        photo.position = index;
      }
      this.log('update', 'travel_cover', parsed.data.ids[0] ?? trip.id, 'Ordem das fotos alterada');
      return ok({ ok: true });
    }

    const travelPhotoMatch = /^\/travel\/trips\/([^/]+)\/photos\/([^/]+)$/.exec(path);
    if (travelPhotoMatch !== null) {
      const trip = this.#travelTrip(travelPhotoMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const photo = this.travelPhotos.find(
        (item) =>
          item.id === travelPhotoMatch[2] && item.tripId === trip.id && item.deletedAt === null,
      );
      if (photo === undefined) return fail(404, 'not_found', 'Foto não encontrada.');
      if (method === 'PATCH') {
        const parsed = travelPhotoUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Foto inválida.');
        if (parsed.data.baseRevision !== photo.revision) return this.#travelConflict(photo);
        if (parsed.data.caption !== undefined) photo.caption = parsed.data.caption;
        if (parsed.data.takenDay !== undefined) photo.takenDay = parsed.data.takenDay;
        photo.revision += 1;
        return ok(this.#travelPhotoOutput(photo));
      }
      if (method === 'DELETE') {
        const previousCoverFileId = trip.coverFileId;
        photo.deletedAt = this.now;
        if (trip.coverFileId === photo.fileId) {
          trip.coverFileId = null;
          trip.revision += 1;
          trip.updatedAt = this.now;
        }
        const entry = this.log('delete', 'travel_photo', photo.id, 'Foto excluída');
        this.#travelPhotoDeleteUndo.set(entry.id, {
          photoId: photo.id,
          tripId: trip.id,
          previousCoverFileId,
        });
        return ok({ ok: true });
      }
    }

    if (route === 'GET /travel/places/timeline') {
      const visited = this.travelPlaces
        .filter((item) => item.deletedAt === null && item.kind === 'visited')
        .sort((a, b) => (b.visitedDay ?? '').localeCompare(a.visitedDay ?? ''));
      const years = new Map<number, { countries: string[]; places: TravelPlace[] }>();
      for (const place of visited) {
        const year = Number((place.visitedDay ?? '0000').slice(0, 4));
        const bucket = years.get(year) ?? { countries: [], places: [] };
        if (place.countryCode !== null && !bucket.countries.includes(place.countryCode)) {
          bucket.countries.push(place.countryCode);
        }
        bucket.places.push(this.#travelPlaceOutput(place));
        years.set(year, bucket);
      }
      return ok({
        countryCount: new Set(
          visited
            .map((item) => item.countryCode)
            .filter((value): value is string => value !== null),
        ).size,
        cityCount: new Set(visited.map((item) => `${item.city}|${item.countryCode ?? ''}`)).size,
        years: [...years.entries()]
          .sort((a, b) => b[0] - a[0])
          .map(([year, bucket]) => ({ year, ...bucket })),
      });
    }

    if (route === 'GET /travel/places/search') {
      const rawSearch = Object.fromEntries(query.entries());
      const parsed = travelPlaceSearchQuerySchema.safeParse({
        ...rawSearch,
        ...(rawSearch.limit === undefined ? {} : { limit: Number(rawSearch.limit) }),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Busca inválida.');
      const needle = parsed.data.q.toLowerCase();
      const items = this.travelPlaces
        .filter(
          (item) =>
            item.deletedAt === null &&
            `${item.name} ${item.city} ${item.country}`.toLowerCase().includes(needle),
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
        .slice(0, parsed.data.limit)
        .map((item) => this.#travelPlaceOutput(item));
      return ok({ items });
    }

    if (route === 'GET /travel/places') {
      const parsed = travelPlaceListQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Filtro de lugares inválido.');
      const needle = parsed.data.q?.toLowerCase() ?? null;
      const candidates = this.travelPlaces
        .filter(
          (item) =>
            item.deletedAt === null &&
            (parsed.data.kind === undefined || item.kind === parsed.data.kind) &&
            (needle === null ||
              `${item.name} ${item.city} ${item.country} ${item.note ?? ''}`
                .toLowerCase()
                .includes(needle)),
        )
        .sort(
          (a, b) =>
            a.kind.localeCompare(b.kind) ||
            a.name.localeCompare(b.name, 'pt-BR') ||
            a.id.localeCompare(b.id),
        );
      return ok({
        items: candidates.map((item) => this.#travelPlaceOutput(item)),
        nextCursor: null,
      });
    }

    if (route === 'POST /travel/places') {
      const parsed = travelPlaceCreateInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Lugar inválido.');
      if (
        this.travelPlaces.filter((item) => item.deletedAt === null).length >= LIMITS.travelPlaces
      ) {
        return fail(409, 'conflict', 'Teto de lugares atingido.');
      }
      const data = parsed.data;
      const kind = data.kind ?? 'wish';
      const record: FakeTravelPlaceRecord = {
        id: this.id(),
        name: data.name,
        city: data.city,
        country: data.country,
        countryCode: data.countryCode ?? null,
        lat: data.lat ?? null,
        lon: data.lon ?? null,
        note: data.note ?? null,
        kind,
        tripId: data.tripId ?? null,
        itineraryItemId: data.itineraryItemId ?? null,
        visitedDay: kind === 'visited' ? (data.visitedDay ?? dayOf(this.now)) : null,
        revision: 1,
        createdAt: this.now,
        updatedAt: this.now,
        deletedAt: null,
      };
      this.travelPlaces.push(record);
      this.log('create', 'travel_place', record.id, 'Lugar criado');
      return ok(this.#travelPlaceOutput(record), 201);
    }

    const travelPlaceMatch = /^\/travel\/places\/([^/]+)$/.exec(path);
    if (travelPlaceMatch !== null) {
      const place = this.travelPlaces.find(
        (item) => item.id === travelPlaceMatch[1] && item.deletedAt === null,
      );
      if (place === undefined) return fail(404, 'not_found', 'Lugar não encontrado.');
      if (method === 'PATCH') {
        const parsed = travelPlaceUpdateInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Lugar inválido.');
        if (parsed.data.baseRevision !== place.revision) return this.#travelConflict(place);
        if (parsed.data.name !== undefined) place.name = parsed.data.name;
        if (parsed.data.city !== undefined) place.city = parsed.data.city;
        if (parsed.data.country !== undefined) place.country = parsed.data.country;
        if (parsed.data.countryCode !== undefined) {
          place.countryCode = parsed.data.countryCode;
        }
        if (parsed.data.lat !== undefined) place.lat = parsed.data.lat;
        if (parsed.data.lon !== undefined) place.lon = parsed.data.lon;
        if (parsed.data.note !== undefined) place.note = parsed.data.note;
        if (parsed.data.visitedDay !== undefined) place.visitedDay = parsed.data.visitedDay;
        place.revision += 1;
        place.updatedAt = this.now;
        this.log('update', 'travel_place', place.id, 'Lugar alterado');
        return ok(this.#travelPlaceOutput(place));
      }
      if (method === 'DELETE') {
        const linkIds = this.dreamLinks
          .filter(
            (link) =>
              link.targetType === 'travel_place' &&
              link.targetId === place.id &&
              link.deletedAt === null,
          )
          .map((link) => link.id);
        for (const link of this.dreamLinks) {
          if (linkIds.includes(link.id)) link.deletedAt = this.now;
        }
        place.deletedAt = this.now;
        const entry = this.log('delete', 'travel_place_delete', place.id, 'Lugar excluído');
        this.#travelPlaceDeleteUndo.set(entry.id, { linkIds });
        return ok({ ok: true });
      }
    }

    const travelPlaceActionMatch = /^\/travel\/places\/([^/]+)\/(visit|wish|trip)$/.exec(path);
    if (travelPlaceActionMatch !== null && method === 'POST') {
      const place = this.travelPlaces.find(
        (item) => item.id === travelPlaceActionMatch[1] && item.deletedAt === null,
      );
      if (place === undefined) return fail(404, 'not_found', 'Lugar não encontrado.');
      const action = travelPlaceActionMatch[2];
      if (action === 'visit') {
        const parsed = travelPlaceVisitInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Visita inválida.');
        place.kind = 'visited';
        place.visitedDay = parsed.data.day;
        place.tripId = parsed.data.tripId ?? null;
        place.itineraryItemId = parsed.data.itineraryItemId ?? null;
        place.revision += 1;
        place.updatedAt = this.now;
        this.log('update', 'travel_place', place.id, 'Lugar visitado');
        return ok(this.#travelPlaceOutput(place));
      }
      if (action === 'wish') {
        place.kind = 'wish';
        place.visitedDay = null;
        place.tripId = null;
        place.itineraryItemId = null;
        place.revision += 1;
        place.updatedAt = this.now;
        this.log('update', 'travel_place', place.id, 'Lugar desejado');
        return ok(this.#travelPlaceOutput(place));
      }
      const parsed = travelPlaceTripInputSchema.safeParse(body ?? {});
      if (!parsed.success) return fail(400, 'validation_error', 'Viagem inválida.');
      const name = parsed.data.name ?? `${place.city}, ${place.country}`;
      const trip = this.addTravelTrip(name, {
        lifeAreaId: parsed.data.lifeAreaId ?? null,
        tagIds: parsed.data.tagIds ?? [],
        cupolaId: parsed.data.cupolaId ?? null,
        ...(parsed.data.timeZone === undefined ? {} : { timeZone: parsed.data.timeZone }),
        defaultAccountId: parsed.data.defaultAccountId ?? null,
        budgetTotalCents: parsed.data.budgetTotalCents ?? 0,
        remindEnabled: parsed.data.remindEnabled ?? true,
        wishPlaceId: place.id,
        createNote: true,
        seedChecklists: true,
      });
      const record = this.#travelTrip(trip.id);
      if (record === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      for (const category of FAKE_TRAVEL_BUDGET_CATEGORIES) {
        this.travelBudgets.push({ tripId: record.id, category, plannedCents: 0, revision: 1 });
      }
      this.log('create', 'travel_trip', record.id, 'Viagem sonho criada');
      return ok(this.#travelTripDetail(record), 201);
    }

    const travelCompanionsMatch = /^\/travel\/trips\/([^/]+)\/companions$/.exec(path);
    if (travelCompanionsMatch !== null) {
      const trip = this.#travelTrip(travelCompanionsMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      if (method === 'GET') {
        return ok({
          items: this.travelCompanions
            .filter((item) => item.tripId === trip.id && item.deletedAt === null)
            .map((item) => this.#travelCompanionOutput(item)),
        });
      }
      if (method === 'POST') {
        const parsed = travelCompanionInputSchema.safeParse(body);
        if (!parsed.success) return fail(400, 'validation_error', 'Companheiro inválido.');
        if (this.#alivePerson(parsed.data.personId) === undefined) {
          return fail(404, 'not_found', 'Pessoa não encontrada.');
        }
        const alive = this.travelCompanions.filter(
          (item) => item.tripId === trip.id && item.deletedAt === null,
        );
        if (alive.some((item) => item.personId === parsed.data.personId)) {
          return fail(409, 'conflict', 'A pessoa já é companheira da viagem.');
        }
        if (alive.length >= LIMITS.travelCompanionsPerTrip) {
          return fail(409, 'conflict', 'Teto de companheiros atingido.');
        }
        const record: FakeTravelCompanionRecord = {
          tripId: trip.id,
          personId: parsed.data.personId,
          revision: 1,
          deletedAt: null,
        };
        this.travelCompanions.push(record);
        this.log('create', 'travel_companion', trip.id, 'Companheiro adicionado');
        return ok(this.#travelCompanionOutput(record), 201);
      }
    }

    const travelCompanionMatch = /^\/travel\/trips\/([^/]+)\/companions\/([^/]+)$/.exec(path);
    if (travelCompanionMatch !== null && method === 'DELETE') {
      const trip = this.#travelTrip(travelCompanionMatch[1] ?? '');
      if (trip === undefined) return fail(404, 'not_found', 'Viagem não encontrada.');
      const record = this.travelCompanions.find(
        (item) =>
          item.tripId === trip.id &&
          item.personId === travelCompanionMatch[2] &&
          item.deletedAt === null,
      );
      if (record === undefined) return fail(404, 'not_found', 'Companheiro não encontrado.');
      record.deletedAt = this.now;
      this.log('delete', 'travel_companion', trip.id, 'Companheiro removido');
      return ok({ ok: true });
    }

    const personTripsMatch = /^\/people\/([^/]+)\/trips$/.exec(path);
    if (personTripsMatch !== null && method === 'GET') {
      const person = this.#alivePerson(personTripsMatch[1] ?? '');
      if (person === undefined) return fail(404, 'not_found', 'Pessoa não encontrada.');
      const tripIds = new Set(
        this.travelCompanions
          .filter((item) => item.personId === person.id && item.deletedAt === null)
          .map((item) => item.tripId),
      );
      const items = this.travelTrips
        .filter((item) => item.deletedAt === null && tripIds.has(item.id))
        .sort((a, b) => {
          const rangeA = this.#travelRange(a);
          const rangeB = this.#travelRange(b);
          return (rangeA?.startDay ?? '9999-12-31').localeCompare(rangeB?.startDay ?? '9999-12-31');
        })
        .map((item) => this.#travelTripRef(item));
      return ok({ items });
    }

    if (route === 'GET /travel/geocode') {
      const parsed = travelGeocodeQuerySchema.safeParse(Object.fromEntries(query.entries()));
      if (!parsed.success) return fail(400, 'validation_error', 'Busca inválida.');
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      const items = FAKE_TRAVEL_GEOCODE.filter(
        (item) =>
          item.name.toLowerCase().includes(parsed.data.q.toLowerCase()) ||
          item.displayName.toLowerCase().includes(parsed.data.q.toLowerCase()),
      ).slice(0, LIMITS.travelGeocodeResults);
      return ok({ items });
    }

    if (route === 'GET /travel/world') {
      return ok(FAKE_TRAVEL_WORLD);
    }

    if (route === 'GET /map/style.json') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      return ok({
        version: 8,
        name: 'fake',
        sources: {
          openfreemap: {
            type: 'vector',
            tiles: [`${PREFIX}/map/tiles/{z}/{x}/{y}`],
            maxzoom: 14,
          },
        },
        sprite: `${PREFIX}/map/sprite/basic`,
        glyphs: `${PREFIX}/map/fonts/{fontstack}/{range}`,
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': '#' + 'dfeef0' } },
        ],
      });
    }

    const travelTileMatch = /^\/map\/tiles\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(path);
    if (travelTileMatch !== null && method === 'GET') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      const z = Number(travelTileMatch[1]);
      const x = Number(travelTileMatch[2]);
      const y = Number(travelTileMatch[3]);
      if (
        !Number.isInteger(z) ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        z < 0 ||
        z > 14 ||
        x < 0 ||
        y < 0 ||
        x >= 2 ** z ||
        y >= 2 ** z
      ) {
        return fail(400, 'validation_error', 'Tile inválido.');
      }
      return {
        status: 200,
        body: null,
        raw: { text: `tile:${z}/${x}/${y}`, contentType: 'application/vnd.mapbox-vector-tile' },
      };
    }

    const travelGlyphMatch = /^\/map\/fonts\/([^/]+)\/([^/]+)$/.exec(path);
    if (travelGlyphMatch !== null && method === 'GET') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      return {
        status: 200,
        body: null,
        raw: { text: 'glyph', contentType: 'application/x-protobuf' },
      };
    }

    const travelSpriteMatch = /^\/map\/sprite\/([^/]+)$/.exec(path);
    if (travelSpriteMatch !== null && method === 'GET') {
      if (!this.settings.online.enabled) {
        return fail(409, 'invalid_state', 'Recursos online desligados nos Ajustes.');
      }
      const name = decodeURIComponent(travelSpriteMatch[1] ?? '');
      if (name !== 'basic' && name !== 'basic@2x') {
        return fail(404, 'not_found', 'Sprite não encontrado.');
      }
      return { status: 200, body: null, raw: { text: 'sprite', contentType: 'image/png' } };
    }

    return fail(404, 'not_found', 'Rota não encontrada.');
  }
}
