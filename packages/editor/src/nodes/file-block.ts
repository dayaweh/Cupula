import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readStringAttribute } from './attributes.ts';
import { createFileCard } from './file-card.ts';
import { isPdfMime } from './file-info.ts';
import type { NoteFileInfo, NoteFileResolver } from './file-info.ts';
import { createNoteNodeLiveOptions } from './live-options.ts';
import type { NoteNodeLiveOptions } from './live-options.ts';
import { createPdfPreview, isPreviewablePdfFileId } from './pdf-preview.ts';

export interface PdfPreviewContext {
  readonly fileId: string;
  readonly info: NoteFileInfo;
  readonly document: Document;
}

export type PdfPreviewRenderer = (context: PdfPreviewContext) => HTMLElement | null;

export interface FileBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

const FILE_LABEL_KEY = 'editor.file.label';

interface FilePaintOptions {
  readonly resolveFile: NoteFileResolver | undefined;
  readonly renderPdfPreview: PdfPreviewRenderer | undefined;
}

function paintFileBlock(dom: HTMLElement, node: ProseMirrorNode, options: FilePaintOptions): void {
  const doc = dom.ownerDocument;
  dom.replaceChildren();

  const fileId = readStringAttribute(node.attrs, 'fileId') ?? '';
  const caption = readStringAttribute(node.attrs, 'caption');
  const info = fileId.length > 0 ? (options.resolveFile?.(fileId) ?? null) : null;
  const note =
    caption !== null && caption.length > 0 && (info === null || caption !== info.name)
      ? caption
      : null;

  const card = createFileCard(doc, {
    fileId,
    info,
    caption,
    note,
  });

  const renderPreview = options.renderPdfPreview ?? createPdfPreview;
  const preview =
    info !== null && isPdfMime(info.mime) && isPreviewablePdfFileId(fileId)
      ? renderPreview({ fileId, info, document: doc })
      : null;

  if (preview === null) dom.append(card);
  else dom.append(preview, card);
}

export const FileBlock = Node.create<FileBlockOptions>({
  name: 'fileBlock',

  group: 'block',

  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      resolveFile: undefined,
      renderPdfPreview: createPdfPreview,
      liveOptions: undefined,
    };
  },

  addAttributes() {
    return {
      fileId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-file-id'),
        renderHTML: (attributes) => {
          const fileId = readStringAttribute(attributes, 'fileId');
          return fileId === null ? {} : { 'data-file-id': fileId };
        },
      },
      caption: {
        default: undefined,
        parseHTML: (element) => element.getAttribute('data-caption')?.slice(0, 300) ?? undefined,
        renderHTML: (attributes) => {
          const caption = readStringAttribute(attributes, 'caption');
          return caption === null ? {} : { 'data-caption': caption };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="fileBlock"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'fileBlock',
        role: 'group',
        'aria-label': t(FILE_LABEL_KEY),
      }),
    ];
  },

  addNodeView() {
    const options = this.options;
    const live =
      options.liveOptions ??
      createNoteNodeLiveOptions({
        resolveFile: options.resolveFile,
        renderPdfPreview: options.renderPdfPreview,
      });

    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'note-file-block';
      dom.setAttribute('data-type', 'fileBlock');
      dom.setAttribute('role', 'group');
      dom.setAttribute('aria-label', t(FILE_LABEL_KEY));

      let current = node;

      const paint = (updated: ProseMirrorNode): void => {
        current = updated;
        const values = live.values();
        paintFileBlock(dom, current, {
          resolveFile: values.resolveFile,
          renderPdfPreview: values.renderPdfPreview,
        });
      };

      paint(node);

      const unsubscribe = live.subscribe(() => {
        paint(current);
      });

      return {
        dom,
        update: (updated: ProseMirrorNode) => {
          if (updated.type !== this.type) return false;
          paint(updated);
          return true;
        },
        destroy: () => {
          unsubscribe();
        },
        ignoreMutation: () => true,
      };
    };
  },
});
