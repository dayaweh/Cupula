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

/**
 * Bloco `fileBlock` (contrato da fase 1, seções 2.10, 6.1 e 6.3).
 *
 * O bloco guarda `blockId`, `fileId` e `caption`; nome, tamanho e tipo vêm do resolvedor de
 * arquivos (API de arquivos, injetada pela tela). O cartão com nome, tamanho e link é o caminho
 * de todos os anexos e continua abaixo da prévia.
 *
 * PDF: o padrão é a prévia de `pdf-preview.ts` (spike P1) — moldura sem `sandbox`, `src` na
 * rota do anexo e `fileId` conferido como UUID antes da URL. Fora de PDF, ou com `fileId` fora
 * do formato, só o cartão. Quem chama ainda troca ou desliga a prévia por `renderPdfPreview`
 * (devolver `null` mantém o cartão).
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
  /** Suporte estável das opções que mudam sem recriar o editor (metadados que chegam depois). */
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

  // A prévia vem primeiro; o cartão fica logo abaixo como alternativa acessível (nome,
  // tamanho e link para o anexo). Sem prévia, o cartão é o bloco inteiro.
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
        // Lê os valores na pintura, não na criação: o `resolveFile` pode ter chegado depois.
        const values = live.values();
        paintFileBlock(dom, current, {
          resolveFile: values.resolveFile,
          renderPdfPreview: values.renderPdfPreview,
        });
      };

      paint(node);

      // Repinta quando a tela avisa que os metadados mudaram; o documento e o cursor ficam
      // intocados (só o DOM do bloco é refeito).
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
