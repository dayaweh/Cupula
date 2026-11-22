import type { EditorDoc } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import type * as ExtensionsModule from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';

vi.mock('./extensions.ts', async () => {
  const actual = await vi.importActual<typeof ExtensionsModule>('./extensions.ts');

  return {
    ...actual,
    createNoteExtensions: () => {
      throw new Error('extensão quebrada na criação');
    },
  };
});

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [{ type: 'paragraph', attrs: { blockId: blockId(1) } }],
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

describe('NoteEditor: falha na criação (QA-1-01)', () => {
  it('cai no estado de erro, avisa a tela e não salva', () => {
    const onSave = vi.fn<(doc: EditorDoc) => void>();
    const onError = vi.fn<(error: Error) => void>();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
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

      expect(screen.getByRole('alert')).toHaveTextContent(t('editor.loadError.title'));
      expect(onError).toHaveBeenCalledOnce();
      expect(screen.queryByRole('textbox')).toBeNull();
      expect(onSave).not.toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });
});
