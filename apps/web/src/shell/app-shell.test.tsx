import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';
import { SIDEBAR_STORAGE_KEY } from './app-shell.tsx';

function sidebar() {
  return within(screen.getByRole('complementary'));
}

describe('barra lateral', () => {
  it('põe o Diário abaixo de Anotações, com o ícone BookHeart', () => {
    renderApp();
    const nav = sidebar().getByRole('navigation', { name: 'Áreas' });
    const links = within(nav).getAllByRole('link');
    const notes = links.findIndex((link) => link.textContent === 'Anotações');
    const journal = links.findIndex((link) => link.textContent === 'Diário');
    expect(journal).toBe(notes + 1);
    const link = links[journal];
    expect(link).toHaveAttribute('href', '/diario');
    expect(link?.querySelector('.lucide-book-heart')).not.toBeNull();
  });

  it('a lupa da busca fica ao lado do Ctrl+K e abre /busca', () => {
    renderApp();
    const header = screen.getAllByRole('banner')[0] as HTMLElement;
    const palette = within(header).getByRole('button', { name: /Buscar ou comandar/ });
    const search = within(header).getByRole('link', { name: 'Buscar em tudo' });
    expect(search).toHaveAttribute('href', '/busca');
    expect(palette.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('lista as nove áreas e as Configurações, com a atual marcada', () => {
    renderApp('/financas');
    const nav = sidebar().getByRole('navigation', { name: 'Áreas' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names).toEqual([
      'Início',
      'Calendário',
      'Anotações',
      'Diário',
      'Metas e Hábitos',
      'Finanças',
      'Projetos',
      'Pessoas',
      'Viagens',
      'Quadro dos Sonhos',
    ]);
    expect(within(nav).getByRole('link', { name: 'Finanças' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Início' })).not.toHaveAttribute('aria-current');
    expect(sidebar().getByRole('link', { name: 'Configurações' })).toBeInTheDocument();
  });

  it('recolhe, expande e salva o estado', async () => {
    const user = userEvent.setup();
    renderApp();
    const toggle = sidebar().getByRole('button', { name: 'Recolher barra lateral' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await user.click(toggle);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('collapsed');
    const expand = sidebar().getByRole('button', { name: 'Expandir barra lateral' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(sidebar().getByRole('link', { name: 'Calendário' })).toBeInTheDocument();

    await user.click(expand);
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe('open');
  });

  it('volta recolhida quando o estado salvo é esse', () => {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, 'collapsed');
    renderApp();
    expect(sidebar().getByRole('button', { name: 'Expandir barra lateral' })).toBeInTheDocument();
  });

  it('navega entre áreas e troca a atmosfera', async () => {
    const user = userEvent.setup();
    const { container } = renderApp();
    await user.click(sidebar().getByRole('link', { name: 'Viagens' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Viagens' })).toBeInTheDocument();
    expect(container.querySelector('.area-atmosphere')).toHaveAttribute('data-area', 'travel');
  });
});

describe('gaveta do celular', () => {
  it('abre como diálogo com foco preso, fecha com Esc e ao navegar', async () => {
    const user = userEvent.setup();
    renderApp();
    const open = screen.getByRole('button', { name: 'Abrir menu' });

    await user.click(open);
    const drawer = screen.getByRole('dialog', { name: 'Menu de navegação' });
    expect(drawer).toContainElement(
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(open).toHaveFocus();

    await user.click(open);
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Pessoas' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Pessoas' }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });
});

describe('paleta de comandos do app', () => {
  it('abre com Ctrl+K e leva a qualquer área', async () => {
    await import('../pages/finance/index.ts');
    const user = userEvent.setup();
    renderApp();
    await user.keyboard('{Control>}k{/Control}');
    const palette = screen.getByRole('dialog', { name: 'Paleta de comandos' });
    for (const area of ['Início', 'Calendário', 'Quadro dos Sonhos', 'Configurações']) {
      expect(within(palette).getByRole('option', { name: area })).toBeInTheDocument();
    }

    await user.keyboard('finan{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Finanças' })).toBeInTheDocument();
  });

  it('abre pelo botão de busca do cabeçalho', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.click(screen.getByRole('button', { name: /Buscar ou comandar/ }));
    expect(screen.getByRole('dialog', { name: 'Paleta de comandos' })).toBeInTheDocument();
  });

  it('abre a nota escolhida nos resultados da busca global (QA-1-03)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Projeto Cúpula');
    api.searchHits.push({
      entityType: 'page',
      entityId: page.id,
      title: 'Projeto Cúpula',
      snippet: 'Projeto Cúpula',
    });
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Projeto');
    await screen.findByRole('option', { name: /Projeto Cúpula/ });
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/anotacoes/${page.id}`);
    });
  });

  it('resultado sem tela não leva ao Início por engano (QA-1-03)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.searchHits.push({
      entityType: 'file',
      entityId: 'arquivo-sem-tela',
      title: 'Contrato.pdf',
      snippet: 'Contrato',
    });
    const { router } = renderApp('/financas', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Contrato');
    await screen.findByRole('option', { name: /Contrato\.pdf/ });
    await user.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/financas');
  });

  it('alterna tema e densidade', async () => {
    const user = userEvent.setup();
    renderApp();
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('tema escuro{Enter}');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('compacta{Enter}');
    expect(document.documentElement).toHaveAttribute('data-density', 'compact');

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('confort{Enter}');
    expect(document.documentElement).toHaveAttribute('data-density', 'comfortable');
  });
});

describe('rotas', () => {
  it('a Tela Inicial mostra a saudação e o cartão de lembretes vazio', async () => {
    renderApp();
    expect(
      screen.getByRole('heading', { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
    ).toBeInTheDocument();
    const card = await screen.findByRole('region', { name: 'Lembretes' });
    expect(
      await within(card).findByRole('heading', { name: 'Nenhum lembrete pendente' }),
    ).toBeInTheDocument();
  });

  it('/projetos abre o quadro de projetos', async () => {
    renderApp('/projetos');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Projetos' }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  });

  it('/viagens abre a lista de viagens', async () => {
    renderApp('/viagens');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Viagens' }, { timeout: 5_000 }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Lista de viagens' })).toBeInTheDocument();
  });

  it('endereço desconhecido cai na página 404, dentro da casca', () => {
    renderApp('/nao-existe');
    expect(screen.getByRole('heading', { name: 'Esta página não existe' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para o Início' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('complementary')).toBeInTheDocument();
  });

  it('tem o link de pular para o conteúdo apontando para o <main>', () => {
    renderApp();
    expect(screen.getByRole('link', { name: 'Pular para o conteúdo' })).toHaveAttribute(
      'href',
      '#conteudo',
    );
    expect(screen.getByRole('main')).toHaveAttribute('id', 'conteudo');
  });
});

describe('consultas de fundo (SEG-0-05)', () => {
  it('o contador do sino busca como requisição de fundo, sem renovar a sessão', async () => {
    const { api } = renderApp();
    await waitFor(() => {
      expect(api.callsTo('GET', '/notifications').length).toBeGreaterThan(0);
    });
    for (const call of api.callsTo('GET', '/notifications')) {
      expect(call.headers.get('X-Cupula-Background')).toBe('1');
    }
    for (const call of api.callsTo('GET', '/settings')) {
      expect(call.headers.has('X-Cupula-Background')).toBe(false);
    }
  });
});
