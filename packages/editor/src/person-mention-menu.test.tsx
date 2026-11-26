import type { EditorDoc, PersonMentionResolved, PersonMentionTarget } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';
import type { NoteDreamMentionTarget, NoteMentionTargetSearch } from './nodes/live-options.ts';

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

const DREAM: NoteDreamMentionTarget = {
  id: blockId(12),
  title: 'Casa de pedra',
  thumbFileId: null,
};

const DREAM_WITH_THUMB: NoteDreamMentionTarget = {
  id: blockId(13),
  title: 'Aurora na Patagônia',
  thumbFileId: blockId(14),
};

interface RenderOptions {
  readonly search?: NoteMentionTargetSearch;
  readonly searchDreams?: (
    term: string,
    signal?: AbortSignal,
  ) => Promise<readonly NoteDreamMentionTarget[]>;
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
      {...(options.searchDreams === undefined
        ? {}
        : { searchDreamMentionTargets: options.searchDreams })}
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

function dreamMentionOf(doc: EditorDoc): { dreamId: string; title: string } | null {
  const paragraph = doc.content[0];
  if (paragraph?.type !== 'paragraph') return null;
  const node = paragraph.content?.find((item) => item.type === 'dreamMention');
  if (node?.type !== 'dreamMention') return null;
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

describe('autocomplete da menção de sonho no mesmo @', () => {
  it('mostra o grupo Sonhos abaixo de Pessoas, com miniatura e título', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor({
      search: () => Promise.resolve([HELENA]),
      searchDreams: () => Promise.resolve([DREAM_WITH_THUMB]),
    });

    await user.click(textbox);
    await user.type(textbox, '@a');

    const groups = await screen.findAllByRole('group');
    expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Pessoas', 'Sonhos']);
    const dreams = screen.getByRole('group', { name: 'Sonhos' });
    expect(dreams).toHaveTextContent('Aurora na Patagônia');
    const thumb = dreams.querySelector('img');
    expect(thumb).toHaveAttribute('src', `/api/v1/files/${DREAM_WITH_THUMB.thumbFileId}`);
  });

  it('consulta as duas buscas com o mesmo termo digitado', async () => {
    const user = userEvent.setup();
    const search = vi.fn<NoteMentionTargetSearch>(() => Promise.resolve([]));
    const searchDreams = vi.fn(() => Promise.resolve<readonly NoteDreamMentionTarget[]>([]));
    const { textbox } = renderEditor({ search, searchDreams });

    await user.click(textbox);
    await user.type(textbox, '@Casa');

    await waitFor(() => {
      expect(searchDreams).toHaveBeenLastCalledWith('Casa', expect.anything());
    });
    expect(search).toHaveBeenLastCalledWith('Casa', expect.anything());
  });

  it('Enter insere o chip do sonho escolhido', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor({
      search: () => Promise.resolve([]),
      searchDreams: () => Promise.resolve([DREAM]),
    });

    await user.click(textbox);
    await user.type(textbox, '@Casa');
    await screen.findByRole('option', { name: /Casa de pedra/ });
    await user.keyboard('{Enter}');

    expect(dreamMentionOf(lastSaved(onSave))).toEqual({
      dreamId: DREAM.id,
      title: 'Casa de pedra',
    });
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões' })).toBeNull();
    });
  });

  it('chama o listbox de "Sugestões" quando há grupos além de pessoas', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor({
      search: () => Promise.resolve([HELENA]),
      searchDreams: () => Promise.resolve([DREAM]),
    });

    await user.click(textbox);
    await user.type(textbox, '@a');

    const list = await screen.findByRole('listbox', { name: 'Sugestões' });
    expect(within(list).getByRole('group', { name: 'Pessoas' })).toBeVisible();
    expect(within(list).getByRole('group', { name: 'Sonhos' })).toBeVisible();
  });

  it('as setas atravessam pessoas e sonhos e Tab insere o sonho', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor({
      search: () => Promise.resolve([HELENA]),
      searchDreams: () => Promise.resolve([DREAM]),
    });

    await user.click(textbox);
    await user.type(textbox, '@a');
    await screen.findByRole('option', { name: /Helena Prado/ });
    await user.keyboard('{ArrowDown}');
    expect(await screen.findByRole('option', { name: /Casa de pedra/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{Tab}');

    expect(dreamMentionOf(lastSaved(onSave))?.dreamId).toBe(DREAM.id);
  });

  it('só lista os sonhos que a busca do escopo da nota devolveu', async () => {
    const user = userEvent.setup();
    const searchDreams = vi.fn(() => Promise.resolve<readonly NoteDreamMentionTarget[]>([DREAM]));
    const { textbox } = renderEditor({ searchDreams });

    await user.click(textbox);
    await user.type(textbox, '@Casa');

    const dreams = await screen.findByRole('group', { name: 'Sonhos' });
    expect(dreams).toHaveTextContent('Casa de pedra');
    expect(screen.queryByText('Sonho de outra cúpula')).toBeNull();
  });

  it('sem busca de sonhos injetada, o grupo Sonhos não aparece', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor({ search: () => Promise.resolve([HELENA]) });

    await user.click(textbox);
    await user.type(textbox, '@Hel');
    await screen.findByRole('option', { name: /Helena Prado/ });

    expect(screen.queryByRole('group', { name: 'Sonhos' })).toBeNull();
  });
});
