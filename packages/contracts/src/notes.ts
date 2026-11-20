import { z } from 'zod';
import {
  blockIdSchema,
  colorSchema,
  cursorSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  singleLineText,
  timestampSchema,
} from './common.ts';
import { editorDocSchema } from './notes-doc.ts';
import { cupolaRoleSchema } from './cupolas.ts';

export const MAX_PAGE_DEPTH = 32;
export const MAX_OWN_TEMPLATES = 100;
export const BUILTIN_TEMPLATE_COUNT = 7;
export const NOTE_DB_LIMITS = Object.freeze({
  fieldsPerBlock: 30,
  rowsPerBlock: 2_000,
});
export const LINK_TARGET_QUERY_MAX = 120;
export const LINK_TARGET_ITEMS = 10;

const TITLE_MESSAGE = `Use no máximo ${LIMITS.pageTitle} caracteres.`;
const CONTROL_CHARS = /\p{Cc}/u;

const pageTitleSchema = z
  .string()
  .trim()
  .max(LIMITS.pageTitle, TITLE_MESSAGE)
  .refine((value) => !CONTROL_CHARS.test(value), 'O título não pode ter quebra de linha.');
const pageTitleReadSchema = z.string().max(LIMITS.pageTitle);

const pageIconSchema = z
  .string()
  .trim()
  .min(1, 'Informe um ícone.')
  .max(LIMITS.pageIcon, `Use no máximo ${LIMITS.pageIcon} caracteres.`)
  .refine((value) => !CONTROL_CHARS.test(value), 'Ícone inválido.');

const positionSchema = z.int().min(0).max(100_000);

const versionLabelSchema = singleLineText(LIMITS.versionLabel);

const BUILTIN_TEMPLATE_REF = /^b\.[a-z][a-z0-9_]{0,63}$/;
export const noteTemplateRefSchema = z
  .string()
  .min(1)
  .max(120)
  .refine(
    (value) => BUILTIN_TEMPLATE_REF.test(value) || idSchema.safeParse(value).success,
    'Referência de modelo inválida: use b.<nome> ou o id do modelo.',
  );

export const pageSummarySchema = z.object({
  id: idSchema,
  parentId: idSchema.nullable(),
  title: pageTitleReadSchema,
  icon: z.string().nullable(),
  coverFileId: idSchema.nullable(),
  coverColor: z.string().nullable(),
  position: z.int().min(0),
  isFavorite: z.boolean(),
  isPinned: z.boolean(),
  inboxedAt: timestampSchema.nullable(),
  contentUpdatedAt: timestampSchema.nullable(),
  hasChildren: z.boolean(),
  childCount: z.int().min(0),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  deletedAt: timestampSchema.nullable(),
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

export const pageAncestorSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
});
export type PageAncestor = z.infer<typeof pageAncestorSchema>;

export const pageDetailSchema = pageSummarySchema.extend({
  doc: editorDocSchema,
  revision: z.int().min(1),
  ancestors: z.array(pageAncestorSchema).max(MAX_PAGE_DEPTH),
  cupolaId: idSchema.nullable().default(null),
  myRole: cupolaRoleSchema.nullable().default(null),
});
export type PageDetail = z.infer<typeof pageDetailSchema>;

export const pageListSchema = pageSchema(pageSummarySchema);
export type PageList = z.infer<typeof pageListSchema>;

export const pageListQuerySchema = z.strictObject({
  parentId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PageListQuery = z.infer<typeof pageListQuerySchema>;

export const pageTrashQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PageTrashQuery = z.infer<typeof pageTrashQuerySchema>;

const pageCreateFields = {
  title: pageTitleSchema.optional(),
  parentId: idSchema.nullable().optional(),
  position: positionSchema.optional(),
  icon: pageIconSchema.nullable().optional(),
  inbox: z.boolean().optional(),
  templateRef: noteTemplateRefSchema.optional(),
} as const;

export const pageCreateInputSchema = z.strictObject({
  ...pageCreateFields,
  doc: editorDocSchema.optional(),
});
export type PageCreateInput = z.infer<typeof pageCreateInputSchema>;

export const pageCreateRequestSchema = z.strictObject({
  ...pageCreateFields,
  doc: z.unknown().optional(),
});
export type PageCreateRequest = z.infer<typeof pageCreateRequestSchema>;

export const pageUpdateInputSchema = z
  .strictObject({
    title: pageTitleSchema.optional(),
    icon: pageIconSchema.nullable().optional(),
    coverFileId: idSchema.nullable().optional(),
    coverColor: colorSchema.nullable().optional(),
    isFavorite: z.boolean().optional(),
    isPinned: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type PageUpdateInput = z.infer<typeof pageUpdateInputSchema>;

export const pageMoveInputSchema = z.strictObject({
  parentId: idSchema.nullable(),
  position: positionSchema,
});
export type PageMoveInput = z.infer<typeof pageMoveInputSchema>;

export const pageContentInputSchema = z.strictObject({
  baseRevision: z.int().min(1),
  doc: editorDocSchema,
});
export type PageContentInput = z.infer<typeof pageContentInputSchema>;

export const pageContentRequestSchema = z.strictObject({
  baseRevision: z.int().min(1),
  doc: z.unknown(),
});
export type PageContentRequest = z.infer<typeof pageContentRequestSchema>;

export const pageContentResultSchema = z.object({
  revision: z.int().min(1),
  updatedAt: timestampSchema,
  versionId: idSchema.nullable(),
});
export type PageContentResult = z.infer<typeof pageContentResultSchema>;

export const pageContentConflictDetailsSchema = z.object({
  currentRevision: z.int().min(1),
  updatedAt: timestampSchema,
});
export type PageContentConflictDetails = z.infer<typeof pageContentConflictDetailsSchema>;

export const pageTrashResultSchema = z.object({
  ok: z.literal(true),
  trashed: z.int().min(0),
});
export type PageTrashResult = z.infer<typeof pageTrashResultSchema>;

export const pagePurgeResultSchema = z.object({
  pages: z.int().min(0),
  files: z.int().min(0),
  blobs: z.int().min(0),
  links: z.int().min(0),
});
export type PagePurgeResult = z.infer<typeof pagePurgeResultSchema>;

export const PAGE_VERSION_KINDS = ['auto', 'manual', 'pre_restore'] as const;
export const pageVersionKindSchema = z.enum(PAGE_VERSION_KINDS);
export type PageVersionKind = z.infer<typeof pageVersionKindSchema>;

export const PAGE_VERSION_ACTOR_TYPES = ['user', 'agent', 'mcp', 'system'] as const;
export const pageVersionActorSchema = z.enum(PAGE_VERSION_ACTOR_TYPES);
export type PageVersionActor = z.infer<typeof pageVersionActorSchema>;

export const pageVersionSummarySchema = z.object({
  id: idSchema,
  pageId: idSchema,
  title: z.string(),
  kind: pageVersionKindSchema,
  label: z.string().nullable(),
  actorType: pageVersionActorSchema,
  revision: z.int().min(1),
  size: z.int().min(0),
  partial: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type PageVersionSummary = z.infer<typeof pageVersionSummarySchema>;

export const pageVersionDetailSchema = pageVersionSummarySchema.extend({
  doc: editorDocSchema,
  data: z.record(z.string(), z.unknown()).nullable(),
});
export type PageVersionDetail = z.infer<typeof pageVersionDetailSchema>;

export const pageVersionListSchema = pageSchema(pageVersionSummarySchema);
export type PageVersionList = z.infer<typeof pageVersionListSchema>;

export const pageVersionCreateInputSchema = z.strictObject({
  label: versionLabelSchema.optional(),
});
export type PageVersionCreateInput = z.infer<typeof pageVersionCreateInputSchema>;

export const pageVersionRestoreInputSchema = z.strictObject({
  baseRevision: z.int().min(1),
});
export type PageVersionRestoreInput = z.infer<typeof pageVersionRestoreInputSchema>;

export const pageVersionRestoreResultSchema = pageDetailSchema.extend({
  restoredData: z.boolean(),
  partial: z.boolean(),
});
export type PageVersionRestoreResult = z.infer<typeof pageVersionRestoreResultSchema>;

export const pageVersionSessionEndResultSchema = z.object({
  version: pageVersionSummarySchema.nullable(),
});
export type PageVersionSessionEndResult = z.infer<typeof pageVersionSessionEndResultSchema>;

export const pageLinkSchema = z.object({
  linkId: idSchema,
  pageId: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  targetId: idSchema.nullable(),
  targetTitleKey: z.string().nullable(),
  pending: z.boolean(),
  deletedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type PageLink = z.infer<typeof pageLinkSchema>;

export const pageLinkListSchema = pageSchema(pageLinkSchema);
export type PageLinkList = z.infer<typeof pageLinkListSchema>;

export const pageGraphNodeSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
});
export type PageGraphNode = z.infer<typeof pageGraphNodeSchema>;

export const pageGraphEdgeSchema = z.object({
  sourceId: idSchema,
  targetId: idSchema,
});
export type PageGraphEdge = z.infer<typeof pageGraphEdgeSchema>;

export const pageGraphSchema = z.object({
  nodes: z.array(pageGraphNodeSchema).max(LIMITS.graphNodes),
  edges: z.array(pageGraphEdgeSchema).max(LIMITS.graphEdges),
  truncated: z.boolean(),
});
export type PageGraph = z.infer<typeof pageGraphSchema>;

export const pageGraphQuerySchema = z.strictObject({
  pageId: idSchema.optional(),
  tagId: idSchema.optional(),
  depth: z.coerce.number().int().min(1).max(2).default(1),
});
export type PageGraphQuery = z.infer<typeof pageGraphQuerySchema>;

export const pageLinkTargetSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
});
export type PageLinkTarget = z.infer<typeof pageLinkTargetSchema>;

export const pageLinkTargetListSchema = z.object({
  items: z.array(pageLinkTargetSchema).max(LINK_TARGET_ITEMS),
});
export type PageLinkTargetList = z.infer<typeof pageLinkTargetListSchema>;

export const pageLinkTargetQuerySchema = z.strictObject({
  q: z
    .string()
    .trim()
    .min(1, 'Digite o que procurar.')
    .max(LINK_TARGET_QUERY_MAX, `Use no máximo ${LINK_TARGET_QUERY_MAX} caracteres.`),
  cupolaId: idSchema.optional(),
});
export type PageLinkTargetQuery = z.infer<typeof pageLinkTargetQuerySchema>;

export const NOTE_DB_FIELD_TYPES = [
  'text',
  'number',
  'date',
  'checkbox',
  'select',
  'url',
  'file',
] as const;
export const noteDbFieldTypeSchema = z.enum(NOTE_DB_FIELD_TYPES);
export type NoteDbFieldType = z.infer<typeof noteDbFieldTypeSchema>;

export const noteDbFieldKeySchema = z
  .string()
  .max(LIMITS.dbFieldKey)
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Chave de campo inválida: use letras minúsculas, números e _.');

export const noteDbSelectOptionSchema = z.strictObject({
  id: z.string().min(1).max(64),
  label: singleLineText(LIMITS.dbFieldLabel),
  color: colorSchema.nullable().optional(),
});
export type NoteDbSelectOption = z.infer<typeof noteDbSelectOptionSchema>;

export const noteDbFieldInputSchema = z
  .strictObject({
    key: noteDbFieldKeySchema,
    label: singleLineText(LIMITS.dbFieldLabel),
    fieldType: noteDbFieldTypeSchema,
    options: z.array(noteDbSelectOptionSchema).max(LIMITS.dbSelectOptions).nullable().optional(),
    position: positionSchema.optional(),
  })
  .superRefine((field, ctx) => {
    const options = field.options;
    if (options === undefined || options === null) return;
    if (field.fieldType !== 'select') {
      ctx.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Só campo de seleção tem opções.',
      });
    }
    if (new Set(options.map((option) => option.id)).size !== options.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Opção repetida no campo.' });
    }
    if (new Set(options.map((option) => option.label.toLowerCase())).size !== options.length) {
      ctx.addIssue({ code: 'custom', path: ['options'], message: 'Rótulo de opção repetido.' });
    }
  });
export type NoteDbFieldInput = z.infer<typeof noteDbFieldInputSchema>;

export const noteDbFieldSchema = z.object({
  id: idSchema,
  pageId: idSchema,
  blockId: blockIdSchema,
  key: z.string(),
  label: z.string(),
  fieldType: noteDbFieldTypeSchema,
  options: z.array(noteDbSelectOptionSchema).nullable(),
  position: z.int().min(0),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type NoteDbField = z.infer<typeof noteDbFieldSchema>;

export const noteDbFieldListSchema = z.object({
  items: z.array(noteDbFieldSchema).max(NOTE_DB_LIMITS.fieldsPerBlock),
});
export type NoteDbFieldList = z.infer<typeof noteDbFieldListSchema>;

export const noteDbFieldReplaceInputSchema = z
  .strictObject({
    fields: z.array(noteDbFieldInputSchema).max(NOTE_DB_LIMITS.fieldsPerBlock),
  })
  .refine(
    (value) => new Set(value.fields.map((field) => field.key)).size === value.fields.length,
    'Campo repetido no bloco.',
  );
export type NoteDbFieldReplaceInput = z.infer<typeof noteDbFieldReplaceInputSchema>;

export const noteDbValueSchema = z.union([
  z.string().max(LIMITS.body),
  z.number().refine(Number.isFinite, 'Número inválido.'),
  z.boolean(),
  z.null(),
]);
export type NoteDbValue = z.infer<typeof noteDbValueSchema>;

export const noteDbRowSchema = z.object({
  id: idSchema,
  pageId: idSchema,
  blockId: blockIdSchema,
  values: z.record(z.string(), noteDbValueSchema),
  position: z.int().min(0),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type NoteDbRow = z.infer<typeof noteDbRowSchema>;

export const noteDbRowListSchema = pageSchema(noteDbRowSchema);
export type NoteDbRowList = z.infer<typeof noteDbRowListSchema>;

export const noteDbRowInputSchema = z.strictObject({
  values: z.record(noteDbFieldKeySchema, noteDbValueSchema),
  position: positionSchema.optional(),
});
export type NoteDbRowInput = z.infer<typeof noteDbRowInputSchema>;

export const noteDbRowUpdateInputSchema = z
  .strictObject({
    values: z.record(noteDbFieldKeySchema, noteDbValueSchema).optional(),
    position: positionSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type NoteDbRowUpdateInput = z.infer<typeof noteDbRowUpdateInputSchema>;

export const noteTemplateSummarySchema = z.object({
  ref: z.string(),
  builtin: z.boolean(),
  name: z.string(),
  description: z.string(),
  icon: z.string().nullable(),
});
export type NoteTemplateSummary = z.infer<typeof noteTemplateSummarySchema>;

export const noteTemplateDetailSchema = noteTemplateSummarySchema.extend({
  doc: editorDocSchema,
});
export type NoteTemplateDetail = z.infer<typeof noteTemplateDetailSchema>;

export const noteTemplateListSchema = z.object({
  items: z.array(noteTemplateSummarySchema).max(MAX_OWN_TEMPLATES + BUILTIN_TEMPLATE_COUNT),
});
export type NoteTemplateList = z.infer<typeof noteTemplateListSchema>;

export const noteTemplateInputSchema = z.strictObject({
  name: singleLineText(LIMITS.templateName),
  description: z
    .string()
    .trim()
    .max(LIMITS.templateDescription, `Use no máximo ${LIMITS.templateDescription} caracteres.`)
    .optional(),
  icon: pageIconSchema.nullable().optional(),
  doc: editorDocSchema,
});
export type NoteTemplateInput = z.infer<typeof noteTemplateInputSchema>;

export const noteTemplateUpdateInputSchema = z
  .strictObject({
    name: singleLineText(LIMITS.templateName).optional(),
    description: z
      .string()
      .trim()
      .max(LIMITS.templateDescription, `Use no máximo ${LIMITS.templateDescription} caracteres.`)
      .optional(),
    icon: pageIconSchema.nullable().optional(),
    doc: editorDocSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type NoteTemplateUpdateInput = z.infer<typeof noteTemplateUpdateInputSchema>;

export const pageVersionParamsSchema = z.strictObject({
  id: idSchema,
  versionId: idSchema,
});
export type PageVersionParams = z.infer<typeof pageVersionParamsSchema>;

export const noteDbBlockParamsSchema = z.strictObject({
  id: idSchema,
  blockId: blockIdSchema,
});
export type NoteDbBlockParams = z.infer<typeof noteDbBlockParamsSchema>;

export const noteDbRowParamsSchema = z.strictObject({
  id: idSchema,
  blockId: blockIdSchema,
  rowId: idSchema,
});
export type NoteDbRowParams = z.infer<typeof noteDbRowParamsSchema>;

export const noteTemplateParamsSchema = z.strictObject({ ref: noteTemplateRefSchema });
export type NoteTemplateParams = z.infer<typeof noteTemplateParamsSchema>;
