import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * E2: casca, árvore, captura rápida e tela inicial de Anotações.
 *
 * Tudo roda contra a fake-api (`test/fake-api.ts`), que responde no formato dos contratos.
 * A rota é lazy; o primeiro teste confere o anúncio de carregamento e os seguintes esperam
 * o bloco com folga para não depender do transformador sob carga.
 */

const LAZY_TIMEOUT = 10_000;

async function openNotes(api: FakeApi = new FakeApi()) {
  const view = renderApp('/anotacoes', { api });
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Anotações' }, { timeout: LAZY_TIMEOUT }),
  ).toBeInTheDocument();
  return { ...view, api };
}

describe('casca e tela inicial de Anotações', () => {
  it('anuncia o carregamento da rota antes de montar a área', () => {
    renderApp('/anotacoes');
    expect(screen.getByRole('status', { name: 'Carregando' })).toBeInTheDocument();
  });

  it('mostra a lavagem creme-âmbar, a captura e o vazio da área', async () => {
    await openNotes();

    expect(document.querySelector('.area-atmosphere[data-area="notes"]')).not.toBeNull();
    expect(screen.getByRole('textbox', { name: 'Captura rápida' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: 'Suas anotações começam aqui' }),
    ).toBeInTheDocument();
    // A captura fica em destaque e o botão "Criar nota" aparece no cabeçalho e no vazio.
    expect(screen.getAllByRole('button', { name: 'Criar nota' }).length).toBeGreaterThan(0);
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma página ainda' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Visão geral' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('captura com Enter, guarda na Caixa de Entrada e mantém o foco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    await openNotes(api);

    const field = screen.getByRole('textbox', { name: 'Captura rápida' });
    await user.click(field);
    await user.keyboard('Ideia solta no meio da tarde{Enter}');

    expect(await screen.findByRole('link', { name: /Ideia solta no meio da tarde/ })).toBeVisible();
    expect(api.callsTo('POST', '/pages')[0]?.body).toEqual({
      title: 'Ideia solta no meio da tarde',
      inbox: true,
    });
    expect(await screen.findByText('Captura salva na Caixa de Entrada')).toBeInTheDocument();
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
  });

  it('mostra Caixa de Entrada, Favoritos, Recentes e atalhos de modelos', async () => {
    const api = new FakeApi();
    api.addPage('Projeto grande', { icon: '📁' });
    api.addPage('Página favorita', { favorite: true });
    api.addPage('Captura solta', { inbox: true });
    api.addPage('Mexida hoje', { contentUpdatedAt: api.now });
    await openNotes(api);

    expect(await screen.findByRole('heading', { name: 'Caixa de Entrada' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Favoritos' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recentes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Comece com um modelo' })).toBeInTheDocument();
    const inbox = await screen.findByRole('region', { name: 'Caixa de Entrada' });
    const favorites = screen.getByRole('region', { name: 'Favoritos' });
    const recent = screen.getByRole('region', { name: 'Recentes' });
    expect(within(inbox).getByRole('link', { name: /Captura solta/ })).toBeInTheDocument();
    expect(within(favorites).getByRole('link', { name: /Página favorita/ })).toBeInTheDocument();
    expect(within(recent).getByRole('link', { name: /Mexida hoje/ })).toBeInTheDocument();
    // A captura não aparece duas vezes: a árvore só lista o que já saiu da Caixa de Entrada.
    expect(screen.queryByRole('treeitem', { name: 'Captura solta' })).not.toBeInTheDocument();
  });

  it('usa um modelo: cria a nota com templateRef e abre a página', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = await openNotes(api);

    await user.click(
      await screen.findByRole('button', { name: 'Reunião' }, { timeout: LAZY_TIMEOUT }),
    );

    await waitFor(() => {
      expect(api.callsTo('POST', '/pages')[0]?.body).toEqual({
        title: 'Reunião',
        templateRef: 'b.meeting',
      });
    });
    const created = api.pages.find((page) => page.title === 'Reunião');
    expect(created).toBeDefined();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${created?.id ?? ''}`);
    });
    expect(
      await screen.findByRole('textbox', { name: 'Título da nota' }, { timeout: LAZY_TIMEOUT }),
    ).toHaveValue('Reunião');
  });

  it('falha ao carregar: ErrorState com "tentar de novo"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /pages', 500, 'internal_error');
    await openNotes(api);

    expect(
      await screen.findByRole('heading', { name: 'Não deu para carregar as Anotações' }),
    ).toBeInTheDocument();

    api.forced.clear();
    await user.click(screen.getAllByRole('button', { name: 'Tentar de novo' })[0] as HTMLElement);

    expect(
      await screen.findByRole('heading', { name: 'Suas anotações começam aqui' }),
    ).toBeInTheDocument();
  });

  it('no celular, a árvore abre em gaveta', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addPage('No celular');
    await openNotes(api);

    await user.click(screen.getByRole('button', { name: 'Abrir a lista de páginas' }));
    const drawer = await screen.findByRole('dialog', { name: 'Páginas' });
    expect(within(drawer).getByRole('tree', { name: 'Árvore de páginas' })).toBeInTheDocument();
    expect(within(drawer).getByRole('treeitem', { name: 'No celular' })).toBeInTheDocument();
  });
});

describe('árvore de páginas', () => {
  it('expande e recolhe as filhas sob demanda', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const parent = api.addPage('Projeto', { icon: '📁' });
    api.addPage('Filha do projeto', { parentId: parent.id });
    await openNotes(api);

    const toggle = await screen.findByRole('button', { name: 'Expandir Projeto' });
    expect(screen.queryByRole('treeitem', { name: 'Filha do projeto' })).not.toBeInTheDocument();

    await user.click(toggle);
    expect(await screen.findByRole('treeitem', { name: 'Filha do projeto' })).toBeInTheDocument();
    expect(api.callsTo('GET', '/pages')[0]?.query.get('parentId')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Recolher Projeto' }));
    await waitFor(() => {
      expect(screen.queryByRole('treeitem', { name: 'Filha do projeto' })).not.toBeInTheDocument();
    });
  });

  it('navega com setas, expande com a seta direita e abre com Enter', async () => {
    const api = new FakeApi();
    const first = api.addPage('Primeira');
    api.addPage('Segunda');
    api.addPage('Filha da primeira', { parentId: first.id });
    const { router } = await openNotes(api);

    const firstRow = await screen.findByRole('treeitem', { name: 'Primeira' });
    firstRow.focus();
    fireEvent.keyDown(firstRow, { key: 'ArrowDown' });
    expect(screen.getByRole('treeitem', { name: 'Segunda' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('treeitem', { name: 'Segunda' }), { key: 'ArrowUp' });
    expect(firstRow).toHaveFocus();

    fireEvent.keyDown(firstRow, { key: 'ArrowRight' });
    expect(await screen.findByRole('treeitem', { name: 'Filha da primeira' })).toBeInTheDocument();
    fireEvent.keyDown(firstRow, { key: 'ArrowLeft' });
    await waitFor(() => {
      expect(screen.queryByRole('treeitem', { name: 'Filha da primeira' })).not.toBeInTheDocument();
    });

    fireEvent.keyDown(firstRow, { key: 'Enter' });
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${first.id}`);
    });
  });

  it('renomeia com F2 e manda para a lixeira com Delete, pedindo confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Nome antigo');
    await openNotes(api);

    const row = await screen.findByRole('treeitem', { name: 'Nome antigo' });
    fireEvent.keyDown(row, { key: 'F2' });
    const input = await screen.findByRole('textbox', { name: 'Novo título' });
    await user.clear(input);
    await user.type(input, 'Nome novo{Enter}');

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/pages/${page.id}`)[0]?.body).toEqual({ title: 'Nome novo' });
    });
    const renamed = await screen.findByRole('treeitem', { name: 'Nome novo' });
    expect(await screen.findByText('Título alterado')).toBeInTheDocument();

    fireEvent.keyDown(renamed, { key: 'Delete' });
    const confirm = await screen.findByRole('alertdialog', {
      name: 'Mover "Nome novo" para a lixeira?',
    });
    expect(api.callsTo('DELETE', `/pages/${page.id}`)).toHaveLength(0);

    await user.click(within(confirm).getByRole('button', { name: 'Mover para a lixeira' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/pages/${page.id}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Página movida para a lixeira')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('treeitem', { name: 'Nome novo' })).not.toBeInTheDocument();
    });
  });

  it('arrasta uma página para dentro de outra', async () => {
    const api = new FakeApi();
    const source = api.addPage('Origem');
    const target = api.addPage('Destino');
    await openNotes(api);

    const sourceRow = await screen.findByRole('treeitem', { name: 'Origem' });
    const targetRow = screen.getByRole('treeitem', { name: 'Destino' });
    const dataTransfer = { setData: vi.fn(), effectAllowed: 'none' };

    fireEvent.dragStart(sourceRow, { dataTransfer });
    fireEvent.dragOver(targetRow, { dataTransfer });
    fireEvent.drop(targetRow, { dataTransfer });

    await waitFor(() => {
      expect(api.callsTo('PUT', `/pages/${source.id}/move`)[0]?.body).toEqual({
        parentId: target.id,
        position: 0,
      });
    });
    expect(await screen.findByText('Página movida')).toBeInTheDocument();
  });

  it('arrasta a subpágina, não a mãe (QA-1-02)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const mother = api.addPage('Mãe H');
    const daughter = api.addPage('Filha H', { parentId: mother.id });
    const rival = api.addPage('Rival H');
    await openNotes(api);

    await user.click(await screen.findByRole('button', { name: 'Expandir Mãe H' }));
    const daughterRow = await screen.findByRole('treeitem', { name: 'Filha H' });
    const motherRow = screen.getByRole('treeitem', { name: 'Mãe H' });
    const rivalRow = screen.getByRole('treeitem', { name: 'Rival H' });
    const dataTransfer = { setData: vi.fn(), effectAllowed: 'none' };

    fireEvent.dragStart(daughterRow, { dataTransfer });
    // A linha marcada como “sendo arrastada” é a filha; a mãe fica intacta.
    expect(daughterRow).toHaveClass('opacity-50');
    expect(motherRow).not.toHaveClass('opacity-50');

    fireEvent.dragOver(rivalRow, { dataTransfer });
    fireEvent.drop(rivalRow, { dataTransfer });

    await waitFor(() => {
      expect(api.callsTo('PUT', `/pages/${daughter.id}/move`)[0]?.body).toEqual({
        parentId: rival.id,
        position: 0,
      });
    });
    expect(api.callsTo('PUT', `/pages/${mother.id}/move`)).toHaveLength(0);
    expect(await screen.findByText('Página movida')).toBeInTheDocument();
  });

  it('soltar na raiz manda o fim da lista, não o tamanho da primeira página', async () => {
    const api = new FakeApi();
    const source = api.addPage('Primeira da lista');
    for (let index = 0; index < 54; index += 1) api.addPage(`Raiz ${index + 2}`);
    await openNotes(api);

    const sourceRow = await screen.findByRole('treeitem', { name: 'Primeira da lista' });
    const dataTransfer = { setData: vi.fn(), effectAllowed: 'none' };
    const dropZone = screen.getByText('Soltar aqui para mover para a raiz');

    fireEvent.dragStart(sourceRow, { dataTransfer });
    fireEvent.dragOver(dropZone, { dataTransfer });
    fireEvent.drop(dropZone, { dataTransfer });

    await waitFor(() => {
      const body = api.callsTo('PUT', `/pages/${source.id}/move`)[0]?.body;
      // A árvore carregou 50 raízes; o servidor recebe um valor acima do total e faz o clamp
      // ao fim real (REV-1-18), em vez de inserir na posição 50.
      expect(body).toEqual({ parentId: null, position: 100_000 });
    });
    expect(await screen.findByText('Página movida')).toBeInTheDocument();
  });

  it('move pelo menu "Mover para…" com busca, sem arrastar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Solta');
    const destination = api.addPage('Caixa de chegada');
    await openNotes(api);

    await user.click(await screen.findByRole('button', { name: 'Mais opções de Solta' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));

    const dialog = await screen.findByRole('dialog', { name: 'Mover "Solta" para…' });
    await user.type(within(dialog).getByLabelText('Buscar página'), 'Chegada');
    await user.click(await within(dialog).findByRole('button', { name: /Caixa de chegada/ }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/pages/${page.id}/move`)[0]?.body).toEqual({
        parentId: destination.id,
        position: 0,
      });
    });
    expect(await screen.findByText('Página movida')).toBeInTheDocument();
  });
});

describe('Fixar no topo (QA-1-10)', () => {
  it('põe as fixadas primeiro em Recentes, mantendo a ordem do resto', async () => {
    const api = new FakeApi();
    api.addPage('Recente nova', { contentUpdatedAt: api.now });
    api.addPage('Fixada antiga', { pinned: true, contentUpdatedAt: api.now - 5_000 });
    api.addPage('Recente do meio', { contentUpdatedAt: api.now - 1_000 });
    await openNotes(api);

    const recent = await screen.findByRole('region', { name: 'Recentes' });
    const names = within(recent)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names[0]).toContain('Fixada antiga');
    expect(names.slice(1).join(' ')).toContain('Recente nova');
    expect(names.slice(1).join(' ')).toContain('Recente do meio');
  });

  it('põe as fixadas primeiro entre as irmãs da árvore', async () => {
    const api = new FakeApi();
    api.addPage('Primeira', { position: 0 });
    api.addPage('Fixada na árvore', { position: 1, pinned: true });
    api.addPage('Terceira', { position: 2 });
    await openNotes(api);

    const tree = await screen.findByRole('tree', { name: 'Árvore de páginas' });
    const names = within(tree)
      .getAllByRole('treeitem')
      .map((item) => item.getAttribute('aria-label'));
    expect(names.slice(0, 3)).toEqual(['Fixada na árvore', 'Primeira', 'Terceira']);
  });
});

describe('Tela Inicial fora de Anotações', () => {
  it('não pede nada do bloco de Anotações', async () => {
    const api = new FakeApi();
    renderApp('/', { api });

    await screen.findByRole('heading', { level: 1 });
    expect(api.callsTo('GET', '/pages')).toHaveLength(0);
    expect(api.callsTo('GET', '/templates')).toHaveLength(0);
  });
});
