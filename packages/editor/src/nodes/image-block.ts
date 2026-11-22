import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import type { BlobUrlCache } from '../media/blob-cache.ts';
import { readNumberAttribute, readStringAttribute } from './attributes.ts';
import { createFileCard } from './file-card.ts';
import { fileContentUrl, isRasterImageMime, isSvgMime } from './file-info.ts';
import type { NoteFileResolver } from './file-info.ts';
import { createNoteNodeLiveOptions } from './live-options.ts';
import type { NoteNodeLiveOptions } from './live-options.ts';

export interface ImageBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly resolveFile?: NoteFileResolver | undefined;
  readonly blobCache?: BlobUrlCache | undefined;
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

const IMAGE_LABEL_KEY = 'editor.image.label';

export async function fetchAttachmentBlob(fileId: string): Promise<Blob> {
  const response = await fetch(fileContentUrl(fileId), {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/octet-stream' },
  });

  if (!response.ok) {
    throw new Error(`Não consegui baixar o anexo ${fileId}.`);
  }

  return response.blob();
}

function applyImageSize(dom: HTMLElement, node: ProseMirrorNode): void {
  const width = readNumberAttribute(node.attrs, 'width');
  const height = readNumberAttribute(node.attrs, 'height');

  if (width === null) dom.style.removeProperty('--note-image-width');
  else dom.style.setProperty('--note-image-width', `${width}%`);

  if (height === null) dom.style.removeProperty('--note-image-height');
  else dom.style.setProperty('--note-image-height', `${height}%`);
}

interface PaintOptions {
  readonly resolveFile: NoteFileResolver | undefined;
  readonly blobCache: BlobUrlCache | undefined;
  readonly loadBlob: ((fileId: string) => Promise<Blob>) | undefined;
  readonly isCurrent: () => boolean;
}

function applyImageSource(image: HTMLImageElement, fileId: string, options: PaintOptions): void {
  const { blobCache, isCurrent } = options;
  const loadBlob = options.loadBlob ?? fetchAttachmentBlob;

  if (blobCache === undefined) {
    image.setAttribute('src', fileContentUrl(fileId));
    return;
  }

  const cached = blobCache.get(fileId);
  if (cached !== null) {
    image.setAttribute('src', cached);
    return;
  }

  image.setAttribute('data-loading', 'true');

  void blobCache
    .load(fileId, () => loadBlob(fileId))
    .then((url) => {
      if (!isCurrent()) return;
      image.removeAttribute('data-loading');
      image.setAttribute('src', url);
    })
    .catch(() => {
      if (!isCurrent()) return;
      image.removeAttribute('data-loading');
      image.setAttribute('src', fileContentUrl(fileId));
    });
}

function paintImageBlock(dom: HTMLElement, node: ProseMirrorNode, options: PaintOptions): void {
  const doc = dom.ownerDocument;
  dom.replaceChildren();
  applyImageSize(dom, node);

  const caption = readStringAttribute(node.attrs, 'caption');
  const alt = readStringAttribute(node.attrs, 'alt') ?? '';
  const fileId = readStringAttribute(node.attrs, 'fileId');
  const label = t(IMAGE_LABEL_KEY);
  const { resolveFile } = options;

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
    const image = doc.createElement('img');
    image.className = 'note-image__picture';
    image.alt = alt.length > 0 ? alt : label;
    image.setAttribute('loading', 'lazy');
    image.setAttribute('decoding', 'async');
    applyImageSource(image, fileId, options);
    dom.append(image);
  }

  if (caption !== null && caption.length > 0) {
    const figcaption = doc.createElement('figcaption');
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
    return {
      HTMLAttributes: {},
      resolveFile: undefined,
      blobCache: undefined,
      loadBlob: (fileId: string) => fetchAttachmentBlob(fileId),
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
    const options = this.options;
    const live =
      options.liveOptions ??
      createNoteNodeLiveOptions({
        resolveFile: options.resolveFile,
        blobCache: options.blobCache,
        loadBlob: options.loadBlob,
      });

    return ({ node }) => {
      const dom = document.createElement('figure');
      dom.className = 'note-image';
      dom.setAttribute('data-type', 'imageBlock');
      dom.setAttribute('role', 'group');
      dom.setAttribute('aria-label', t(IMAGE_LABEL_KEY));

      let generation = 0;
      let alive = true;
      let current = node;

      const paint = (updated: ProseMirrorNode): void => {
        current = updated;
        generation += 1;
        const token = generation;
        const values = live.values();
        paintImageBlock(dom, current, {
          resolveFile: values.resolveFile,
          blobCache: values.blobCache,
          loadBlob: values.loadBlob,
          isCurrent: () => alive && token === generation,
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
          alive = false;
          unsubscribe();
        },
        ignoreMutation: () => true,
      };
    };
  },
});
