import type { EditorDoc } from '@cupula/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

const LAZY_TIMEOUT = 10_000;

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function docWithMention(
  api: FakeApi,
  personId: string,
  name: string,
  before = 'Almocei com ',
): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [
          { type: 'text', text: before },
          { type: 'personMention', attrs: { personId, name } },
          { type: 'text', text: '.' },
        ],
      },
    ],
  };
}

function mentionsIn(doc: unknown): { personId: string; name: string }[] {
  const found: { personId: string; name: string }[] = [];
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (node['type'] === 'personMention') {
      const attrs = node['attrs'];
      if (
        isRecord(attrs) &&
        typeof attrs['personId'] === 'string' &&
        typeof attrs['name'] === 'string'
      ) {
        found.push({ personId: attrs['personId'], name: attrs['name'] });
      }
    }
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };
  visit(doc);
  return found;
}

function dreamMentionsIn(doc: unknown): { dreamId: string; title: string }[] {
  const found: { dreamId: string; title: string }[] = [];
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (node['type'] === 'dreamMention') {
      const attrs = node['attrs'];
      if (
        isRecord(attrs) &&
        typeof attrs['dreamId'] === 'string' &&
        typeof attrs['title'] === 'string'
      ) {
        found.push({ dreamId: attrs['dreamId'], title: attrs['title'] });
      }
    }
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };
  visit(doc);
  return found;
}

function savedDoc(api: FakeApi, pageId: string): EditorDoc | null {
  const body = api.callsTo('PATCH', `/pages/${pageId}/content`).at(-1)?.body;
  if (!isRecord(body)) return null;
  const doc = body['doc'];
  return doc as EditorDoc;
}

async function openNote(api: FakeApi, pageId: string, title: string) {
  const view = renderApp(`/anotacoes/${pageId}`, { api });
  const label = await screen.findByRole(
    'textbox',
    { name: 'Título da nota' },
    { timeout: LAZY_TIMEOUT },
  );
  expect(label).toHaveValue(title);
  return { ...view, editor: screen.getByRole('textbox', { name: title }) };
}

describe('menção de pessoa na nota', () => {
  it('digitar @ abre a lista e filtra por nome ou apelido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addPerson('Helena Prado', { nickname: 'Lena' });
    api.addPerson('Tomás Reis');
    const page = api.addPage('Notas da Helena');
    const { editor } = await openNote(api, page.id, 'Notas da Helena');

    await user.click(editor);
    await user.keyboard('Almocei com @Len');

    expect(
      await screen.findByRole('listbox', { name: 'Sugestões de pessoas' }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /Helena Prado/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Tomás Reis/ })).toBeNull();
    expect(document.activeElement).toBe(editor);
  });

  it('Enter insere o chip, salva a menção e o chip abre a pessoa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    const page = api.addPage('Almoço');
    const { editor, router } = await openNote(api, page.id, 'Almoço');

    await user.click(editor);
    await user.keyboard('Almocei com @Hel');
    await screen.findByRole('option', { name: /Helena Prado/ });
    await user.keyboard('{Enter}');

    const chip = await screen.findByRole('link', { name: 'Abrir Helena Prado' });
    expect(chip).toHaveAttribute('href', `/pessoas/${helena.id}`);

    await waitFor(
      () => {
        const doc = savedDoc(api, page.id);
        expect(doc === null ? [] : mentionsIn(doc)).toEqual([
          { personId: helena.id, name: 'Helena Prado' },
        ]);
      },
      { timeout: 3_000 },
    );

    await user.click(chip);
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/pessoas/${helena.id}`);
    });
  });

  it('sem pessoa com o nome, cria e insere o chip', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota sem pessoas');
    const { editor } = await openNote(api, page.id, 'Nota sem pessoas');

    await user.click(editor);
    await user.keyboard('Almocei com @Zeca');
    const create = await screen.findByRole('option', { name: /^Criar pessoa "Zeca"/ });
    expect(create).toBeInTheDocument();

    await user.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog', { name: 'Criar pessoa' });
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Zeca');

    await user.click(within(dialog).getByRole('button', { name: 'Criar e mencionar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/people')).toHaveLength(1);
    });
    const body = api.callsTo('POST', '/people')[0]?.body;
    expect(isRecord(body) ? body['name'] : null).toBe('Zeca');

    const created = api.people[0];
    if (created === undefined) throw new Error('Pessoa criada não encontrada no fake.');
    expect(await screen.findByRole('link', { name: 'Abrir Zeca' })).toBeInTheDocument();

    await waitFor(
      () => {
        const doc = savedDoc(api, page.id);
        expect(doc === null ? [] : mentionsIn(doc)).toEqual([
          { personId: created.id, name: 'Zeca' },
        ]);
      },
      { timeout: 3_000 },
    );
  });

  it('resolve a menção pela rota: nome atual e foto; pessoa apagada vira texto', async () => {
    const api = new FakeApi();
    const photoFileId = api.id();
    const helena = api.addPerson('Helena Prado', { photoFileId });
    const page = api.addPage('Aniversário', {
      doc: docWithMention(api, helena.id, 'Helena velha'),
    });
    const { editor, unmount } = await openNote(api, page.id, 'Aniversário');

    const chip = await screen.findByRole('link', { name: 'Abrir Helena Prado' });
    expect(chip).toHaveTextContent('Helena Prado');
    const photo = chip.querySelector('img');
    expect(photo).toHaveAttribute('src', `/api/v1/files/${photoFileId}`);
    expect(editor.textContent).toContain('Helena Prado');

    unmount();
    const record = api.people[0];
    if (record === undefined) throw new Error('Pessoa do teste não encontrada no fake.');
    record.deletedAt = api.now;

    await openNote(api, page.id, 'Aniversário');
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Abrir Helena Prado' })).toBeNull();
    });
    expect(screen.getByText('Helena velha')).toBeInTheDocument();
  });

  it('resolve todas as menções da nota numa requisição só', async () => {
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    const tomas = api.addPerson('Tomás Reis');
    const page = api.addPage('Dupla', {
      doc: {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: api.id() },
            content: [
              { type: 'personMention', attrs: { personId: helena.id, name: 'Helena Prado' } },
              { type: 'text', text: ' e ' },
              { type: 'personMention', attrs: { personId: tomas.id, name: 'Tomás Reis' } },
            ],
          },
        ],
      },
    });

    await openNote(api, page.id, 'Dupla');

    expect(await screen.findByRole('link', { name: 'Abrir Helena Prado' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir Tomás Reis' })).toBeInTheDocument();
    expect(api.callsTo('GET', `/pages/${page.id}/mentions`)).toHaveLength(1);
  });

  it('em nota de cúpula o @ não oferece pessoas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addPerson('Helena Prado');
    const cupola = api.addCupola('Casa');
    const page = api.addPage('Nota da cúpula');
    const record = api.pages.find((item) => item.id === page.id);
    if (record === undefined) throw new Error('Página do teste não encontrada no fake.');
    record.cupolaId = cupola.id;

    const { editor } = await openNote(api, page.id, 'Nota da cúpula');
    await user.click(editor);
    await user.keyboard('Almocei com @Hel');

    await new Promise((resolve) => {
      window.setTimeout(resolve, 300);
    });

    expect(screen.queryByRole('group', { name: 'Pessoas' })).toBeNull();
    expect(screen.queryByRole('option', { name: /Helena Prado/ })).toBeNull();
    expect(api.callsTo('GET', '/people/mention-targets')).toHaveLength(0);
    expect(api.callsTo('GET', `/pages/${page.id}/mentions`)).toHaveLength(0);
    expect(editor.textContent).toContain('@Hel');
  });
});

describe('menção de sonho na nota (2.16)', () => {
  it('digitar @ numa nota pessoal abre o grupo Sonhos e insere o sonho', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const dream = api.addDream('Casa de pedra', {
      phrase: 'Acordar com o mar ao fundo.',
      image: { fileId: api.id(), thumbFileId: api.id(), source: 'upload' },
    });
    const page = api.addPage('Sonhos da casa');
    const { editor } = await openNote(api, page.id, 'Sonhos da casa');

    await user.click(editor);
    await user.keyboard('Quero @Casa');

    const dreams = await screen.findByRole('group', { name: 'Sonhos' });
    const option = within(dreams).getByRole('option', { name: /Casa de pedra/ });
    expect(option).toBeInTheDocument();
    await user.click(option);

    expect(
      await screen.findByRole('link', { name: 'Abrir o sonho Casa de pedra' }),
    ).toHaveAttribute('href', `/sonhos/sonho/${dream.id}`);
    await waitFor(
      () => {
        const doc = savedDoc(api, page.id);
        expect(doc === null ? [] : dreamMentionsIn(doc)).toEqual([
          { dreamId: dream.id, title: 'Casa de pedra' },
        ]);
      },
      { timeout: 3_000 },
    );
  });

  it('a nota pessoal só oferece sonhos pessoais', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addDream('Casa de pedra', { phrase: 'Sonho pessoal.' });
    const cupola = api.addCupola('Casa');
    api.addDream('Casa da cúpula', { cupolaId: cupola.id });
    const page = api.addPage('Sonhos pessoais');
    const { editor } = await openNote(api, page.id, 'Sonhos pessoais');

    await user.click(editor);
    await user.keyboard('Quero @Casa');

    const dreams = await screen.findByRole('group', { name: 'Sonhos' });
    expect(within(dreams).getByText('Casa de pedra')).toBeInTheDocument();
    expect(within(dreams).queryByText('Casa da cúpula')).toBeNull();
  });

  it('a nota de cúpula só oferece sonhos da mesma cúpula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addDream('Casa de pedra', { phrase: 'Sonho pessoal.' });
    const cupola = api.addCupola('Casa');
    api.addDream('Casa da cúpula', { cupolaId: cupola.id });
    const page = api.addPage('Nota da cúpula');
    const record = api.pages.find((item) => item.id === page.id);
    if (record === undefined) throw new Error('Página do teste não encontrada no fake.');
    record.cupolaId = cupola.id;
    const { editor } = await openNote(api, page.id, 'Nota da cúpula');

    await user.click(editor);
    await user.keyboard('Quero @Casa');

    const dreams = await screen.findByRole('group', { name: 'Sonhos' });
    expect(within(dreams).getByText('Casa da cúpula')).toBeInTheDocument();
    expect(within(dreams).queryByText('Casa de pedra')).toBeNull();
  });
});
