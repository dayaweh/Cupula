import type { HomeCard } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { HomePage } from '../pages.tsx';

const FAKE_NOW = Date.UTC(2026, 10, 13, 15, 0);

const CITY = {
  name: 'Lisboa',
  admin: 'Lisboa',
  country: 'Portugal',
  latitude: 38.72,
  longitude: -9.14,
  timeZone: 'Europe/Lisbon',
} as const;

const DEFAULT_ORDER = [
  'Captura rápida',
  'Diário de hoje',
  'Agenda de hoje',
  'Tarefas e rotinas do dia',
  'Foco da semana',
  'Hábitos de hoje',
  'Finanças do mês',
  'Metas em andamento',
  'Projetos',
  'Pessoas',
  'Próxima viagem',
  'Do Quadro dos Sonhos',
  'Clima',
  'Frase do dia',
  'Lembretes',
];

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(FAKE_NOW);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function seedAllCards(api: FakeApi): void {
  api.addTravelTrip('Paraty', { startDay: '2026-11-25', endDay: '2026-11-30' });
  const board = api.ensureMainDreamBoard();
  const dream = api.addDream('Tigela azul', { phrase: 'Uma tigela azul na mesa.' });
  api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
  const cupola = api.addCupola('Casa');
  const status = api.addProjectStatus(cupola.id, 'Em andamento', { kind: 'active' });
  api.addProject('Reforma da cozinha', { cupolaId: cupola.id, statusId: status.id });
  api.addPerson('Helena', { birthMonth: 11, birthDay: 20 });
  api.addFinanceAccount('Conta', 'checking');
  const category = api.addFinanceCategory('Mercado', 'expense');
  api.addFinanceBudget(category.id, 100_000);
  api.addGoal('Ler 24 livros', { dueDay: '2026-12-31' });
  const task = api.addTask('Revisar contrato');
  api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: '2026-11-09' });
  api.settings.weather.city = { ...CITY };
}

function homeGrid(): HTMLElement {
  return screen.getByRole('group', { name: 'Cartões da Início' });
}

function names(): string[] {
  const grid = homeGrid();
  return within(grid)
    .getAllByRole('region')
    .filter((region) => region.parentElement?.parentElement === grid)
    .map((region) => {
      const label = region.getAttribute('aria-label');
      if (label !== null) return label;
      const id = region.getAttribute('aria-labelledby') ?? '';
      return document.getElementById(id)?.textContent ?? '';
    });
}

function renderHome(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <HomePage /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('Início personalizável', () => {
  it('célula de cartão que se esconde não deixa buraco na grade', async () => {
    const api = new FakeApi().install();

    renderHome(api);

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    await within(grid).findByRole('region', { name: 'Diário de hoje' });
    const emptyCells = Array.from(grid.children).filter((cell) => cell.textContent.trim() === '');
    expect(emptyCells.length).toBeGreaterThan(0);
    for (const cell of emptyCells) {
      expect(cell.className).toContain('empty:hidden');
    }
  });

  it('na ordem padrão, mostra os quinze cartões na ordem de leitura', async () => {
    const api = new FakeApi().install();
    seedAllCards(api);

    renderHome(api);

    await screen.findByRole('region', { name: 'Finanças do mês' });
    expect(await screen.findByRole('region', { name: 'Clima' })).toBeInTheDocument();
    expect(names()).toEqual(DEFAULT_ORDER);
  });

  it('lê settings.home: ordem gravada vale e cartão escondido não é montado nem consulta', async () => {
    const api = new FakeApi().install();
    api.addFinanceAccount('Conta', 'checking');
    api.settings.home = {
      cards: [
        { id: 'reminders', visible: true },
        { id: 'journal', visible: true },
        { id: 'capture', visible: true },
        { id: 'finance', visible: false },
        { id: 'agenda', visible: true },
      ] as readonly HomeCard[],
    };

    renderHome(api);

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    await within(grid).findByRole('region', { name: 'Agenda de hoje' });
    expect(names().slice(0, 4)).toEqual([
      'Lembretes',
      'Diário de hoje',
      'Captura rápida',
      'Agenda de hoje',
    ]);
    expect(screen.queryByRole('region', { name: 'Finanças do mês' })).not.toBeInTheDocument();
    expect(api.callsTo('GET', '/home/finance')).toHaveLength(0);
  });

  it('tolera a Início guardada: id desconhecido sai, repetido fica o primeiro e o que falta entra visível no fim', async () => {
    const api = new FakeApi().install();
    api.settings.home = {
      cards: [
        { id: 'tasks', visible: false },
        { id: 'inventado', visible: true },
        { id: 'journal', visible: false },
        { id: 'tasks', visible: true },
      ] as unknown as readonly HomeCard[],
    };

    renderHome(api);

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    await within(grid).findByRole('region', { name: 'Agenda de hoje' });
    const list = names();
    expect(list).not.toContain('Tarefas e rotinas do dia');
    expect(list).not.toContain('Diário de hoje');
    expect(list[0]).toBe('Captura rápida');
    expect(list.at(-1)).toBe('Lembretes');
    expect(list.filter((name) => name === 'Tarefas e rotinas do dia')).toHaveLength(0);
    expect(api.callsTo('GET', '/tasks/today')).toHaveLength(0);
  });

  it('o cabeçalho tem "Editar Início"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    renderHome(api);

    const button = await screen.findByRole('button', { name: 'Editar Início' });
    await user.click(button);

    expect(screen.getByRole('region', { name: 'Editar Início' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Cartões da Início' })).not.toBeInTheDocument();
  });

  it('o atalho "Editar Início" dos Ajustes abre o modo de edição e limpa o parâmetro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/configuracoes/inicio', { api });

    await user.click(await screen.findByRole('link', { name: 'Editar Início' }));

    expect(
      await screen.findByRole('region', { name: 'Editar Início' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/');
    });
    expect(router.state.location.search).toBe('');
  });

  it('a grade é de três colunas no computador e uma no celular, com a captura ocupando a linha toda', async () => {
    const api = new FakeApi().install();

    renderHome(api);

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    expect(grid.className).toContain('grid-cols-1');
    expect(grid.className).toContain('md:grid-cols-3');
    expect(grid.className).toContain('gap-[18px]');
    const captureRegion = within(grid).getByRole('region', { name: 'Captura rápida' });
    const captureCell = captureRegion.parentElement;
    if (captureCell === null) throw new Error('Sem célula da captura.');
    expect(captureCell.className).toContain('md:col-span-3');
  });

  it('mostra o aviso da revisão acima da grade e fora dela', async () => {
    const api = new FakeApi();

    renderApp('/', { api });

    const banner = await screen.findByText('Revisão da semana pendente');
    expect(banner.closest('section')).toBeInTheDocument();
    expect(within(homeGrid()).queryByText('Revisão da semana pendente')).not.toBeInTheDocument();
  });

  it('concluir a edição grava settings.home de uma vez e a grade respeita', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addFinanceAccount('Conta', 'checking');

    renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Editar Início' }));
    const editor = await screen.findByRole('region', { name: 'Editar Início' });
    const financeRow = within(editor)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('Finanças do mês'));
    if (financeRow === undefined) throw new Error('Sem linha de finanças.');
    await user.click(within(financeRow).getByRole('switch', { name: 'Mostrar Finanças do mês' }));
    const agendaRow = within(editor)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('Agenda de hoje'));
    if (agendaRow === undefined) throw new Error('Sem linha da agenda.');
    await user.click(
      within(agendaRow).getByRole('button', { name: 'Mover Agenda de hoje para cima' }),
    );
    await user.click(within(editor).getByRole('button', { name: 'Concluir' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')).toHaveLength(1);
    });
    const body = JSON.parse(api.callsTo('PATCH', '/settings')[0]?.rawBody ?? '{}') as {
      home?: { cards?: readonly HomeCard[] };
    };
    const saved = body.home?.cards ?? [];
    expect(saved).toHaveLength(15);
    expect(saved[1]?.id).toBe('agenda');
    expect(saved.find((card) => card.id === 'finance')).toEqual({
      id: 'finance',
      visible: false,
    });

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    await within(grid).findByRole('region', { name: 'Agenda de hoje' });
    expect(names()[1]).toBe('Agenda de hoje');
    expect(within(grid).queryByRole('region', { name: 'Finanças do mês' })).not.toBeInTheDocument();
    expect(api.callsTo('GET', '/home/finance')).toHaveLength(1);
  });

  it('cancelar a edição descarta a mudança e não grava', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();

    renderApp('/', { api });

    const grid = await screen.findByRole('group', { name: 'Cartões da Início' });
    await within(grid).findByRole('region', { name: 'Tarefas e rotinas do dia' });
    const before = names().slice(0, 3);
    await user.click(screen.getByRole('button', { name: 'Editar Início' }));
    const editor = await screen.findByRole('region', { name: 'Editar Início' });
    const agendaRow = within(editor)
      .getAllByRole('listitem')
      .find((item) => item.textContent.includes('Agenda de hoje'));
    if (agendaRow === undefined) throw new Error('Sem linha da agenda.');
    await user.click(
      within(agendaRow).getByRole('button', { name: 'Mover Agenda de hoje para cima' }),
    );
    await user.click(within(editor).getByRole('button', { name: 'Cancelar' }));

    expect(api.callsTo('PATCH', '/settings')).toHaveLength(0);
    expect(names().slice(0, 3)).toEqual(before);
    expect(homeGrid()).toBeInTheDocument();
  });
});
