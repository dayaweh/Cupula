import { z } from 'zod';
import {
  cursorSchema,
  daySchema,
  dreamRefSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  personRefSchema,
  singleLineText,
  timeOfDaySchema,
  timeZoneSchema,
  timestampSchema,
} from './common.ts';
import { cupolaRoleSchema } from './cupolas.ts';
import { safeEventLink } from './events.ts';
import { MONEY_MAX_CENTS, nonNegativeCentsSchema } from './finance.ts';
import { travelCountryCodeSchema, travelLatSchema, travelLonSchema } from './travel-geo.ts';
import { TRAVEL_COUNTRY_CODES } from './travel-geo.ts';
import { travelBudgetSummarySchema, travelCurrencySchema } from './travel-money.ts';

const revisionSchema = z.int().min(1);
const positionSchema = z.int().min(0).max(100_000);

function travelMultilineText(max: number) {
  return z
    .string()
    .max(max, `Use no mÃ¡ximo ${max} caracteres.`)
    .refine(
      (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
      'Caracteres de controle nÃ£o sÃ£o aceitos.',
    );
}

function travelNullableText(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Use no mÃ¡ximo ${max} caracteres.`)
    .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle nÃ£o sÃ£o aceitos.');
}

export const TRAVEL_STATUSES = [
  'dream',
  'planning',
  'booked',
  'ongoing',
  'done',
  'cancelled',
] as const;
export const travelStatusSchema = z.enum(TRAVEL_STATUSES);
export type TravelStatus = z.infer<typeof travelStatusSchema>;

export const TRAVEL_STORED_STATUSES = ['dream', 'planning', 'cancelled'] as const;
export const travelStoredStatusSchema = z.enum(TRAVEL_STORED_STATUSES);
export type TravelStoredStatus = z.infer<typeof travelStoredStatusSchema>;

export const TRAVEL_TRIP_SORTS = ['date', 'name', 'created'] as const;
export const travelTripSortSchema = z.enum(TRAVEL_TRIP_SORTS);
export type TravelTripSort = z.infer<typeof travelTripSortSchema>;

export const TRAVEL_RESERVATION_TYPES = [
  'flight',
  'stay',
  'car',
  'train',
  'tour',
  'restaurant',
  'other',
] as const;
export const travelReservationTypeSchema = z.enum(TRAVEL_RESERVATION_TYPES);
export type TravelReservationType = z.infer<typeof travelReservationTypeSchema>;

export const TRAVEL_RESERVATION_STATUSES = ['pending', 'confirmed', 'cancelled'] as const;
export const travelReservationStatusSchema = z.enum(TRAVEL_RESERVATION_STATUSES);
export type TravelReservationStatus = z.infer<typeof travelReservationStatusSchema>;

const tagIdsSchema = z.array(idSchema).max(LIMITS.travelTagsPerTrip);

export function travelDayRangeIssues(
  startDay: string | null | undefined,
  endDay: string | null | undefined,
): string[] {
  if ((startDay === undefined || startDay === null) !== (endDay === undefined || endDay === null)) {
    return ['Informe o dia de ida e o de volta juntos.'];
  }
  if (
    startDay !== undefined &&
    startDay !== null &&
    endDay !== undefined &&
    endDay !== null &&
    endDay < startDay
  ) {
    return ['A volta precisa ser no mesmo dia da ida ou depois.'];
  }
  return [];
}

function addIssues(ctx: z.RefinementCtx, issues: readonly string[]): void {
  for (const message of issues) {
    ctx.addIssue({ code: 'custom', message });
  }
}

export const travelItineraryDayIssue = (
  day: string | null,
  startDay: string | null,
  endDay: string | null,
): string | null => {
  if (day === null) {
    return null;
  }
  if (startDay === null || endDay === null) {
    return 'A viagem ainda nÃ£o tem datas; o item fica em Sem dia.';
  }
  if (day < startDay || day > endDay) {
    return 'O dia precisa estar dentro das datas da viagem.';
  }
  return null;
};

export const travelStopInputSchema = z
  .strictObject({
    city: singleLineText(LIMITS.travelStopCity),
    country: singleLineText(LIMITS.travelStopCountry),
    countryCode: travelCountryCodeSchema.nullable().optional(),
    startDay: daySchema,
    endDay: daySchema,
    timeZone: timeZoneSchema.nullable().optional(),
    lat: travelLatSchema.nullable().optional(),
    lon: travelLonSchema.nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.endDay < value.startDay) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDay'],
        message: 'A saÃ­da da parada precisa ser no mesmo dia da chegada ou depois.',
      });
    }
    if ((value.lat === undefined) !== (value.lon === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['lon'],
        message: 'Informe latitude e longitude juntas.',
      });
    }
  });
export type TravelStopInput = z.infer<typeof travelStopInputSchema>;

const stopsSchema = z.array(travelStopInputSchema).max(LIMITS.travelStopsPerTrip);

export const travelTripCreateInputSchema = z
  .strictObject({
    name: singleLineText(LIMITS.travelTripName),
    cupolaId: idSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    tagIds: tagIdsSchema.optional(),
    status: travelStoredStatusSchema.optional(),
    startDay: daySchema.nullable().optional(),
    endDay: daySchema.nullable().optional(),
    timeZone: timeZoneSchema.optional(),
    defaultAccountId: idSchema.nullable().optional(),
    budgetTotalCents: nonNegativeCentsSchema.optional(),
    remindEnabled: z.boolean().optional(),
    goalId: idSchema.nullable().optional(),
    wishPlaceId: idSchema.nullable().optional(),
    stops: stopsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, travelDayRangeIssues(value.startDay, value.endDay));
  });
export type TravelTripCreateInput = z.infer<typeof travelTripCreateInputSchema>;

export const travelTripUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: singleLineText(LIMITS.travelTripName).optional(),
    cupolaId: idSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    tagIds: tagIdsSchema.optional(),
    status: travelStoredStatusSchema.optional(),
    startDay: daySchema.nullable().optional(),
    endDay: daySchema.nullable().optional(),
    timeZone: timeZoneSchema.optional(),
    defaultAccountId: idSchema.nullable().optional(),
    budgetTotalCents: nonNegativeCentsSchema.optional(),
    remindEnabled: z.boolean().optional(),
    goalId: idSchema.nullable().optional(),
    wishPlaceId: idSchema.nullable().optional(),
    pageId: idSchema.nullable().optional(),
    stops: stopsSchema.optional(),
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields.baseRevision;
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
      return;
    }
    addIssues(ctx, travelDayRangeIssues(value.startDay, value.endDay));
  });
export type TravelTripUpdateInput = z.infer<typeof travelTripUpdateInputSchema>;

export const travelTripListQuerySchema = z.strictObject({
  status: travelStatusSchema.optional(),
  cupolaId: idSchema.optional(),
  areaId: idSchema.optional(),
  tagId: idSchema.optional(),
  year: z.int().min(2_000).max(2_100).optional(),
  q: singleLineText(LIMITS.searchQuery).optional(),
  sort: travelTripSortSchema.default('date'),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type TravelTripListQuery = z.infer<typeof travelTripListQuerySchema>;

export const travelTripOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.travelTrips)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem viagens repetidas.'),
});
export type TravelTripOrderInput = z.infer<typeof travelTripOrderInputSchema>;

export const travelTripCoverInputSchema = z.strictObject({
  photoId: idSchema,
  baseRevision: revisionSchema,
});
export type TravelTripCoverInput = z.infer<typeof travelTripCoverInputSchema>;

export const travelTripAreaInputSchema = z.strictObject({
  lifeAreaId: idSchema.nullable(),
});
export type TravelTripAreaInput = z.infer<typeof travelTripAreaInputSchema>;

export const travelTripGoalInputSchema = z.strictObject({
  goalId: idSchema.nullable(),
});
export type TravelTripGoalInput = z.infer<typeof travelTripGoalInputSchema>;

export const travelTripAccountInputSchema = z.strictObject({
  accountId: idSchema.nullable(),
});
export type TravelTripAccountInput = z.infer<typeof travelTripAccountInputSchema>;

export const travelTripPageRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});
export type TravelTripPageRef = z.infer<typeof travelTripPageRefSchema>;

export const travelTripDestinationSchema = z.object({
  city: z.string(),
  country: z.string(),
});
export type TravelTripDestination = z.infer<typeof travelTripDestinationSchema>;

export const travelTripNextReservationSchema = z.object({
  type: travelReservationTypeSchema,
  title: z.string(),
  startAt: timestampSchema,
  timeZone: z.string(),
});
export type TravelTripNextReservation = z.infer<typeof travelTripNextReservationSchema>;

export const travelTripChecklistSchema = z.object({
  name: z.string(),
  checkedCount: z.int().min(0),
  itemCount: z.int().min(0),
});
export type TravelTripChecklist = z.infer<typeof travelTripChecklistSchema>;

export const travelTripCountsSchema = z.object({
  stops: z.int().min(0),
  reservations: z.int().min(0),
  expenses: z.int().min(0),
  photos: z.int().min(0),
});
export type TravelTripCounts = z.infer<typeof travelTripCountsSchema>;

export const travelTripSchema = z.object({
  id: idSchema,
  name: z.string(),
  cupolaId: idSchema.nullable(),
  myRole: cupolaRoleSchema.nullable(),
  status: travelStatusSchema,
  startDay: daySchema.nullable(),
  endDay: daySchema.nullable(),
  days: z.int().min(0),
  timeZone: z.string(),
  coverFileId: idSchema.nullable(),
  lifeAreaId: idSchema.nullable(),
  tagIds: z.array(idSchema).max(LIMITS.travelTagsPerTrip),
  page: travelTripPageRefSchema.nullable(),
  defaultAccountId: idSchema.nullable(),
  budgetTotalCents: nonNegativeCentsSchema,
  remindEnabled: z.boolean(),
  goalId: idSchema.nullable(),
  destination: travelTripDestinationSchema.nullable(),
  nextReservation: travelTripNextReservationSchema.nullable(),
  checklist: travelTripChecklistSchema.nullable(),
  counts: travelTripCountsSchema,
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type TravelTrip = z.infer<typeof travelTripSchema>;

export const travelTripListSchema = pageSchema(travelTripSchema);
export type TravelTripList = z.infer<typeof travelTripListSchema>;

export const travelStopSchema = z.object({
  id: idSchema,
  tripId: idSchema,
  city: z.string(),
  country: z.string(),
  countryCode: travelCountryCodeSchema.nullable(),
  startDay: daySchema,
  endDay: daySchema,
  timeZone: z.string().nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  position: z.int().min(0),
  revision: z.int(),
});
export type TravelStop = z.infer<typeof travelStopSchema>;

export const travelItineraryItemCreateInputSchema = z.strictObject({
  day: daySchema.nullable(),
  title: singleLineText(LIMITS.travelItineraryTitle),
  time: timeOfDaySchema.nullable().optional(),
  place: travelNullableText(LIMITS.travelItineraryPlace).nullable().optional(),
  note: travelMultilineText(LIMITS.travelItineraryNote).nullable().optional(),
  link: z
    .string()
    .trim()
    .max(LIMITS.travelItineraryLink, `Use no mÃ¡ximo ${LIMITS.travelItineraryLink} caracteres.`)
    .refine((value) => safeEventLink(value) !== null, 'Link invÃ¡lido: use http ou https.')
    .nullable()
    .optional(),
  position: positionSchema.optional(),
});
export type TravelItineraryItemCreateInput = z.infer<typeof travelItineraryItemCreateInputSchema>;

export const travelItineraryItemUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    day: daySchema.nullable().optional(),
    title: singleLineText(LIMITS.travelItineraryTitle).optional(),
    time: timeOfDaySchema.nullable().optional(),
    place: travelNullableText(LIMITS.travelItineraryPlace).nullable().optional(),
    note: travelMultilineText(LIMITS.travelItineraryNote).nullable().optional(),
    link: z
      .string()
      .trim()
      .max(LIMITS.travelItineraryLink, `Use no mÃ¡ximo ${LIMITS.travelItineraryLink} caracteres.`)
      .refine((value) => safeEventLink(value) !== null, 'Link invÃ¡lido: use http ou https.')
      .nullable()
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelItineraryItemUpdateInput = z.infer<typeof travelItineraryItemUpdateInputSchema>;

export const travelItineraryMoveInputSchema = z.strictObject({
  day: daySchema.nullable(),
  beforeId: idSchema.nullable(),
  baseRevision: revisionSchema,
});
export type TravelItineraryMoveInput = z.infer<typeof travelItineraryMoveInputSchema>;

const itineraryManualItemSchema = z.object({
  id: idSchema,
  day: daySchema.nullable(),
  position: z.int().min(0),
  title: z.string(),
  time: z.string().nullable(),
  place: z.string().nullable(),
  note: z.string().nullable(),
  link: z.string().nullable(),
  derived: z.literal(false),
  revision: z.int(),
});

const itineraryDerivedItemSchema = z.object({
  id: z.string().min(1).max(120),
  derived: z.literal(true),
  reservationId: idSchema,
  day: daySchema,
  time: z.string().nullable(),
  title: z.string(),
  type: travelReservationTypeSchema,
  place: z.string().nullable(),
  status: travelReservationStatusSchema,
});

export const travelItineraryItemSchema = z.discriminatedUnion('derived', [
  itineraryManualItemSchema,
  itineraryDerivedItemSchema,
]);
export type TravelItineraryItem = z.infer<typeof travelItineraryItemSchema>;

export const travelItineraryDaySchema = z.object({
  day: daySchema.nullable(),
  items: z.array(travelItineraryItemSchema).max(LIMITS.travelItineraryItemsPerTrip),
});
export type TravelItineraryDay = z.infer<typeof travelItineraryDaySchema>;

export const travelItinerarySchema = z.object({
  days: z.array(travelItineraryDaySchema).max(LIMITS.travelItineraryItemsPerTrip),
  undated: travelItineraryDaySchema,
});
export type TravelItinerary = z.infer<typeof travelItinerarySchema>;

const DAY_MS = 24 * 60 * 60 * 1_000;

const reservationCommonShape = {
  title: singleLineText(LIMITS.travelReservationTitle),
  startAt: timestampSchema,
  endAt: timestampSchema,
  timeZone: timeZoneSchema,
  place: travelNullableText(LIMITS.travelReservationPlace).nullable().optional(),
  confirmationCode: travelNullableText(LIMITS.travelConfirmationCode).nullable().optional(),
  amountMinor: z.int().min(1).max(MONEY_MAX_CENTS).nullable().optional(),
  currency: travelCurrencySchema.nullable().optional(),
  status: travelReservationStatusSchema.optional(),
  paid: z.boolean().optional(),
  remindMinutes: z.int().min(0).max(LIMITS.travelRemindMinutesMax).nullable().optional(),
  note: travelMultilineText(LIMITS.travelReservationNote).nullable().optional(),
} satisfies z.ZodRawShape;

const flightShape = {
  airline: travelNullableText(LIMITS.travelAirline).nullable().optional(),
  flightNumber: travelNullableText(LIMITS.travelFlightNumber).nullable().optional(),
  origin: travelNullableText(LIMITS.travelAirport).nullable().optional(),
  destination: travelNullableText(LIMITS.travelAirport).nullable().optional(),
} satisfies z.ZodRawShape;

const stayShape = {
  address: travelNullableText(LIMITS.travelAddress).nullable().optional(),
  checkIn: travelNullableText(LIMITS.travelCheckIn).nullable().optional(),
  checkOut: travelNullableText(LIMITS.travelCheckIn).nullable().optional(),
} satisfies z.ZodRawShape;

interface ReservationTimeFields {
  readonly startAt: number;
  readonly endAt: number;
  readonly paid?: boolean | undefined;
  readonly amountMinor?: number | null | undefined;
}

export function travelReservationIssues(value: ReservationTimeFields): string[] {
  if (value.endAt <= value.startAt) {
    return ['O fim da reserva precisa ser depois do inÃ­cio.'];
  }
  if (value.endAt - value.startAt > LIMITS.travelReservationMaxDays * DAY_MS) {
    return [`A reserva pode durar no mÃ¡ximo ${LIMITS.travelReservationMaxDays} dias.`];
  }
  if (value.paid === true && (value.amountMinor === undefined || value.amountMinor === null)) {
    return ['Marcar como pago exige o valor da reserva.'];
  }
  return [];
}

function reservationBranch<S extends z.ZodRawShape>(extra: S) {
  return z.strictObject({ ...reservationCommonShape, ...extra });
}

export const travelReservationCreateInputSchema = z
  .union([
    reservationBranch({ type: z.literal('flight'), ...flightShape }),
    reservationBranch({ type: z.literal('stay'), ...stayShape }),
    reservationBranch({ type: z.literal('car') }),
    reservationBranch({ type: z.literal('train') }),
    reservationBranch({ type: z.literal('tour') }),
    reservationBranch({ type: z.literal('restaurant') }),
    reservationBranch({ type: z.literal('other') }),
  ])
  .superRefine((value, ctx) => {
    addIssues(ctx, travelReservationIssues(value));
  });
export type TravelReservationCreateInput = z.infer<typeof travelReservationCreateInputSchema>;

const RESERVATION_TYPE_FIELDS: Readonly<Record<TravelReservationType, readonly string[]>> =
  Object.freeze({
    flight: Object.keys(flightShape),
    stay: Object.keys(stayShape),
    car: [],
    train: [],
    tour: [],
    restaurant: [],
    other: [],
  });

export const travelReservationUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    type: travelReservationTypeSchema.optional(),
    title: singleLineText(LIMITS.travelReservationTitle).optional(),
    startAt: timestampSchema.optional(),
    endAt: timestampSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    place: travelNullableText(LIMITS.travelReservationPlace).nullable().optional(),
    confirmationCode: travelNullableText(LIMITS.travelConfirmationCode).nullable().optional(),
    amountMinor: z.int().min(1).max(MONEY_MAX_CENTS).nullable().optional(),
    currency: travelCurrencySchema.nullable().optional(),
    status: travelReservationStatusSchema.optional(),
    paid: z.boolean().optional(),
    remindMinutes: z.int().min(0).max(LIMITS.travelRemindMinutesMax).nullable().optional(),
    note: travelMultilineText(LIMITS.travelReservationNote).nullable().optional(),
    ...flightShape,
    ...stayShape,
  })
  .superRefine((value, ctx) => {
    const fields: Record<string, unknown> = { ...value };
    delete fields.baseRevision;
    if (Object.keys(fields).length === 0) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
      return;
    }
    if (value.startAt !== undefined && value.endAt !== undefined) {
      addIssues(ctx, travelReservationIssues({ startAt: value.startAt, endAt: value.endAt }));
    }
    if (value.paid === true && value.amountMinor === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['amountMinor'],
        message: 'Marcar como pago exige o valor da reserva.',
      });
    }
    if (value.type !== undefined) {
      for (const [type, names] of Object.entries(RESERVATION_TYPE_FIELDS)) {
        if (type === value.type) {
          continue;
        }
        for (const name of names) {
          if (value[name as keyof typeof value] !== undefined) {
            ctx.addIssue({
              code: 'custom',
              path: [name],
              message: 'Esse campo nÃ£o pertence a este tipo de reserva.',
            });
          }
        }
      }
    }
  });
export type TravelReservationUpdateInput = z.infer<typeof travelReservationUpdateInputSchema>;

export const travelReservationPaidInputSchema = z.strictObject({
  paid: z.boolean(),
  baseRevision: revisionSchema,
});
export type TravelReservationPaidInput = z.infer<typeof travelReservationPaidInputSchema>;

export const travelReservationListQuerySchema = z.strictObject({
  type: travelReservationTypeSchema.optional(),
  status: travelReservationStatusSchema.optional(),
  paid: z
    .enum(['0', '1'])
    .transform((value) => value === '1')
    .optional(),
});
export type TravelReservationListQuery = z.infer<typeof travelReservationListQuerySchema>;

export const travelReservationFileSchema = z.object({
  id: idSchema,
  name: z.string(),
  size: z.int().min(0),
  mime: z.string(),
});
export type TravelReservationFile = z.infer<typeof travelReservationFileSchema>;

export const travelReservationFlightSchema = z.object({
  airline: z.string().nullable(),
  number: z.string().nullable(),
  origin: z.string().nullable(),
  destination: z.string().nullable(),
});
export type TravelReservationFlight = z.infer<typeof travelReservationFlightSchema>;

export const travelReservationStaySchema = z.object({
  address: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
});
export type TravelReservationStay = z.infer<typeof travelReservationStaySchema>;

export const travelReservationSchema = z.object({
  id: idSchema,
  tripId: idSchema,
  type: travelReservationTypeSchema,
  title: z.string(),
  startAt: timestampSchema,
  endAt: timestampSchema,
  timeZone: z.string(),
  place: z.string().nullable(),
  confirmationCode: z.string().nullable(),
  amountMinor: z.int().min(1).nullable(),
  currency: travelCurrencySchema.nullable(),
  amountBrlCents: nonNegativeCentsSchema.nullable(),
  status: travelReservationStatusSchema,
  paid: z.boolean(),
  paidExpenseId: idSchema.nullable(),
  remindMinutes: z.int().min(0).max(LIMITS.travelRemindMinutesMax).nullable(),
  note: z.string().nullable(),
  flight: travelReservationFlightSchema.nullable(),
  stay: travelReservationStaySchema.nullable(),
  files: z.array(travelReservationFileSchema).max(LIMITS.travelReservationFiles),
  revision: z.int(),
});
export type TravelReservation = z.infer<typeof travelReservationSchema>;

export const travelReservationListSchema = z.object({
  items: z.array(travelReservationSchema).max(LIMITS.travelReservationsPerTrip),
});
export type TravelReservationList = z.infer<typeof travelReservationListSchema>;

export const travelTripParamsSchema = z.strictObject({ id: idSchema });
export type TravelTripParams = z.infer<typeof travelTripParamsSchema>;

export const travelReservationParamsSchema = z.strictObject({
  id: idSchema,
  reservationId: idSchema,
});
export type TravelReservationParams = z.infer<typeof travelReservationParamsSchema>;

export const travelItineraryItemParamsSchema = z.strictObject({
  id: idSchema,
  itemId: idSchema,
});
export type TravelItineraryItemParams = z.infer<typeof travelItineraryItemParamsSchema>;

const checklistNameSchema = singleLineText(LIMITS.travelChecklistName);
const checklistItemTitleSchema = singleLineText(LIMITS.travelChecklistItemTitle);

export const travelChecklistTemplateItemInputSchema = z.strictObject({
  title: checklistItemTitleSchema,
});
export type TravelChecklistTemplateItemInput = z.infer<
  typeof travelChecklistTemplateItemInputSchema
>;

const templateItemsSchema = z
  .array(travelChecklistTemplateItemInputSchema)
  .max(LIMITS.travelTemplateItems)
  .refine(
    (items) => new Set(items.map((item) => item.title.trim().toLowerCase())).size === items.length,
    'Item repetido no modelo.',
  );

export const travelChecklistTemplateCreateInputSchema = z.strictObject({
  name: checklistNameSchema,
  items: templateItemsSchema,
});
export type TravelChecklistTemplateCreateInput = z.infer<
  typeof travelChecklistTemplateCreateInputSchema
>;

export const travelChecklistTemplateUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: checklistNameSchema.optional(),
    items: templateItemsSchema.optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelChecklistTemplateUpdateInput = z.infer<
  typeof travelChecklistTemplateUpdateInputSchema
>;

export const travelChecklistCreateInputSchema = z.strictObject({
  name: checklistNameSchema,
  templateId: idSchema.nullable().optional(),
});
export type TravelChecklistCreateInput = z.infer<typeof travelChecklistCreateInputSchema>;

export const travelChecklistUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: checklistNameSchema.optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelChecklistUpdateInput = z.infer<typeof travelChecklistUpdateInputSchema>;

export const travelChecklistApplyInputSchema = z.strictObject({
  templateId: idSchema,
});
export type TravelChecklistApplyInput = z.infer<typeof travelChecklistApplyInputSchema>;

export const travelChecklistItemCreateInputSchema = z.strictObject({
  title: checklistItemTitleSchema,
  position: positionSchema.optional(),
});
export type TravelChecklistItemCreateInput = z.infer<typeof travelChecklistItemCreateInputSchema>;

export const travelChecklistItemUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: checklistItemTitleSchema.optional(),
    checked: z.boolean().optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelChecklistItemUpdateInput = z.infer<typeof travelChecklistItemUpdateInputSchema>;

export const travelChecklistParamsSchema = z.strictObject({
  id: idSchema,
  checklistId: idSchema,
});
export type TravelChecklistParams = z.infer<typeof travelChecklistParamsSchema>;

export const travelChecklistItemParamsSchema = z.strictObject({
  id: idSchema,
  checklistId: idSchema,
  itemId: idSchema,
});
export type TravelChecklistItemParams = z.infer<typeof travelChecklistItemParamsSchema>;

export const travelChecklistItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  checked: z.boolean(),
  position: z.int().min(0),
  taskId: idSchema.nullable(),
  revision: z.int(),
});
export type TravelChecklistItem = z.infer<typeof travelChecklistItemSchema>;

export const travelChecklistSchema = z.object({
  id: idSchema,
  tripId: idSchema,
  name: z.string(),
  templateId: idSchema.nullable(),
  position: z.int().min(0),
  checkedCount: z.int().min(0),
  itemCount: z.int().min(0),
  items: z.array(travelChecklistItemSchema).max(LIMITS.travelChecklistItems),
  revision: z.int(),
});
export type TravelChecklist = z.infer<typeof travelChecklistSchema>;

export const travelChecklistTemplateItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  position: z.int().min(0),
});
export type TravelChecklistTemplateItem = z.infer<typeof travelChecklistTemplateItemSchema>;

export const travelChecklistTemplateSchema = z.object({
  id: idSchema,
  name: z.string(),
  position: z.int().min(0),
  items: z.array(travelChecklistTemplateItemSchema).max(LIMITS.travelTemplateItems),
  revision: z.int(),
});
export type TravelChecklistTemplate = z.infer<typeof travelChecklistTemplateSchema>;

export const travelChecklistTemplateListSchema = z.object({
  items: z.array(travelChecklistTemplateSchema).max(LIMITS.travelChecklistTemplates),
});
export type TravelChecklistTemplateList = z.infer<typeof travelChecklistTemplateListSchema>;

export const travelChecklistListSchema = z.object({
  items: z.array(travelChecklistSchema).max(LIMITS.travelChecklistsPerTrip),
});
export type TravelChecklistList = z.infer<typeof travelChecklistListSchema>;

export const travelPhotoUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    caption: travelMultilineText(LIMITS.travelPhotoCaption).nullable().optional(),
    takenDay: daySchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelPhotoUpdateInput = z.infer<typeof travelPhotoUpdateInputSchema>;

export const travelPhotoOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.travelPhotosPerTrip)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem fotos repetidas.'),
});
export type TravelPhotoOrderInput = z.infer<typeof travelPhotoOrderInputSchema>;

export const travelPhotoParamsSchema = z.strictObject({
  id: idSchema,
  photoId: idSchema,
});
export type TravelPhotoParams = z.infer<typeof travelPhotoParamsSchema>;

export const travelPhotoSchema = z.object({
  id: idSchema,
  fileId: idSchema,
  caption: z.string().nullable(),
  takenDay: daySchema.nullable(),
  position: z.int().min(0),
  revision: z.int(),
});
export type TravelPhoto = z.infer<typeof travelPhotoSchema>;

export const travelPhotoListSchema = z.object({
  items: z.array(travelPhotoSchema).max(LIMITS.travelPhotosPerTrip),
});
export type TravelPhotoList = z.infer<typeof travelPhotoListSchema>;

export const TRAVEL_PLACE_KINDS = ['wish', 'visited'] as const;
export const travelPlaceKindSchema = z.enum(TRAVEL_PLACE_KINDS);
export type TravelPlaceKind = z.infer<typeof travelPlaceKindSchema>;

const placeNameSchema = singleLineText(LIMITS.travelPlaceName);
const placeCitySchema = singleLineText(LIMITS.travelPlaceCity);
const placeCountrySchema = singleLineText(LIMITS.travelPlaceCountry);
const placeNoteSchema = travelMultilineText(LIMITS.travelPlaceNote);

function visitedPlaceIssues(value: {
  kind?: TravelPlaceKind | undefined;
  visitedDay?: string | null | undefined;
}): string[] {
  if (value.kind === 'visited' && (value.visitedDay === undefined || value.visitedDay === null)) {
    return ['Lugar visitado exige o dia da visita.'];
  }
  return [];
}

export const travelPlaceCreateInputSchema = z
  .strictObject({
    name: placeNameSchema,
    city: placeCitySchema,
    country: placeCountrySchema,
    countryCode: travelCountryCodeSchema.nullable().optional(),
    lat: travelLatSchema.nullable().optional(),
    lon: travelLonSchema.nullable().optional(),
    note: placeNoteSchema.nullable().optional(),
    kind: travelPlaceKindSchema.optional(),
    tripId: idSchema.nullable().optional(),
    itineraryItemId: idSchema.nullable().optional(),
    visitedDay: daySchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    addIssues(ctx, visitedPlaceIssues(value));
    if ((value.lat === undefined) !== (value.lon === undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['lon'],
        message: 'Informe latitude e longitude juntas.',
      });
    }
  });
export type TravelPlaceCreateInput = z.infer<typeof travelPlaceCreateInputSchema>;

export const travelPlaceUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: placeNameSchema.optional(),
    city: placeCitySchema.optional(),
    country: placeCountrySchema.optional(),
    countryCode: travelCountryCodeSchema.nullable().optional(),
    lat: travelLatSchema.nullable().optional(),
    lon: travelLonSchema.nullable().optional(),
    note: placeNoteSchema.nullable().optional(),
    visitedDay: daySchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type TravelPlaceUpdateInput = z.infer<typeof travelPlaceUpdateInputSchema>;

export const travelPlaceVisitInputSchema = z.strictObject({
  day: daySchema,
  tripId: idSchema.optional(),
  itineraryItemId: idSchema.optional(),
});
export type TravelPlaceVisitInput = z.infer<typeof travelPlaceVisitInputSchema>;

export const travelPlaceTripInputSchema = z.strictObject({
  name: singleLineText(LIMITS.travelTripName).optional(),
  lifeAreaId: idSchema.nullable().optional(),
  tagIds: tagIdsSchema.optional(),
  cupolaId: idSchema.nullable().optional(),
  timeZone: timeZoneSchema.optional(),
  defaultAccountId: idSchema.nullable().optional(),
  budgetTotalCents: nonNegativeCentsSchema.optional(),
  remindEnabled: z.boolean().optional(),
});
export type TravelPlaceTripInput = z.infer<typeof travelPlaceTripInputSchema>;

export const travelPlaceListQuerySchema = z.strictObject({
  kind: travelPlaceKindSchema.optional(),
  q: singleLineText(LIMITS.searchQuery).optional(),
});
export type TravelPlaceListQuery = z.infer<typeof travelPlaceListQuerySchema>;

export const travelPlaceSearchQuerySchema = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1, 'Digite o que procurar.')
    .max(LIMITS.searchQuery, `Use no máximo ${LIMITS.searchQuery} caracteres.`),
  limit: z.int().min(1).max(8).default(8),
});
export type TravelPlaceSearchQuery = z.infer<typeof travelPlaceSearchQuerySchema>;

export const travelPlaceParamsSchema = z.strictObject({ id: idSchema });
export type TravelPlaceParams = z.infer<typeof travelPlaceParamsSchema>;

export const travelPlaceSchema = z.object({
  id: idSchema,
  name: z.string(),
  city: z.string(),
  country: z.string(),
  countryCode: travelCountryCodeSchema.nullable(),
  lat: z.number().nullable(),
  lon: z.number().nullable(),
  note: z.string().nullable(),
  kind: travelPlaceKindSchema,
  tripId: idSchema.nullable(),
  itineraryItemId: idSchema.nullable(),
  visitedDay: daySchema.nullable(),
  revision: z.int(),
  dream: dreamRefSchema.nullable().optional(),
});
export type TravelPlace = z.infer<typeof travelPlaceSchema>;

export const travelPlaceListSchema = z.object({
  items: z.array(travelPlaceSchema).max(LIMITS.travelPlaces),
  nextCursor: cursorSchema.nullable(),
});
export type TravelPlaceList = z.infer<typeof travelPlaceListSchema>;

export const travelPlaceTimelineYearSchema = z.object({
  year: z.int().min(0),
  countries: z.array(travelCountryCodeSchema).max(TRAVEL_COUNTRY_CODES.length),
  places: z.array(travelPlaceSchema).max(LIMITS.travelPlaces),
});
export type TravelPlaceTimelineYear = z.infer<typeof travelPlaceTimelineYearSchema>;

export const travelPlaceTimelineSchema = z.object({
  countryCount: z.int().min(0),
  cityCount: z.int().min(0),
  years: z.array(travelPlaceTimelineYearSchema).max(200),
});
export type TravelPlaceTimeline = z.infer<typeof travelPlaceTimelineSchema>;

export const travelMapDataSchema = z.object({
  stops: z.array(travelStopSchema).max(LIMITS.travelStopsPerTrip),
  reservations: z.array(travelReservationSchema).max(LIMITS.travelReservationsPerTrip),
  places: z.array(travelPlaceSchema).max(LIMITS.travelPlaces),
  visitedCountryCodes: z.array(travelCountryCodeSchema).max(TRAVEL_COUNTRY_CODES.length),
});
export type TravelMapData = z.infer<typeof travelMapDataSchema>;

export const travelOverviewTodayItemSchema = z.object({
  time: z.string().nullable(),
  title: z.string(),
});
export type TravelOverviewTodayItem = z.infer<typeof travelOverviewTodayItemSchema>;

export const travelOverviewReservationSchema = z.object({
  type: travelReservationTypeSchema,
  title: z.string(),
  startAt: timestampSchema,
  timeZone: z.string(),
});
export type TravelOverviewReservation = z.infer<typeof travelOverviewReservationSchema>;

export const travelOverviewChecklistSchema = z.object({
  name: z.string(),
  checkedCount: z.int().min(0),
  itemCount: z.int().min(0),
});
export type TravelOverviewChecklist = z.infer<typeof travelOverviewChecklistSchema>;

export const TRAVEL_OVERVIEW_TODAY_ITEMS = 4;

export const travelOverviewTripSchema = z.object({
  tripId: idSchema,
  name: z.string(),
  coverFileId: idSchema.nullable(),
  startDay: daySchema.nullable(),
  endDay: daySchema.nullable(),
  status: travelStatusSchema,
  daysUntil: z.int().nullable(),
  dayNumber: z.int().min(1).nullable(),
  totalDays: z.int().min(0),
  destinationCode: z.string().nullable(),
  originCode: z.string().nullable(),
  todayItems: z.array(travelOverviewTodayItemSchema).max(TRAVEL_OVERVIEW_TODAY_ITEMS),
  nextReservation: travelOverviewReservationSchema.nullable(),
  checklist: travelOverviewChecklistSchema.nullable(),
});
export type TravelOverviewTrip = z.infer<typeof travelOverviewTripSchema>;

export const travelOverviewSchema = z.object({
  next: travelOverviewTripSchema.nullable(),
  current: travelOverviewTripSchema.nullable(),
  wish: travelPlaceSchema.nullable(),
});
export type TravelOverview = z.infer<typeof travelOverviewSchema>;

export const travelTripDetailSchema = travelTripSchema.extend({
  stops: z.array(travelStopSchema).max(LIMITS.travelStopsPerTrip),
  budget: travelBudgetSummarySchema,
  checklists: z.array(travelChecklistSchema).max(LIMITS.travelChecklistsPerTrip),
  nextReservation: travelReservationSchema.nullable(),
  companions: z.array(personRefSchema).max(LIMITS.travelCompanionsPerTrip).optional(),
  wishPlace: travelPlaceSchema.nullable(),
  dream: dreamRefSchema.nullable().optional(),
});
export type TravelTripDetail = z.infer<typeof travelTripDetailSchema>;

export const travelTripImpactSchema = z.object({
  stops: z.int().min(0),
  reservations: z.int().min(0),
  expenses: z.int().min(0),
  expensesCents: nonNegativeCentsSchema,
  photos: z.int().min(0),
  itineraryItems: z.int().min(0),
  checklists: z.int().min(0),
});
export type TravelTripImpact = z.infer<typeof travelTripImpactSchema>;

export const travelCompanionInputSchema = z.strictObject({
  personId: idSchema,
});
export type TravelCompanionInput = z.infer<typeof travelCompanionInputSchema>;

export const travelCompanionSchema = z.object({
  personId: idSchema,
  person: personRefSchema.nullable(),
  revision: z.int(),
});
export type TravelCompanion = z.infer<typeof travelCompanionSchema>;

export const travelCompanionListSchema = z.object({
  items: z.array(travelCompanionSchema).max(LIMITS.travelCompanionsPerTrip),
});
export type TravelCompanionList = z.infer<typeof travelCompanionListSchema>;

export const travelTripRefSchema = z.object({
  id: idSchema,
  name: z.string(),
  startDay: daySchema.nullable(),
  endDay: daySchema.nullable(),
  status: travelStatusSchema,
  coverFileId: idSchema.nullable(),
});
export type TravelTripRef = z.infer<typeof travelTripRefSchema>;
