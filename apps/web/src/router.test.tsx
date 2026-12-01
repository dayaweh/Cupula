import { isValidElement, type ReactElement, type ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { routes } from './router.tsx';
import { FakeApi } from './test/fake-api.ts';
import { renderApp } from './test/render-app.tsx';
import { FIXED_NOW } from '../../../test-support/clock.ts';

const LAZY_TIMEOUT = 10_000;

interface Seed {
  readonly cupolaId: string;
  readonly projectId: string;
  readonly taskId: string;
}

function seed(api: FakeApi): Seed {
  const cupola = api.addCupola('Casa');
  const project = api.addProject('Reforma da cozinha', { cupolaId: cupola.id });
  const task = api.addTask('Comprar piso', { projectId: project.id });
  return { cupolaId: cupola.id, projectId: project.id, taskId: task.id };
}

function childOf(element: ReactElement): ReactNode {
  return (element.props as { children?: ReactNode }).children;
}

function isLazyElement(node: ReactNode): boolean {
  if (!isValidElement(node)) return false;
  const type = node.type as { $$typeof?: symbol };
  if (type.$$typeof === Symbol.for('react.lazy')) return true;
  return containsLazy(node);
}

function containsLazy(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(containsLazy);
  if (!isValidElement(node)) return false;
  const type = node.type as { $$typeof?: symbol };
  if (type.$$typeof === Symbol.for('react.lazy')) return true;
  return containsLazy((node.props as { children?: ReactNode }).children);
}

function route(path: string): RouteObject {
  function find(items: readonly RouteObject[]): RouteObject | undefined {
    for (const item of items) {
      if (item.path === path) return item;
      const nested = item.children === undefined ? undefined : find(item.children);
      if (nested !== undefined) return nested;
    }
    return undefined;
  }
  const found = find(routes);
  if (found === undefined) throw new Error(`Rota ${path} ausente.`);
  return found;
}

describe('rotas do diário, da revisão, do Meu ano, da área e da busca (fase 10, 7.1)', () => {
  it('/diario abre o calendário do diário', async () => {
    const api = new FakeApi();
    renderApp('/diario', { api });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Diário' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/revisao/:weekStart abre a revisão da semana', async () => {
    const api = new FakeApi();
    renderApp('/revisao/2026-11-02', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: /Revisão: semana/ },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('/revisao redireciona para a semana pendente', async () => {
    const api = new FakeApi();
    const view = renderApp('/revisao', { api });

    await waitFor(
      () => {
        expect(view.router.state.location.pathname).toBe('/revisao/2026-11-02');
      },
      { timeout: LAZY_TIMEOUT },
    );
  });

  it('/meu-ano redireciona para o ano corrente', async () => {
    const api = new FakeApi();
    const view = renderApp('/meu-ano', { api });

    await waitFor(
      () => {
        expect(view.router.state.location.pathname).toBe('/meu-ano/2026');
      },
      { timeout: LAZY_TIMEOUT },
    );
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Meu ano' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/areas/:id abre o painel da área', async () => {
    const api = new FakeApi();
    const lar = api.addLifeArea('Lar');
    renderApp(`/areas/${lar.id}`, { api });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Lar' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/busca abre a busca em tudo', async () => {
    const api = new FakeApi();
    renderApp('/busca', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Buscar em tudo' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('carrega cada tela nova num bloco lazy', () => {
    for (const path of [
      'diario',
      'diario/:day',
      'revisao/:weekStart',
      'meu-ano/:ano',
      'areas/:id',
      'busca',
    ]) {
      const element = route(path).element;
      expect(isValidElement(element), path).toBe(true);
      if (!isValidElement(element)) continue;
      expect(element.type, path).toBe(Symbol.for('react.suspense'));
      expect(isLazyElement(childOf(element)), path).toBe(true);
    }
  });
});

describe('rotas de projetos', () => {
  it('/projetos abre o quadro', async () => {
    const api = new FakeApi();
    const data = seed(api);
    renderApp(`/projetos?cupula=${data.cupolaId}`, { api });

    expect(
      await screen.findByRole('region', { name: 'Quadro de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
    expect(await screen.findByText('Reforma da cozinha')).toBeVisible();
  });

  it('/projetos/lista abre a lista', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/projetos/lista', { api });

    expect(
      await screen.findByRole('region', { name: 'Lista de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/projetos/arquivo abre o arquivo', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/projetos/arquivo', { api });

    expect(
      await screen.findByRole('region', { name: 'Arquivo de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/projetos/cupulas abre as cúpulas', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/projetos/cupulas', { api });

    expect(
      await screen.findByRole('region', { name: 'Cúpulas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/projetos/tarefas abre a visão Tarefas', async () => {
    const api = new FakeApi();
    seed(api);
    renderApp('/projetos/tarefas', { api });

    expect(
      await screen.findByRole('region', { name: 'Tarefas por projeto' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
    expect(await screen.findByText('Comprar piso')).toBeVisible();
  });

  it('/projetos/:projectId abre o detalhe do projeto', async () => {
    const api = new FakeApi();
    const data = seed(api);
    renderApp(`/projetos/${data.projectId}`, { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Reforma da cozinha' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('aceita o endereço canônico ?vista= do contrato', async () => {
    const api = new FakeApi();
    const data = seed(api);
    const view = renderApp(`/projetos?vista=tarefas&tarefa=${data.taskId}`, { api });

    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe('/projetos/tarefas');
    });
    const search = new URLSearchParams(view.router.state.location.search);
    expect(search.get('tarefa')).toBe(data.taskId);
    expect(search.has('vista')).toBe(false);
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar tarefa' },
      { timeout: LAZY_TIMEOUT },
    );
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Comprar piso');
    });
  });

  it('/calendario/tarefas redireciona preservando a query', async () => {
    const api = new FakeApi();
    const data = seed(api);
    const view = renderApp(`/calendario/tarefas?tarefa=${data.taskId}&dia=2026-11-19`, { api });

    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe('/projetos/tarefas');
    });
    const search = new URLSearchParams(view.router.state.location.search);
    expect(search.get('tarefa')).toBe(data.taskId);
    expect(search.get('dia')).toBe('2026-11-19');
    const dialog = await screen.findByRole(
      'dialog',
      { name: 'Editar tarefa' },
      { timeout: LAZY_TIMEOUT },
    );
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Comprar piso');
    });
  });

  it('lembra a última visão escolhida por pessoa', async () => {
    window.localStorage.setItem('cupula.projects.last-view', 'list');
    const api = new FakeApi();
    seed(api);
    const view = renderApp('/projetos', { api });

    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe('/projetos/lista');
    });
    expect(
      await screen.findByRole('region', { name: 'Lista de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('o link do quadro com ?cupula= ignora a preferência', async () => {
    window.localStorage.setItem('cupula.projects.last-view', 'list');
    const api = new FakeApi();
    const data = seed(api);
    const view = renderApp(`/projetos?cupula=${data.cupolaId}`, { api });

    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe('/projetos');
    });
    expect(
      await screen.findByRole('region', { name: 'Quadro de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('em tela estreita abre a lista como padrão', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      media: query,
      matches: query.includes('max-width: 639px'),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const api = new FakeApi();
    seed(api);
    const view = renderApp('/projetos', { api });

    await waitFor(() => {
      expect(view.router.state.location.pathname).toBe('/projetos/lista');
    });
    expect(
      await screen.findByRole('region', { name: 'Lista de projetos' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('carrega cada tela de projetos num bloco lazy', () => {
    for (const path of [
      'projetos',
      'projetos/lista',
      'projetos/arquivo',
      'projetos/cupulas',
      'projetos/tarefas',
      'projetos/:projectId',
    ]) {
      const element = route(path).element;
      expect(isValidElement(element), path).toBe(true);
      if (!isValidElement(element)) continue;
      expect(element.type, path).toBe(Symbol.for('react.suspense'));
      expect(isLazyElement(childOf(element)), path).toBe(true);
    }
  });
});

describe('rotas de viagens', () => {
  it('/viagens abre a lista', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    renderApp('/viagens', { api });

    expect(
      await screen.findByRole('region', { name: 'Lista de viagens' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Lisboa e Porto 2027' })).toBeVisible();
  });

  it('/viagens/nova abre a criação', async () => {
    const api = new FakeApi();
    renderApp('/viagens/nova', { api });

    expect(
      await screen.findByRole('dialog', { name: 'Nova viagem' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/viagens/quero-conhecer abre a lista do globo', async () => {
    const api = new FakeApi();
    renderApp('/viagens/quero-conhecer', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Quero conhecer' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('/viagens/por-onde-andei abre o mapa de vida', async () => {
    const api = new FakeApi();
    renderApp('/viagens/por-onde-andei', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Por onde andei' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('/viagens/modelos abre os modelos de checklist', async () => {
    const api = new FakeApi();
    renderApp('/viagens/modelos', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Modelos de checklist' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('/viagens/:tripId abre o detalhe em abas', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    renderApp(`/viagens/${trip.id}`, { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Lisboa e Porto 2027' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Visão geral' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Roteiro' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Mapa' })).toBeVisible();
  });

  it('carrega cada tela de viagens num bloco lazy', () => {
    for (const path of [
      'viagens',
      'viagens/nova',
      'viagens/quero-conhecer',
      'viagens/por-onde-andei',
      'viagens/modelos',
      'viagens/:tripId',
    ]) {
      const element = route(path).element;
      expect(isValidElement(element), path).toBe(true);
      if (!isValidElement(element)) continue;
      expect(element.type, path).toBe(Symbol.for('react.suspense'));
      expect(isLazyElement(childOf(element)), path).toBe(true);
    }
  });
});

describe('rotas do Quadro dos Sonhos', () => {
  it('/sonhos abre o quadro principal pessoal', async () => {
    const api = new FakeApi();
    api.ensureMainDreamBoard();
    renderApp('/sonhos', { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Meu quadro' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
  });

  it('carrega cada tela de sonhos num bloco lazy', () => {
    for (const path of [
      'sonhos',
      'sonhos/quadros',
      'sonhos/quadros/:boardId',
      'sonhos/todos',
      'sonhos/realizados',
      'sonhos/sonho/:dreamId',
    ]) {
      const element = route(path).element;
      expect(isValidElement(element), path).toBe(true);
      if (!isValidElement(element)) continue;
      expect(element.type, path).toBe(Symbol.for('react.suspense'));
      expect(isLazyElement(childOf(element)), path).toBe(true);
    }
  });
});

describe('rotas de pessoas', () => {
  it('/pessoas abre a lista', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    renderApp('/pessoas', { api });

    expect(
      await screen.findByRole('region', { name: 'Pessoas' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
  });

  it('/pessoas/a-contatar abre a visão A contatar', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderApp('/pessoas/a-contatar', { api });

    expect(
      await screen.findByRole('region', { name: 'Pessoas a contatar' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
    expect(await screen.findByText('Ninguém para contatar agora')).toBeVisible();
  });

  it('/pessoas/aniversarios abre a visão de aniversários', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderApp('/pessoas/aniversarios', { api });

    expect(
      await screen.findByRole('region', { name: 'Aniversários' }, { timeout: LAZY_TIMEOUT }),
    ).toBeVisible();
  });

  it('/pessoas/:personId abre o detalhe real com as abas', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderApp(`/pessoas/${helena.id}`, { api });

    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: 'Helena Prado' },
        { timeout: LAZY_TIMEOUT },
      ),
    ).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Visão geral' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'Interações' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Notas e menções' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Datas' })).toBeVisible();
    expect(screen.queryByText('O detalhe da pessoa chega na próxima etapa.')).toBeNull();
  });

  it('carrega cada tela de pessoas num bloco lazy', () => {
    for (const path of [
      'pessoas',
      'pessoas/a-contatar',
      'pessoas/aniversarios',
      'pessoas/:personId',
    ]) {
      const element = route(path).element;
      expect(isValidElement(element), path).toBe(true);
      if (!isValidElement(element)) continue;
      expect(element.type, path).toBe(Symbol.for('react.suspense'));
      expect(isLazyElement(childOf(element)), path).toBe(true);
    }
  });
});
