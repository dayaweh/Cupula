import type { EditorDoc, PageLinkTarget } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { createEmptyNoteDoc } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';
import type { NoteLinkTargetSearch } from './nodes/live-options.ts';
import { exactLinkTarget } from './nodes/wikilink.ts';

/*
 * Autocomplete do `[[ ]]` (contrato da fase 1, seções 2.5 e 5.1).
 *
 * Cobre o contrato do fluxo: `[[` abre as sugestões sem tirar o foco do editor, o filtro vem de
 * `searchLinkTargets`, `Enter` insere o `wikilink` com `pageId` e, sem resultado, o vínculo fica
 * pendente (sem `pageId`) para o domínio resolver na gravação. O último caso é o caminho do e2e:
 * digitar `[[título]]` inteiro resolve pela busca, sem escolher na lista.
 */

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

const PAGE_ID = blockId(9);
const TARGET: PageLinkTarget = { id: PAGE_ID, title: 'Projeto X', icon: '📌' };

function renderEditor(searchLinkTargets: NoteLinkTargetSearch) {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  render(
    <NoteEditor
      doc={createEmptyNoteDoc()}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
      searchLinkTargets={searchLinkTargets}
    />,
  );

  return { onSave, textbox: screen.getByRole('textbox') };
}

/** Último documento entregue ao autosave. */
function lastSaved(onSave: ReturnType<typeof vi.fn<(doc: EditorDoc) => void>>): EditorDoc {
  const saved = onSave.mock.calls.at(-1)?.[0];
  if (saved === undefined) throw new Error('onSave não foi chamado');
  return saved;
}

/** Primeiro `wikilink` do documento, onde os testes esperam que ele nasça. */
function firstWikilink(doc: EditorDoc): {
  readonly target: string | null;
  readonly pageId: string | null;
} | null {
  const paragraph = doc.content[0];
  if (paragraph?.type !== 'paragraph') return null;
  const node = paragraph.content?.[0];
  if (node?.type !== 'wikilink') return null;
  return { target: node.attrs.target, pageId: node.attrs.pageId ?? null };
}

// No user-event, `[` abre um descritor de tecla: um `[` literal se escreve `[[`.
const OPEN = '[[[[';

function exactSearch(targets: readonly PageLinkTarget[]): NoteLinkTargetSearch {
  return (term) =>
    Promise.resolve(
      term.trim().length === 0
        ? []
        : targets.filter((item) =>
            item.title.toLocaleLowerCase('pt-BR').includes(term.toLocaleLowerCase('pt-BR')),
          ),
    );
}

describe('autocomplete do [[ ]]', () => {
  it('digitar [[ abre a lista de sugestões e o foco continua no editor', async () => {
    const user = userEvent.setup();
    const search = vi.fn<NoteLinkTargetSearch>(exactSearch([TARGET]));
    const { textbox } = renderEditor(search);

    await user.click(textbox);
    await user.type(textbox, OPEN);

    const list = await screen.findByRole('listbox', { name: 'Sugestões de notas' });
    expect(list).toBeInTheDocument();
    expect(document.activeElement).toBe(textbox);

    await user.type(textbox, 'Proj');
    expect(await screen.findByRole('option', { name: /Projeto X/ })).toBeInTheDocument();
    expect(document.activeElement).toBe(textbox);
  });

  it('Enter na sugestão insere wikilink com pageId', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor(exactSearch([TARGET]));

    await user.click(textbox);
    await user.type(textbox, `${OPEN}Proj`);
    await screen.findByRole('option', { name: /Projeto X/ });
    await user.keyboard('{Enter}');

    expect(firstWikilink(lastSaved(onSave))).toEqual({
      target: 'Projeto X',
      pageId: PAGE_ID,
    });
    // O menu fechou porque a sequência `[[` saiu do texto.
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de notas' })).toBeNull();
    });
  });

  it('sem resultado oferece criar a nota e insere o vínculo pendente', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor(() => Promise.resolve([]));

    await user.click(textbox);
    await user.type(textbox, `${OPEN}Nota nova`);

    const create = await screen.findByRole('option', { name: /^Criar a nota "Nota nova"/ });
    expect(create).toBeInTheDocument();

    await user.keyboard('{Enter}');

    expect(firstWikilink(lastSaved(onSave))).toEqual({
      target: 'Nota nova',
      pageId: null,
    });
  });

  it('[[título]] digitado inteiro resolve o pageId pela busca', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor(exactSearch([TARGET]));

    await user.click(textbox);
    await user.type(textbox, `Veja ${OPEN}Projeto X]]`);

    await waitFor(() => {
      const paragraph = lastSaved(onSave).content[0];
      const link = paragraph?.type === 'paragraph' ? paragraph.content?.[1] : undefined;
      expect(link?.type).toBe('wikilink');
      if (link?.type === 'wikilink') {
        expect(link.attrs.target).toBe('Projeto X');
        expect(link.attrs.pageId).toBe(PAGE_ID);
      }
    });
  });

  it('Escape fecha a lista sem inserir nem perder o texto digitado', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor(exactSearch([TARGET]));

    await user.click(textbox);
    await user.type(textbox, `${OPEN}Proj`);
    await screen.findByRole('option', { name: /Projeto X/ });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: 'Sugestões de notas' })).toBeNull();
    });
    expect(textbox.textContent).toContain('[[Proj');
  });

  it('título ambíguo não resolve sozinho (fica pendente, como no domínio)', () => {
    const other: PageLinkTarget = { id: blockId(10), title: 'projeto x', icon: null };

    // Sem acento/caixa, um alvo só resolve.
    expect(exactLinkTarget([TARGET], 'projeto x')).toEqual(TARGET);
    // Duas páginas vivas com o mesmo título normalizado: nada de escolher "a primeira".
    expect(exactLinkTarget([TARGET, other], 'Projeto X')).toBeNull();
  });

  it('título hostil não vira wikilink (S11)', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor(() => Promise.resolve([]));

    await user.click(textbox);
    await user.type(textbox, `${OPEN}javascript:alert(1)]]`);

    const paragraph = lastSaved(onSave).content[0];
    expect(paragraph?.type).toBe('paragraph');
    if (paragraph?.type === 'paragraph') {
      expect(paragraph.content?.some((node) => node.type === 'wikilink')).toBe(false);
    }
    expect(textbox.textContent).toContain('[[javascript:alert(1)]]');
  });
});
