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
import { DreamMention } from './nodes/dream-mention.ts';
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

export const BLOCK_ID_ATTRIBUTE = 'blockId';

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

export const EDITOR_PENDING_NODES = [] as const satisfies readonly EditorNodeName[];

export const HEADING_TAG_BY_LEVEL = {
  1: 'h2',
  2: 'h3',
  3: 'h4',
} as const satisfies Readonly<Record<1 | 2 | 3, string>>;

export type NoteHeadingTag = (typeof HEADING_TAG_BY_LEVEL)[keyof typeof HEADING_TAG_BY_LEVEL];

export function headingTagForLevel(level: number): NoteHeadingTag {
  if (level === 2) return HEADING_TAG_BY_LEVEL[2];
  if (level === 3) return HEADING_TAG_BY_LEVEL[3];
  return HEADING_TAG_BY_LEVEL[1];
}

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
  readonly extraExtensions?: Extensions | undefined;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  readonly blobCache?: BlobUrlCache | undefined;
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  readonly searchLinkTargets?: NoteLinkTargetSearch | undefined;
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  readonly resolveMention?: ((personId: string) => PersonMentionResolved | null) | undefined;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  readonly databaseApi?: NoteDatabaseApi | undefined;
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

export function newBlockId(): string {
  return globalThis.crypto.randomUUID();
}

export function createEmptyNoteDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: newBlockId() } }],
  };
}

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

function taskItemCheckboxLabel(node: ProseMirrorNode): string {
  const text = node.textContent.trim();
  return text.length === 0
    ? t('editor.taskItem.checkboxLabelEmpty')
    : t('editor.taskItem.checkboxLabel', { text });
}

export function createNoteExtensions(options: NoteExtensionsOptions = {}): Extensions {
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

  const contractLink = Link.extend({
    addAttributes() {
      return {
        href: { default: null },
        title: { default: null },
      };
    },
  }).configure({
    openOnClick: false,
    autolink: false,
    linkOnPaste: true,
    isAllowedUri: (url) => safeHref(url),
    HTMLAttributes: {},
  });

  const contractTableCell = TableCell.extend({ addAttributes: contractCellAttributes });
  const contractTableHeader = TableHeader.extend({ addAttributes: contractCellAttributes });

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
      heading: false,
      link: false,
      orderedList: false,
    }),
    ContractHeading.configure({ levels: [1, 2, 3] }),
    contractLink,
    contractOrderedList,
    TaskList,
    TaskItem.configure({
      nested: true,
      a11y: { checkboxLabel: taskItemCheckboxLabel },
    }),
    Highlight,
    NoteTable.configure({ HTMLAttributes: { role: 'grid' } }),
    TableRow,
    contractTableCell,
    contractTableHeader,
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
    DreamMention.configure({}),
    createDocumentVersionExtension(),
    Placeholder.configure({
      placeholder: () => t('editor.placeholder'),
      showOnlyWhenEditable: true,
      showOnlyCurrent: true,
    }),
    NoteMarkdownInputRules,
    NotePaste,
    UniqueID.configure({
      attributeName: BLOCK_ID_ATTRIBUTE,
      types: [...BLOCK_ID_NODE_TYPES],
      generateID: () => newBlockId(),
    }),
  ];

  if (options.extraExtensions !== undefined) {
    extensions.push(...options.extraExtensions);
  }

  return extensions;
}

export function createNoteSchema(): Schema {
  return getSchema(createNoteExtensions());
}

export function isDocSupportedBySchema(doc: unknown, schema: Schema): boolean {
  try {
    schema.nodeFromJSON(doc);
    return true;
  } catch {
    return false;
  }
}
