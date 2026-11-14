import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * E5: foco e fechamento das gavetas no celular.
 *
 * O layout de 360/768 é conferido no navegador; aqui ficam os invariantes que o jsdom
 * consegue provar: a gaveta prende o foco, fecha com Escape e devolve o foco ao gatilho; os
 * painéis de versões/backlinks abrem em tela cheia e fecham pelo botão com o foco de volta.
 */

const LAZY_TIMEOUT = 10_000;

/** Título com marca de direção: o texto seguinte não pode rearrumar o rótulo em volta. */
const DIRECTIONAL_TITLE = 'Projeto\u202Egnp.exe';

async function expectIsolatedText(text: string): Promise<HTMLElement[]> {
  let nodes: HTMLElement[] = [];
  await waitFor(() => {
    nodes = [...document.querySelectorAll<HTMLElement>('bdi, [dir="auto"]')].filter(
      (node) => node.textContent === text,
    );
    expect(nodes.length).toBeGreaterThan(0);
  });
  return nodes;
}

async function openNote(api: FakeApi, pageId: string): Promise<void> {
  renderApp(`/anotacoes/${pageId}`, { api });
  await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });
}

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

describe('gaveta e folhas no celular', () => {
  it('a árvore abre em gaveta, prende o foco, fecha com Escape e devolve o foco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addPage('Página na gaveta');
    renderApp('/anotacoes', { api });

    const trigger = await screen.findByRole(
      'button',
      { name: 'Abrir a lista de páginas' },
      { timeout: LAZY_TIMEOUT },
    );
    await user.click(trigger);

    const drawer = await screen.findByRole('dialog', { name: 'Páginas' });
    await waitFor(() => {
      expect(drawer.contains(document.activeElement)).toBe(true);
    });
    expect(within(drawer).getByRole('button', { name: 'Fechar' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Páginas' })).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it('versões e backlinks abrem em tela cheia e fecham devolvendo o foco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nota no celular');
    renderApp(`/anotacoes/${page.id}`, { api });
    await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT });

    const openVersions = screen.getByRole('button', { name: 'Versões' });
    await user.click(openVersions);

    const panel = await screen.findByRole('dialog', { name: 'Histórico de versões' });
    await waitFor(() => {
      expect(panel.contains(document.activeElement)).toBe(true);
    });

    await user.click(within(panel).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(
        screen.queryByRole('dialog', { name: 'Histórico de versões' }),
      ).not.toBeInTheDocument();
    });
    expect(openVersions).toHaveFocus();

    const openBacklinks = screen.getByRole('button', { name: 'Backlinks' });
    await user.click(openBacklinks);
    const backlinks = await screen.findByRole('dialog', { name: 'Backlinks' });
    await user.click(within(backlinks).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Backlinks' })).not.toBeInTheDocument();
    });
    expect(openBacklinks).toHaveFocus();
  });
});

describe('isolamento bidi do texto do usuário (SEG-1-04)', () => {
  it('isola títulos na árvore e nas listas da tela inicial', async () => {
    const api = new FakeApi();
    api.addPage(DIRECTIONAL_TITLE, { favorite: true, contentUpdatedAt: api.now });
    renderApp('/anotacoes', { api });
    await screen.findByRole('heading', { level: 1, name: 'Anotações' }, { timeout: LAZY_TIMEOUT });
    await expectIsolatedText(DIRECTIONAL_TITLE);
  });

  it('isola nome de tag e modelo', async () => {
    const api = new FakeApi();
    const page = api.addPage('Nota com tag');
    const tag = {
      id: api.id(),
      name: `Saúde\u202Egnp.exe`,
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(tag);
    api.taggings.push({ entityType: 'page', entityId: page.id, tagIds: [tag.id] });
    await openNote(api, page.id);
    await expectIsolatedText(tag.name);
  });

  it('isola o nome de um modelo próprio', async () => {
    const api = new FakeApi();
    api.addOwnTemplate(DIRECTIONAL_TITLE);
    renderApp('/anotacoes/modelos', { api });
    await screen.findByRole('heading', { level: 1, name: 'Modelos' }, { timeout: LAZY_TIMEOUT });
    await expectIsolatedText(DIRECTIONAL_TITLE);
  });

  it('isola o título na lixeira', async () => {
    const api = new FakeApi();
    api.addPage(DIRECTIONAL_TITLE);
    const record = api.pages[0];
    if (!record) throw new Error('Página do teste não encontrada no fake.');
    record.deletedAt = api.now;
    renderApp('/anotacoes/lixeira', { api });
    await screen.findByRole('heading', { level: 1, name: 'Lixeira' }, { timeout: LAZY_TIMEOUT });
    await expectIsolatedText(DIRECTIONAL_TITLE);
  });

  it('isola a origem de um backlink e o rótulo de uma versão', async () => {
    const api = new FakeApi();
    const target = api.addPage('Alvo');
    const source = api.addPage(DIRECTIONAL_TITLE);
    api.addBacklink(source.id, target.id);
    api.addVersion(target.id, 'manual', DIRECTIONAL_TITLE);
    await openNote(api, target.id);

    const versions = await screen.findByRole('region', { name: 'Versões da nota' });
    await expectIsolatedText(DIRECTIONAL_TITLE);
    expect(
      [...versions.querySelectorAll('bdi')].some((node) => node.textContent === DIRECTIONAL_TITLE),
    ).toBe(true);

    await userEvent.setup().click(screen.getByRole('tab', { name: 'Backlinks' }));
    const backlinks = await screen.findByRole('region', { name: 'Backlinks da nota' });
    const backlinkText = [...backlinks.querySelectorAll('bdi')].find(
      (node) => node.textContent === DIRECTIONAL_TITLE,
    );
    expect(backlinkText).toBeDefined();
  });

  it('isola o nó do grafo na lista e no desenho SVG', async () => {
    const api = new FakeApi();
    const source = api.addPage(DIRECTIONAL_TITLE);
    const target = api.addPage('Vizinho');
    api.addBacklink(source.id, target.id);
    renderApp('/anotacoes/grafo', { api });
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Grafo de links' },
      { timeout: LAZY_TIMEOUT },
    );

    await expectIsolatedText(DIRECTIONAL_TITLE);
    const drawn = [...document.querySelectorAll('svg text')].some((node) =>
      node.textContent.includes('\u2068'),
    );
    expect(drawn).toBe(true);
  });
});
