import { z } from 'zod';
import { blockIdSchema, idSchema, LIMITS } from './common.ts';

/**
 * Vocabulário fechado do documento do editor (contrato da fase 1, seções 2.2 e 6.1).
 *
 * O documento é JSON no formato ProseMirror e é a única fonte da verdade do conteúdo da nota
 * (seção 2.1). Este arquivo não depende de TipTap nem de DOM: serve ao servidor (validação), ao
 * domínio (texto derivado e exportação Markdown) e ao editor (mapeamento um-para-um para
 * extensões).
 *
 * Nada aqui interpreta HTML. `docToMarkdown` gera Markdown puro, com escape de tudo o que o
 * usuário digita e sem HTML cru (seções 2.14 e 6.2).
 */

/** Nós da lista fechada da seção 6.1, na ordem da tabela. */
export const EDITOR_NODES = [
  'doc',
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'listItem',
  'taskItem',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'callout',
  'details',
  'detailsSummary',
  'detailsContent',
  'columns',
  'column',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'imageBlock',
  'fileBlock',
  'databaseBlock',
  'wikilink',
  'text',
  'hardBreak',
] as const;
export type EditorNodeName = (typeof EDITOR_NODES)[number];

/** Marcas da lista fechada da seção 6.1. O visual vem dos tokens, nunca do documento. */
export const EDITOR_MARKS = [
  'bold',
  'italic',
  'strike',
  'underline',
  'code',
  'highlight',
  'link',
] as const;
export type EditorMarkName = (typeof EDITOR_MARKS)[number];

/** Linguagens aceitas no bloco de código (lista fechada da seção 6.1). */
export const EDITOR_CODE_LANGUAGES = [
  'plaintext',
  'ts',
  'js',
  'tsx',
  'json',
  'sql',
  'bash',
  'css',
  'html',
  'md',
  'python',
  'yaml',
] as const;
export type EditorCodeLanguage = (typeof EDITOR_CODE_LANGUAGES)[number];

export const EDITOR_CALLOUT_TONES = ['info', 'warning', 'success', 'danger'] as const;
export type EditorCalloutTone = (typeof EDITOR_CALLOUT_TONES)[number];

export const EDITOR_DATABASE_VIEWS = ['table', 'list', 'gallery', 'board'] as const;
export type EditorDatabaseView = (typeof EDITOR_DATABASE_VIEWS)[number];

/**
 * Limites da seção 6.4 aplicados no contrato. `storedTextLength` e `indexedTextLength` são
 * consumidos pelo serviço de páginas ao gravar `content_text` e ao indexar a busca (seção 2.1).
 */
export const NOTE_LIMITS = Object.freeze({
  /** Teto do JSON serializado do documento (512 KiB). */
  contentBytes: 512 * 1024,
  /** Teto de nós (blocos, inline e texto) no documento. */
  nodes: 5_000,
  /** Profundidade máxima de blocos aninhados (o bloco de topo conta como 1). */
  depth: 8,
  /** Texto somado dos nós `text` (300 000 caracteres). */
  textLength: 300_000,
  /** `content_text` é gravado truncado neste tamanho. */
  storedTextLength: 100_000,
  /** Texto enviado ao índice FTS (o mesmo teto de `LIMITS.body`). */
  indexedTextLength: LIMITS.body,
  /** Teto de `href` da marca de link. */
  href: 2_048,
  /** Teto de `title` da marca de link. */
  linkTitle: 300,
  /** Teto de `alt` de imagem. */
  alt: 300,
  /** Teto de `caption` de imagem/arquivo. */
  caption: 300,
  /** Teto de `emoji` de callout. */
  emoji: 8,
  /** Teto de `title` do bloco de banco de dados. */
  databaseTitle: 120,
  /** Teto de `target` do `wikilink`. */
  wikilinkTarget: 300,
  /** Menor e maior largura relativa de `imageBlock`. */
  imageWidthMin: 10,
  imageWidthMax: 100,
  /** Menor e maior altura relativa de `imageBlock`. */
  imageHeightMin: 10,
  imageHeightMax: 100,
  /** Maior `start` de lista ordenada. */
  orderedListStartMax: 999,
  /** Maior `colspan`/`rowspan` de célula. */
  tableSpanMax: 10,
  /** Limites de `colwidth`. */
  colwidthMin: 20,
  colwidthMax: 2_000,
  colwidthCount: 12,
});

/** Chave de campo do bloco de banco de dados (seção 3.1). */
const databaseFieldKeySchema = z
  .string()
  .max(40)
  .regex(/^[a-z][a-z0-9_]{0,39}$/, 'Chave de campo inválida: use letras minúsculas, números e _.');

/**
 * `href` permitido em link (seção 6.1): `http:`, `https:`, `mailto:` ou caminho interno.
 * A checagem é por lista de permissão — o que não casa é recusado. Isso rejeita de uma vez
 * `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, protocolo relativo (`//`), caractere de
 * controle, espaço no esquema, maiúsculas misturadas e entidades HTML usadas para disfarçar o
 * esquema (S2).
 */
export function safeHref(value: string): boolean {
  if (value.length === 0 || value.length > NOTE_LIMITS.href) return false;
  if (/\p{Cc}/u.test(value)) return false;
  if (value.startsWith('//')) return false;

  if (/^https?:\/\/[^\s]+$/iu.test(value)) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }

  if (/^mailto:[^\s]+$/iu.test(value)) {
    try {
      const url = new URL(value);
      return url.protocol === 'mailto:' && url.pathname.length > 0;
    } catch {
      return false;
    }
  }

  // Caminho interno absoluto: `/anotacoes/...#b-...`. Uma barra só; `//` já foi recusado.
  return /^\/(?!\/)[^\s\\]+$/.test(value);
}

const hrefSchema = z
  .string()
  .min(1, 'Informe o endereço do link.')
  .max(NOTE_LIMITS.href)
  .refine(safeHref, 'Link não permitido: use http, https, mailto ou um caminho interno.');

/**
 * `wikilink.target` é título digitado, não URL (seção 6.1). Recusa esquema, `://`, `<`/`>`,
 * quebra de linha e caractere de controle — o que impede que o alvo vire link ou HTML na
 * exportação (S11).
 */
const wikilinkTargetSchema = z
  .string()
  .min(1, 'Informe o título da nota.')
  .max(NOTE_LIMITS.wikilinkTarget)
  .refine((value) => value.trim().length > 0, 'Informe o título da nota.')
  .refine((value) => !/\p{Cc}/u.test(value), 'O título não pode ter quebra de linha.')
  .refine((value) => !/[<>]/.test(value), 'O título não pode conter < nem >.')
  .refine((value) => !value.includes('://'), 'O título não pode ser um endereço.')
  .refine(
    (value) => !/^\s*(?:javascript|data|vbscript|file|blob)\s*:/iu.test(value),
    'O título não pode conter esquema de URL.',
  );

/**
 * Todas as uniões de nós são discriminadas por `type`: cada alternativa tem um literal próprio,
 * então o Zod resolve o ramo por uma consulta direta em vez de tentar as outras (a `z.union`
 * tentava todas e criava uma árvore de erros descartada só para descobrir o tipo — o custo por
 * célula de tabela da R5 vinha daí).
 */
const markSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('bold') }),
  z.strictObject({ type: z.literal('italic') }),
  z.strictObject({ type: z.literal('strike') }),
  z.strictObject({ type: z.literal('underline') }),
  z.strictObject({ type: z.literal('code') }),
  z.strictObject({ type: z.literal('highlight') }),
  z.strictObject({
    type: z.literal('link'),
    attrs: z.strictObject({
      href: hrefSchema,
      title: z.string().max(NOTE_LIMITS.linkTitle).nullable().optional(),
    }),
  }),
]) satisfies z.ZodType<EditorMark>;

const textNodeSchema = z.strictObject({
  type: z.literal('text'),
  text: z.string().min(1).max(NOTE_LIMITS.textLength),
  marks: z
    .array(markSchema)
    .max(EDITOR_MARKS.length)
    .refine(
      (marks) => new Set(marks.map((mark) => mark.type)).size === marks.length,
      'Marca repetida no mesmo texto.',
    )
    .optional(),
}) satisfies z.ZodType<TextNode>;

const hardBreakNodeSchema = z.strictObject({
  type: z.literal('hardBreak'),
}) satisfies z.ZodType<HardBreakNode>;

const wikilinkNodeSchema = z.strictObject({
  type: z.literal('wikilink'),
  attrs: z.strictObject({
    target: wikilinkTargetSchema,
    pageId: idSchema.nullable().optional(),
  }),
}) satisfies z.ZodType<WikilinkNode>;

const inlineNodeSchema = z.discriminatedUnion('type', [
  textNodeSchema,
  hardBreakNodeSchema,
  wikilinkNodeSchema,
]) satisfies z.ZodType<EditorInlineNode>;

const blockIdAttrsSchema = z.strictObject({ blockId: blockIdSchema });

const headingLevelSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const paragraphSchema = z.strictObject({
  type: z.literal('paragraph'),
  attrs: blockIdAttrsSchema,
  content: z.array(inlineNodeSchema).optional(),
}) satisfies z.ZodType<ParagraphNode>;

const headingSchema = z.strictObject({
  type: z.literal('heading'),
  attrs: z.strictObject({ blockId: blockIdSchema, level: headingLevelSchema }),
  content: z.array(inlineNodeSchema).optional(),
}) satisfies z.ZodType<HeadingNode>;

const codeBlockSchema = z.strictObject({
  type: z.literal('codeBlock'),
  attrs: z.strictObject({
    blockId: blockIdSchema,
    language: z.enum(EDITOR_CODE_LANGUAGES).nullable().optional(),
  }),
  content: z.array(textNodeSchema).optional(),
}) satisfies z.ZodType<CodeBlockNode>;

const horizontalRuleSchema = z.strictObject({
  type: z.literal('horizontalRule'),
  attrs: blockIdAttrsSchema,
}) satisfies z.ZodType<HorizontalRuleNode>;

const imageBlockSchema = z.strictObject({
  type: z.literal('imageBlock'),
  attrs: z.strictObject({
    blockId: blockIdSchema,
    fileId: idSchema,
    alt: z.string().max(NOTE_LIMITS.alt).optional(),
    caption: z.string().max(NOTE_LIMITS.caption).optional(),
    width: z
      .int()
      .min(NOTE_LIMITS.imageWidthMin)
      .max(NOTE_LIMITS.imageWidthMax)
      .nullable()
      .optional(),
    height: z
      .int()
      .min(NOTE_LIMITS.imageHeightMin)
      .max(NOTE_LIMITS.imageHeightMax)
      .nullable()
      .optional(),
  }),
}) satisfies z.ZodType<ImageBlockNode>;

const fileBlockSchema = z.strictObject({
  type: z.literal('fileBlock'),
  attrs: z.strictObject({
    blockId: blockIdSchema,
    fileId: idSchema,
    caption: z.string().max(NOTE_LIMITS.caption).optional(),
  }),
}) satisfies z.ZodType<FileBlockNode>;

const databaseBlockSchema = z.strictObject({
  type: z.literal('databaseBlock'),
  attrs: z.strictObject({
    blockId: blockIdSchema,
    view: z.enum(EDITOR_DATABASE_VIEWS),
    title: z.string().max(NOTE_LIMITS.databaseTitle).optional(),
    groupField: databaseFieldKeySchema.nullable().optional(),
    sortField: databaseFieldKeySchema.nullable().optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
  }),
});

const detailsSummarySchema = z.strictObject({
  type: z.literal('detailsSummary'),
  content: z.array(inlineNodeSchema).optional(),
}) satisfies z.ZodType<DetailsSummaryNode>;

const tableCellAttrsSchema = z.strictObject({
  colspan: z.int().min(1).max(NOTE_LIMITS.tableSpanMax).optional(),
  rowspan: z.int().min(1).max(NOTE_LIMITS.tableSpanMax).optional(),
  colwidth: z
    .array(z.int().min(NOTE_LIMITS.colwidthMin).max(NOTE_LIMITS.colwidthMax))
    .max(NOTE_LIMITS.colwidthCount)
    .nullable()
    .optional(),
});

interface LevelSchemas {
  readonly block: z.ZodType<EditorBlock>;
  readonly paragraph: z.ZodType<ParagraphNode>;
  readonly listItem: z.ZodType<ListItemNode>;
  readonly taskItem: z.ZodType<TaskItemNode>;
  readonly tableRow: z.ZodType<TableRowNode>;
  /** `tableCell` e `tableHeader` já unidos por discriminante, prontos para a linha. */
  readonly cell: z.ZodType<TableCellNode | TableHeaderNode>;
  readonly column: z.ZodType<ColumnNode>;
}

const neverSchema: z.ZodType<never> = z.never();

/**
 * O schema é construído de baixo para cima: `blockAt(8)` só tem blocos que não aninham nada,
 * `blockAt(7)` pode conter `blockAt(8)` e assim por diante. Documento com 9 níveis falha na
 * validação estrutural, antes de qualquer percurso (seção 6.1).
 *
 * Cada nível monta as próprias uniões com `z.discriminatedUnion` sobre os objetos concretos
 * daquele nível (por isso `cell` é montado aqui e não no nível de cima: a união precisa das
 * alternativas concretas para o discriminante funcionar). O tipo declarado nas interfaces
 * continua sendo o `EditorDoc` escrito à mão.
 */
function buildLevel(level: number): LevelSchemas {
  const next = level < NOTE_LIMITS.depth ? buildLevel(level + 1) : null;

  const listItem: z.ZodType<ListItemNode> =
    next === null
      ? neverSchema
      : z.strictObject({
          type: z.literal('listItem'),
          content: z.tuple([next.paragraph]).rest(next.block),
        });

  const taskItem: z.ZodType<TaskItemNode> =
    next === null
      ? neverSchema
      : z.strictObject({
          type: z.literal('taskItem'),
          attrs: z.strictObject({ checked: z.boolean() }),
          content: z.tuple([next.paragraph]).rest(next.block),
        });

  const tableRow: z.ZodType<TableRowNode> =
    next === null
      ? neverSchema
      : z.strictObject({
          type: z.literal('tableRow'),
          content: z.array(next.cell).min(1),
        });

  const column: z.ZodType<ColumnNode> =
    next === null
      ? neverSchema
      : z.strictObject({
          type: z.literal('column'),
          attrs: z.strictObject({
            width: z.int().min(1).max(12),
          }),
          content: z.array(next.block).min(1),
        });

  if (next === null) {
    const block = z.discriminatedUnion('type', [
      paragraphSchema,
      headingSchema,
      codeBlockSchema,
      horizontalRuleSchema,
      imageBlockSchema,
      fileBlockSchema,
      databaseBlockSchema,
    ]) satisfies z.ZodType<EditorBlock>;
    return {
      block,
      paragraph: paragraphSchema,
      listItem,
      taskItem,
      tableRow,
      cell: neverSchema,
      column,
    };
  }

  const bulletList = z.strictObject({
    type: z.literal('bulletList'),
    attrs: blockIdAttrsSchema,
    content: z.array(next.listItem).min(1),
  }) satisfies z.ZodType<BulletListNode>;

  const orderedList = z.strictObject({
    type: z.literal('orderedList'),
    attrs: z.strictObject({
      blockId: blockIdSchema,
      start: z.int().min(1).max(NOTE_LIMITS.orderedListStartMax).optional(),
    }),
    content: z.array(next.listItem).min(1),
  }) satisfies z.ZodType<OrderedListNode>;

  const taskList = z.strictObject({
    type: z.literal('taskList'),
    attrs: blockIdAttrsSchema,
    content: z.array(next.taskItem).min(1),
  }) satisfies z.ZodType<TaskListNode>;

  const blockquote = z.strictObject({
    type: z.literal('blockquote'),
    attrs: blockIdAttrsSchema,
    content: z.array(next.block).min(1),
  }) satisfies z.ZodType<BlockquoteNode>;

  const callout = z.strictObject({
    type: z.literal('callout'),
    attrs: z.strictObject({
      blockId: blockIdSchema,
      tone: z.enum(EDITOR_CALLOUT_TONES),
      emoji: z.string().max(NOTE_LIMITS.emoji).nullable().optional(),
    }),
    content: z.array(next.block).min(1),
  }) satisfies z.ZodType<CalloutNode>;

  const detailsContent = z.strictObject({
    type: z.literal('detailsContent'),
    content: z.array(next.block).min(1),
  }) satisfies z.ZodType<DetailsContentNode>;

  const details = z.strictObject({
    type: z.literal('details'),
    attrs: z.strictObject({ blockId: blockIdSchema, open: z.boolean() }),
    content: z.tuple([detailsSummarySchema, detailsContent]),
  }) satisfies z.ZodType<DetailsNode>;

  const columns = z.strictObject({
    type: z.literal('columns'),
    attrs: blockIdAttrsSchema,
    content: z.array(next.column).min(2).max(3),
  }) satisfies z.ZodType<ColumnsNode>;

  const tableCell = z.strictObject({
    type: z.literal('tableCell'),
    attrs: tableCellAttrsSchema.optional(),
    content: z.array(next.block).min(1),
  }) satisfies z.ZodType<TableCellNode>;

  const tableHeader = z.strictObject({
    type: z.literal('tableHeader'),
    attrs: tableCellAttrsSchema.optional(),
    content: z.array(next.block).min(1),
  }) satisfies z.ZodType<TableHeaderNode>;

  const cell = z.discriminatedUnion('type', [tableCell, tableHeader]) satisfies z.ZodType<
    TableCellNode | TableHeaderNode
  >;

  const table = z.strictObject({
    type: z.literal('table'),
    attrs: blockIdAttrsSchema,
    content: z.array(next.tableRow).min(1),
  }) satisfies z.ZodType<TableNode>;

  const block = z.discriminatedUnion('type', [
    paragraphSchema,
    headingSchema,
    bulletList,
    orderedList,
    taskList,
    blockquote,
    codeBlockSchema,
    horizontalRuleSchema,
    callout,
    details,
    columns,
    table,
    imageBlockSchema,
    fileBlockSchema,
    databaseBlockSchema,
  ]) satisfies z.ZodType<EditorBlock>;

  return {
    block,
    paragraph: paragraphSchema,
    listItem,
    taskItem,
    tableRow,
    cell,
    column,
  };
}

const rootLevel = buildLevel(1);

function readBlockId(node: EditorBlock | EditorInlineNode): string | null {
  if (!('attrs' in node)) return null;
  const attrs: unknown = node.attrs;
  if (typeof attrs !== 'object' || attrs === null) return null;
  if (!('blockId' in attrs)) return null;
  const value: unknown = attrs.blockId;
  return typeof value === 'string' ? value : null;
}

function nodeChildren(
  node: EditorBlock | EditorInlineNode,
): readonly (EditorBlock | EditorInlineNode)[] {
  switch (node.type) {
    case 'text':
    case 'hardBreak':
    case 'wikilink':
    case 'horizontalRule':
    case 'imageBlock':
    case 'fileBlock':
    case 'databaseBlock':
      return [];
    default:
      return node.content ?? [];
  }
}

interface DocStats {
  readonly nodes: number;
  readonly textLength: number;
  readonly duplicateBlockIds: readonly string[];
}

function collectStats(doc: EditorDoc): DocStats {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  let nodes = 0;
  let textLength = 0;

  const visit = (node: EditorBlock | EditorInlineNode): void => {
    nodes += 1;
    if (node.type === 'text') {
      textLength += node.text.length;
      return;
    }
    const blockId = readBlockId(node);
    if (blockId !== null) {
      if (seen.has(blockId)) duplicates.add(blockId);
      else seen.add(blockId);
    }
    for (const child of nodeChildren(node)) visit(child);
  };

  for (const block of doc.content) visit(block);

  return { nodes, textLength, duplicateBlockIds: [...duplicates] };
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

/**
 * Documento validado do editor.
 *
 * O `.meta()` do Zod é lido pelo gerador do OpenAPI (`@hono/zod-openapi`) e diz "não desça":
 * o vocabulário é recursivo e tem `z.never()` e tuplas nas pontas, que o gerador não percorre
 * (a deduplicação das uniões quebra em `Object.entries(null)`). O documento aparece no
 * OpenAPI como objeto com esta descrição; quem valida de verdade é este schema, em runtime,
 * exatamente como antes — `.meta()` não altera a validação. Ver `docs/contratos/fase-1.md`
 * seção 6.1.
 */
export const editorDocSchema: z.ZodType<EditorDoc> = z
  .strictObject({
    type: z.literal('doc'),
    attrs: z.strictObject({ version: z.literal(1) }),
    content: z
      .array(rootLevel.block)
      .min(1, 'O documento precisa de ao menos um bloco.')
      .max(NOTE_LIMITS.nodes, `Use no máximo ${NOTE_LIMITS.nodes} nós.`),
  })
  .superRefine((doc, ctx) => {
    const stats = collectStats(doc);

    if (stats.nodes > NOTE_LIMITS.nodes) {
      ctx.addIssue({
        code: 'custom',
        message: `Use no máximo ${NOTE_LIMITS.nodes} nós.`,
      });
    }

    if (stats.textLength > NOTE_LIMITS.textLength) {
      ctx.addIssue({
        code: 'custom',
        message: `O texto somado passa de ${NOTE_LIMITS.textLength} caracteres.`,
      });
    }

    for (const blockId of stats.duplicateBlockIds) {
      ctx.addIssue({
        code: 'custom',
        message: `blockId repetido no documento: ${blockId}.`,
      });
    }

    if (utf8Bytes(JSON.stringify(doc)) > NOTE_LIMITS.contentBytes) {
      ctx.addIssue({
        code: 'custom',
        message: `O documento passa de ${NOTE_LIMITS.contentBytes} bytes.`,
      });
    }
  })
  .meta({
    type: 'object',
    description:
      'Documento do editor (JSON do ProseMirror). Vocabulário fechado validado no servidor; ' +
      'ver docs/contratos/fase-1.md seção 6.1.',
  });

function inlineToPlainText(content: readonly EditorInlineNode[] | undefined): string {
  if (content === undefined) return '';
  let text = '';
  for (const node of content) {
    if (node.type === 'text') text += node.text;
    else if (node.type === 'hardBreak') text += '\n';
    else text += node.attrs.target;
  }
  return text;
}

function blocksToPlainText(blocks: readonly EditorBlock[]): string {
  return blocks
    .map((block) => blockToPlainText(block))
    .filter((part) => part.length > 0)
    .join('\n');
}

function blockToPlainText(node: EditorBlock): string {
  switch (node.type) {
    case 'paragraph':
    case 'heading':
    case 'detailsSummary':
    case 'codeBlock':
      return inlineToPlainText(node.content);
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
    case 'listItem':
    case 'taskItem':
    case 'blockquote':
    case 'callout':
    case 'detailsContent':
    case 'columns':
    case 'column':
      return blocksToPlainText(node.content);
    case 'details': {
      const [summary, content] = node.content;
      return [inlineToPlainText(summary.content), blocksToPlainText(content.content)]
        .filter((part) => part.length > 0)
        .join('\n');
    }
    case 'table':
      return node.content
        .map((row) => row.content.map((cell) => blocksToPlainText(cell.content)).join(' '))
        .join('\n');
    case 'tableRow':
    case 'tableCell':
    case 'tableHeader':
      return blocksToPlainText(node.content);
    case 'horizontalRule':
    case 'imageBlock':
    case 'fileBlock':
    case 'databaseBlock':
      return '';
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

/**
 * Texto plano determinístico do documento: blocos viram linhas, `hardBreak` quebra linha,
 * `wikilink` contribui com o título digitado e imagens/arquivos/banco de dados não contribuem.
 * É a função usada pelo índice FTS, por contagens e por prévia (seção 2.1).
 */
export function docToPlainText(doc: EditorDoc): string {
  return blocksToPlainText(doc.content)
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

/** Tabela pronta para exportar um bloco de banco de dados (linhas vêm do serviço). */
export interface MarkdownDatabaseData {
  /** Rótulos das colunas, na ordem de exibição. */
  readonly fields: readonly string[];
  /** Valores já convertidos para texto; faltando vira célula vazia. */
  readonly rows: readonly (readonly string[])[];
}

/** Metadados que o serviço de páginas passa para o cabeçalho e para os anexos. */
export interface MarkdownOptions {
  readonly title?: string | undefined;
  readonly icon?: string | null;
  readonly tags?: readonly string[];
  readonly createdAt?: number;
  readonly updatedAt?: number;
  /** Nome seguro de cada anexo por `fileId`; sem ele, o `fileId` é usado no caminho. */
  readonly fileNames?: Readonly<Record<string, string>>;
  /** Conteúdo dos blocos de banco de dados por `blockId`. */
  readonly databases?: Readonly<Record<string, MarkdownDatabaseData>>;
}

function escapeMarkdownText(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('`', '\\`')
    .replaceAll('*', '\\*')
    .replaceAll('_', '\\_')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('#', '\\#')
    .replaceAll('|', '\\|')
    .replaceAll('~', '\\~')
    .replace(/\r\n|\r|\n/g, ' ');
}

function yamlString(value: string): string {
  const quoted = JSON.stringify(value);
  const text = typeof quoted === 'string' ? quoted : '""';
  // `\u003c` é escape válido em escalar YAML de aspas duplas e evita HTML cru no cabeçalho.
  return text.replaceAll('<', '\\u003c');
}

function isoTimestamp(value: number): string | null {
  if (!Number.isFinite(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function renderFrontMatter(options: MarkdownOptions): string {
  const lines = ['---', `title: ${yamlString(options.title ?? '')}`];

  if (options.icon !== undefined && options.icon !== null && options.icon.length > 0) {
    lines.push(`icon: ${yamlString(options.icon)}`);
  }

  if (options.createdAt !== undefined) {
    const createdAt = isoTimestamp(options.createdAt);
    if (createdAt !== null) lines.push(`createdAt: ${createdAt}`);
  }

  if (options.updatedAt !== undefined) {
    const updatedAt = isoTimestamp(options.updatedAt);
    if (updatedAt !== null) lines.push(`updatedAt: ${updatedAt}`);
  }

  const tags = options.tags ?? [];
  if (tags.length === 0) {
    lines.push('tags: []');
  } else {
    lines.push('tags:');
    for (const tag of tags) lines.push(`  - ${yamlString(tag)}`);
  }

  lines.push('---');
  return lines.join('\n');
}

function codeSpan(value: string): string {
  const text = value.replace(/\r\n|\r|\n/g, ' ');
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((longestRun, run) => Math.max(longestRun, run.length), 0);
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function codeFence(content: string): string {
  const runs = content.match(/`+/g) ?? [];
  const longest = runs.reduce((longestRun, run) => Math.max(longestRun, run.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

/**
 * Código também não pode sair como HTML cru no `.md` (contrato 2.14): `<` e `>` viram
 * entidades, que dentro da cerca aparecem como estão (SEG-1-11). A cerca já é mais longa que
 * qualquer sequência de crases do conteúdo, então nada escapa do bloco.
 */
function escapeCodeBlockHtml(content: string): string {
  return content.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** `encodeURIComponent` deixa `!'()*` intactos; para caminho/URL de Markdown eles precisam sair. */
function percentEncodeChar(char: string): string {
  return encodeURIComponent(char)
    .replaceAll('!', '%21')
    .replaceAll("'", '%27')
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')
    .replaceAll('*', '%2A');
}

function encodeLinkHref(href: string): string {
  return Array.from(href, (char) =>
    /^[A-Za-z0-9\-._~:/?#@!$&'*+,;=%]$/.test(char) ? char : percentEncodeChar(char),
  ).join('');
}

function encodePathSegment(value: string): string {
  return Array.from(value, (char) =>
    /^[A-Za-z0-9._~-]$/.test(char) ? char : percentEncodeChar(char),
  ).join('');
}

function attachmentTarget(fileId: string, fileNames: MarkdownOptions['fileNames']): string {
  const name = fileNames?.[fileId];
  const segment = name !== undefined && name.length > 0 ? name : fileId;
  return `anexos/${encodePathSegment(segment)}`;
}

function renderTextNode(node: TextNode): string {
  const marks = node.marks ?? [];
  const has = (type: EditorMarkName): boolean => marks.some((mark) => mark.type === type);
  const link = marks.find((mark): mark is LinkMark => mark.type === 'link');

  let value = has('code') ? codeSpan(node.text) : escapeMarkdownText(node.text);
  if (has('highlight')) value = `==${value}==`;
  if (has('strike')) value = `~~${value}~~`;
  if (has('italic')) value = `*${value}*`;
  if (has('bold')) value = `**${value}**`;
  // `underline` não tem equivalente em Markdown: o texto é exportado sem marca.
  if (link !== undefined && safeHref(link.attrs.href)) {
    const title = link.attrs.title;
    const suffix =
      title !== undefined && title !== null && title.length > 0
        ? ` "${escapeLinkTitle(title)}"`
        : '';
    value = `[${value}](${encodeLinkHref(link.attrs.href)}${suffix})`;
  }
  return value;
}

function escapeLinkTitle(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replace(/[\r\n]+/g, ' ');
}

function inlineToMarkdown(content: readonly EditorInlineNode[] | undefined): string {
  if (content === undefined) return '';
  return content
    .map((node) => {
      if (node.type === 'text') return renderTextNode(node);
      if (node.type === 'hardBreak') return '  \n';
      return `[[${escapeMarkdownText(node.attrs.target)}]]`;
    })
    .join('');
}

function cellToMarkdown(cell: TableCellNode | TableHeaderNode, options: MarkdownOptions): string {
  return cell.content
    .map((block) => renderBlock(block, '', options))
    .join('\n')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ');
}

function tableLines(rows: readonly (readonly string[])[]): string[] {
  const header = rows[0] ?? [];
  const headerLine = `| ${header.join(' | ')} |`;
  const dividerLine = `| ${header.map(() => '---').join(' | ')} |`;
  const bodyLines = rows.slice(1).map((cells) => `| ${cells.join(' | ')} |`);
  return [headerLine, dividerLine, ...bodyLines];
}

function markdownTableLines(
  fields: readonly string[],
  rows: readonly (readonly string[])[],
): string[] {
  if (fields.length === 0) return [];
  const escapedFields = fields.map((field) => escapeMarkdownText(field));
  const lines = [`| ${escapedFields.join(' | ')} |`, `| ${fields.map(() => '---').join(' | ')} |`];
  for (const row of rows) {
    const cells = fields.map((_field, index) => escapeMarkdownText(row[index] ?? ''));
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

function joinBlocks(
  blocks: readonly EditorBlock[],
  indent: string,
  options: MarkdownOptions,
): string {
  return blocks
    .map((block) => renderBlock(block, indent, options))
    .filter((text) => text.length > 0)
    .join('\n\n');
}

function renderList(
  node: BulletListNode | OrderedListNode | TaskListNode,
  indent: string,
  options: MarkdownOptions,
): string {
  const ordered = node.type === 'orderedList';
  const start = ordered ? (node.attrs.start ?? 1) : 1;
  const isTask = node.type === 'taskList';
  const lines: string[] = [];

  node.content.forEach((item, index) => {
    const marker = ordered ? `${start + index}.` : '-';
    const checked = item.type === 'taskItem' && item.attrs.checked;
    const checkbox = isTask ? (checked ? ' [x]' : ' [ ]') : '';
    const [first, ...rest] = item.content;
    const firstText =
      first !== undefined && first.type === 'paragraph' ? inlineToMarkdown(first.content) : '';
    lines.push(`${indent}${marker}${checkbox} ${firstText}`.trimEnd());

    const childIndent = `${indent}${' '.repeat(marker.length + checkbox.length + 1)}`;
    const extras = first !== undefined && first.type !== 'paragraph' ? [first, ...rest] : rest;
    for (const child of extras) {
      const rendered = renderBlock(child, childIndent, options);
      if (rendered.length > 0) lines.push(rendered);
    }
  });

  return lines.join('\n');
}

function quoteLines(text: string, indent: string): string {
  return text
    .split('\n')
    .map((line) => (line.length > 0 ? `${indent}> ${line}` : `${indent}>`))
    .join('\n');
}

function renderBlock(node: EditorBlock, indent: string, options: MarkdownOptions): string {
  switch (node.type) {
    case 'paragraph':
      return `${indent}${inlineToMarkdown(node.content)}`;
    case 'heading': {
      // O título da página já é o `h1`; o nível 1 do documento vira `##` (seção 7.5).
      const prefix = '#'.repeat(node.attrs.level + 1);
      return `${indent}${prefix} ${inlineToMarkdown(node.content)}`.trimEnd();
    }
    case 'codeBlock': {
      const content = escapeCodeBlockHtml(inlineToPlainText(node.content));
      const fence = codeFence(content);
      const language = node.attrs.language ?? 'plaintext';
      const body = content.length === 0 ? [] : content.split('\n');
      return [indent + fence + language, ...body.map((line) => indent + line), indent + fence].join(
        '\n',
      );
    }
    case 'horizontalRule':
      return `${indent}---`;
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return renderList(node, indent, options);
    case 'listItem':
    case 'taskItem':
    case 'column':
    case 'detailsContent':
    case 'tableRow':
    case 'tableCell':
    case 'tableHeader':
      return joinBlocks(node.content, indent, options);
    case 'blockquote':
      return quoteLines(joinBlocks(node.content, '', options), indent);
    case 'callout': {
      const marker =
        node.attrs.emoji !== undefined && node.attrs.emoji !== null && node.attrs.emoji.length > 0
          ? `[!${node.attrs.tone}] ${escapeMarkdownText(node.attrs.emoji)}`
          : `[!${node.attrs.tone}]`;
      const body = joinBlocks(node.content, '', options);
      return quoteLines([marker, body].filter((part) => part.length > 0).join('\n'), indent);
    }
    case 'details': {
      const [summary, content] = node.content;
      const summaryText = inlineToMarkdown(summary.content);
      const children = joinBlocks(content.content, '  ', options);
      return [`${indent}**${summaryText}**`, children]
        .filter((part) => part.length > 0)
        .join('\n\n');
    }
    case 'detailsSummary':
      return `${indent}${inlineToMarkdown(node.content)}`.trimEnd();
    case 'columns':
      return node.content
        .map((column) => renderBlock(column, indent, options))
        .filter((text) => text.length > 0)
        .join('\n\n');
    case 'table': {
      const rows = node.content.map((row) =>
        row.content.map((cell) => cellToMarkdown(cell, options)),
      );
      return tableLines(rows)
        .map((line) => `${indent}${line}`)
        .join('\n');
    }
    case 'imageBlock': {
      const alt = escapeMarkdownText(node.attrs.alt ?? '');
      const target = attachmentTarget(node.attrs.fileId, options.fileNames);
      return `${indent}![${alt}](${target})`;
    }
    case 'fileBlock': {
      const name = options.fileNames?.[node.attrs.fileId];
      const label = escapeMarkdownText(node.attrs.caption ?? name ?? node.attrs.fileId);
      const target = attachmentTarget(node.attrs.fileId, options.fileNames);
      return `${indent}[${label}](${target})`;
    }
    case 'databaseBlock': {
      const title = node.attrs.title?.trim() ?? '';
      const data = options.databases?.[node.attrs.blockId];
      if (data !== undefined && data.fields.length > 0) {
        const table = markdownTableLines(data.fields, data.rows)
          .map((line) => `${indent}${line}`)
          .join('\n');
        return title.length > 0 ? `${indent}**${escapeMarkdownText(title)}**\n\n${table}` : table;
      }
      return `${indent}**${escapeMarkdownText(title.length > 0 ? title : 'Banco de dados')}**`;
    }
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

/**
 * Markdown determinístico e seguro do documento (seções 2.14 e S9). O front matter é YAML com
 * escalares entre aspas (título `---\n"x"` não quebra o cabeçalho), texto e título passam por
 * escape, link fora da lista de `safeHref` vira texto, nome de anexo é percent-encoded e não
 * existe HTML cru — nem `<br>`, nem `<u>`, nem `<iframe>`.
 */
export function docToMarkdown(doc: EditorDoc, options: MarkdownOptions = {}): string {
  const parts = [renderFrontMatter(options)];

  const title = options.title ?? '';
  if (title.length > 0) parts.push(`# ${escapeMarkdownText(title)}`);

  const body = joinBlocks(doc.content, '', options);
  if (body.length > 0) parts.push(body);

  return parts.filter((part) => part.length > 0).join('\n\n');
}

/* ------------------------------------------------------------------------------------------------
 * Tipos do documento. São declarados à mão (e não inferidos do Zod) para que o editor e o
 * domínio consumam uma união discriminada legível, sem `any` e sem `as`.
 * ---------------------------------------------------------------------------------------------- */

export interface BlockIdAttrs {
  readonly blockId: string;
}

export interface TextNode {
  readonly type: 'text';
  readonly text: string;
  readonly marks?: readonly EditorMark[] | undefined;
}

export interface HardBreakNode {
  readonly type: 'hardBreak';
}

export interface WikilinkNode {
  readonly type: 'wikilink';
  readonly attrs: {
    readonly target: string;
    readonly pageId?: string | null | undefined;
  };
}

export type EditorInlineNode = TextNode | HardBreakNode | WikilinkNode;

export interface SimpleMark {
  readonly type: Exclude<EditorMarkName, 'link'>;
}

export interface LinkMark {
  readonly type: 'link';
  readonly attrs: {
    readonly href: string;
    readonly title?: string | null | undefined;
  };
}

export type EditorMark = SimpleMark | LinkMark;

export interface ParagraphNode {
  readonly type: 'paragraph';
  readonly attrs: BlockIdAttrs;
  readonly content?: readonly EditorInlineNode[] | undefined;
}

export interface HeadingNode {
  readonly type: 'heading';
  readonly attrs: BlockIdAttrs & { readonly level: 1 | 2 | 3 };
  readonly content?: readonly EditorInlineNode[] | undefined;
}

export interface BulletListNode {
  readonly type: 'bulletList';
  readonly attrs: BlockIdAttrs;
  readonly content: readonly ListItemNode[];
}

export interface OrderedListNode {
  readonly type: 'orderedList';
  readonly attrs: BlockIdAttrs & { readonly start?: number | undefined };
  readonly content: readonly ListItemNode[];
}

export interface TaskListNode {
  readonly type: 'taskList';
  readonly attrs: BlockIdAttrs;
  readonly content: readonly TaskItemNode[];
}

export interface ListItemNode {
  readonly type: 'listItem';
  readonly content: readonly EditorBlock[];
}

export interface TaskItemNode {
  readonly type: 'taskItem';
  readonly attrs: { readonly checked: boolean };
  readonly content: readonly EditorBlock[];
}

export interface BlockquoteNode {
  readonly type: 'blockquote';
  readonly attrs: BlockIdAttrs;
  readonly content: readonly EditorBlock[];
}

export interface CodeBlockNode {
  readonly type: 'codeBlock';
  readonly attrs: BlockIdAttrs & { readonly language?: EditorCodeLanguage | null | undefined };
  readonly content?: readonly TextNode[] | undefined;
}

export interface HorizontalRuleNode {
  readonly type: 'horizontalRule';
  readonly attrs: BlockIdAttrs;
}

export interface CalloutNode {
  readonly type: 'callout';
  readonly attrs: BlockIdAttrs & {
    readonly tone: EditorCalloutTone;
    readonly emoji?: string | null | undefined;
  };
  readonly content: readonly EditorBlock[];
}

export interface DetailsNode {
  readonly type: 'details';
  readonly attrs: BlockIdAttrs & { readonly open: boolean };
  readonly content: readonly [DetailsSummaryNode, DetailsContentNode];
}

export interface DetailsSummaryNode {
  readonly type: 'detailsSummary';
  readonly content?: readonly EditorInlineNode[] | undefined;
}

export interface DetailsContentNode {
  readonly type: 'detailsContent';
  readonly content: readonly EditorBlock[];
}

export interface ColumnsNode {
  readonly type: 'columns';
  readonly attrs: BlockIdAttrs;
  /** Duas ou três colunas (o schema aplica o mínimo e o máximo). */
  readonly content: readonly ColumnNode[];
}

export interface ColumnNode {
  readonly type: 'column';
  readonly attrs: { readonly width: number };
  readonly content: readonly EditorBlock[];
}

export interface TableNode {
  readonly type: 'table';
  readonly attrs: BlockIdAttrs;
  readonly content: readonly TableRowNode[];
}

export interface TableRowNode {
  readonly type: 'tableRow';
  readonly content: readonly (TableCellNode | TableHeaderNode)[];
}

export interface TableCellAttrs {
  readonly colspan?: number | undefined;
  readonly rowspan?: number | undefined;
  readonly colwidth?: readonly number[] | null | undefined;
}

export interface TableCellNode {
  readonly type: 'tableCell';
  readonly attrs?: TableCellAttrs | undefined;
  readonly content: readonly EditorBlock[];
}

export interface TableHeaderNode {
  readonly type: 'tableHeader';
  readonly attrs?: TableCellAttrs | undefined;
  readonly content: readonly EditorBlock[];
}

export interface ImageBlockNode {
  readonly type: 'imageBlock';
  readonly attrs: BlockIdAttrs & {
    readonly fileId: string;
    readonly alt?: string | undefined;
    readonly caption?: string | undefined;
    readonly width?: number | null | undefined;
    readonly height?: number | null | undefined;
  };
}

export interface FileBlockNode {
  readonly type: 'fileBlock';
  readonly attrs: BlockIdAttrs & {
    readonly fileId: string;
    readonly caption?: string | undefined;
  };
}

export interface DatabaseBlockNode {
  readonly type: 'databaseBlock';
  readonly attrs: BlockIdAttrs & {
    readonly view: EditorDatabaseView;
    readonly title?: string | undefined;
    readonly groupField?: string | null | undefined;
    readonly sortField?: string | null | undefined;
    readonly sortDir?: 'asc' | 'desc' | undefined;
  };
}

export type EditorBlock =
  | ParagraphNode
  | HeadingNode
  | BulletListNode
  | OrderedListNode
  | TaskListNode
  | ListItemNode
  | TaskItemNode
  | BlockquoteNode
  | CodeBlockNode
  | HorizontalRuleNode
  | CalloutNode
  | DetailsNode
  | DetailsSummaryNode
  | DetailsContentNode
  | ColumnsNode
  | ColumnNode
  | TableNode
  | TableRowNode
  | TableCellNode
  | TableHeaderNode
  | ImageBlockNode
  | FileBlockNode
  | DatabaseBlockNode;

export interface EditorDoc {
  readonly type: 'doc';
  readonly attrs: { readonly version: 1 };
  readonly content: readonly EditorBlock[];
}

export type EditorNode = EditorDoc | EditorBlock | EditorInlineNode;
