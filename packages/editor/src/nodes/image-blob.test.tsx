import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';
import { BlobUrlCache } from '../media/blob-cache.ts';
import { NoteEditor } from '../note-editor.tsx';
import type { NoteFileInfo } from './file-info.ts';

/*
 * Ligação do cache de blobs (D4) ao node view da imagem (D5, contrato § 2.10).
 *
 * Sem cache, o `src` continua sendo a rota de arquivos (comportamento de D2). Com cache, o blob é
 * buscado uma vez, vira URL `blob:` reaproveitada e a URL é revogada quando o editor desmonta.
 */

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const FILE_ID = blockId(2);

const IMAGE_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    { type: 'imageBlock', attrs: { blockId: blockId(1), fileId: FILE_ID, alt: 'Foto' } },
    { type: 'paragraph', attrs: { blockId: blockId(3) } },
  ],
};

const FILE_INFO: NoteFileInfo = { name: 'foto.png', mime: 'image/png', size: 10 };

function resolveFile(fileId: string): NoteFileInfo | null {
  return fileId === FILE_ID ? FILE_INFO : null;
}

const editors: Editor[] = [];

function mount(content: EditorDoc, options: NoteExtensionsOptions = {}): HTMLElement {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(options),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(content), { emitUpdate: false });

  return element;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('cache de blobs da imagem (D5)', () => {
  it('usa a URL do cache, sem pedir o anexo de novo', () => {
    const cache = new BlobUrlCache({
      createObjectURL: () => 'blob:cache/1',
      revokeObjectURL: () => undefined,
    });
    cache.set(FILE_ID, new Blob(['x']));

    const loadBlob = vi.fn(() => Promise.resolve(new Blob(['x'])));
    const element = mount(IMAGE_DOC, { resolveFile, blobCache: cache, loadBlob });

    const image = element.querySelector('img');
    expect(image?.getAttribute('src')).toBe('blob:cache/1');
    expect(loadBlob).not.toHaveBeenCalled();
  });

  it('carrega o blob quando o cache está vazio e aplica a URL no <img>', async () => {
    const cache = new BlobUrlCache({
      createObjectURL: () => 'blob:cache/2',
      revokeObjectURL: () => undefined,
    });
    const loadBlob = vi.fn(() => Promise.resolve(new Blob(['x'])));

    const element = mount(IMAGE_DOC, { resolveFile, blobCache: cache, loadBlob });
    const image = element.querySelector('img');
    expect(image).not.toBeNull();

    await waitFor(() => {
      expect(image?.getAttribute('src')).toBe('blob:cache/2');
    });
    expect(loadBlob).toHaveBeenCalledTimes(1);
    expect(image?.hasAttribute('data-loading')).toBe(false);
  });

  it('falha ao carregar o blob cai para a rota direta, sem bloco quebrado', async () => {
    const cache = new BlobUrlCache({
      createObjectURL: () => 'blob:cache/3',
      revokeObjectURL: () => undefined,
    });
    const loadBlob = vi.fn(() => Promise.reject(new Error('rede caiu')));

    const element = mount(IMAGE_DOC, { resolveFile, blobCache: cache, loadBlob });

    await waitFor(() => {
      expect(element.querySelector('img')?.getAttribute('src')).toBe(`/api/v1/files/${FILE_ID}`);
    });
  });

  it('o editor revoga as URLs do cache ao desmontar', async () => {
    const createObjectURL = vi.fn<() => string>(() => 'blob:test/desmonte');
    const revokeObjectURL = vi.fn<(url: string) => void>();
    const createDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const revokeDescriptor = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });

    const blob = new Blob(['x'], { type: 'image/png' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          blob: () => Promise.resolve(blob),
        }),
      ),
    );

    try {
      const view = render(
        <NoteEditor
          doc={IMAGE_DOC}
          revision={1}
          onSave={() => undefined}
          onUpload={() => undefined}
          resolveFile={resolveFile}
          labelledBy="titulo-da-nota"
        />,
      );

      await screen.findByRole('img', { name: 'Foto' });
      await waitFor(() => {
        expect(createObjectURL).toHaveBeenCalled();
      });

      view.unmount();

      expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/desmonte');
    } finally {
      if (createDescriptor === undefined) {
        Reflect.deleteProperty(URL, 'createObjectURL');
      } else {
        Object.defineProperty(URL, 'createObjectURL', createDescriptor);
      }

      if (revokeDescriptor === undefined) {
        Reflect.deleteProperty(URL, 'revokeObjectURL');
      } else {
        Object.defineProperty(URL, 'revokeObjectURL', revokeDescriptor);
      }
    }
  });
});
