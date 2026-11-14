import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readStringAttribute } from './attributes.ts';
import { createFileCard } from './file-card.ts';
import { isPdfMime } from './file-info.ts';
import type { NoteFileInfo, NoteFileResolver } from './file-info.ts';

/**
 * Bloco `fileBlock` (contrato da fase 1, seções 2.10, 6.1 e 6.3).
 *
 * O bloco guarda `blockId`, `fileId` e `caption`; nome, tamanho e tipo vêm do resolvedor de
 * arquivos (API de arquivos, injetada pela tela). O padrão é o cartão com nome, tamanho e tipo.
 *
 * PDF: a prévia depende do spike P1 (o visualizador do navegador sob a CSP). O ponto de encaixe
 * é `renderPdfPreview`; enquanto ninguém o injeta, o cartão continua sendo o caminho — nunca um
 * `<iframe>` improvisado.
 */

export interface PdfPreviewContext {
  readonly fileId: string;
  readonly info: NoteFileInfo;
  readonly document: Document;
}

/** Monta a prévia de PDF; devolver `null` mantém o cartão. */
export type PdfPreviewRenderer = (context: PdfPreviewContext) => HTMLElement | null;

export interface FileBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly renderPdfPreview?: PdfPreviewRenderer | undefined;
}

const FILE_LABEL_KEY = 'editor.file.label';

function paintFileBlock(dom: HTMLElement, node: ProseMirrorNode, options: FileBlockOptions): void {
  const doc = dom.ownerDocument;
  dom.replaceChildren();

  const fileId = readStringAttribute(node.attrs, 'fileId') ?? '';
  const caption = readStringAttribute(node.attrs, 'caption');
  const info = fileId.length > 0 ? (options.resolveFile?.(fileId) ?? null) : null;
  const note =
    caption !== null && caption.length > 0 && (info === null || caption !== info.name)
      ? caption
      : null;

  dom.append(
    createFileCard(doc, {
      fileId,
      info,
      caption,
      note,
    }),
  );

  if (info !== null && isPdfMime(info.mime) && options.renderPdfPreview !== undefined) {
    const preview = options.renderPdfPreview({ fileId, info, document: doc });
    if (preview !== null) dom.append(preview);
  }
}

export const FileBlock = Node.create<FileBlockOptions>({
  name: 'fileBlock',

  group: 'block',

  atom: true,

  addOptions() {
    return { HTMLAttributes: {}, resolveFile: undefined, renderPdfPreview: undefined };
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

    return ({ node }) => {
      const dom = document.createElement('div');
      dom.className = 'note-file-block';
      dom.setAttribute('data-type', 'fileBlock');
      dom.setAttribute('role', 'group');
      dom.setAttribute('aria-label', t(FILE_LABEL_KEY));

      paintFileBlock(dom, node, options);

      return {
        dom,
        update: (updated: ProseMirrorNode) => {
          if (updated.type !== this.type) return false;
          paintFileBlock(dom, updated, options);
          return true;
        },
        ignoreMutation: () => true,
      };
    };
  },
});
