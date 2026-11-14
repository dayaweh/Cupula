import type { EditorDoc } from '@cupula/contracts';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { NoteEditor } from '../note-editor.tsx';

/*
 * Bloco `databaseBlock` (D2): só a configuração mora no documento; as linhas chegam por API
 * (B4/E). O editor mostra um placeholder acessível com título e visão em texto (seções 2.3 e 7.5).
 *
 * O node view é React, então o teste monta o `NoteEditor` de verdade: o `EditorContent` é quem
 * dá o portal usado pelo `ReactNodeViewRenderer`.
 */

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function databaseDoc(attrs: {
  readonly title?: string;
  readonly view: 'table' | 'list' | 'gallery' | 'board';
}): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'databaseBlock',
        attrs: {
          blockId: blockId(1),
          view: attrs.view,
          title: attrs.title,
          groupField: null,
          sortField: null,
          sortDir: 'asc',
        },
      },
      { type: 'paragraph', attrs: { blockId: blockId(2) } },
    ],
  };
}

function mount(content: EditorDoc): void {
  render(
    <NoteEditor
      doc={content}
      revision={1}
      onSave={() => undefined}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
    />,
  );
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('databaseBlock (D2)', () => {
  it('mostra placeholder acessível com título e visão em texto', async () => {
    mount(databaseDoc({ title: 'Tarefas', view: 'board' }));

    const group = await screen.findByRole('group', { name: 'Banco de dados' });
    expect(group).toHaveAttribute('data-view', 'board');
    expect(group).toHaveTextContent('Tarefas');
    expect(group).toHaveTextContent('Quadro');
    expect(group).toHaveTextContent('As linhas aparecem quando a base carregar.');
  });

  it('sem título usa rótulo neutro, nunca vazio', async () => {
    mount(databaseDoc({ view: 'gallery' }));

    const group = await screen.findByRole('group', { name: 'Banco de dados' });
    expect(group).toHaveTextContent('Banco de dados sem título');
    expect(group).toHaveTextContent('Galeria');
  });
});
