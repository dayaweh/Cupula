import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type * as ExtensionsModule from './extensions.ts';
import type { NoteExtensionsOptions } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';

/*
 * Falha ao carregar uma nota (QA-1-01).
 *
 * O erro do `appendTransaction` do Toggle derrubava o editor **e** deixava o autosave gravar um
 * documento vazio por cima do conteúdo salvo. Este arquivo força a falha na carga (extensão
 * extra que lança no primeiro `docChanged` de um documento com Toggle) e exige o contrato novo:
 * estado de erro visível, erro exposto por `onError` e nenhum `onSave`.
 */

vi.mock('./extensions.ts', async () => {
  const actual = await vi.importActual<typeof ExtensionsModule>('./extensions.ts');
  const { Extension } = await import('@tiptap/core');
  const { Plugin } = await import('@tiptap/pm/state');

  const failingLoad = Extension.create({
    name: 'falhaDeCargaParaTeste',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          appendTransaction: (transactions, _oldState, newState) => {
            if (!transactions.some((transaction) => transaction.docChanged)) return null;
            // Reproduz o defeito do QA-1-01: só o documento com Toggle derruba a carga. A
            // transação assíncrona que cria os `blockId` do documento vazio segue normal.
            const hasDetails = (): boolean => {
              let found = false;
              newState.doc.descendants((node) => {
                if (node.type.name === 'details') found = true;
                return !found;
              });
              return found;
            };
            if (!hasDetails()) return null;
            throw new RangeError('Position 21 outside of fragment (<paragraph>)');
          },
        }),
      ];
    },
  });

  return {
    ...actual,
    createNoteExtensions: (options?: NoteExtensionsOptions) => [
      ...actual.createNoteExtensions(options),
      failingLoad,
    ],
  };
});

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'heading',
      attrs: { blockId: blockId(1), level: 1 },
      content: [{ type: 'text', text: 'Título do documento' }],
    },
    {
      type: 'details',
      attrs: { blockId: blockId(2), open: false },
      content: [
        { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo do toggle' }] },
        {
          type: 'detailsContent',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: blockId(3) },
              content: [{ type: 'text', text: 'Conteúdo escondido.' }],
            },
          ],
        },
      ],
    },
  ],
};

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

beforeAll(() => {
  Range.prototype.getClientRects = emptyRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  Element.prototype.getClientRects = emptyRectList;
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
  document.elementFromPoint = () => null;
});

describe('NoteEditor: documento que não carrega (QA-1-01)', () => {
  it('expõe o erro por onError, mostra o estado de erro e nunca chama onSave', async () => {
    const onSave = vi.fn<(doc: EditorDoc) => void>();
    const onError = vi.fn<(error: Error) => void>();

    render(
      <NoteEditor
        doc={DOC}
        revision={1}
        onSave={onSave}
        onUpload={() => undefined}
        onError={onError}
        labelledBy="titulo-da-nota"
      />,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(t('editor.loadError.title'));
    expect(alert).toHaveTextContent(t('editor.loadError.description'));

    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);

    // O erro não vira gravação: nada de documento vazio no servidor.
    await waitFor(() => {
      expect(screen.queryByRole('textbox')).toBeNull();
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it('o documento de erro continua válido para a tela não apagar a nota', () => {
    expect(editorDocSchema.safeParse(DOC).success).toBe(true);
  });
});
