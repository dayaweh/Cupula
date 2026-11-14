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
 *
 * **Cache de blobs (D4/D5, seção 2.10).** A rota responde `Cache-Control: private, no-store`, então
 * o editor injeta um `BlobUrlCache` (LRU de 50 entradas/100 MB). Com cache, o `src` da imagem é
 * uma URL `blob:` criada uma vez e reaproveitada em toda rolagem; sem cache (teste, uso isolado),
 * o `src` continua sendo a rota de arquivos. Nenhuma URL é revogada pelo node view: o cache é
 * compartilhado entre blocos e revoga tudo no desmonte do editor (`useBlobUrlCache`).
 */

export interface ImageBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  /** Metadados do anexo (nome/MIME/tamanho), injetados pela tela. */
  readonly resolveFile?: NoteFileResolver | undefined;
  /** Cache LRU de URLs `blob:` dos anexos; ausente mantém a rota direta. */
  readonly blobCache?: BlobUrlCache | undefined;
  /** Carrega o blob de um anexo; o padrão é `GET /api/v1/files/:id` nesta mesma origem. */
  readonly loadBlob?: ((fileId: string) => Promise<Blob>) | undefined;
  /**
   * Suporte estável das opções que mudam sem recriar o editor (metadados que chegam depois).
   * Sem ele, as opções acima valem só no primeiro render.
   */
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

const IMAGE_LABEL_KEY = 'editor.image.label';

/**
 * Blob do anexo pela rota real de arquivos (seção 2.10). `no-store` é exatamente o motivo de o
 * cache existir; falha é tratada por quem chama, que cai para o `src` direto.
 */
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

/** Aplica largura/altura relativas (10–100) como medidas de layout, nunca como cor. */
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
  /** Ainda é o desenho atual do bloco? Evita `src` atrasado depois de troca/desmonte. */
  readonly isCurrent: () => boolean;
}

/**
 * Preenche o `<img>` com a URL do cache (ou direto na rota, sem cache). A carga é assíncrona;
 * o token de `isCurrent` garante que uma resposta velha não sobrescreve o bloco atual.
 */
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
      // Falha de rede não deixa bloco quebrado: a rota direta ainda desenha a imagem (ou o
      // navegador mostra o estado de erro padrão).
      if (!isCurrent()) return;
      image.removeAttribute('data-loading');
      image.setAttribute('src', fileContentUrl(fileId));
    });
}

/** Desenha o conteúdo do bloco: imagem quando seguro, cartão em todo o resto. */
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
        // Lê os valores agora, não na criação do node view: o `resolveFile` pode ter mudado
        // desde o primeiro render (metadados do anexo chegaram depois).
        const values = live.values();
        paintImageBlock(dom, current, {
          resolveFile: values.resolveFile,
          blobCache: values.blobCache,
          loadBlob: values.loadBlob,
          isCurrent: () => alive && token === generation,
        });
      };

      paint(node);

      // A tela avisa quando os metadados mudaram; repintar é barato e não toca no documento
      // nem na seleção (o cursor continua onde estava).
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
          // As URLs `blob:` pertencem ao cache (compartilhado): quem revoga é o `dispose` do
          // desmonte do editor. Aqui só impedimos resposta atrasada de tocar num bloco morto.
          alive = false;
          unsubscribe();
        },
        // O bloco é atômico: nada dentro dele é conteúdo editável.
        ignoreMutation: () => true,
      };
    };
  },
});
