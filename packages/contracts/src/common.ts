import { z } from 'zod';

export const LIMITS = Object.freeze({
  name: 120,
  title: 300,
  body: 20_000,
  searchQuery: 200,
  relation: 64,
  entityType: 64,
  cursor: 200,
  rrule: 500,
  link: 2_000,
  path: 1_024,
  pageSize: 100,
  tagIdsPerEntity: 100,
  metaJsonBytes: 4_096,
  lifeAreas: 200,
  tags: 1_000,
  pageTitle: 300,
  pageIcon: 64,
  versionLabel: 120,
  templateName: 120,
  templateDescription: 300,
  dbFieldKey: 40,
  dbFieldLabel: 120,
  dbSelectOptions: 50,
  graphNodes: 500,
  graphEdges: 2_000,

  calendarName: 60,
  calendars: 20,
  calendarPalettes: 8,
  eventTitle: 300,
  eventDescription: 10_000,
  eventLocation: 300,
  eventLink: 2_048,
  eventExceptions: 500,
  eventReminders: 3,
  eventReminderMinutes: 10_080,
  eventTravelMinutes: 1_440,
  eventDurationDays: 365,
  rruleCount: 500,
  occurrencesPerSeries: 400,
  recurrenceIterations: 1_000,
  agendaWindowDays: 62,
  agendaItems: 1_000,
  agendaItemsPerSource: 400,
  agendaSources: 9,
  agendaKinds: 11,
  agendaIcons: 10,
  taskTitle: 300,
  taskNotes: 10_000,
  tasks: 50_000,
  subtasksPerTask: 50,
  taskEstimateMinutesMin: 1,
  taskEstimateMinutesMax: 10_080,
  routineTitle: 120,
  routineStepTitle: 200,
  routines: 50,
  routineSteps: 30,
  routineDurationMinutesMin: 5,
  routineDurationMinutesMax: 720,
  routineReminderMinutes: 1_440,
  pendingItemReminders: 2_000,
  historyYears: 2,
  jsonBodyBytes: 1_048_576,

  habitTitle: 120,
  goalTitle: 120,
  goalMilestoneTitle: 120,
  unit: 24,
  iconName: 16,
  goalDescription: 2_000,
  note: 500,
  activeHabits: 100,
  habits: 300,
  goals: 200,
  goalMilestones: 50,
  goalCheckins: 2_000,
  habitValue: 1_000_000,
  goalValue: 1_000_000_000,
  habitStatsWindowDays: 1_095,
  lifeWheelMonths: 24,

  financeAccounts: 50,
  financeCategories: 200,
  financeRecurrences: 300,
  financeTransactions: 200_000,
  financeInstallments: 48,
  financeImportRows: 10_000,
  financeAttachmentsPerTransaction: 5,
  financeReportMonths: 60,
  financeCashFlowDays: 365,
  financeStatements: 24,
  financeDescription: 200,
  financeAccountName: 80,
  financeCategoryName: 60,
  financeNote: 1_000,

  cupolaName: 80,
  projectName: 120,
  projectDescription: 280,
  projectStatusName: 40,
  cupolas: 20,
  cupolaMembers: 20,
  projectStatuses: 50,
  projects: 200,
  projectsPerCupola: 100,
  projectMilestones: 50,
  projectTasks: 1_000,
  projectBlockMinutesMin: 5,
  projectBlockMinutesMax: 480,

  peopleName: 120,
  peopleNickname: 60,
  peopleCompany: 120,
  peopleRole: 120,
  peopleMetWhere: 280,
  personCircleName: 40,
  personDateLabel: 60,
  personContactLabel: 40,
  personEmail: 254,
  personPhone: 40,
  personUrl: 2_048,
  personInteractionSummary: 280,
  people: 5_000,
  circles: 30,
  circlesPerPerson: 20,
  personEmails: 10,
  personPhones: 10,
  personLinks: 20,
  personPhoneDigitsMin: 8,
  personPhoneDigitsMax: 20,
  personDates: 50,
  personInteractions: 1_000,
  personMentionsPerPage: 500,
  taskPeople: 20,
  eventPeople: 50,
  peopleImportContacts: 2_000,
  peopleExportPeople: 1_000,
  peopleBirthYearMin: 1_800,
  peopleBirthYearMax: 2_100,
  personContactEveryDaysMin: 1,
  personContactEveryDaysMax: 3_650,
  personRemindDaysMax: 30,
  peoplePhotoSide: 512,
  peoplePhotoMinSide: 64,

  travelTripName: 120,
  travelStopCity: 120,
  travelStopCountry: 80,
  travelItineraryTitle: 200,
  travelItineraryPlace: 200,
  travelItineraryNote: 500,
  travelItineraryLink: 2_048,
  travelReservationTitle: 200,
  travelReservationPlace: 200,
  travelConfirmationCode: 60,
  travelReservationNote: 1_000,
  travelAirline: 120,
  travelFlightNumber: 20,
  travelAirport: 80,
  travelAddress: 300,
  travelCheckIn: 20,
  travelChecklistName: 120,
  travelChecklistItemTitle: 200,
  travelPhotoCaption: 200,
  travelPlaceName: 120,
  travelPlaceCity: 120,
  travelPlaceCountry: 80,
  travelPlaceNote: 1_000,

  travelTrips: 500,
  travelStopsPerTrip: 30,
  travelItineraryItemsPerTrip: 1_000,
  travelItineraryItems: 20_000,
  travelReservationsPerTrip: 100,
  travelReservationFiles: 5,
  travelExpensesPerTrip: 1_000,
  travelExpenses: 20_000,
  travelPhotosPerTrip: 200,
  travelChecklistsPerTrip: 20,
  travelChecklistItems: 100,
  travelChecklistTemplates: 20,
  travelTemplateItems: 100,
  travelCompanionsPerTrip: 20,
  travelPlaces: 2_000,
  travelTagsPerTrip: 20,
  travelCurrencies: 30,
  travelBudgetCategories: 6,

  travelPhotoMaxBytes: 10_485_760,
  travelPhotoMaxPixels: 12_000_000,
  travelPhotoMaxSide: 4_096,
  travelPhotoUploadMaxBytes: 10_485_760,
  travelRateScale: 100_000_000,
  travelReservationMaxDays: 30,
  travelRemindMinutesMax: 10_080,
  travelRatesWindowDays: 30,
  travelGeocodePerSecond: 1,
  travelGeocodeResults: 5,
  travelMapCacheBytes: 268_435_456,
  travelMapCacheTtlDays: 30,
  travelTileMaxBytes: 524_288,
  travelStyleMaxBytes: 2_097_152,
  travelExternalTimeoutMs: 8_000,

  dreamTitle: 120,
  dreamPhrase: 280,
  dreamRealizedNote: 1_000,
  dreamBoardName: 80,
  dreamItemText: 280,
  dreamCreditText: 200,
  dreamCreditUrl: 2_048,
  dreamSearchTerm: 120,

  dreams: 1_000,
  dreamBoards: 50,
  dreamBoardItems: 300,
  dreamTagsPerDream: 20,
  dreamLinksPerDream: 10,
  dreamLayoutBatch: 300,
  dreamSearchPage: 5,
  dreamSearchResults: 20,

  dreamImageMaxBytes: 15_728_640,
  dreamThumbMaxBytes: 1_048_576,
  dreamImageMaxSide: 2_560,
  dreamThumbSide: 480,
  dreamImageMaxPixels: 12_000_000,
  dreamCoord: 20_000,
  dreamSizeMin: 40,
  dreamSizeMax: 4_000,
  dreamExportMaxSide: 8_000,
  dreamOpenversePerSecond: 1,
  dreamOpenverseCacheHours: 24,
  dreamUndoSteps: 100,

  focusPerWeek: 50,
  quotes: 500,
  quoteText: 500,
  quoteAuthor: 120,
  journalHighlight: 280,
  reviewHighlight: 500,
  reviewQuestions: 8,
  reviewQuestion: 120,
  reviewAnswer: 10_000,
  searchRecents: 10,
});

export const WEEKDAY_MIN = 0;
export const WEEKDAY_MAX = 6;

export const DEFAULT_PAGE_SIZE = 50;

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const idSchema = z.string().regex(ID_PATTERN, 'Identificador inválido.');
export type Id = z.infer<typeof idSchema>;

export const blockIdSchema = z.string().regex(ID_PATTERN, 'Identificador de bloco inválido.');
export type BlockId = z.infer<typeof blockIdSchema>;

export const idParamsSchema = z.strictObject({ id: idSchema });
export type IdParams = z.infer<typeof idParamsSchema>;

export const personRefSchema = z.object({
  id: idSchema,
  name: z.string().max(LIMITS.peopleName),
  nickname: z.string().max(LIMITS.peopleNickname).nullable(),
  photoFileId: idSchema.nullable(),
});
export type PersonRef = z.infer<typeof personRefSchema>;

export const dreamRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});
export type DreamRef = z.infer<typeof dreamRefSchema>;

export const timestampSchema = z.int().min(0).max(8_640_000_000_000_000);

export const timestampQuerySchema = z.coerce.number().int().min(0).max(8_640_000_000_000_000);

function isRealDay(value: string): boolean {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida: use AAAA-MM-DD.')
  .refine(isRealDay, 'Data inválida: esse dia não existe.');

export const MIN_START_DAY = '2000-01-01';

export const monthSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mês inválido: use AAAA-MM, de 01 a 12.');

export const timeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Hora inválida: use HH:MM.');

const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/;

const knownTimeZones = new Map<string, boolean>();

export function isKnownTimeZone(name: string): boolean {
  const cached = knownTimeZones.get(name);
  if (cached !== undefined) {
    return cached;
  }
  let known = TIME_ZONE_PATTERN.test(name);
  if (known) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: name });
    } catch {
      known = false;
    }
  }
  if (knownTimeZones.size < 1_000) {
    knownTimeZones.set(name, known);
  }
  return known;
}

export const timeZoneSchema = z.string().max(64).refine(isKnownTimeZone, 'Fuso inválido.');

export const entityTypeSchema = z
  .string()
  .max(LIMITS.entityType)
  .regex(/^[a-z][a-z0-9_]*$/, 'Tipo de entidade inválido.');

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Cor inválida: use #RRGGBB.');

export function singleLineText(max: number) {
  return z
    .string()
    .trim()
    .min(1, 'Campo obrigatório.')
    .max(max, `Use no máximo ${max} caracteres.`)
    .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.');
}

export const pageLimitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(LIMITS.pageSize)
  .default(DEFAULT_PAGE_SIZE);

export const limitQuerySchema = z.strictObject({ limit: pageLimitSchema });
export type LimitQuery = z.infer<typeof limitQuerySchema>;

export const cursorSchema = z.string().min(1).max(LIMITS.cursor);

export const cursorQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type CursorQuery = z.infer<typeof cursorQuerySchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({ items: z.array(item), nextCursor: cursorSchema.nullable() });
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

const GOOGLE_ENVELOPE_ERROR_CODES = [
  'not_configured',
  'insufficient_permissions',
  'quota',
  'sync_token_expired',
  'invalid_request',
  'network',
  'timeout',
  'revoked',
  'server_error',
  'full_sync_incomplete',
] as const;

export const ERROR_CODES = [
  'validation_error',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
  'locked',
  'rate_limited',
  'sealed',
  'invalid_state',
  'payload_too_large',
  'integrity_error',
  'internal_error',
  'journal_future_day',
  'review_invalid_week',
  'review_future_week',
  'special_page_personal',
  'focus_limit',
  'focus_task_closed',
  'online_disabled',
  'external_unavailable',
  ...GOOGLE_ENVELOPE_ERROR_CODES,
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = Object.freeze({
  validation_error: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  locked: 423,
  rate_limited: 429,
  sealed: 409,
  invalid_state: 409,
  payload_too_large: 413,
  integrity_error: 500,
  internal_error: 500,
  journal_future_day: 400,
  review_invalid_week: 400,
  review_future_week: 400,
  special_page_personal: 400,
  focus_limit: 400,
  focus_task_closed: 400,
  online_disabled: 503,
  external_unavailable: 502,
  not_configured: 502,
  insufficient_permissions: 502,
  quota: 502,
  sync_token_expired: 502,
  invalid_request: 502,
  network: 502,
  timeout: 502,
  revoked: 502,
  server_error: 502,
  full_sync_incomplete: 502,
});

export const errorEnvelopeSchema = z.object({
  error: z.object({
    code: errorCodeSchema,
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const okSchema = z.object({ ok: z.literal(true) });
export type Ok = z.infer<typeof okSchema>;
