import type { LifeArea } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsBoardPage } from './board.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function todayDay(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}

function renderBoard(api: FakeApi, entry = '/projetos', afterInstall?: () => void) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  afterInstall?.();
  const view = render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsBoardPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client, ...view };
}

function lifeArea(api: FakeApi, name: string): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position: api.lifeAreas.length,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

describe('quadro de projetos', () => {
  it('mostra as colunas por tipo e o card com progresso, atraso, área e tarefas abertas', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDay(api.now);
    const casa = api.addCupola('Casa');
    const area = lifeArea(api, 'Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    if (active === undefined) throw new Error('Status ativo ausente no fake.');
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
      icon: '🍳',
      palette: 'violet',
      priority: 'high',
      dueDay: shiftDay(today, -1),
      lifeAreaId: area.id,
    });
    api.addTask('Demolir', { projectId: project.id, status: 'done' });
    api.addTask('Comprar piso', { projectId: project.id });
    api.addTask('Pintar', { projectId: project.id, status: 'cancelled' });
    api.addTask('Revisar', { projectId: project.id, rrule: 'FREQ=WEEKLY' });
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    const board = await screen.findByRole('region', { name: 'Quadro de projetos' });
    const column = within(board).getByRole('region', { name: /Em andamento/ });
    expect(within(column).getByText('Reforma da cozinha')).toBeVisible();
    expect(within(board).queryByRole('region', { name: /Cancelado/ })).toBeNull();

    expect(
      within(column).getByRole('progressbar', { name: 'Progresso de Reforma da cozinha' }),
    ).toHaveAttribute('aria-valuenow', '50');
    expect(within(column).getByText('2 tarefas abertas')).toBeVisible();
    expect(within(column).getByText('1 recorrente')).toBeVisible();
    expect(within(column).getByText('Atrasado')).toBeVisible();
    expect(within(column).getByText('Casa')).toBeVisible();
    expect(within(column).getByText('Prioridade: Alta')).toBeVisible();
  });

  it('arrasta o card para outra coluna e desfaz pela atividade', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    const paused = statuses.find((item) => item.kind === 'paused');
    if (active === undefined || paused === undefined) throw new Error('Status ausente no fake.');
    api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
      dueDay: shiftDay(todayDay(api.now), 10),
    });
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    const board = await screen.findByRole('region', { name: 'Quadro de projetos' });
    const card = within(within(board).getByRole('region', { name: /Em andamento/ }))
      .getByText('Reforma da cozinha')
      .closest('article');
    const target = within(board).getByRole('region', { name: /Pausado/ });
    if (card === null) throw new Error('Card não encontrado.');

    const dataTransfer = {
      setData: (type: string, value: string) => {
        data.set(type, value);
      },
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'none',
    };
    const data = new Map<string, string>();
    fireEvent.dragStart(card, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${api.projects[0]?.id ?? ''}`)[0]?.body).toMatchObject(
        { statusId: paused.id },
      );
    });
    const toast = await screen.findByText('Projeto movido para Pausado');
    expect(toast).toBeVisible();
    expect(screen.getByText('Projeto movido para Pausado.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.some((call) => call.method === 'POST' && call.path.startsWith('/activity/')),
      ).toBe(true);
    });
  });

  it('move pelo menu "Mover para…" sem depender de ponteiro fino', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    const done = statuses.find((item) => item.kind === 'done');
    if (active === undefined || done === undefined) throw new Error('Status ausente no fake.');
    api.addProject('Reforma da cozinha', { cupolaId: casa.id, statusId: active.id });
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Ações de Reforma da cozinha' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mover para…' });
    expect(within(dialog).getByText('Escolha o novo status de Reforma da cozinha.')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Concluído' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${api.projects[0]?.id ?? ''}`)[0]?.body).toMatchObject(
        { statusId: done.id },
      );
    });
    expect(await screen.findByText('Projeto movido para Concluído')).toBeVisible();
  });

  it('mostra a barra de rolagem quando o quadro chega antes das cúpulas', async () => {
    try {
      const api = new FakeApi();
      api.now = FIXED_NOW;
      const casa = api.addCupola('Casa');
      const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
      const active = statuses.find((item) => item.kind === 'active');
      if (active === undefined) throw new Error('Status ativo ausente no fake.');
      api.addProject('Reforma da cozinha', { cupolaId: casa.id, statusId: active.id });

      let notifyResize: (() => void) | null = null;
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            notifyResize = callback;
          }
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );

      let releaseCupolas: () => void = () => undefined;
      const cupolasGate = new Promise<void>((resolve) => {
        releaseCupolas = resolve;
      });

      renderBoard(api, `/projetos?cupula=${casa.id}`, () => {
        const base = globalThis.fetch;
        vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(
            input instanceof Request ? input.url : String(input),
            'http://localhost',
          );
          if (url.pathname.endsWith('/cupolas')) {
            await cupolasGate;
          }
          return base(input, init);
        });
      });

      await waitFor(() => {
        expect(api.calls.some((call) => call.method === 'GET' && call.path === '/projects')).toBe(
          true,
        );
      });
      await act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 0);
        });
      });
      releaseCupolas();

      const board = await screen.findByRole('region', { name: 'Quadro de projetos' });
      await waitFor(() => {
        expect(notifyResize).not.toBeNull();
      });
      Object.defineProperty(board, 'scrollWidth', { configurable: true, value: 900 });
      Object.defineProperty(board, 'clientWidth', { configurable: true, value: 300 });
      act(() => {
        notifyResize?.();
      });

      expect(board.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('mostra o vazio quando a cúpula não tem projeto', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    renderBoard(api, `/projetos?cupula=${casa.id}`);
    expect(await screen.findByText('Nenhum projeto ainda')).toBeVisible();
  });

  it('mostra o erro com "tentar de novo" quando o quadro não carrega', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    api.force('GET /projects', 500, 'internal_error');
    renderBoard(api, `/projetos?cupula=${casa.id}`);
    expect(await screen.findByText('Os projetos não carregaram')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });

  it('abre o editor de status pelo cabeçalho do quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Status' }));
    const dialog = await screen.findByRole('dialog', { name: 'Status da cúpula' });
    expect(await within(dialog).findByRole('region', { name: 'Status da cúpula' })).toBeVisible();
    expect(within(dialog).getByText('Em andamento — ativo')).toBeVisible();
  });

  it('só oferece apagar projeto ao dono da cúpula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    if (active === undefined) throw new Error('Status ativo ausente no fake.');
    api.addProject('Reforma da cozinha', { cupolaId: casa.id, statusId: active.id });
    for (const member of api.cupolaMembers) {
      if (member.cupolaId === casa.id && member.deletedAt === null) member.role = 'viewer';
    }
    renderBoard(api, `/projetos?cupula=${casa.id}`);

    await user.click(await screen.findByRole('button', { name: 'Ações de Reforma da cozinha' }));
    expect(screen.getByRole('menuitem', { name: 'Mover para…' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Apagar projeto' })).toBeNull();
  });
});
