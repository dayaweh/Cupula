import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { LifeArea } from '@cupula/contracts';
import { FakeApi } from '../../test/fake-api.ts';
import { dateKeyOf } from '../calendar/task-dialog.tsx';
import { todayKey } from '../calendar/task-item.tsx';
import { GoalsListPage } from './goals-list-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const DAY = 86_400_000;
const TODAY = todayKey(FIXED_NOW);

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return dateKeyOf(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, 12) + days * DAY);
}

function renderList(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/metas/metas']}>
            <GoalsListPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function activeList(): HTMLElement {
  return screen.getByRole('region', { name: 'Metas ativas' });
}

describe('tela de metas', () => {
  it('mostra percentual, status e as arquivadas à parte', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const completed = api.addGoal('Ler 600 páginas', {
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
      startDay: shiftDay(TODAY, -10),
      dueDay: shiftDay(TODAY, 20),
    });
    api.addGoalCheckin(completed.id, TODAY, 600);
    api.addGoal('Correr sem prazo', {
      startValue: 0,
      targetValue: 10,
      unit: 'km',
      startDay: shiftDay(TODAY, -10),
      dueDay: null,
    });
    api.addGoal('Dormir melhor', {
      startValue: 0,
      targetValue: 10,
      unit: 'noites',
      startDay: shiftDay(TODAY, -40),
      dueDay: shiftDay(TODAY, -5),
    });
    api.addGoal('Meta antiga', { archivedAt: api.now });
    renderList(api);

    expect(await screen.findByRole('link', { name: 'Ler 600 páginas' })).toBeVisible();
    expect(screen.getByText('100%')).toBeVisible();
    expect(within(activeList()).getAllByText('Concluída').length).toBeGreaterThan(0);
    expect(within(activeList()).getAllByText('Sem prazo').length).toBeGreaterThan(0);
    expect(within(activeList()).getAllByText('Atrasada').length).toBeGreaterThan(0);

    const archived = screen.getByRole('region', { name: 'Arquivadas' });
    expect(within(archived).getByRole('link', { name: 'Meta antiga' })).toBeVisible();
    expect(within(activeList()).queryByRole('link', { name: 'Meta antiga' })).toBeNull();
  });

  it('filtra por status e mostra o vazio do filtro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const completed = api.addGoal('Ler 600 páginas', {
      startValue: 0,
      targetValue: 600,
      startDay: shiftDay(TODAY, -10),
      dueDay: shiftDay(TODAY, 20),
    });
    api.addGoalCheckin(completed.id, TODAY, 600);
    api.addGoal('Dormir melhor', {
      startValue: 0,
      targetValue: 10,
      startDay: shiftDay(TODAY, -40),
      dueDay: shiftDay(TODAY, -5),
    });
    renderList(api);

    await screen.findByRole('link', { name: 'Ler 600 páginas' });
    await user.selectOptions(screen.getByLabelText('Filtrar por status'), 'completed');
    expect(await screen.findByRole('link', { name: 'Ler 600 páginas' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Dormir melhor' })).toBeNull();

    await user.selectOptions(screen.getByLabelText('Filtrar por status'), 'on_track');
    expect(await screen.findByText('Nenhuma meta com esse status')).toBeVisible();
    expect(screen.getByText('Troque o filtro para ver as outras metas.')).toBeVisible();
  });

  it('reordena por teclado e salva a ordem completa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addGoal('Primeira', { startDay: TODAY });
    api.addGoal('Segunda', { startDay: TODAY });
    renderList(api);

    await screen.findByRole('link', { name: 'Primeira' });
    await user.click(screen.getByRole('button', { name: 'Mover Segunda para cima' }));

    expect(await screen.findByText('Ordem das metas salva')).toBeVisible();
    expect(api.callsTo('PUT', '/goals/order')).toHaveLength(1);
    const links = within(activeList()).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Segunda', 'Primeira']);
  });

  it('isola a direção do título e do nome da área no `<bdi>` (SEG-4-04)', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const marked = '\u202Egnp.100';
    const area: LifeArea = {
      id: api.id(),
      name: marked,
      color: null,
      icon: null,
      position: 0,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.lifeAreas.push(area);
    api.addGoal(marked, { lifeAreaId: area.id, startDay: TODAY });
    renderList(api);

    const list = await screen.findByRole('region', { name: 'Metas ativas' });
    const link = (await within(list).findAllByRole('link'))[0];
    expect(link?.querySelector('bdi')?.textContent).toBe(marked);
    const metaLine = within(list).getByText(/Numérica · Manual/);
    expect(metaLine.closest('bdi')?.textContent).toContain(marked);
  });

  it('trata o título como texto, nunca como HTML', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addGoal('<b>negrito</b>', {
      description: '<script>alert(1)</script>',
      startDay: TODAY,
    });
    renderList(api);

    expect(await screen.findByRole('link', { name: '<b>negrito</b>' })).toBeVisible();
    expect(screen.getByText('<b>negrito</b>')).toBeVisible();
    expect(document.querySelector('b')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  it('mostra o vazio quando não há meta', async () => {
    renderList(new FakeApi());
    expect(await screen.findByText('Nenhuma meta ainda')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Criar meta' })).toBeVisible();
  });

  it('apaga a meta e desfaz pelo aviso, casando a atividade goal_delete', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const goal = api.addGoal('Casa de pedra', { startDay: TODAY });
    renderList(api);

    await screen.findByRole('link', { name: 'Casa de pedra' });
    await user.click(screen.getByRole('button', { name: 'Apagar Casa de pedra' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar a meta?' });
    await user.click(within(dialog).getByRole('button', { name: 'Apagar meta' }));

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Casa de pedra' })).toBeNull();
    });
    expect(api.goals.find((item) => item.id === goal.id)?.deletedAt).not.toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    expect(await screen.findByRole('link', { name: 'Casa de pedra' })).toBeVisible();
    expect(api.goals.find((item) => item.id === goal.id)?.deletedAt).toBeNull();
  });
});
