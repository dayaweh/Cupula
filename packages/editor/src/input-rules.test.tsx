import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';

/*
 * Markdown ao digitar (contrato da fase 1, seções 7.5 e 9.4/D3).
 *
 * Cada caso digita a sintaxe num editor novo e confere o nó que ficou no documento salvo. A saída
 * passa por `editorDocSchema` em `lastSaved`, então uma regra que criasse atributo fora do
 * contrato também falharia aqui.
 */

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function renderEditor() {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  render(
    <NoteEditor
      doc={createEmptyNoteDoc()}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
    />,
  );

  return { onSave, textbox: screen.getByRole('textbox') };
}

function lastSaved(onSave: ReturnType<typeof vi.fn<(doc: EditorDoc) => void>>): EditorDoc {
  const saved = onSave.mock.calls.at(-1)?.[0];
  expect(saved).toBeDefined();
  if (saved === undefined) throw new Error('onSave não foi chamado');
  expect(editorDocSchema.safeParse(saved).success).toBe(true);
  return saved;
}

interface MarkdownCase {
  readonly name: string;
  /** Texto digitado; `[[` é a forma de digitar um `[` literal no user-event. */
  readonly typed: string;
  readonly check: (doc: EditorDoc) => void;
}

const CASES: readonly MarkdownCase[] = [
  {
    name: '# vira título 1',
    typed: '# ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('heading');
      if (first?.type === 'heading') expect(first.attrs.level).toBe(1);
    },
  },
  {
    name: '## vira título 2',
    typed: '## ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('heading');
      if (first?.type === 'heading') expect(first.attrs.level).toBe(2);
    },
  },
  {
    name: '### vira título 3',
    typed: '### ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('heading');
      if (first?.type === 'heading') expect(first.attrs.level).toBe(3);
    },
  },
  {
    name: '- vira lista',
    typed: '- ',
    check: (doc) => {
      expect(doc.content[0]?.type).toBe('bulletList');
    },
  },
  {
    name: '* vira lista',
    typed: '* ',
    check: (doc) => {
      expect(doc.content[0]?.type).toBe('bulletList');
    },
  },
  {
    name: '1. vira lista numerada',
    typed: '1. ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('orderedList');
      if (first?.type === 'orderedList') expect(first.attrs.start).toBe(1);
    },
  },
  {
    name: '[] vira checklist desmarcada',
    typed: '[[] ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('taskList');
      if (first?.type === 'taskList') {
        expect(first.content[0]?.type).toBe('taskItem');
        expect(first.content[0]?.attrs.checked).toBe(false);
      }
    },
  },
  {
    name: '[x] vira checklist marcada',
    typed: '[[x] ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('taskList');
      if (first?.type === 'taskList') expect(first.content[0]?.attrs.checked).toBe(true);
    },
  },
  {
    name: '> vira citação',
    typed: '> ',
    check: (doc) => {
      expect(doc.content[0]?.type).toBe('blockquote');
    },
  },
  {
    name: '``` vira bloco de código',
    typed: '``` ',
    check: (doc) => {
      expect(doc.content[0]?.type).toBe('codeBlock');
    },
  },
  {
    name: '```ts vira bloco de código com linguagem',
    typed: '```ts ',
    check: (doc) => {
      const first = doc.content[0];
      expect(first?.type).toBe('codeBlock');
      if (first?.type === 'codeBlock') expect(first.attrs.language).toBe('ts');
    },
  },
  {
    name: '--- vira divisor',
    typed: '---',
    check: (doc) => {
      expect(doc.content.map((block) => block.type)).toContain('horizontalRule');
    },
  },
];

describe('markdown ao digitar (D3)', () => {
  it.each(CASES)('$name', async ({ typed, check }) => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor();

    await user.click(textbox);
    await user.type(textbox, typed);

    check(lastSaved(onSave));
  });
});
