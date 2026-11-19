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

/**
 * Contratos das rotas de Anotações (contrato da fase 1, seções 3, 5 e 6.4).
 *
 * Os schemas de entrada e de query são `strictObject`: campo que não está no contrato é
 * recusado no servidor. Os de resposta seguem o padrão da fase 0 (`z.object`) porque quem
 * valida é o cliente, e o servidor pode acrescentar campo sem quebrar o app antigo.
 *
 * O vocabulário do documento (nós, marcas e limites) mora em `notes-doc.ts`; este arquivo só
 * o usa. Nada aqui interpreta HTML.
 */

/* ------------------------------------------------------------------------------------------------
 * Limites da fase 1 que não cabem em `LIMITS` por serem só desta área.
 * ---------------------------------------------------------------------------------------------- */

/** Profundidade máxima da árvore de páginas (seção 2.4). */
export const MAX_PAGE_DEPTH = 32;
/** Teto de modelos próprios por usuário (seção 6.4). */
export const MAX_OWN_TEMPLATES = 100;
/** Modelos embutidos em código (seção 2.12); a lista devolvida é própria + estes. */
export const BUILTIN_TEMPLATE_COUNT = 7;
/** Teto de campos e de linhas por bloco de banco de dados (seção 6.4). */
export const NOTE_DB_LIMITS = Object.freeze({
  fieldsPerBlock: 30,
  rowsPerBlock: 2_000,
});
/** `GET /pages/link-targets`: termo (1–120) e itens devolvidos (≤ 10). */
export const LINK_TARGET_QUERY_MAX = 120;
export const LINK_TARGET_ITEMS = 10;

const TITLE_MESSAGE = `Use no máximo ${LIMITS.pageTitle} caracteres.`;
const CONTROL_CHARS = /\p{Cc}/u;

/** Título de página: até 300, vazio permitido ("Sem título"), sem quebra de linha nem controle. */
const pageTitleSchema = z
  .string()
  .trim()
  .max(LIMITS.pageTitle, TITLE_MESSAGE)
  .refine((value) => !CONTROL_CHARS.test(value), 'O título não pode ter quebra de linha.');
const pageTitleReadSchema = z.string().max(LIMITS.pageTitle);

/** Ícone de página: emoji ou nome curto (até 64), sem caractere de controle. */
const pageIconSchema = z
  .string()
  .trim()
  .min(1, 'Informe um ícone.')
  .max(LIMITS.pageIcon, `Use no máximo ${LIMITS.pageIcon} caracteres.`)
  .refine((value) => !CONTROL_CHARS.test(value), 'Ícone inválido.');

/** Ordem entre irmãos; o serviço reordena o resto da lista. */
const positionSchema = z.int().min(0).max(100_000);

const versionLabelSchema = singleLineText(LIMITS.versionLabel);

/**
 * `ref` de modelo (seção 2.12): `b.<slug>` para embutido ou UUID para modelo próprio.
 * Qualquer outra coisa é `400 validation_error`.
 */
const BUILTIN_TEMPLATE_REF = /^b\.[a-z][a-z0-9_]{0,63}$/;
export const noteTemplateRefSchema = z
  .string()
  .min(1)
  .max(120)
  .refine(
    (value) => BUILTIN_TEMPLATE_REF.test(value) || idSchema.safeParse(value).success,
    'Referência de modelo inválida: use b.<nome> ou o id do modelo.',
  );

/* ------------------------------------------------------------------------------------------------
 * Páginas (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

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
  /** Só preenchido na lixeira (`GET /pages/trash`). */
  deletedAt: timestampSchema.nullable(),
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

export const pageAncestorSchema = z.object({
  id: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
});
export type PageAncestor = z.infer<typeof pageAncestorSchema>;

/** `GET /pages/:id`: metadados + documento + revisão + trilha de ancestrais (até 32). */
export const pageDetailSchema = pageSummarySchema.extend({
  doc: editorDocSchema,
  revision: z.int().min(1),
  ancestors: z.array(pageAncestorSchema).max(MAX_PAGE_DEPTH),
  /**
   * Cúpula da nota (fase 6, 4.5): nulo em página pessoal; preenchido em nota de projeto.
   * O papel de quem pediu vem junto para o editor decidir o que mostrar. Padrão nulo para
   * a resposta da fase 1 continuar válida.
   */
  cupolaId: idSchema.nullable().default(null),
  myRole: cupolaRoleSchema.nullable().default(null),
});
export type PageDetail = z.infer<typeof pageDetailSchema>;

export const pageListSchema = pageSchema(pageSummarySchema);
export type PageList = z.infer<typeof pageListSchema>;

/** `GET /pages`: `parentId` ausente = raízes (seção 2.4). */
export const pageListQuerySchema = z.strictObject({
  parentId: idSchema.optional(),
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PageListQuery = z.infer<typeof pageListQuerySchema>;

/** `GET /pages/trash`: mesma paginação, sem filtro (a lixeira é uma lista só). */
export const pageTrashQuerySchema = z.strictObject({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type PageTrashQuery = z.infer<typeof pageTrashQuerySchema>;

/**
 * `POST /pages`. `templateRef` aplica o documento do modelo; `inbox: true` cria sem pai e marca
 * a Caixa de Entrada (seção 2.16). `doc`, quando vem, passa pela mesma validação de conteúdo.
 */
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

/**
 * Corpo aceito pela rota `POST /pages`: só os campos escalares são validados na rota; `doc`
 * segue cru para o serviço, que é a fronteira de confiança e valida o vocabulário uma vez só
 * (REV-1-10). O schema de entrada continua sendo `pageCreateInputSchema`, usado pelo cliente.
 */
export const pageCreateRequestSchema = z.strictObject({
  ...pageCreateFields,
  doc: z.unknown().optional(),
});
export type PageCreateRequest = z.infer<typeof pageCreateRequestSchema>;

/** `PATCH /pages/:id`: só metadados; conteúdo tem rota própria com revisão otimista. */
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

/** `PUT /pages/:id/move`: mover para pasta e mover para dentro de página são a mesma operação. */
export const pageMoveInputSchema = z.strictObject({
  parentId: idSchema.nullable(),
  position: positionSchema,
});
export type PageMoveInput = z.infer<typeof pageMoveInputSchema>;

/** `PATCH /pages/:id/content`: revisão otimista (seção 2.7). */
export const pageContentInputSchema = z.strictObject({
  baseRevision: z.int().min(1),
  doc: editorDocSchema,
});
export type PageContentInput = z.infer<typeof pageContentInputSchema>;

/**
 * Corpo aceito pela rota `PATCH /pages/:id/content`: `baseRevision` é validada aqui e `doc`
 * chega cru para o serviço validar uma vez só (REV-1-10). O `413` de tamanho continua sendo
 * medido antes, no middleware da rota.
 */
export const pageContentRequestSchema = z.strictObject({
  baseRevision: z.int().min(1),
  doc: z.unknown(),
});
export type PageContentRequest = z.infer<typeof pageContentRequestSchema>;

export const pageContentResultSchema = z.object({
  revision: z.int().min(1),
  updatedAt: timestampSchema,
  /** Versão manual/automática criada nesta gravação, quando houver. */
  versionId: idSchema.nullable(),
});
export type PageContentResult = z.infer<typeof pageContentResultSchema>;

/** `details` do `409 conflict` de `PATCH /pages/:id/content` (seção 2.7). */
export const pageContentConflictDetailsSchema = z.object({
  currentRevision: z.int().min(1),
  updatedAt: timestampSchema,
});
export type PageContentConflictDetails = z.infer<typeof pageContentConflictDetailsSchema>;

/** `DELETE /pages/:id`: move a página e a subárvore para a lixeira. */
export const pageTrashResultSchema = z.object({
  ok: z.literal(true),
  trashed: z.int().min(0),
});
export type PageTrashResult = z.infer<typeof pageTrashResultSchema>;

/** `DELETE /pages/:id/purge` e `DELETE /pages/trash`: contagens do que foi apagado de vez. */
export const pagePurgeResultSchema = z.object({
  pages: z.int().min(0),
  files: z.int().min(0),
  blobs: z.int().min(0),
  links: z.int().min(0),
});
export type PagePurgeResult = z.infer<typeof pagePurgeResultSchema>;

/* ------------------------------------------------------------------------------------------------
 * Versões (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

export const PAGE_VERSION_KINDS = ['auto', 'manual', 'pre_restore'] as const;
export const pageVersionKindSchema = z.enum(PAGE_VERSION_KINDS);
export type PageVersionKind = z.infer<typeof pageVersionKindSchema>;

/** `actor_type` da versão: o mesmo CHECK da tabela `page_versions` (seção 3.1). */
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
  /** Revisão de origem; a versão não tem revisão própria. */
  revision: z.int().min(1),
  /** Bytes do JSON guardado. */
  size: z.int().min(0),
  /** `true` quando `data_json` não coube em 64 KiB (seção 2.6). */
  partial: z.boolean(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type PageVersionSummary = z.infer<typeof pageVersionSummarySchema>;

export const pageVersionDetailSchema = pageVersionSummarySchema.extend({
  doc: editorDocSchema,
  /** Campos e linhas dos blocos de banco de dados, quando couberam; senão nulo. */
  data: z.record(z.string(), z.unknown()).nullable(),
});
export type PageVersionDetail = z.infer<typeof pageVersionDetailSchema>;

export const pageVersionListSchema = pageSchema(pageVersionSummarySchema);
export type PageVersionList = z.infer<typeof pageVersionListSchema>;

export const pageVersionCreateInputSchema = z.strictObject({
  label: versionLabelSchema.optional(),
});
export type PageVersionCreateInput = z.infer<typeof pageVersionCreateInputSchema>;

/** Restaurar por cima de digitação de outra aba também dá `409` (seção 4.3). */
export const pageVersionRestoreInputSchema = z.strictObject({
  baseRevision: z.int().min(1),
});
export type PageVersionRestoreInput = z.infer<typeof pageVersionRestoreInputSchema>;

/**
 * `POST /pages/:id/versions/:versionId/restore`: o `PageDetail` mais os dois avisos da
 * seção 4.3 — `restoredData` (os dados do bloco de banco de dados foram aplicados) e
 * `partial` (a versão não coube em `data_json` e só o documento foi restaurado).
 *
 * O front compunha este schema localmente; agora ele vem de `contracts`.
 */
export const pageVersionRestoreResultSchema = pageDetailSchema.extend({
  restoredData: z.boolean(),
  partial: z.boolean(),
});
export type PageVersionRestoreResult = z.infer<typeof pageVersionRestoreResultSchema>;

/**
 * `POST /pages/:id/versions/session-end`: o retrato automático de fim de sessão (seção 2.6).
 * `version` é nulo quando o documento não mudou desde a última versão — nada foi criado. O
 * front chama no `flush` de saída da nota e em `pagehide`/`visibilitychange` (REV-1-09).
 */
export const pageVersionSessionEndResultSchema = z.object({
  version: pageVersionSummarySchema.nullable(),
});
export type PageVersionSessionEndResult = z.infer<typeof pageVersionSessionEndResultSchema>;

/* ------------------------------------------------------------------------------------------------
 * Vínculos, backlinks e grafo (seções 2.5, 2.15 e 5.2)
 * ---------------------------------------------------------------------------------------------- */

/** Item de `GET /pages/:id/backlinks`: a página que menciona, com o estado do vínculo. */
export const pageLinkSchema = z.object({
  linkId: idSchema,
  pageId: idSchema,
  title: z.string(),
  icon: z.string().nullable(),
  targetId: idSchema.nullable(),
  targetTitleKey: z.string().nullable(),
  /** `true` quando `[[ ]]` ainda não resolveu (título inexistente ou ambíguo). */
  pending: z.boolean(),
  /** Preenchido quando a página que menciona está na lixeira; a lista mostra "na lixeira". */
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

/** `GET /pages/graph`: acima de 500 nós / 2 000 arestas a resposta vem truncada (seção 2.15). */
export const pageGraphSchema = z.object({
  nodes: z.array(pageGraphNodeSchema).max(LIMITS.graphNodes),
  edges: z.array(pageGraphEdgeSchema).max(LIMITS.graphEdges),
  truncated: z.boolean(),
});
export type PageGraph = z.infer<typeof pageGraphSchema>;

export const pageGraphQuerySchema = z.strictObject({
  pageId: idSchema.optional(),
  tagId: idSchema.optional(),
  /** Vizinhança em 1–2 saltos (seção 2.15). */
  depth: z.coerce.number().int().min(1).max(2).default(1),
});
export type PageGraphQuery = z.infer<typeof pageGraphQuerySchema>;

/** Autocomplete do `[[ ]]`: só páginas vivas, até 10 itens. */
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
  /**
   * Cúpula da nota (fase 6, 4.5 e 5.5): com o id, o autocomplete resolve só as notas daquela
   * cúpula; sem ele, só páginas pessoais. Membro fora da cúpula recebe 404 na rota.
   */
  cupolaId: idSchema.optional(),
});
export type PageLinkTargetQuery = z.infer<typeof pageLinkTargetQuerySchema>;

/* ------------------------------------------------------------------------------------------------
 * Banco de dados do bloco (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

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

/** Chave de campo: `^[a-z][a-z0-9_]{0,39}$` (seção 3.1). */
export const noteDbFieldKeySchema = z
  .string()
  .max(LIMITS.dbFieldKey)
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Chave de campo inválida: use letras minúsculas, números e _.');

export const noteDbSelectOptionSchema = z.strictObject({
  /** Identificador da opção, gerado pelo cliente; não é o id da linha. */
  id: z.string().min(1).max(64),
  label: singleLineText(LIMITS.dbFieldLabel),
  color: colorSchema.nullable().optional(),
});
export type NoteDbSelectOption = z.infer<typeof noteDbSelectOptionSchema>;

/** `PUT /pages/:id/databases/:blockId/fields`: um campo do bloco. */
export const noteDbFieldInputSchema = z
  .strictObject({
    key: noteDbFieldKeySchema,
    label: singleLineText(LIMITS.dbFieldLabel),
    fieldType: noteDbFieldTypeSchema,
    /** Só `select` tem opções; até 50 (seção 3.1). */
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

/** `PUT /fields`: ordem + definição do bloco inteiro, um `mutate` (seção 4.5). */
export const noteDbFieldReplaceInputSchema = z
  .strictObject({
    fields: z.array(noteDbFieldInputSchema).max(NOTE_DB_LIMITS.fieldsPerBlock),
  })
  .refine(
    (value) => new Set(value.fields.map((field) => field.key)).size === value.fields.length,
    'Campo repetido no bloco.',
  );
export type NoteDbFieldReplaceInput = z.infer<typeof noteDbFieldReplaceInputSchema>;

/** Valor de célula: texto, número finito, booleano ou nulo (seção 4.5). */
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

/* ------------------------------------------------------------------------------------------------
 * Modelos (seção 5.4)
 * ---------------------------------------------------------------------------------------------- */

export const noteTemplateSummarySchema = z.object({
  /** `b.<slug>` (embutido) ou UUID (próprio). */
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

/** `GET /templates`: embutidos + próprios, devolvidos inteiros (teto de 100 próprios). */
export const noteTemplateListSchema = z.object({
  items: z.array(noteTemplateSummarySchema).max(MAX_OWN_TEMPLATES + BUILTIN_TEMPLATE_COUNT),
});
export type NoteTemplateList = z.infer<typeof noteTemplateListSchema>;

export const noteTemplateInputSchema = z.strictObject({
  name: singleLineText(LIMITS.templateName),
  /** Pode ser vazio (seção 3.1). */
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

/* ------------------------------------------------------------------------------------------------
 * Parâmetros de rota com mais de um identificador (usados por C1/C2 ao registrar as rotas).
 * ---------------------------------------------------------------------------------------------- */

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
