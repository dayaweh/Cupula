import { z } from 'zod';
import { agendaRangeBounds, agendaRangeErrorMessage } from './agenda.ts';
import { calendarPaletteSchema } from './calendar.ts';
import {
  type PersonRef,
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  personRefSchema,
  singleLineText,
  timestampQuerySchema,
  timestampSchema,
} from './common.ts';
import { eventSummarySchema } from './events.ts';
import { taskSummarySchema } from './tasks.ts';
import { travelTripRefSchema } from './travel.ts';

export const PERSON_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export const PERSON_INTERACTION_KINDS = ['call', 'message', 'meeting', 'email', 'other'] as const;
export const personInteractionKindSchema = z.enum(PERSON_INTERACTION_KINDS);
export type PersonInteractionKind = z.infer<typeof personInteractionKindSchema>;

export const PERSON_DUP_REASONS = ['email', 'phone', 'name'] as const;
export const PERSON_DUPLICATE_STATES = ['none', ...PERSON_DUP_REASONS] as const;
export const personDuplicateStateSchema = z.enum(PERSON_DUPLICATE_STATES);
export type PersonDuplicateState = z.infer<typeof personDuplicateStateSchema>;

export const PERSON_PHOTO_STATES = ['none', 'kept', 'ignored'] as const;
export const personPhotoStateSchema = z.enum(PERSON_PHOTO_STATES);
export type PersonPhotoState = z.infer<typeof personPhotoStateSchema>;

export const PERSON_PHOTO_REASONS = ['not_image', 'not_square', 'too_large'] as const;
export const personPhotoReasonSchema = z.enum(PERSON_PHOTO_REASONS);
export type PersonPhotoReason = z.infer<typeof personPhotoReasonSchema>;

const revisionSchema = z.int().min(1);

const CONTROL_CHARS = /\p{Cc}/u;

const birthYearSchema = z.int().min(LIMITS.peopleBirthYearMin).max(LIMITS.peopleBirthYearMax);

const remindDaysBeforeSchema = z.int().min(0).max(LIMITS.personRemindDaysMax);

const contactEveryDaysSchema = z
  .int()
  .min(LIMITS.personContactEveryDaysMin)
  .max(LIMITS.personContactEveryDaysMax);

export function isRealMonthDay(month: number, day: number): boolean {
  const date = new Date(Date.UTC(2024, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function isRealDayInYear(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const monthSchema = z.int().min(1).max(12);
const dayOfMonthSchema = z.int().min(1).max(31);

export const personBirthdaySchema = z
  .strictObject({
    month: monthSchema,
    day: dayOfMonthSchema,
    year: birthYearSchema.nullable().optional(),
  })
  .refine(
    (value) => isRealMonthDay(value.month, value.day),
    'Data inválida: esse dia não existe nesse mês.',
  );
export type PersonBirthday = z.infer<typeof personBirthdaySchema>;

export const personDateInputSchema = z
  .strictObject({
    label: singleLineText(LIMITS.personDateLabel),
    month: monthSchema,
    day: dayOfMonthSchema,
    year: birthYearSchema.nullable().optional(),
    yearly: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (!isRealMonthDay(value.month, value.day)) {
      ctx.addIssue({
        code: 'custom',
        path: ['day'],
        message: 'Data inválida: esse dia não existe nesse mês.',
      });
      return;
    }
    if (value.yearly) {
      return;
    }
    if (value.year === null || value.year === undefined) {
      ctx.addIssue({ code: 'custom', path: ['year'], message: 'Data única exige o ano.' });
      return;
    }
    if (!isRealDayInYear(value.year, value.month, value.day)) {
      ctx.addIssue({
        code: 'custom',
        path: ['day'],
        message: 'Data inválida: esse dia não existe nesse ano.',
      });
    }
  });
export type PersonDateInput = z.infer<typeof personDateInputSchema>;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const personEmailInputSchema = z.strictObject({
  label: singleLineText(LIMITS.personContactLabel),
  address: z
    .string()
    .trim()
    .max(LIMITS.personEmail, `Use no máximo ${LIMITS.personEmail} caracteres.`)
    .refine((value) => !CONTROL_CHARS.test(value), 'Caracteres de controle não são aceitos.')
    .refine((value) => EMAIL_PATTERN.test(value), 'E-mail inválido.'),
});
export type PersonEmailInput = z.infer<typeof personEmailInputSchema>;

const PHONE_DISPLAY_PATTERN = /^[+()\-.\s\d]+$/;

export const personPhoneInputSchema = z.strictObject({
  label: singleLineText(LIMITS.personContactLabel),
  number: z
    .string()
    .trim()
    .max(LIMITS.personPhone, `Use no máximo ${LIMITS.personPhone} caracteres.`)
    .refine((value) => PHONE_DISPLAY_PATTERN.test(value), 'Telefone inválido.')
    .refine((value) => {
      const digits = value.replace(/\D/g, '').length;
      return digits >= LIMITS.personPhoneDigitsMin && digits <= LIMITS.personPhoneDigitsMax;
    }, `Telefone precisa de ${LIMITS.personPhoneDigitsMin} a ${LIMITS.personPhoneDigitsMax} dígitos.`),
});
export type PersonPhoneInput = z.infer<typeof personPhoneInputSchema>;

const LINK_SCHEME = /^https?:\/\//i;
const LINK_FORBIDDEN_CHARACTER = /\s|[\u0000-\u001f\u007f]/;

export function isSafePersonUrl(value: string): boolean {
  if (value.length === 0 || value.length > LIMITS.personUrl) {
    return false;
  }
  if (LINK_FORBIDDEN_CHARACTER.test(value) || !LINK_SCHEME.test(value)) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  return parsed.username === '' && parsed.password === '' && parsed.hostname !== '';
}

export const personLinkInputSchema = z.strictObject({
  label: singleLineText(LIMITS.personContactLabel),
  url: z
    .string()
    .trim()
    .max(LIMITS.personUrl, `Use no máximo ${LIMITS.personUrl} caracteres.`)
    .refine(isSafePersonUrl, 'Link inválido: use http ou https.'),
});
export type PersonLinkInput = z.infer<typeof personLinkInputSchema>;

const personNameSchema = singleLineText(LIMITS.peopleName);

const personTextSchema = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .refine((value) => !CONTROL_CHARS.test(value), 'Caracteres de controle não são aceitos.');

const emailsSchema = z.array(personEmailInputSchema).max(LIMITS.personEmails);
const phonesSchema = z.array(personPhoneInputSchema).max(LIMITS.personPhones);
const linksSchema = z.array(personLinkInputSchema).max(LIMITS.personLinks);
const datesSchema = z.array(personDateInputSchema).max(LIMITS.personDates);
const circleIdsSchema = z.array(idSchema).max(LIMITS.circlesPerPerson);
const tagIdsSchema = z.array(idSchema).max(LIMITS.tagIdsPerEntity);

const personCreateFields = {
  name: personNameSchema,
  nickname: singleLineText(LIMITS.peopleNickname).nullable().optional(),
  company: personTextSchema(LIMITS.peopleCompany).nullable().optional(),
  role: personTextSchema(LIMITS.peopleRole).nullable().optional(),
  metWhere: personTextSchema(LIMITS.peopleMetWhere).nullable().optional(),
  birthday: personBirthdaySchema.nullable().optional(),
  emails: emailsSchema.optional(),
  phones: phonesSchema.optional(),
  links: linksSchema.optional(),
  dates: datesSchema.optional(),
  circleIds: circleIdsSchema.optional(),
  tagIds: tagIdsSchema.optional(),
  lifeAreaId: idSchema.nullable().optional(),
  pageId: idSchema.nullable().optional(),
  remindDaysBefore: remindDaysBeforeSchema.optional(),
  contactEveryDays: contactEveryDaysSchema.nullable().optional(),
} as const;

export const personCreateInputSchema = z.strictObject(personCreateFields);
export type PersonCreateInput = z.infer<typeof personCreateInputSchema>;

export const personUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: personNameSchema.optional(),
    nickname: singleLineText(LIMITS.peopleNickname).nullable().optional(),
    company: personTextSchema(LIMITS.peopleCompany).nullable().optional(),
    role: personTextSchema(LIMITS.peopleRole).nullable().optional(),
    metWhere: personTextSchema(LIMITS.peopleMetWhere).nullable().optional(),
    birthday: personBirthdaySchema.nullable().optional(),
    emails: emailsSchema.optional(),
    phones: phonesSchema.optional(),
    links: linksSchema.optional(),
    dates: datesSchema.optional(),
    circleIds: circleIdsSchema.optional(),
    tagIds: tagIdsSchema.optional(),
    lifeAreaId: idSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    remindDaysBefore: remindDaysBeforeSchema.optional(),
    contactEveryDays: contactEveryDaysSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type PersonUpdateInput = z.infer<typeof personUpdateInputSchema>;

export const personIdParamsSchema = z.strictObject({ id: idSchema });
export type PersonIdParams = z.infer<typeof personIdParamsSchema>;

export const personInteractionParamsSchema = z.strictObject({
  id: idSchema,
  interactionId: idSchema,
});
export type PersonInteractionParams = z.infer<typeof personInteractionParamsSchema>;

export const personDateParamsSchema = z.strictObject({ id: idSchema, dateId: idSchema });
export type PersonDateParams = z.infer<typeof personDateParamsSchema>;

const interactionSummarySchema = singleLineText(LIMITS.personInteractionSummary);

const occurredOnSchema = daySchema;

export const personInteractionCreateInputSchema = z.strictObject({
  kind: personInteractionKindSchema,
  occurredOn: occurredOnSchema,
  summary: interactionSummarySchema,
});
export type PersonInteractionCreateInput = z.infer<typeof personInteractionCreateInputSchema>;

export const personInteractionUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    kind: personInteractionKindSchema.optional(),
    occurredOn: occurredOnSchema.optional(),
    summary: interactionSummarySchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type PersonInteractionUpdateInput = z.infer<typeof personInteractionUpdateInputSchema>;

const personInteractionManualSchema = z.strictObject({
  id: idSchema,
  personId: idSchema,
  kind: personInteractionKindSchema,
  occurredOn: daySchema,
  summary: z.string(),
  derived: z.literal(false),
  revision: z.int().min(1),
});

const personInteractionDerivedSchema = z.strictObject({
  id: idSchema,
  derived: z.literal(true),
  eventId: idSchema,
  kind: z.literal('meeting'),
  occurredOn: daySchema,
  summary: z.string(),
});

export const personInteractionSchema = z.discriminatedUnion('derived', [
  personInteractionManualSchema,
  personInteractionDerivedSchema,
]);
export type PersonInteraction = z.infer<typeof personInteractionSchema>;

export const personInteractionListSchema = z.object({
  items: z.array(personInteractionSchema).max(LIMITS.personInteractions),
  nextCursor: cursorSchema.nullable(),
});
export type PersonInteractionList = z.infer<typeof personInteractionListSchema>;

export const PERSON_SNOOZE_DAYS = [1, 3, 7] as const;

export const personSnoozeInputSchema = z.strictObject({
  days: z.union([z.literal(1), z.literal(3), z.literal(7)]),
});
export type PersonSnoozeInput = z.infer<typeof personSnoozeInputSchema>;

export const personCadenceInputSchema = z.strictObject({
  everyDays: contactEveryDaysSchema.nullable(),
  baseRevision: revisionSchema,
});
export type PersonCadenceInput = z.infer<typeof personCadenceInputSchema>;

export const personNoteInputSchema = z.strictObject({
  pageId: idSchema.nullable(),
  baseRevision: revisionSchema,
});
export type PersonNoteInput = z.infer<typeof personNoteInputSchema>;

export const personImpactSchema = z.object({
  mentions: z.int().min(0),
  notes: z.int().min(0),
  events: z.int().min(0),
  tasks: z.int().min(0),
  interactions: z.int().min(0),
});
export type PersonImpact = z.infer<typeof personImpactSchema>;

export const personDeleteResultSchema = z.object({
  ok: z.literal(true),
  impact: personImpactSchema,
});
export type PersonDeleteResult = z.infer<typeof personDeleteResultSchema>;

const monthDaySchema = z
  .string()
  .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'Dia inválido: use MM-DD.');

export const circleRefSchema = z.object({
  id: idSchema,
  name: z.string().max(LIMITS.personCircleName),
  palette: calendarPaletteSchema,
});
export type CircleRef = z.infer<typeof circleRefSchema>;

export const personNextBirthdaySchema = z.object({
  day: monthDaySchema,
  age: z.int().min(0).nullable(),
});
export type PersonNextBirthday = z.infer<typeof personNextBirthdaySchema>;

export const personEmailSchema = z.object({
  id: idSchema,
  label: z.string(),
  address: z.string(),
});
export type PersonEmail = z.infer<typeof personEmailSchema>;

export const personPhoneSchema = z.object({
  id: idSchema,
  label: z.string(),
  number: z.string(),
});
export type PersonPhone = z.infer<typeof personPhoneSchema>;

export const personLinkSchema = z.object({
  id: idSchema,
  label: z.string(),
  url: z.string(),
});
export type PersonLink = z.infer<typeof personLinkSchema>;

export const personPageRefSchema = z.object({
  id: idSchema,
  title: z.string(),
  deletedAt: timestampSchema.nullable(),
});
export type PersonPageRef = z.infer<typeof personPageRefSchema>;

export const personDateSchema = z.object({
  id: idSchema,
  personId: idSchema,
  label: z.string(),
  month: monthSchema,
  day: dayOfMonthSchema,
  year: birthYearSchema.nullable(),
  yearly: z.boolean(),
  revision: z.int(),
});
export type PersonDate = z.infer<typeof personDateSchema>;

export const personCadenceStateSchema = z.object({
  startedDay: daySchema.nullable(),
  snoozedUntil: daySchema.nullable(),
});
export type PersonCadenceState = z.infer<typeof personCadenceStateSchema>;

export const personCountersSchema = z.object({
  interactions: z.int().min(0),
  mentions: z.int().min(0),
  notes: z.int().min(0),
  events: z.int().min(0),
  tasks: z.int().min(0),
});
export type PersonCounters = z.infer<typeof personCountersSchema>;

export const personMentionTargetSchema = personRefSchema;
export type PersonMentionTarget = PersonRef;

export const personMentionAttrsSchema = z.strictObject({
  personId: idSchema,
  name: singleLineText(LIMITS.peopleName),
});
export type PersonMentionAttrs = z.infer<typeof personMentionAttrsSchema>;

export const PERSON_DETAIL_RECENT = 5;

export const personSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  nickname: z.string().nullable(),
  photoFileId: idSchema.nullable(),
  company: z.string().nullable(),
  role: z.string().nullable(),
  circles: z.array(circleRefSchema).max(LIMITS.circlesPerPerson),
  tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity),
  lifeAreaId: idSchema.nullable(),
  birthday: personBirthdaySchema.nullable(),
  nextBirthday: personNextBirthdaySchema.nullable(),
  lastContactDay: daySchema.nullable(),
  contactEveryDays: z.int().nullable(),
  nextDueDay: daySchema.nullable(),
  isDue: z.boolean(),
  revision: z.int(),
});
export type PersonSummary = z.infer<typeof personSummarySchema>;

export const personDetailSchema = personSummarySchema.extend({
  metWhere: z.string().nullable(),
  emails: z.array(personEmailSchema).max(LIMITS.personEmails),
  phones: z.array(personPhoneSchema).max(LIMITS.personPhones),
  links: z.array(personLinkSchema).max(LIMITS.personLinks),
  page: personPageRefSchema.nullable(),
  dates: z.array(personDateSchema).max(LIMITS.personDates),
  cadence: personCadenceStateSchema,
  remindDaysBefore: z.int().min(0).max(LIMITS.personRemindDaysMax),
  counters: personCountersSchema,
  importBatchId: idSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  recentTasks: z.array(taskSummarySchema).max(PERSON_DETAIL_RECENT),
  recentEvents: z.array(eventSummarySchema).max(PERSON_DETAIL_RECENT),
  trips: z.array(travelTripRefSchema).max(LIMITS.travelTrips).optional(),
});
export type PersonDetail = z.infer<typeof personDetailSchema>;

export const peopleListSchema = pageSchema(personSummarySchema);
export type PeopleList = z.infer<typeof peopleListSchema>;

export const personDateUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    label: singleLineText(LIMITS.personDateLabel).optional(),
    month: monthSchema.optional(),
    day: dayOfMonthSchema.optional(),
    year: birthYearSchema.nullable().optional(),
    yearly: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    const hasMonth = value.month !== undefined;
    const hasDay = value.day !== undefined;
    if (hasMonth !== hasDay) {
      ctx.addIssue({ code: 'custom', message: 'Informe mês e dia juntos.' });
      return;
    }
    if (hasMonth && hasDay && !isRealMonthDay(value.month ?? 0, value.day ?? 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['day'],
        message: 'Data inválida: esse dia não existe nesse mês.',
      });
      return;
    }
    if (value.yearly === false && value.year === null) {
      ctx.addIssue({ code: 'custom', path: ['year'], message: 'Data única exige o ano.' });
      return;
    }
    if (
      value.yearly === false &&
      value.year !== null &&
      value.year !== undefined &&
      hasMonth &&
      hasDay &&
      !isRealDayInYear(value.year, value.month ?? 0, value.day ?? 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['day'],
        message: 'Data inválida: esse dia não existe nesse ano.',
      });
    }
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type PersonDateUpdateInput = z.infer<typeof personDateUpdateInputSchema>;

export const personDateListSchema = z.object({
  items: z.array(personDateSchema).max(LIMITS.personDates),
});
export type PersonDateList = z.infer<typeof personDateListSchema>;

export const personBirthdayItemSchema = z.object({
  personId: idSchema,
  name: z.string(),
  photoFileId: idSchema.nullable(),
  day: monthDaySchema,
  age: z.int().min(0).nullable(),
});
export type PersonBirthdayItem = z.infer<typeof personBirthdayItemSchema>;

export const personBirthdayMonthSchema = z.object({
  month: monthSchema,
  items: z.array(personBirthdayItemSchema).max(LIMITS.people),
});
export type PersonBirthdayMonth = z.infer<typeof personBirthdayMonthSchema>;

export const PERSON_OVERVIEW_ITEMS = 3;

export const personOverviewBirthdaySchema = personBirthdayItemSchema.extend({
  daysUntil: z.int().min(0),
});
export type PersonOverviewBirthday = z.infer<typeof personOverviewBirthdaySchema>;

export const personOverviewContactSchema = z.object({
  personId: idSchema,
  name: z.string(),
  photoFileId: idSchema.nullable(),
  lastContactDay: daySchema.nullable(),
  nextDueDay: daySchema,
  daysOverdue: z.int().min(0),
});
export type PersonOverviewContact = z.infer<typeof personOverviewContactSchema>;

export const peopleOverviewSchema = z.object({
  birthdays: z.array(personOverviewBirthdaySchema).max(PERSON_OVERVIEW_ITEMS),
  toContact: z.array(personOverviewContactSchema).max(PERSON_OVERVIEW_ITEMS),
});
export type PeopleOverview = z.infer<typeof peopleOverviewSchema>;

export const PEOPLE_CADENCE_FILTERS = ['due', 'on', 'off'] as const;
export const personCadenceFilterSchema = z.enum(PEOPLE_CADENCE_FILTERS);
export type PersonCadenceFilter = z.infer<typeof personCadenceFilterSchema>;

export const PEOPLE_SORTS = ['name', 'lastContact', 'due'] as const;
export const personSortSchema = z.enum(PEOPLE_SORTS);
export type PersonSort = z.infer<typeof personSortSchema>;

export const peopleListQuerySchema = z.strictObject({
  q: z.string().trim().max(LIMITS.searchQuery).optional(),
  circleId: idSchema.optional(),
  tagId: idSchema.optional(),
  areaId: idSchema.optional(),
  cadence: personCadenceFilterSchema.optional(),
  sort: personSortSchema.default('name'),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PeopleListQuery = z.infer<typeof peopleListQuerySchema>;

export const PERSON_MENTION_TARGETS_LIMIT = 8;

export const personMentionTargetsQuerySchema = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1, 'Digite o que procurar.')
    .max(LIMITS.searchQuery, `Use no máximo ${LIMITS.searchQuery} caracteres.`),
  limit: z.int().min(1).max(PERSON_MENTION_TARGETS_LIMIT).default(PERSON_MENTION_TARGETS_LIMIT),
});
export type PersonMentionTargetsQuery = z.infer<typeof personMentionTargetsQuerySchema>;

export const personNoteItemSchema = z.object({
  linkId: idSchema,
  pageId: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  updatedAt: timestampSchema,
});
export type PersonNoteItem = z.infer<typeof personNoteItemSchema>;

export const personNotesListSchema = z.object({
  items: z.array(personNoteItemSchema).max(LIMITS.people),
  nextCursor: cursorSchema.nullable(),
});
export type PersonNotesList = z.infer<typeof personNotesListSchema>;

export const PERSON_TASK_STATUS_FILTERS = ['open', 'all'] as const;
export const personTaskStatusFilterSchema = z.enum(PERSON_TASK_STATUS_FILTERS);
export type PersonTaskStatusFilter = z.infer<typeof personTaskStatusFilterSchema>;

export const personTasksQuerySchema = z.strictObject({
  status: personTaskStatusFilterSchema.default('all'),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PersonTasksQuery = z.infer<typeof personTasksQuerySchema>;

export const personTaskItemSchema = taskSummarySchema.extend({
  parentTitle: z.string().nullable(),
});
export type PersonTaskItem = z.infer<typeof personTaskItemSchema>;

export const personTaskPageSchema = pageSchema(personTaskItemSchema);
export type PersonTaskPage = z.infer<typeof personTaskPageSchema>;

function personEventsQuery(withTimestamp: z.ZodType<number>) {
  return z.strictObject({ from: withTimestamp, to: withTimestamp }).superRefine((value, ctx) => {
    const bounds = agendaRangeBounds(value.from, value.to);
    if (!bounds.ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message: agendaRangeErrorMessage(bounds.reason),
      });
    }
  });
}

export const personEventsQuerySchema = personEventsQuery(timestampSchema);
export type PersonEventsQuery = z.infer<typeof personEventsQuerySchema>;

export const personEventsQueryInputSchema = personEventsQuery(timestampQuerySchema);
export type PersonEventsQueryInput = z.infer<typeof personEventsQueryInputSchema>;

export const personMentionResolvedSchema = z.object({
  personId: idSchema,
  name: z.string(),
  photoFileId: idSchema.nullable(),
  deleted: z.boolean(),
});
export type PersonMentionResolved = z.infer<typeof personMentionResolvedSchema>;

export const personMentionListSchema = z.object({
  items: z.array(personMentionResolvedSchema).max(LIMITS.personMentionsPerPage),
});
export type PersonMentionList = z.infer<typeof personMentionListSchema>;
