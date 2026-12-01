import type { LifeArea } from '@cupula/contracts';
import { render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';
import { monthLabel, currentMonth, shiftMonth } from '../goals/life-wheel-months.ts';
import { t } from '@cupula/i18n';
import { LifeAreaPage } from './life-area-page.tsx';

function renderArea(api: FakeApi, areaId: string) {
  const router = createMemoryRouter([{ path: '/areas/:id', element: <LifeAreaPage /> }], {
    initialEntries: [`/areas/${areaId}`],
  });
  return render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function area(api: FakeApi, name: string): LifeArea {
  return api.addLifeArea(name);
}

describe('Painel por área: o que está ligado à área (2.9)', () => {
  it('mostra a área e o botão "Avaliar este mês" com a área focada', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    api.install();
    renderArea(api, lar.id);

    expect(await screen.findByRole('heading', { level: 1, name: 'Lar' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Avaliar este mês' })).toHaveAttribute(
      'href',
      `/metas/roda-da-vida?area=${lar.id}`,
    );
  });

  it('lista os projetos da área com status e progresso', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    api.addProject('Reforma da cozinha', { lifeAreaId: lar.id, manualProgress: 40 });
    api.install();
    renderArea(api, lar.id);

    const projects = await screen.findByRole('region', { name: 'Projetos' });
    expect(within(projects).getByText('Reforma da cozinha')).toBeInTheDocument();
    expect(within(projects).getByText(/Ideia/)).toBeInTheDocument();
    expect(within(projects).getByText(/40%/)).toBeInTheDocument();
  });

  it('lista as tarefas abertas por prazo e conta as concluídas nos últimos 30 dias', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    const semPrazo = api.addTask('Organizar a despensa');
    const comPrazo = api.addTask('Trocar a fechadura', { dueDate: '2026-11-10' });
    const feita = api.addTask('Pintar a sala', { status: 'done' });
    for (const id of [semPrazo.id, comPrazo.id, feita.id]) {
      const record = api.tasks.find((item) => item.id === id);
      if (record !== undefined) record.lifeAreaId = lar.id;
    }
    api.install();
    renderArea(api, lar.id);

    const tasks = await screen.findByRole('region', { name: 'Tarefas' });
    expect(within(tasks).getByText('1 concluída nos últimos 30 dias')).toBeInTheDocument();
    const items = within(tasks).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Trocar a fechadura'),
      expect.stringContaining('Organizar a despensa'),
    ]);
    expect(within(tasks).getByText('10/11')).toBeInTheDocument();
  });

  it('mostra metas, hábitos, sonhos, viagens e pessoas da área', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    api.addGoal('Montar a horta', { lifeAreaId: lar.id });
    api.addHabit('Regar as plantas', { lifeAreaId: lar.id });
    api.addDream('Horta na varanda', { lifeAreaId: lar.id });
    api.addTravelTrip('Serra', {
      lifeAreaId: lar.id,
      startDay: '2026-12-01',
      endDay: '2026-12-05',
    });
    api.addPerson('Helena', { lifeAreaId: lar.id });
    api.install();
    renderArea(api, lar.id);

    expect(
      within(await screen.findByRole('region', { name: 'Metas' })).getByText('Montar a horta'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Hábitos' })).getByText('Regar as plantas'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Sonhos' })).getByText('Horta na varanda'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Viagens' })).getByText('Serra'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Pessoas' })).getByText('Helena'),
    ).toBeInTheDocument();
  });

  it('mostra as notas ligadas aos itens da área, por atualização', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    const nota = api.addPage('Ideias para a cozinha');
    api.addGoal('Montar a horta', { lifeAreaId: lar.id, pageId: nota.id });
    api.install();
    renderArea(api, lar.id);

    const notes = await screen.findByRole('region', { name: 'Notas ligadas' });
    expect(within(notes).getByRole('link', { name: 'Ideias para a cozinha' })).toHaveAttribute(
      'href',
      `/anotacoes/${nota.id}`,
    );
  });

  it('mostra o histórico da Roda da Vida nos últimos 12 meses', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    const month = currentMonth('America/Sao_Paulo');
    api.addLifeWheelScore(shiftMonth(month, -1), lar.id, 5);
    api.addLifeWheelScore(month, lar.id, 8);
    api.install();
    renderArea(api, lar.id);

    const wheel = await screen.findByRole('region', { name: 'Roda da Vida' });
    const entries = within(wheel).getAllByRole('listitem');
    expect(entries.map((item) => item.textContent)).toEqual([
      `${monthLabel(shiftMonth(month, -1), t)}5`,
      `${monthLabel(month, t)}8`,
    ]);
  });

  it('não mostra uma seção de Finanças, que fica fora do painel da área', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = area(api, 'Lar');
    api.install();
    renderArea(api, lar.id);

    await screen.findByRole('heading', { level: 1, name: 'Lar' });
    expect(screen.queryByRole('region', { name: 'Finanças' })).toBeNull();
  });

  it('área inexistente mostra que a área não foi encontrada', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.install();
    renderArea(api, '00000000-0000-7000-8000-00000000dead');

    expect(await screen.findByRole('heading', { name: 'Área não encontrada' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voltar para a Roda da Vida' })).toHaveAttribute(
      'href',
      '/metas/roda-da-vida',
    );
  });
});
