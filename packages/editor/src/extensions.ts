import type { EditorDoc, EditorNodeName } from '@cupula/contracts';
import { safeHref } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { Extension, getSchema } from '@tiptap/core';
import type { Attribute, Attributes, Extensions } from '@tiptap/core';
import { Highlight } from '@tiptap/extension-highlight';
import { Link } from '@tiptap/extension-link';
import { OrderedList, TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extension-placeholder';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { UniqueID } from '@tiptap/extension-unique-id';
import type { Schema } from '@tiptap/pm/model';
import { StarterKit } from '@tiptap/starter-kit';

import { NoteMarkdownInputRules } from './input-rules.ts';
import { Callout } from './nodes/callout.ts';
import { Column, Columns } from './nodes/columns.ts';
import { DatabaseBlock } from './nodes/database-block.tsx';
import { FileBlock } from './nodes/file-block.ts';
import type { PdfPreviewRenderer } from './nodes/file-block.ts';
import type { NoteFileResolver } from './nodes/file-info.ts';
import { ImageBlock } from './nodes/image-block.ts';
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
  /** Ponto de encaixe da prévia de PDF (spike P1); sem ele, o cartão é o padrão. */
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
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
 * Monta a lista de extensões do editor de notas. Cada chamada devolve instâncias novas (um
 * editor por nota, sem estado compartilhado).
 */
export function createNoteExtensions(options: NoteExtensionsOptions = {}): Extensions {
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
      // O documento usa h2/h3/h4 no DOM quando o `h1` é o título da página (seção 7.5). O
      // remapeamento da tag fica para D5; aqui garantimos os três níveis do contrato.
      heading: { levels: [1, 2, 3] },
      link: false,
      orderedList: false,
    }),
    contractLink,
    contractOrderedList,
    // `taskList`/`taskItem` não vêm no kit; `nested` é o que permite `paragraph block*`.
    TaskList,
    TaskItem.configure({ nested: true }),
    Highlight,
    Table,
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
    ImageBlock.configure({ resolveFile: options.resolveFile }),
    FileBlock.configure({
      resolveFile: options.resolveFile,
      renderPdfPreview: options.renderPdfPreview,
    }),
    DatabaseBlock,
    Wikilink.configure({
      onCreateFromWikilink: options.onCreateFromWikilink,
      onOpenPage: options.onOpenPage,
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
