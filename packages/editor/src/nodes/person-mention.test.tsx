import type { EditorDoc, PersonMentionResolved } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { act, fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';
import { detectPersonMentionTrigger, insertPersonMention } from '../person-mention-menu.tsx';
import { personHref, personInitials } from './person-mention.ts';

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const PERSON_ID = blockId(3);

function emptyDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: blockId(1) } }],
  };
}

function mentionDoc(name = 'Helena Prado'): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(1) },
        content: [
          { type: 'text', text: 'Almocei com ' },
          { type: 'personMention', attrs: { personId: PERSON_ID, name } },
          { type: 'text', text: '.' },
        ],
      },
    ],
  };
}

function mount(content: EditorDoc, options: NoteExtensionsOptions = {}): Editor {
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

  return editor;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

function alive(overrides: Partial<PersonMentionResolved> = {}): PersonMentionResolved {
  return {
    personId: PERSON_ID,
    name: 'Helena Prado',
    photoFileId: null,
    deleted: false,
    ...overrides,
  };
}

describe('gatilho da menção de pessoa', () => {
  it('abre no começo do bloco e depois de espaço ou pontuação de abertura', () => {
    const editor = mount(emptyDoc());
    editor.commands.insertContent('@');
    expect(detectPersonMentionTrigger(editor)).toEqual({ from: 1, to: 2, query: '' });

    editor.commands.insertContent('Hel');
    expect(detectPersonMentionTrigger(editor)).toMatchObject({ query: 'Hel' });

    for (const prefix of ['almocei com ', '(', '[', '—', '"']) {
      const other = mount(emptyDoc());
      other.commands.insertContent(`${prefix}@Hel`);
      expect(detectPersonMentionTrigger(other), prefix).toMatchObject({ query: 'Hel' });
    }
  });

  it('não abre dentro de e-mail nem no meio de uma palavra', () => {
    const email = mount(emptyDoc());
    email.commands.insertContent('helena@exemplo.test');
    expect(detectPersonMentionTrigger(email)).toBeNull();

    const word = mount(emptyDoc());
    word.commands.insertContent('arroba@');
    expect(detectPersonMentionTrigger(word)).toBeNull();
  });

  it('não abre em bloco de código', () => {
    const editor = mount(emptyDoc());
    editor.chain().focus().setCodeBlock().insertContent('@Hel').run();
    expect(detectPersonMentionTrigger(editor)).toBeNull();
  });

  it('insere o nó no lugar do gatilho e deixa o cursor depois dele', () => {
    const editor = mount(emptyDoc());
    editor.commands.insertContent('almocei com @Hel');
    const trigger = detectPersonMentionTrigger(editor);
    expect(trigger).not.toBeNull();
    if (trigger === null) return;

    expect(
      insertPersonMention(editor, trigger, { personId: PERSON_ID, name: 'Helena Prado' }),
    ).toBe(true);

    const paragraph = editor.getJSON().content[0];
    expect(paragraph?.type).toBe('paragraph');
    if (paragraph?.type === 'paragraph') {
      expect(paragraph.content).toEqual([
        { type: 'text', text: 'almocei com ' },
        {
          type: 'personMention',
          attrs: { personId: PERSON_ID, name: 'Helena Prado' },
        },
      ]);
    }
    expect(editor.state.selection.from).toBe(13 + 1);
  });
});

describe('chip da menção de pessoa', () => {
  it('mostra o nome e abre a pessoa', () => {
    mount(mentionDoc());

    const link = screen.getByRole('link', { name: 'Abrir Helena Prado' });
    expect(link).toHaveAttribute('href', personHref(PERSON_ID));
    expect(link).toHaveTextContent('Helena Prado');
    expect(link).toHaveAttribute('data-person-id', PERSON_ID);
  });

  it('usa a foto quando existe e as iniciais quando não existe', () => {
    mount(mentionDoc(), {
      resolveMention: () => alive({ photoFileId: blockId(9) }),
    });

    const photo = document.querySelector('.note-person-mention__avatar img');
    expect(photo).toHaveAttribute('src', `/api/v1/files/${blockId(9)}`);

    document.body.replaceChildren();
    editors.splice(0).forEach((editor) => {
      editor.destroy();
    });
    mount(mentionDoc('Tomás Reis'));
    expect(screen.getByText('TR')).toHaveAttribute('aria-hidden', 'true');
  });

  it('pessoa apagada vira texto comum, sem link', () => {
    mount(mentionDoc(), {
      resolveMention: () => alive({ deleted: true }),
    });

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Helena Prado')).toBeInTheDocument();
    expect(screen.getByText('Helena Prado')).not.toHaveAttribute('href');
  });

  it('clique no chip abre a pessoa pela tela sem sair da nota', () => {
    const onOpenPerson = vi.fn<(personId: string) => void>();
    mount(mentionDoc(), { onOpenPerson });

    const link = screen.getByRole('link', { name: 'Abrir Helena Prado' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);

    expect(onOpenPerson).toHaveBeenCalledWith(PERSON_ID);
    expect(event.defaultPrevented).toBe(true);
  });

  it('iniciais têm duas letras do nome', () => {
    expect(personInitials('Helena Prado')).toBe('HP');
    expect(personInitials('Helena')).toBe('HE');
    expect(personInitials('  ')).toBe('');
  });
});

describe('reconciliação da menção no editor', () => {
  it('pinta de novo quando a tela avisa que a resolução mudou', () => {
    let resolved: PersonMentionResolved | null = null;
    const listeners = new Set<() => void>();
    const liveOptions = {
      values: () => ({ resolveMention: () => resolved }),
      update: () => undefined,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      notify: () => {
        for (const listener of listeners) listener();
      },
    };
    mount(mentionDoc(), { liveOptions });
    expect(screen.getByRole('link', { name: 'Abrir Helena Prado' })).toBeInTheDocument();

    act(() => {
      resolved = alive({ name: 'Helena Souza', deleted: true });
      for (const listener of listeners) listener();
    });

    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Helena Souza')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Helena Souza'));
    expect(screen.queryByRole('link')).toBeNull();
  });
});
