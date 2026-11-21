import type { EditorDoc, EditorNodeName, PersonMentionResolved } from '@cupula/contracts';
import { safeHref } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { Extension, getSchema, mergeAttributes } from '@tiptap/core';
import type { Attribute, Attributes, Extensions } from '@tiptap/core';
import { Highlight } from '@tiptap/extension-highlight';
import { Heading } from '@tiptap/extension-heading';
import { Link } from '@tiptap/extension-link';
import { OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extension-placeholder';
import { TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { UniqueID } from '@tiptap/extension-unique-id';
import type { Node as ProseMirrorNode, Schema } from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';

import { NoteMarkdownInputRules } from './input-rules.ts';
import type { BlobUrlCache } from './media/blob-cache.ts';
import { readNumberAttribute } from './nodes/attributes.ts';
import { Callout } from './nodes/callout.ts';
import { Column, Columns } from './nodes/columns.ts';
import { DatabaseBlock } from './nodes/database-block.tsx';
import { FileBlock } from './nodes/file-block.ts';
import type { PdfPreviewRenderer } from './nodes/file-block.ts';
import type { NoteFileResolver } from './nodes/file-info.ts';
import { ImageBlock } from './nodes/image-block.ts';
import { createNoteNodeLiveOptions } from './nodes/live-options.ts';
import type {
  NoteLinkTargetSearch,
  NoteDatabaseApi,
  NoteMentionTargetSearch,
  NoteNodeLiveOptions,
} from './nodes/live-options.ts';
import { PersonMention } from './nodes/person-mention.ts';
import { NoteTable } from './nodes/table.ts';
import { NoteDetails, NoteDetailsContent, NoteDetailsSummary } from './nodes/toggle.ts';
import { Wikilink } from './nodes/wikilink.ts';
import { NotePaste } from './paste.ts';

/**
 * Lista de extensões do editor da fase 1 (contrato, seções 2.2, 6.1 e 9.4/D1).
 *
 * O vocabulário fechado mora em `@cupula/contracts` (`EDITOR_NODES`/`EDITOR_MARKS`); aqui cada
 * nó e cada marca ganham exatamente uma extensão, com os mesmos atributos do contrato — nada de
 * `style`, `class`, cor ou tamanho vindos do documento. `schema-map.test.ts` falha se as duas
 * listas divergirem.
 *
 * Os nós com implementação própria (D2) moram em `src/nodes` e entram na mesma lista; todos os
 * nós do contrato têm extensão, então `EDITOR_PENDING_NODES` fica vazio.
 *
 * Decisão de CSP (seção 6.5): o `<style>` do editor vinha do `injectCSS` do `@tiptap/core`
 * (não do ProseMirror, conferido no `node_modules`). O editor é criado sempre com
 * `injectCSS: false` e a folha base equivalente vive em `editor.css`, com tokens do design
 * system. `style-src 'self'` continua valendo.
 */

/** Nome do atributo que identifica o bloco (seção 2.11). */
export const BLOCK_ID_ATTRIBUTE = 'blockId';

/**
 * Nós que carregam `blockId` (seção 6.1), incluindo os blocos próprios de D2. O `UniqueID`
 * cobre todos eles.
 */
export const BLOCK_ID_NODE_TYPES = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'callout',
  'details',
  'columns',
  'table',
  'imageBlock',
  'fileBlock',
  'databaseBlock',
] as const satisfies readonly EditorNodeName[];

/**
 * Nós do contrato que ainda não têm extensão. D1 deixou aqui os blocos próprios; D2 entregou
 * todos eles, então a lista está vazia — e `schema-map.test.ts` exige que continue vazia e que
 * todo nó de `EDITOR_NODES` exista no schema.
 */
export const EDITOR_PENDING_NODES = [] as const satisfies readonly EditorNodeName[];

/**
 * Tag do DOM para cada nível de título do documento (contrato, seção 7.5).
 *
 * O `h1` da tela é o título da página; por isso o nível 1 do documento (o "Título 1" do menu)
 * vira `h2`, o 2 vira `h3` e o 3 vira `h4`. A estrutura de títulos nunca fica com dois `h1` nem
 * com um título em `div` estilizada, e o nível guardado no JSON continua sendo 1–3.
 */
export const HEADING_TAG_BY_LEVEL = {
  1: 'h2',
  2: 'h3',
  3: 'h4',
} as const satisfies Readonly<Record<1 | 2 | 3, string>>;

export type NoteHeadingTag = (typeof HEADING_TAG_BY_LEVEL)[keyof typeof HEADING_TAG_BY_LEVEL];

/**
 * Tag do DOM de um nível do documento. Nível fora de 1–3 (não acontece no schema) cai no `h2`,
 * o menor título de seção permitido.
 */
export function headingTagForLevel(level: number): NoteHeadingTag {
  if (level === 2) return HEADING_TAG_BY_LEVEL[2];
  if (level === 3) return HEADING_TAG_BY_LEVEL[3];
  return HEADING_TAG_BY_LEVEL[1];
}

/**
 * `heading` do contrato: níveis 1–3 no JSON, `h2`/`h3`/`h4` no DOM (seção 7.5).
 *
 * O `parseHTML` herdado continua lendo `h1`/`h2`/`h3` de conteúdo colado como níveis 1–3, e o
 * `renderHTML` é o único ponto que muda a tag de saída — a serialização para JSON não depende
 * do DOM.
 */
const ContractHeading = Heading.extend({
  renderHTML({ node, HTMLAttributes }) {
    const level = readNumberAttribute(node.attrs, 'level') ?? 1;
    return [
      headingTagForLevel(level),
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes),
      0,
    ];
  },
});

export interface NoteExtensionsOptions {
  /**
   * Extensões extras de tarefas seguintes (D3+: menu `/`, atalhos, colagem). Entram depois das
   * extensões da casa, então regras de parse próprias ganham das genéricas.
   */
  readonly extraExtensions?: Extensions | undefined;
  /** Cria a nota do `wikilink` sem `pageId` na hora (resposta 4 do dono, seção 11). */
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  /** Abre a nota do `wikilink` com `pageId` sem recarregar a página. */
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  /** Metadados de anexo por `fileId` (nome, MIME e tamanho) para imagem e arquivo. */
  readonly resolveFile?: NoteFileResolver | undefined;
  /** Prévia de PDF; sem ele, vale `createPdfPreview`. Devolver `null` deixa só o cartão. */
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  /**
   * Cache LRU de URLs `blob:` dos anexos (seção 2.10). Quando presente, o `imageBlock` carrega o
   * blob uma vez e reaproveita a URL; quem desmonta (`NoteEditor`) revoga tudo com `dispose`.
   */
  readonly blobCache?: BlobUrlCache | undefined;
  /** Carregador de blob dos anexos; o padrão é `GET /api/v1/files/:id` (injeção para teste). */
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  /** Busca de páginas para o autocomplete do `[[ ]]` (seção 5.1), injetada pela tela. */
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  /** Busca de pessoas para o autocomplete do `@` (seção 2.7), injetada pela tela. */
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  /** Resolve o id da menção para nome, foto e estado (seção 2.7). */
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  /** Abre a pessoa do chip sem recarregar a nota. */
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  /**
   * Campos e linhas do bloco "Banco de dados" (seções 2.3, 4.5 e 5.3). Sem ela, o bloco mostra
   * só a configuração guardada no documento.
   */
  readonly databaseApi?: NoteDatabaseApi | undefined;
  /**
   * Suporte estável das opções que mudam sem recriar o editor. O `NoteEditor` cria um e mantém
   * identidade fixa; os node views leem os valores atuais a cada pintura e repintam no `notify`.
   * Sem ele, um suporte é criado com as opções acima (útil em teste e uso isolado).
   */
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

/** Identificador novo de bloco (UUID v4 em minúsculas, formato aceito por `idSchema`). */
export function newBlockId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Documento vazio válido: um parágrafo sem conteúdo, com `blockId`, no formato de
 * `editorDocSchema` (seção 2.1). É o documento de uma nota recém-criada.
 */
export function createEmptyNoteDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: newBlockId() } }],
  };
}

/**
 * Atributos de célula do contrato (seção 6.1): `colspan`, `rowspan` e `colwidth`. A extensão
 * de tabela do TipTap também oferece `align`; ele fica de fora para que o JSON nunca carregue
 * alinhamento — o visual vem do design system.
 */
function contractCellAttributes(): Attributes {
  const colwidth: Attribute = {
    default: null,
    parseHTML: (element) => {
      const value = element.getAttribute('colwidth');
      if (value === null || value.length === 0) return null;
      return value.split(',').map((width) => Number.parseInt(width, 10));
    },
  };

  return {
    colspan: { default: 1 },
    rowspan: { default: 1 },
    colwidth,
  };
}

/**
 * `doc.attrs.version` é obrigatório no contrato (`version: 1`) e o nó `document` do TipTap não
 * tem atributos. Um atributo global no tipo `doc` resolve sem duplicar o nó base.
 */
function createDocumentVersionExtension(): Extension {
  return Extension.create({
    name: 'documentVersion',

    addGlobalAttributes() {
      return [
        {
          types: ['doc'],
          attributes: {
            version: {
              default: 1,
              rendered: false,
            },
          },
        },
      ];
    },
  });
}

/**
 * Nome acessível da caixa de tarefa (contrato, 7.5: checklist com texto visível e em pt-BR).
 * Tarefa vazia também precisa de rótulo: a caixa sozinha não diz nada ao leitor de tela.
 */
function taskItemCheckboxLabel(node: ProseMirrorNode): string {
  const text = node.textContent.trim();
  return text.length === 0
    ? t('editor.taskItem.checkboxLabelEmpty')
    : t('editor.taskItem.checkboxLabel', { text });
}

/**
 * Monta a lista de extensões do editor de notas. Cada chamada devolve instâncias novas (um
 * editor por nota, sem estado compartilhado).
 */
export function createNoteExtensions(options: NoteExtensionsOptions = {}): Extensions {
  // Suporte estável dos blocos que dependem de opções de fora do documento (metadados de
  // anexo, autocomplete do `[[ ]]`). Quem cria o editor pode passar um já existente para
  // atualizar os valores sem recriar as extensões.
  const live =
    options.liveOptions ??
    createNoteNodeLiveOptions({
      resolveFile: options.resolveFile,
      renderPdfPreview: options.renderPdfPreview,
      blobCache: options.blobCache,
      loadBlob: options.loadBlob,
      searchLinkTargets: options.searchLinkTargets,
      searchMentionTargets: options.searchMentionTargets,
      resolveMention: options.resolveMention,
      onOpenPerson: options.onOpenPerson,
      onCreateFromWikilink: options.onCreateFromWikilink,
      onOpenPage: options.onOpenPage,
      databaseApi: options.databaseApi,
    });

  // StarterKit 3 já traz parágrafo, título, listas, citação, código, régua, negrito, itálico,
  // riscado, sublinhado, código inline e link. O link do kit é trocado pelo restrito abaixo
  // (o do kit carrega `target`/`rel`/`class`, que o contrato não aceita).
  const contractLink = Link.extend({
    addAttributes() {
      return {
        href: { default: null },
        title: { default: null },
      };
    },
  }).configure({
    // Abrir link é decisão da tela, não do editor; autolink fica para D3 (markdown ao digitar).
    openOnClick: false,
    autolink: false,
    linkOnPaste: true,
    // Mesma lista de permissão do contrato (6.1): URL colada que não é http/https/mailto nem
    // caminho interno não vira marca de link. O schema confere de novo ao salvar.
    isAllowedUri: (url) => safeHref(url),
    HTMLAttributes: {},
  });

  const contractTableCell = TableCell.extend({ addAttributes: contractCellAttributes });
  const contractTableHeader = TableHeader.extend({ addAttributes: contractCellAttributes });

  // A lista ordenada do kit 3 também carrega `type` (estilo do marcador), que o contrato não
  // aceita: o visual vem dos tokens. Só `start` fica no documento (seção 6.1).
  const contractOrderedList = OrderedList.extend({
    addAttributes() {
      return {
        start: {
          default: 1,
          parseHTML: (element) =>
            element.hasAttribute('start')
              ? Number.parseInt(element.getAttribute('start') ?? '', 10)
              : 1,
        },
      };
    },
  });

  const extensions: Extensions = [
    StarterKit.configure({
      // O título do documento sai como h2/h3/h4 no DOM (o h1 é o título da página, seção 7.5):
      // o `heading` do kit é trocado pelo `ContractHeading`, com os três níveis do contrato.
      heading: false,
      link: false,
      orderedList: false,
    }),
    ContractHeading.configure({ levels: [1, 2, 3] }),
    contractLink,
    contractOrderedList,
    // `taskList`/`taskItem` não vêm no kit; `nested` é o que permite `paragraph block*`.
    // O rótulo da caixa é da casa, em pt-BR (QA-1-09), inclusive para tarefa vazia.
    TaskList,
    TaskItem.configure({
      nested: true,
      a11y: { checkboxLabel: taskItemCheckboxLabel },
    }),
    Highlight,
    // Tabela com `role="grid"` e contagens ARIA atualizadas (contrato 7.5, QA-1-07).
    NoteTable.configure({ HTMLAttributes: { role: 'grid' } }),
    TableRow,
    contractTableCell,
    contractTableHeader,
    // Blocos próprios de D2 (seção 6.1). A ordem reflete a tabela do contrato.
    Callout,
    NoteDetails,
    NoteDetailsSummary,
    NoteDetailsContent,
    Columns,
    Column,
    ImageBlock.configure({
      resolveFile: options.resolveFile,
      blobCache: options.blobCache,
      loadBlob: options.loadBlob,
      liveOptions: live,
    }),
    FileBlock.configure({
      resolveFile: options.resolveFile,
      renderPdfPreview: options.renderPdfPreview,
      liveOptions: live,
    }),
    // Banco de dados do bloco: configuração no documento, campos e linhas pela API da tela
    // (seções 2.3 e 5.3; QA-1-05).
    DatabaseBlock.configure({ liveOptions: live }),
    Wikilink.configure({
      onCreateFromWikilink: options.onCreateFromWikilink,
      onOpenPage: options.onOpenPage,
      liveOptions: live,
    }),
    PersonMention.configure({
      onOpenPerson: options.onOpenPerson,
      liveOptions: live,
    }),
    createDocumentVersionExtension(),
    // Placeholder do bloco vazio (seção 7.3): o texto vem do i18n e o visual do CSS da casa.
    Placeholder.configure({
      placeholder: () => t('editor.placeholder'),
      showOnlyWhenEditable: true,
      showOnlyCurrent: true,
    }),
    // Markdown ao digitar (seção 9.4/D3), com prioridade sobre as regras do StarterKit.
    NoteMarkdownInputRules,
    // Colagem de HTML saneada antes do parser (seção 6.2 e S1).
    NotePaste,
    UniqueID.configure({
      attributeName: BLOCK_ID_ATTRIBUTE,
      types: [...BLOCK_ID_NODE_TYPES],
      // UUID v4 do próprio ambiente: mesma forma que o banco gera e que `idSchema` aceita.
      generateID: () => newBlockId(),
    }),
  ];

  if (options.extraExtensions !== undefined) {
    extensions.push(...options.extraExtensions);
  }

  return extensions;
}

/** Schema do ProseMirror gerado pelas extensões. É o que o teste de mapa compara com o contrato. */
export function createNoteSchema(): Schema {
  return getSchema(createNoteExtensions());
}

/**
 * O documento usa só nós que o schema conhece? Serve para falhar alto (em vez de o TipTap
 * descartar nós desconhecidos em silêncio e o salvamento perder conteúdo) quando uma nota traz
 * nó fora do vocabulário fechado — de uma fase futura ou de conteúdo adulterado.
 */
export function isDocSupportedBySchema(doc: unknown, schema: Schema): boolean {
  try {
    schema.nodeFromJSON(doc);
    return true;
  } catch {
    return false;
  }
}
