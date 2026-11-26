import { z } from 'zod';
import {
  cursorSchema,
  daySchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
  timeZoneSchema,
} from './common.ts';
import { cupolaRoleSchema } from './cupolas.ts';
import { goalKindSchema } from './goals.ts';

export const DREAM_STATUSES = ['dreaming', 'on_the_way', 'realized'] as const;
export const dreamStatusSchema = z.enum(DREAM_STATUSES);
export type DreamStatus = z.infer<typeof dreamStatusSchema>;

export const DREAM_WRITABLE_STATUSES = ['dreaming', 'on_the_way'] as const;
export const dreamWritableStatusSchema = z.enum(DREAM_WRITABLE_STATUSES);
export type DreamWritableStatus = z.infer<typeof dreamWritableStatusSchema>;

export const DREAM_HORIZON_KINDS = ['year', 'someday', 'date'] as const;
export const dreamHorizonKindSchema = z.enum(DREAM_HORIZON_KINDS);
export type DreamHorizonKind = z.infer<typeof dreamHorizonKindSchema>;

export const DREAM_IMAGE_SOURCES = ['upload', 'app', 'openverse'] as const;
export const dreamImageSourceSchema = z.enum(DREAM_IMAGE_SOURCES);
export type DreamImageSource = z.infer<typeof dreamImageSourceSchema>;

export const DREAM_LICENSES = ['cc0', 'by', 'by-sa'] as const;
export const dreamLicenseSchema = z.enum(DREAM_LICENSES);
export type DreamLicense = z.infer<typeof dreamLicenseSchema>;

export const DREAM_REVISIT = ['off', 'monthly', 'quarterly'] as const;
export const dreamRevisitSchema = z.enum(DREAM_REVISIT);
export type DreamRevisit = z.infer<typeof dreamRevisitSchema>;

const HORIZON_YEAR_MIN = 2_000;
const HORIZON_YEAR_MAX = 2_200;

const revisionSchema = z.int().min(1);
const positionSchema = z.int().min(0).max(100_000);

function dreamText(max: number) {
  return z
    .string()
    .max(max, `Use no máximo ${String(max)} caracteres.`)
    .refine(
      (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value),
      'Caracteres de controle não são aceitos.',
    );
}

const dreamTitleSchema = singleLineText(LIMITS.dreamTitle);
const dreamPhraseSchema = dreamText(LIMITS.dreamPhrase);

const dreamCreditUrlSchema = z
  .string()
  .trim()
  .max(LIMITS.dreamCreditUrl, `Use no máximo ${String(LIMITS.dreamCreditUrl)} caracteres.`)
  .refine((value) => {
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Endereço inválido: use https.');

export const dreamCreditInputSchema = z.strictObject({
  creator: dreamText(LIMITS.dreamCreditText).nullable().optional(),
  creatorUrl: dreamCreditUrlSchema.nullable().optional(),
  license: dreamLicenseSchema,
  licenseVersion: dreamText(10).nullable().optional(),
  licenseUrl: dreamCreditUrlSchema.nullable().optional(),
  landingUrl: dreamCreditUrlSchema.nullable().optional(),
  sourceId: idSchema,
});
export type DreamCreditInput = z.infer<typeof dreamCreditInputSchema>;

export const dreamCreditSchema = z.object({
  creator: z.string().nullable(),
  creatorUrl: z.string().nullable(),
  license: dreamLicenseSchema,
  licenseVersion: z.string().nullable(),
  licenseUrl: z.string().nullable(),
  landingUrl: z.string().nullable(),
  sourceId: idSchema,
});
export type DreamCredit = z.infer<typeof dreamCreditSchema>;

export const dreamImageRefSchema = z.object({
  fileId: idSchema,
  thumbFileId: idSchema,
  source: dreamImageSourceSchema,
});
export type DreamImageRef = z.infer<typeof dreamImageRefSchema>;

export const dreamFilePairSchema = z.object({
  fileId: idSchema,
  thumbFileId: idSchema,
});
export type DreamFilePair = z.infer<typeof dreamFilePairSchema>;

export const dreamImageUploadInputSchema = z
  .strictObject({
    fileId: idSchema,
    thumbFileId: idSchema,
    source: dreamImageSourceSchema.default('upload'),
    credit: dreamCreditInputSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const hasCredit = value.credit !== undefined && value.credit !== null;
    if (hasCredit && value.source !== 'openverse') {
      ctx.addIssue({
        code: 'custom',
        path: ['credit'],
        message: 'Crédito só vale para imagem do Openverse.',
      });
    }
  });
export type DreamImageUploadInput = z.infer<typeof dreamImageUploadInputSchema>;

const horizonYearSchema = z.int().min(HORIZON_YEAR_MIN).max(HORIZON_YEAR_MAX);

export const dreamHorizonInputSchema = z
  .strictObject({
    kind: dreamHorizonKindSchema,
    year: horizonYearSchema.nullable().optional(),
    day: daySchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    const hasYear = value.year !== undefined && value.year !== null;
    const hasDay = value.day !== undefined && value.day !== null;
    if (value.kind === 'year' && !hasYear) {
      ctx.addIssue({ code: 'custom', path: ['year'], message: 'Horizonte de ano exige o ano.' });
    }
    if (value.kind === 'date' && !hasDay) {
      ctx.addIssue({ code: 'custom', path: ['day'], message: 'Horizonte com data exige o dia.' });
    }
    if (value.kind !== 'year' && hasYear) {
      ctx.addIssue({
        code: 'custom',
        path: ['year'],
        message: 'Só horizonte de ano tem ano.',
      });
    }
    if (value.kind !== 'date' && hasDay) {
      ctx.addIssue({ code: 'custom', path: ['day'], message: 'Só horizonte com data tem dia.' });
    }
  });
export type DreamHorizonInput = z.infer<typeof dreamHorizonInputSchema>;

export const dreamHorizonSchema = z.object({
  kind: dreamHorizonKindSchema,
  year: z.int().nullable(),
  day: daySchema.nullable(),
});
export type DreamHorizon = z.infer<typeof dreamHorizonSchema>;

const tagIdsSchema = z
  .array(idSchema)
  .max(LIMITS.dreamTagsPerDream)
  .refine((ids) => new Set(ids).size === ids.length, 'Tag repetida no sonho.');

export const dreamPointSchema = z.strictObject({
  x: z.int().min(-LIMITS.dreamCoord).max(LIMITS.dreamCoord),
  y: z.int().min(-LIMITS.dreamCoord).max(LIMITS.dreamCoord),
});
export type DreamPoint = z.infer<typeof dreamPointSchema>;

export function dreamRealizedIssues(
  value: {
    readonly status?: DreamStatus | undefined;
    readonly realizedDay?: string | null | undefined;
  },
  today: string,
): string[] {
  if (value.status !== 'realized') {
    return [];
  }
  if (value.realizedDay === undefined || value.realizedDay === null) {
    return ['Marcar como realizado exige o dia.'];
  }
  if (value.realizedDay > today) {
    return ['O dia do realizado não pode estar no futuro.'];
  }
  return [];
}

export const dreamCreateInputSchema = z.strictObject({
  title: dreamTitleSchema,
  phrase: dreamPhraseSchema.nullable().optional(),
  cupolaId: idSchema.nullable().optional(),
  lifeAreaId: idSchema.nullable().optional(),
  horizon: dreamHorizonInputSchema.optional(),
  tagIds: tagIdsSchema.optional(),
  boardId: idSchema.optional(),
  pageId: idSchema.nullable().optional(),
  at: dreamPointSchema.optional(),
  image: dreamImageUploadInputSchema.nullable().optional(),
});
export type DreamCreateInput = z.infer<typeof dreamCreateInputSchema>;

export const dreamUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    title: dreamTitleSchema.optional(),
    phrase: dreamPhraseSchema.nullable().optional(),
    lifeAreaId: idSchema.nullable().optional(),
    horizon: dreamHorizonInputSchema.optional(),
    tagIds: tagIdsSchema.optional(),
    pageId: idSchema.nullable().optional(),
    status: dreamWritableStatusSchema.optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type DreamUpdateInput = z.infer<typeof dreamUpdateInputSchema>;

export const dreamPageRefSchema = z.object({
  id: idSchema,
  title: z.string(),
});
export type DreamPageRef = z.infer<typeof dreamPageRefSchema>;

export const DREAM_LINK_TARGETS = ['goal', 'project', 'travel_trip', 'travel_place'] as const;
export const dreamLinkTargetSchema = z.enum(DREAM_LINK_TARGETS);
export type DreamLinkTarget = z.infer<typeof dreamLinkTargetSchema>;

export const dreamLinkInputSchema = z.strictObject({
  targetType: dreamLinkTargetSchema,
  targetId: idSchema,
});
export type DreamLinkInput = z.infer<typeof dreamLinkInputSchema>;

export const dreamLinkSchema = z.object({
  id: idSchema,
  targetType: dreamLinkTargetSchema,
  targetId: idSchema,
  title: z.string(),
  label: z.string(),
  percent: z.int().min(0).max(100).nullable(),
  fulfilled: z.boolean(),
  suggestionDismissedAt: timestampSchema.nullable(),
});
export type DreamLink = z.infer<typeof dreamLinkSchema>;

export const dreamLinksSchema = z.object({
  items: z.array(dreamLinkSchema).max(LIMITS.dreamLinksPerDream),
});
export type DreamLinks = z.infer<typeof dreamLinksSchema>;

const transformValueSchema = z.number().refine(Number.isFinite, 'Número inválido.');

export const dreamGoalTransformFieldsSchema = z.strictObject({
  kind: goalKindSchema,
  unit: z.string().trim().max(LIMITS.unit).nullable().optional(),
  startValue: transformValueSchema.optional(),
  targetValue: transformValueSchema.optional(),
  dueDay: daySchema.nullable().optional(),
});
export type DreamGoalTransformFields = z.infer<typeof dreamGoalTransformFieldsSchema>;

export const dreamProjectTransformFieldsSchema = z.strictObject({});
export type DreamProjectTransformFields = z.infer<typeof dreamProjectTransformFieldsSchema>;

export const dreamTripTransformFieldsSchema = z
  .strictObject({
    startDay: daySchema.nullable().optional(),
    endDay: daySchema.nullable().optional(),
    timeZone: timeZoneSchema.nullable().optional(),
  })
  .refine(
    (value) =>
      value.startDay === undefined ||
      value.startDay === null ||
      value.endDay === undefined ||
      value.endDay === null ||
      value.endDay >= value.startDay,
    'A volta precisa ser no mesmo dia da ida ou depois.',
  );
export type DreamTripTransformFields = z.infer<typeof dreamTripTransformFieldsSchema>;

export const dreamPlaceTransformFieldsSchema = z.strictObject({
  city: z.string().trim().min(1).max(LIMITS.travelPlaceCity),
  country: z.string().trim().min(1).max(LIMITS.travelPlaceCountry),
});
export type DreamPlaceTransformFields = z.infer<typeof dreamPlaceTransformFieldsSchema>;

export const dreamTransformInputSchema = z.discriminatedUnion('target', [
  z.strictObject({ target: z.literal('goal'), fields: dreamGoalTransformFieldsSchema }),
  z.strictObject({ target: z.literal('project'), fields: dreamProjectTransformFieldsSchema }),
  z.strictObject({ target: z.literal('travel_trip'), fields: dreamTripTransformFieldsSchema }),
  z.strictObject({ target: z.literal('travel_place'), fields: dreamPlaceTransformFieldsSchema }),
]);
export type DreamTransformInput = z.infer<typeof dreamTransformInputSchema>;

export const dreamTravelTripCandidateSchema = z.object({
  id: idSchema,
  name: z.string(),
  status: z.literal('dream'),
  startDay: daySchema.nullable(),
  endDay: daySchema.nullable(),
  coverFileId: idSchema.nullable(),
});
export type DreamTravelTripCandidate = z.infer<typeof dreamTravelTripCandidateSchema>;

export const dreamTravelPlaceCandidateSchema = z.object({
  id: idSchema,
  name: z.string(),
  city: z.string(),
  country: z.string(),
});
export type DreamTravelPlaceCandidate = z.infer<typeof dreamTravelPlaceCandidateSchema>;

export const dreamTravelCandidatesSchema = z.object({
  trips: z.array(dreamTravelTripCandidateSchema).max(LIMITS.travelTrips),
  places: z.array(dreamTravelPlaceCandidateSchema).max(LIMITS.travelPlaces),
});
export type DreamTravelCandidates = z.infer<typeof dreamTravelCandidatesSchema>;

export const dreamFromTravelInputSchema = z.union([
  z.strictObject({ tripId: idSchema }),
  z.strictObject({ placeId: idSchema }),
]);
export type DreamFromTravelInput = z.infer<typeof dreamFromTravelInputSchema>;

export const dreamProgressSchema = z.object({
  linkId: idSchema,
  targetType: dreamLinkTargetSchema,
  targetId: idSchema,
  title: z.string(),
  label: z.string(),
  percent: z.int().min(0).max(100).nullable(),
  fulfilled: z.boolean(),
});
export type DreamProgress = z.infer<typeof dreamProgressSchema>;

export const dreamRealizedSuggestionSchema = z.object({
  targetType: dreamLinkTargetSchema,
  targetId: idSchema,
  title: z.string(),
});
export type DreamRealizedSuggestion = z.infer<typeof dreamRealizedSuggestionSchema>;

export const dreamRealizedSchema = z.object({
  day: daySchema,
  note: z.string().nullable(),
  photo: dreamFilePairSchema.nullable(),
});
export type DreamRealized = z.infer<typeof dreamRealizedSchema>;

export const dreamSchema = z.object({
  id: idSchema,
  title: z.string(),
  phrase: z.string().nullable(),
  cupolaId: idSchema.nullable(),
  myRole: cupolaRoleSchema.nullable(),
  status: dreamStatusSchema,
  horizon: dreamHorizonSchema,
  image: dreamImageRefSchema.nullable(),
  credit: dreamCreditSchema.nullable(),
  lifeAreaId: idSchema.nullable(),
  tagIds: z.array(idSchema).max(LIMITS.dreamTagsPerDream),
  page: dreamPageRefSchema.nullable(),
  boardIds: z.array(idSchema).max(LIMITS.dreamBoards),
  progress: z.array(dreamProgressSchema).max(LIMITS.dreamLinksPerDream),
  realizedSuggestion: dreamRealizedSuggestionSchema.nullable(),
  realized: dreamRealizedSchema.nullable(),
  position: z.int().min(0),
  revision: z.int(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Dream = z.infer<typeof dreamSchema>;

export const dreamListSchema = pageSchema(dreamSchema);
export type DreamList = z.infer<typeof dreamListSchema>;

export const DREAM_BOARD_BACKGROUNDS = ['paper', 'lavender', 'night', 'mist', 'image'] as const;
export const dreamBoardBackgroundSchema = z.enum(DREAM_BOARD_BACKGROUNDS);
export type DreamBoardBackground = z.infer<typeof dreamBoardBackgroundSchema>;

export const dreamBoardNameSchema = singleLineText(LIMITS.dreamBoardName);

export const dreamBoardCountsSchema = z.object({
  dreams: z.int().min(0),
  items: z.int().min(0),
});
export type DreamBoardCounts = z.infer<typeof dreamBoardCountsSchema>;

const dreamBoardFields = {
  id: idSchema,
  name: z.string(),
  cupolaId: idSchema.nullable(),
  myRole: cupolaRoleSchema.nullable(),
  isMain: z.boolean(),
  background: dreamBoardBackgroundSchema,
  backgroundImage: dreamFilePairSchema.nullable(),
  layoutRevision: z.int().min(0),
  position: z.int().min(0),
  counts: dreamBoardCountsSchema,
  revision: z.int(),
} as const;

function boardImageIssues(
  board: { background: DreamBoardBackground; backgroundImage: unknown },
  ctx: z.RefinementCtx,
): void {
  if (
    board.background === 'image' &&
    (board.backgroundImage === null || board.backgroundImage === undefined)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['backgroundImage'],
      message: 'Fundo com imagem exige o par de arquivos.',
    });
  }
}

export const dreamBoardSchema = z.object(dreamBoardFields).superRefine(boardImageIssues);
export type DreamBoard = z.infer<typeof dreamBoardSchema>;

export const DREAM_ITEM_KINDS = ['dream', 'text', 'image'] as const;
export const dreamItemKindSchema = z.enum(DREAM_ITEM_KINDS);
export type DreamItemKind = z.infer<typeof dreamItemKindSchema>;

export const DREAM_TEXT_STYLES = ['title', 'phrase'] as const;
export const dreamTextStyleSchema = z.enum(DREAM_TEXT_STYLES);
export type DreamTextStyle = z.infer<typeof dreamTextStyleSchema>;

export const dreamCoordSchema = z.int().min(-LIMITS.dreamCoord).max(LIMITS.dreamCoord);
export const dreamSizeSchema = z.int().min(LIMITS.dreamSizeMin).max(LIMITS.dreamSizeMax);

export const dreamGeometrySchema = z.strictObject({
  x: dreamCoordSchema,
  y: dreamCoordSchema,
  width: dreamSizeSchema,
  height: dreamSizeSchema,
  rotation: z.int().min(-180).max(180),
  z: z.int(),
});
export type DreamGeometry = z.infer<typeof dreamGeometrySchema>;

const itemBaseFields = {
  id: idSchema,
  x: dreamCoordSchema,
  y: dreamCoordSchema,
  width: dreamSizeSchema,
  height: dreamSizeSchema,
  rotation: z.int().min(-180).max(180),
  z: z.int(),
  mosaicPosition: z.int().min(0),
  revision: z.int(),
} as const;

export const dreamItemDreamSchema = z.strictObject({
  ...itemBaseFields,
  kind: z.literal('dream'),
  dreamId: idSchema,
});

export const dreamItemTextSchema = z.strictObject({
  ...itemBaseFields,
  kind: z.literal('text'),
  text: dreamText(LIMITS.dreamItemText),
  textStyle: dreamTextStyleSchema,
});

export const dreamItemImageSchema = z.strictObject({
  ...itemBaseFields,
  kind: z.literal('image'),
  image: dreamImageRefSchema,
  credit: dreamCreditSchema.nullable(),
});

export const dreamBoardItemSchema = z.discriminatedUnion('kind', [
  dreamItemDreamSchema,
  dreamItemTextSchema,
  dreamItemImageSchema,
]);
export type DreamBoardItem = z.infer<typeof dreamBoardItemSchema>;

export const dreamBoardDetailSchema = z
  .object({
    ...dreamBoardFields,
    items: z.array(dreamBoardItemSchema).max(LIMITS.dreamBoardItems),
    dreams: z.array(dreamSchema).max(LIMITS.dreams),
  })
  .superRefine(boardImageIssues);
export type DreamBoardDetail = z.infer<typeof dreamBoardDetailSchema>;

export const dreamBoardItemCreateInputSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('dream'),
    dreamId: idSchema,
    geometry: dreamGeometrySchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('text'),
    text: dreamText(LIMITS.dreamItemText).min(1, 'Escreva a frase.'),
    textStyle: dreamTextStyleSchema.optional(),
    geometry: dreamGeometrySchema.optional(),
  }),
  z.strictObject({
    kind: z.literal('image'),
    upload: dreamImageUploadInputSchema,
    geometry: dreamGeometrySchema.optional(),
  }),
]);
export type DreamBoardItemCreateInput = z.infer<typeof dreamBoardItemCreateInputSchema>;

export const dreamBoardItemUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    text: dreamText(LIMITS.dreamItemText).optional(),
    textStyle: dreamTextStyleSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type DreamBoardItemUpdateInput = z.infer<typeof dreamBoardItemUpdateInputSchema>;

export const dreamLayoutItemSchema = z.strictObject({
  id: idSchema,
  ...dreamGeometrySchema.shape,
});
export type DreamLayoutItem = z.infer<typeof dreamLayoutItemSchema>;

export const dreamLayoutInputSchema = z.strictObject({
  layoutRevision: z.int().min(1),
  items: z
    .array(dreamLayoutItemSchema)
    .min(1, 'Informe ao menos um item.')
    .max(LIMITS.dreamLayoutBatch)
    .refine(
      (items) => new Set(items.map((item) => item.id)).size === items.length,
      'Item repetido.',
    ),
});
export type DreamLayoutInput = z.infer<typeof dreamLayoutInputSchema>;

export const dreamMosaicMoveInputSchema = z.strictObject({
  beforeId: idSchema.nullable(),
  layoutRevision: z.int().min(1),
});
export type DreamMosaicMoveInput = z.infer<typeof dreamMosaicMoveInputSchema>;

const boardBackgroundIssues = (
  value: { readonly background?: DreamBoardBackground | undefined; readonly upload?: unknown },
  ctx: z.RefinementCtx,
): void => {
  const hasUpload = value.upload !== undefined && value.upload !== null;
  if (value.background === 'image' && !hasUpload) {
    ctx.addIssue({
      code: 'custom',
      path: ['upload'],
      message: 'Fundo com imagem exige o par de arquivos.',
    });
  }
  if (value.background !== undefined && value.background !== 'image' && hasUpload) {
    ctx.addIssue({
      code: 'custom',
      path: ['upload'],
      message: 'Só fundo com imagem tem arquivo.',
    });
  }
};

export const dreamBoardCreateInputSchema = z
  .strictObject({
    name: dreamBoardNameSchema,
    cupolaId: idSchema.nullable().optional(),
    background: dreamBoardBackgroundSchema.default('paper'),
    upload: dreamFilePairSchema.nullable().optional(),
  })
  .superRefine(boardBackgroundIssues);
export type DreamBoardCreateInput = z.infer<typeof dreamBoardCreateInputSchema>;

export const dreamBoardUpdateInputSchema = z
  .strictObject({
    baseRevision: revisionSchema,
    name: dreamBoardNameSchema,
  })
  .refine((value) => Object.keys(value).length > 1, 'Informe ao menos um campo.');
export type DreamBoardUpdateInput = z.infer<typeof dreamBoardUpdateInputSchema>;

export const dreamBoardBackgroundInputSchema = z
  .strictObject({
    background: dreamBoardBackgroundSchema,
    upload: dreamFilePairSchema.nullable().optional(),
  })
  .superRefine(boardBackgroundIssues);
export type DreamBoardBackgroundInput = z.infer<typeof dreamBoardBackgroundInputSchema>;

export const dreamLinkParamsSchema = z.strictObject({
  id: idSchema,
  linkId: idSchema,
});
export type DreamLinkParams = z.infer<typeof dreamLinkParamsSchema>;

export const dreamBoardParamsSchema = z.strictObject({ id: idSchema });
export type DreamBoardParams = z.infer<typeof dreamBoardParamsSchema>;

export const dreamBoardItemParamsSchema = z.strictObject({
  id: idSchema,
  itemId: idSchema,
});
export type DreamBoardItemParams = z.infer<typeof dreamBoardItemParamsSchema>;

export const dreamOpenverseImageParamsSchema = z.strictObject({ imageId: idSchema });
export type DreamOpenverseImageParams = z.infer<typeof dreamOpenverseImageParamsSchema>;

export const DREAM_SORTS = ['position', 'name', 'horizon', 'created'] as const;
export const dreamSortSchema = z.enum(DREAM_SORTS);
export type DreamSort = z.infer<typeof dreamSortSchema>;

export const dreamListQuerySchema = z.strictObject({
  status: dreamStatusSchema.optional(),
  areaId: idSchema.optional(),
  tagId: idSchema.optional(),
  horizon: dreamHorizonKindSchema.optional(),
  boardId: z.union([idSchema, z.literal('none')]).optional(),
  cupolaId: idSchema.optional(),
  q: singleLineText(LIMITS.searchQuery).optional(),
  sort: dreamSortSchema.default('position'),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type DreamListQuery = z.infer<typeof dreamListQuerySchema>;

export const dreamOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.dreams)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem sonhos repetidos.'),
});
export type DreamOrderInput = z.infer<typeof dreamOrderInputSchema>;

export const dreamRealizeInputSchema = z.strictObject({
  day: daySchema,
  note: dreamText(LIMITS.dreamRealizedNote).nullable().optional(),
  photo: dreamImageUploadInputSchema.nullable().optional(),
});
export type DreamRealizeInput = z.infer<typeof dreamRealizeInputSchema>;

export const dreamImageInputSchema = z.strictObject({
  upload: dreamImageUploadInputSchema.nullable(),
});
export type DreamImageInput = z.infer<typeof dreamImageInputSchema>;

export const dreamCopyInputSchema = z.strictObject({
  cupolaId: idSchema.nullable(),
});
export type DreamCopyInput = z.infer<typeof dreamCopyInputSchema>;

export const dreamImpactSchema = z.object({
  boards: z.int().min(0),
  links: z.int().min(0),
  mentions: z.int().min(0),
});
export type DreamImpact = z.infer<typeof dreamImpactSchema>;

export const dreamRealizedQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
  areaId: idSchema.optional(),
});
export type DreamRealizedQuery = z.infer<typeof dreamRealizedQuerySchema>;

export const dreamRealizedYearSchema = z.object({
  year: z.int().min(0),
  dreams: z.array(dreamSchema).max(LIMITS.dreams),
});
export type DreamRealizedYear = z.infer<typeof dreamRealizedYearSchema>;

export const dreamRealizedTimelineSchema = z.object({
  total: z.int().min(0),
  years: z.array(dreamRealizedYearSchema).max(200),
});
export type DreamRealizedTimeline = z.infer<typeof dreamRealizedTimelineSchema>;

export const dreamTodaySchema = z
  .object({
    dream: dreamSchema,
    boardId: idSchema,
  })
  .nullable();
export type DreamToday = z.infer<typeof dreamTodaySchema>;

export const dreamBoardRefSchema = z.object({
  id: idSchema,
  name: z.string(),
  isMain: z.boolean(),
});
export type DreamBoardRef = z.infer<typeof dreamBoardRefSchema>;

export const dreamDetailSchema = dreamSchema.extend({
  boards: z.array(dreamBoardRefSchema).max(LIMITS.dreamBoards),
});
export type DreamDetail = z.infer<typeof dreamDetailSchema>;

export const DREAM_APP_PHOTO_GROUPS = ['travel', 'note'] as const;
export const dreamAppPhotoGroupSchema = z.enum(DREAM_APP_PHOTO_GROUPS);
export type DreamAppPhotoGroup = z.infer<typeof dreamAppPhotoGroupSchema>;

export const dreamAppPhotoSchema = z.object({
  fileId: idSchema,
  thumbFileId: idSchema,
  group: dreamAppPhotoGroupSchema,
  title: z.string(),
});
export type DreamAppPhoto = z.infer<typeof dreamAppPhotoSchema>;

export const dreamAppPhotoListSchema = pageSchema(dreamAppPhotoSchema);
export type DreamAppPhotoList = z.infer<typeof dreamAppPhotoListSchema>;

export const dreamImagePairSchema = z.object({
  fileId: idSchema,
  thumbFileId: idSchema,
  source: dreamImageSourceSchema,
  credit: dreamCreditSchema.nullable(),
});
export type DreamImagePair = z.infer<typeof dreamImagePairSchema>;

export const dreamOpenverseQuerySchema = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1, 'Digite o que procurar.')
    .max(LIMITS.dreamSearchTerm, `Use no máximo ${LIMITS.dreamSearchTerm} caracteres.`)
    .refine((value) => !/\p{Cc}/u.test(value), 'Caracteres de controle não são aceitos.')
    .refine((value) => !/[<>]/.test(value), 'O termo não pode conter < nem >.'),
  page: z.coerce.number().int().min(1).max(LIMITS.dreamSearchPage).default(1),
});
export type DreamOpenverseQuery = z.infer<typeof dreamOpenverseQuerySchema>;

export const dreamImageSearchItemSchema = z.object({
  id: idSchema,
  title: z.string(),
  creator: z.string().nullable(),
  license: dreamLicenseSchema,
  licenseVersion: z.string().nullable(),
  width: z.int().min(0),
  height: z.int().min(0),
});
export type DreamImageSearchItem = z.infer<typeof dreamImageSearchItemSchema>;

export const dreamImageSearchSchema = z.object({
  items: z.array(dreamImageSearchItemSchema).max(LIMITS.dreamSearchResults),
  page: z.int().min(1).max(LIMITS.dreamSearchPage),
  hasMore: z.boolean(),
});
export type DreamImageSearch = z.infer<typeof dreamImageSearchSchema>;

export const dreamBoardOrderInputSchema = z.strictObject({
  ids: z
    .array(idSchema)
    .min(1)
    .max(LIMITS.dreamBoards)
    .refine((ids) => new Set(ids).size === ids.length, 'A lista tem quadros repetidos.'),
});
export type DreamBoardOrderInput = z.infer<typeof dreamBoardOrderInputSchema>;

export const dreamBoardListQuerySchema = z.strictObject({
  cupolaId: idSchema.optional(),
});
export type DreamBoardListQuery = z.infer<typeof dreamBoardListQuerySchema>;

export const dreamBoardListSchema = z.object({
  items: z.array(dreamBoardSchema).max(LIMITS.dreamBoards),
});
export type DreamBoardList = z.infer<typeof dreamBoardListSchema>;

export const dreamBoardDeleteResultSchema = z.object({
  ok: z.literal(true),
  mainBoardId: idSchema.nullable(),
});
export type DreamBoardDeleteResult = z.infer<typeof dreamBoardDeleteResultSchema>;

export const dreamCountSchema = z.object({
  lifeAreaId: idSchema,
  active: z.int().min(0),
  realized: z.int().min(0),
});
export type DreamCount = z.infer<typeof dreamCountSchema>;

export const dreamMentionAttrsSchema = z.strictObject({
  dreamId: idSchema,
  title: singleLineText(LIMITS.dreamTitle),
});
export type DreamMentionAttrs = z.infer<typeof dreamMentionAttrsSchema>;
