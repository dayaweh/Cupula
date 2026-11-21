import type { EditorDoc, PersonMentionResolved, PersonMentionTarget } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';
import type { NoteMentionTargetSearch } from './nodes/live-options.ts';

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const HELENA: PersonMentionTarget = {
  id: blockId(9),
  name: 'Helena Prado',
  nickname: 'Lena',
  photoFileId: null,
};

const TOMAS: PersonMentionTarget = {
  id: blockId(10),
  name: 'Tomás Reis',
  nickname: null,
  photoFileId: null,
};

interface RenderOptions {
  readonly search?: NoteMentionTargetSearch;
  readonly onOpenPerson?: (personId: string) => void;
  readonly onCreatePerson?: (
    name: string,
    onCreated: (person: PersonMentionTarget) => void,
  ) => void;
  readonly resolveMention?: (personId: string) => PersonMentionResolved | null;
}

function renderEditor(options: RenderOptions = {}) {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  render(
    <NoteEditor
      doc={createEmptyNoteDoc()}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
      searchMentionTargets={options.search ?? (() => Promise.resolve([]))}
      {...(options.onOpenPerson === undefined ? {} : { onOpenPerson: options.onOpenPerson })}
      {...(options.onCreatePerson === undefined ? {} : { onCreatePerson: options.onCreatePerson })}
      {...(options.resolveMention === undefined ? {} : { resolveMention: options.resolveMention })}
    />,
  );

  return { onSave, textbox: screen.getByRole('textbox') };
}

function lastSaved(onSave: ReturnType<typeof vi.fn<(doc: EditorDoc) => void>>): EditorDoc {
  const saved = onSave.mock.calls.at(-1)?.[0];
  if (saved === undefined) throw new Error('onSave não foi chamado');
  return saved;
}

function mentionOf(doc: EditorDoc): { personId: string; name: string } | null {
  const paragraph = doc.content[0];
  if (paragraph?.type !== 'paragraph') return null;
  const node = paragraph.content?.find((item) => item.type === 'personMention');
  if (node?.type !== 'personMention') return null;
  return node.attrs;
}

function searchOf(targets: readonly PersonMentionTarget[]): NoteMentionTargetSearch {
  return (term) =>
    Promise.resolve(
      targets.filter((item) =>
        `${item.name} ${item.nickname ?? ''}`
          .toLocaleLowerCase('pt-BR')
          .includes(term.trim().toLocaleLowerCase('pt-BR')),
      ),
    );
}

describe('autocomplete da menção de pessoa', () => {
  it('digitar @ abre a lista e filtra por nome ou apelido sem tirar o foco', async () => {
    const user = userEvent.setup();
    const search = vi.fn<NoteMentionTargetSearch>(searchOf([HELENA, TOMAS]));
    const { textbox } = renderEditor({ search });

    await user.click(textbox);
    await user.type(textbox, '@Lena');

    const list = await screen.findByRole('listbox', { name: 'Sugestões de pessoas' });
    expect(list).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /Helena Prado/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Tomás Reis/ })).toBeNull();
    expect(search).toHaveBeenLastCalledWith('Lena', expect.anything());
    expect(document.activeElement).toBe(textbox);
  });

  it('Enter insere o chip com a pessoa escolhida', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor({ search: searchOf([HELENA, TOMAS]) });

    await user.click(textbox);
    await user.type(textbox, '@Hel');
    await screen.findByRole('option', { name: /Helena Prado/ });
    await user.keyboard('{Enter}');

    expect(mentionOf(lastSaved(onSave))).toEqual({
      personId: HELENA.id,
      name: 'Helena Prado',
    });
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de pessoas' })).toBeNull();
    });
  });

  it('setas escolhem entre as pessoas e Tab insere', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor({ search: searchOf([HELENA, TOMAS]) });

    await user.click(textbox);
    await user.type(textbox, '@');
    await user.type(textbox, 'e');
    await screen.findByRole('option', { name: /Helena Prado/ });
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('option', { name: /Tomás Reis/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Tab}');

    expect(mentionOf(lastSaved(onSave))?.personId).toBe(TOMAS.id);
  });

  it('Escape fecha sem inserir e mantém o texto digitado', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor({ search: searchOf([HELENA]) });

    await user.click(textbox);
    await user.type(textbox, '@Hel');
    await screen.findByRole('option', { name: /Helena Prado/ });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de pessoas' })).toBeNull();
    });
    expect(textbox.textContent).toContain('@Hel');
  });

  it('sem resultado oferece criar a pessoa e insere o chip ao criar', async () => {
    const user = userEvent.setup();
    const created: PersonMentionTarget = {
      id: blockId(11),
      name: 'Zeca',
      nickname: null,
      photoFileId: null,
    };
    const onCreatePerson = vi.fn(
      (_name: string, onCreated: (person: PersonMentionTarget) => void) => {
        onCreated(created);
      },
    );
    const { onSave, textbox } = renderEditor({
      search: () => Promise.resolve([]),
      onCreatePerson,
    });

    await user.click(textbox);
    await user.type(textbox, '@Zeca');

    const create = await screen.findByRole('option', { name: /^Criar pessoa "Zeca"/ });
    expect(create).toHaveAttribute('aria-selected', 'true');

    await user.keyboard('{Enter}');

    expect(onCreatePerson).toHaveBeenCalledWith('Zeca', expect.any(Function));
    expect(mentionOf(lastSaved(onSave))).toEqual({ personId: created.id, name: 'Zeca' });
  });

  it('sem onCreatePerson, o convite a criar não aparece', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor({ search: () => Promise.resolve([]) });

    await user.click(textbox);
    await user.type(textbox, '@Zeca');

    await waitFor(() => {
      expect(screen.queryByRole('option', { name: /Criar pessoa/ })).toBeNull();
    });
  });

  it('@ dentro de e-mail não abre a lista', async () => {
    const user = userEvent.setup();
    const search = vi.fn<NoteMentionTargetSearch>(searchOf([HELENA]));
    const { textbox } = renderEditor({ search });

    await user.click(textbox);
    await user.type(textbox, 'helena@exemplo');

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de pessoas' })).toBeNull();
    });
    expect(search).not.toHaveBeenCalled();
  });

  it('sem busca injetada a menção não é oferecida', async () => {
    const user = userEvent.setup();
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
    const textbox = screen.getByRole('textbox');
    await user.click(textbox);
    await user.type(textbox, '@Hel');

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de pessoas' })).toBeNull();
    });
  });
});
