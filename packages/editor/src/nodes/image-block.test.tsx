import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';
import type { NoteFileInfo } from './file-info.ts';

/*
 * Bloco `imageBlock` (D2): o documento guarda `fileId`, nunca `src`; a URL é montada no front.
 * SVG nunca vira `<img>` (S7/6.3): sem metadados, MIME desconhecido ou SVG, o bloco é cartão.
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const FILE_ID = blockId(2);

function imageDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'imageBlock',
        attrs: {
          blockId: blockId(1),
          fileId: FILE_ID,
          alt: 'Gráfico de vendas',
          caption: 'Vendas do mês',
          width: 50,
          height: 40,
        },
      },
      { type: 'paragraph', attrs: { blockId: blockId(3) } },
    ],
  };
}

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

function resolverFor(mime: string): NoteExtensionsOptions['resolveFile'] {
  const info: NoteFileInfo = { name: 'vendas.png', mime, size: 2048 };
  return (fileId) => (fileId === FILE_ID ? info : null);
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('imageBlock (D2)', () => {
  it('imagem raster vira <img> apontando para a rota de arquivos, com alt e medidas', () => {
    const element = mount(imageDoc(), { resolveFile: resolverFor('image/png') });

    const image = element.querySelector('img');
    expect(image).not.toBeNull();
    expect(image?.getAttribute('src')).toBe(`/api/v1/files/${FILE_ID}`);
    expect(image?.getAttribute('alt')).toBe('Gráfico de vendas');
    expect(image?.getAttribute('loading')).toBe('lazy');
    expect(image?.getAttribute('decoding')).toBe('async');
    expect(screen.getByText('Vendas do mês')).toBeInTheDocument();

    const figure = element.querySelector<HTMLElement>('figure.note-image');
    expect(figure?.style.getPropertyValue('--note-image-width')).toBe('50%');
  });

  it('SVG nunca vira <img>: mostra o cartão de download', () => {
    const element = mount(imageDoc(), { resolveFile: resolverFor('image/svg+xml') });

    expect(element.querySelector('img')).toBeNull();
    expect(screen.getByRole('group', { name: 'Imagem' })).toBeInTheDocument();
    expect(screen.getByText('SVG fica como download por segurança')).toBeInTheDocument();

    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', `/api/v1/files/${FILE_ID}`);
  });

  it('sem metadados do anexo, também não inventa <img>', () => {
    const element = mount(imageDoc());

    expect(element.querySelector('img')).toBeNull();
    expect(screen.getByText('Imagem fora do documento')).toBeInTheDocument();
  });

  it('MIME fora da lista raster (HTML disfarçado) fica como cartão', () => {
    const element = mount(imageDoc(), { resolveFile: resolverFor('text/html') });

    expect(element.querySelector('img')).toBeNull();
    expect(screen.getByText('Imagem fora do documento')).toBeInTheDocument();
  });
});
