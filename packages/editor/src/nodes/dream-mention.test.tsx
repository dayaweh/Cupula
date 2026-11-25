import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions, isDocSupportedBySchema } from '../extensions.ts';
import { insertDreamMention } from '../person-mention-menu.tsx';
import { detectPersonMentionTrigger } from '../person-mention-menu.tsx';
import { dreamHref, isSafeDreamMentionTitle } from './dream-mention.ts';

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const DREAM_ID = blockId(4);

function emptyDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: blockId(1) } }],
  };
}

function mentionDoc(title = 'Casa de pedra'): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(1) },
        content: [
          { type: 'text', text: 'Quero ' },
          { type: 'dreamMention', attrs: { dreamId: DREAM_ID, title } },
          { type: 'text', text: '.' },
        ],
      },
    ],
  };
}

function mount(content: EditorDoc): Editor {
  const element = document.createElement('div');
  document.body.append(element);
  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(content), { emitUpdate: false });
  return editor;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('nó da menção de sonho', () => {
  it('entra no schema e sobrevive ao contrato', () => {
    const editor = mount(emptyDoc());
    expect(editor.schema.nodes['dreamMention']).toBeDefined();
    expect(isDocSupportedBySchema(mentionDoc(), editor.schema)).toBe(true);
  });

  it('insere o nó no lugar do gatilho, com dreamId e título', () => {
    const editor = mount(emptyDoc());
    editor.commands.insertContent('quero @Casa');
    const trigger = detectPersonMentionTrigger(editor);
    expect(trigger).not.toBeNull();
    if (trigger === null) return;

    expect(insertDreamMention(editor, trigger, { dreamId: DREAM_ID, title: 'Casa de pedra' })).toBe(
      true,
    );

    const paragraph = editor.getJSON().content[0];
    expect(paragraph?.type).toBe('paragraph');
    if (paragraph?.type === 'paragraph') {
      expect(paragraph.content).toEqual([
        { type: 'text', text: 'quero ' },
        {
          type: 'dreamMention',
          attrs: { dreamId: DREAM_ID, title: 'Casa de pedra' },
        },
      ]);
    }
  });

  it('mostra o título e abre o sonho', () => {
    mount(mentionDoc());

    const link = screen.getByRole('link', { name: 'Abrir o sonho Casa de pedra' });
    expect(link).toHaveAttribute('href', dreamHref(DREAM_ID));
    expect(link).toHaveTextContent('Casa de pedra');
    expect(link).toHaveAttribute('data-dream-id', DREAM_ID);
    expect(link).toHaveAttribute('data-type', 'dreamMention');
  });

  it('recusa título vazio, longo demais ou com marcação', () => {
    expect(isSafeDreamMentionTitle('Casa de pedra')).toBe(true);
    expect(isSafeDreamMentionTitle('   ')).toBe(false);
    expect(isSafeDreamMentionTitle('a'.repeat(121))).toBe(false);
    expect(isSafeDreamMentionTitle('Casa <de> pedra')).toBe(false);
    expect(isSafeDreamMentionTitle('Casa\u0000')).toBe(false);
  });
});
