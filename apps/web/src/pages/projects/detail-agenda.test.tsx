import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { createTimeBlock } from '../../api/projects.ts';
import { FakeApi } from '../../test/fake-api.ts';
import { DetailAgenda } from './detail-agenda.tsx';
import { loadProject, renderDetailView, shiftDay, todayDay } from './detail-harness.test-utils.tsx';

/*
 * Aba Agenda do projeto (contrato da fase 6, seções 2.7 e 7.4).
 *
 * Lê `GET /projects/:id/agenda` na mesma janela de 62 dias do feed e desenha os itens com o
 * `AgendaItem`; ao lado, os próximos prazos do projeto (prazo final e marcos futuros).
 */

describe('agenda do projeto', () => {
  it('mostra os marcadores e as tarefas ligadas e lista os próximos prazos', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const today = todayDay(api.now);
    const project = api.addProject('Reforma da cozinha', {
      dueDay: shiftDay(today, 5),
    });
    api.addProjectMilestone(project.id, 'Demolição', shiftDay(today, 10));
    api.addTask('Comprar piso', { projectId: project.id, dueDate: shiftDay(today, 2) });
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailAgenda project={detail} />);

    const agenda = await screen.findByRole('region', { name: 'Agenda de Reforma da cozinha' });
    expect(await within(agenda).findByText('Reforma da cozinha · Demolição')).toBeVisible();
    expect(within(agenda).getByText('Comprar piso')).toBeVisible();
    expect(within(agenda).getAllByText('Reforma da cozinha').length).toBeGreaterThan(0);

    const upcoming = within(agenda).getByRole('region', { name: 'Próximos prazos' });
    expect(within(upcoming).getByText('Prazo do projeto')).toBeVisible();
    expect(within(upcoming).getByText('Marco: Demolição')).toBeVisible();
  });

  it('mostra o bloco de tempo ligado à tarefa', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const task = api.addTask('Comprar piso', { projectId: project.id });
    api.install();
    const startAt = Math.floor(api.now / 3_600_000) * 3_600_000;
    await createTimeBlock(task.id, { startAt, endAt: startAt + 30 * 60_000 });
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailAgenda project={detail} />);

    const agenda = await screen.findByRole('region', { name: 'Agenda de Reforma da cozinha' });
    expect(
      await within(agenda).findByRole('button', { name: /Comprar piso, evento/ }),
    ).toBeVisible();
  });

  it('mostra o vazio quando a janela não tem nada', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const detail = await loadProject(api, project.id);
    renderDetailView(api, `/projetos/${project.id}`, <DetailAgenda project={detail} />);

    expect(await screen.findByText('Nada na agenda dos próximos 62 dias')).toBeVisible();
    expect(await screen.findByText('Sem prazo futuro')).toBeVisible();
  });
});
