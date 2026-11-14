import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readNumberAttribute, readStringAttribute } from './attributes.ts';
import { createFileCard } from './file-card.ts';
import { fileContentUrl, isRasterImageMime, isSvgMime } from './file-info.ts';
import type { NoteFileResolver } from './file-info.ts';

/**
 * Bloco `imageBlock` (contrato da fase 1, seções 2.10, 6.1, 6.3 e 7.5).
 *
 * O documento guarda apenas `blockId`, `fileId`, `alt`, `caption`, `width` e `height` — nunca
 * `src` livre. A URL de conteúdo é montada no front a partir do `fileId`
 * (`GET /api/v1/files/:id`, mesma origem).
 *
 * SVG nunca vira `<img>` (S7): o node view só cria a imagem quando o resolvedor de arquivos diz
 * que o MIME é raster permitido. Sem metadados, com MIME desconhecido ou SVG, o bloco mostra o
 * cartão de download. O `<img>` usa `loading="lazy"` e `decoding="async"` (2.10).
 */

export interface ImageBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  /** Metadados do anexo (nome/MIME/tamanho), injetados pela tela. */
  readonly resolveFile?: NoteFileResolver | undefined;
}

const IMAGE_LABEL_KEY = 'editor.image.label';

/** Aplica largura/altura relativas (10–100) como medidas de layout, nunca como cor. */
function applyImageSize(dom: HTMLElement, node: ProseMirrorNode): void {
  const width = readNumberAttribute(node.attrs, 'width');
  const height = readNumberAttribute(node.attrs, 'height');

  if (width === null) dom.style.removeProperty('--note-image-width');
  else dom.style.setProperty('--note-image-width', `${width}%`);

  if (height === null) dom.style.removeProperty('--note-image-height');
  else dom.style.setProperty('--note-image-height', `${height}%`);
}

/** Desenha o conteúdo do bloco: imagem quando seguro, cartão em todo o resto. */
function paintImageBlock(
  dom: HTMLElement,
  node: ProseMirrorNode,
  resolveFile: NoteFileResolver | undefined,
): void {
  const doc = dom.ownerDocument;
  dom.replaceChildren();
  applyImageSize(dom, node);

  const caption = readStringAttribute(node.attrs, 'caption');
  const alt = readStringAttribute(node.attrs, 'alt') ?? '';
  const fileId = readStringAttribute(node.attrs, 'fileId');
  const label = t(IMAGE_LABEL_KEY);

  if (fileId === null || fileId.length === 0) {
    const missing = doc.createElement('p');
    missing.className = 'note-image__missing';
    missing.setAttribute('role', 'note');
    missing.textContent = t('editor.image.missingFile');
    dom.append(missing);
    return;
  }

  const info = resolveFile?.(fileId) ?? null;

  if (info === null) {
    dom.append(
      createFileCard(doc, {
        fileId,
        info: null,
        caption,
        note: t('editor.image.unavailable'),
      }),
    );
  } else if (!isRasterImageMime(info.mime)) {
    dom.append(
      createFileCard(doc, {
        fileId,
        info,
        caption,
        note: isSvgMime(info.mime) ? t('editor.image.svg') : t('editor.image.unavailable'),
      }),
    );
  } else {
    const image = document.createElement('img');
    image.className = 'note-image__picture';
    image.src = fileContentUrl(fileId);
    image.alt = alt.length > 0 ? alt : label;
    image.setAttribute('loading', 'lazy');
    image.setAttribute('decoding', 'async');
    dom.append(image);
  }

  if (caption !== null && caption.length > 0) {
    const figcaption = document.createElement('figcaption');
    figcaption.className = 'note-image__caption';
    figcaption.textContent = caption;
    dom.append(figcaption);
  }
}

export const ImageBlock = Node.create<ImageBlockOptions>({
  name: 'imageBlock',

  group: 'block',

  atom: true,

  addOptions() {
    return { HTMLAttributes: {}, resolveFile: undefined };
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
      alt: {
        default: undefined,
        parseHTML: (element) => element.getAttribute('data-alt')?.slice(0, 300) ?? undefined,
        renderHTML: (attributes) => {
          const alt = readStringAttribute(attributes, 'alt');
          return alt === null ? {} : { 'data-alt': alt };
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
      width: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute('data-width');
          return value === null ? null : Number.parseInt(value, 10);
        },
        renderHTML: (attributes) => {
          const width = readNumberAttribute(attributes, 'width');
          return width === null ? {} : { 'data-width': String(width) };
        },
      },
      height: {
        default: null,
        parseHTML: (element) => {
          const value = element.getAttribute('data-height');
          return value === null ? null : Number.parseInt(value, 10);
        },
        renderHTML: (attributes) => {
          const height = readNumberAttribute(attributes, 'height');
          return height === null ? {} : { 'data-height': String(height) };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-type="imageBlock"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'imageBlock',
        role: 'group',
        'aria-label': t(IMAGE_LABEL_KEY),
      }),
    ];
  },

  addNodeView() {
    const resolveFile = this.options.resolveFile;

    return ({ node }) => {
      const dom = document.createElement('figure');
      dom.className = 'note-image';
      dom.setAttribute('data-type', 'imageBlock');
      dom.setAttribute('role', 'group');
      dom.setAttribute('aria-label', t(IMAGE_LABEL_KEY));

      paintImageBlock(dom, node, resolveFile);

      return {
        dom,
        update: (updated: ProseMirrorNode) => {
          if (updated.type !== this.type) return false;
          paintImageBlock(dom, updated, resolveFile);
          return true;
        },
        // O bloco é atômico: nada dentro dele é conteúdo editável.
        ignoreMutation: () => true,
      };
    };
  },
});
