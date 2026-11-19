import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import {
  addLifeArea,
  renderProjectDetailPage,
  setRole,
  shiftDay,
  todayDay,
} from './detail-harness.test-utils.tsx';

/*
 * Página de detalhe do projeto (contrato da fase 6, seções 7.4 e 7.10).
 *
 * Prova o cabeçalho (ícone/cor, nome, cúpula, status, prazo, progresso e "a minha" área), as
 * quatro abas e o que cada papel vê. As regras de tarefa, marco e nota ficam nos testes dos
 * componentes; aqui o que importa é a composição e a permissão vinda da cúpula.
 */

function dayText(day: string): string {
  const [year, month, date] = day.split('-');
  return `${date}/${month}/${year}`;
}

function setupProject(api: FakeApi) {
  const casa = api.addCupola('Casa');
  const area = addLifeArea(api, 'Saúde');
  const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
  const active = statuses.find((item) => item.kind === 'active');
  const paused = statuses.find((item) => item.kind === 'paused');
  if (active === undefined || paused === undefined) throw new Error('Status ausente no fake.');
  return { casa, area, active, paused };
}

describe('detalhe do projeto', () => {
  it('mostra o cabeçalho com ícone, cúpula, status, prazo, progresso e a minha área', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const { casa, area, active } = setupProject(api);
    const dueDay = shiftDay(todayDay(api.now), 5);
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
      icon: '🍳',
      palette: 'violet',
      priority: 'high',
      startDay: shiftDay(todayDay(api.now), -2),
      dueDay,
      lifeAreaId: area.id,
    });
    api.addTask('Demolir', { projectId: project.id, status: 'done' });
    api.addTask('Comprar piso', { projectId: project.id });
    renderProjectDetailPage(api, project.id);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Reforma da cozinha' }),
    ).toBeVisible();
    expect(screen.getByText('🍳')).toBeVisible();
    expect(screen.getByText('Casa')).toBeVisible();
    expect(screen.getByText('Prioridade: Alta')).toBeVisible();
    expect(screen.getByText(dayText(dueDay))).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: 'Progresso de Reforma da cozinha' }),
    ).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('1 de 2 tarefas concluídas')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Mover para…' })).toHaveValue(active.id);
    expect(screen.getByRole('combobox', { name: 'Área da vida' })).toHaveValue(area.id);
  });

  it('muda o status pelo seletor com anúncio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const { casa, active, paused } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    renderProjectDetailPage(api, project.id);

    const select = await screen.findByRole('combobox', { name: 'Mover para…' });
    await user.selectOptions(select, paused.id);
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${project.id}`)[0]?.body).toMatchObject({
        statusId: paused.id,
      });
    });
    expect(await screen.findByText('Status alterado para Pausado')).toBeVisible();
  });

  it('troca só a área de quem está vendo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const { casa, area } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    renderProjectDetailPage(api, project.id);

    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Área da vida' }),
      area.id,
    );
    await waitFor(() => {
      expect(api.callsTo('PUT', `/projects/${project.id}/area`)[0]?.body).toMatchObject({
        lifeAreaId: area.id,
      });
    });
    expect(await screen.findByText('Sua área foi atualizada')).toBeVisible();
  });

  it('mostra o progresso manual só quando não há tarefa contável', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const { casa } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    renderProjectDetailPage(api, project.id);

    expect(await screen.findByLabelText('Progresso em porcentagem')).toBeVisible();
  });

  it('esconde o progresso manual quando há tarefa contável', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const { casa } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: project.id });
    renderProjectDetailPage(api, project.id);

    await screen.findByRole('heading', { level: 1, name: 'Reforma da cozinha' });
    expect(screen.queryByLabelText('Progresso em porcentagem')).toBeNull();
  });

  it('abre as abas Marcos, Agenda e Nota', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const { casa } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.addProjectMilestone(project.id, 'Demolição', '2020-01-01');
    renderProjectDetailPage(api, project.id);

    await user.click(await screen.findByRole('tab', { name: 'Marcos' }));
    const milestones = await screen.findByRole('region', { name: 'Marcos de Reforma da cozinha' });
    expect(within(milestones).getByText('Demolição')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Agenda' }));
    const agenda = await screen.findByRole('region', { name: 'Agenda de Reforma da cozinha' });
    expect(within(agenda).getByText('Nada na agenda dos próximos 62 dias')).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Nota' }));
    expect(await screen.findByText('Nenhuma nota ligada')).toBeVisible();
  });

  it('o leitor vê o projeto sem os controles de escrita', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const { casa } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: project.id });
    setRole(api, casa.id, 'viewer');
    renderProjectDetailPage(api, project.id);

    expect(
      await screen.findByText(
        'Você pode ler este projeto; criar e editar é do editor ou do dono da cúpula.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova tarefa' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Mover para…' })).toBeDisabled();
    expect(screen.getByText('Leitor')).toBeVisible();

    await userEvent.setup().click(screen.getByRole('tab', { name: 'Nota' }));
    expect(
      await screen.findByText('Você lê a nota; editar é do editor ou do dono da cúpula.'),
    ).toBeVisible();
  });

  it('mostra o erro com "tentar de novo" quando o projeto não carrega', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const { casa } = setupProject(api);
    const project = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.force(`GET /projects/${project.id}`, 500, 'internal_error');
    renderProjectDetailPage(api, project.id);

    expect(await screen.findByText('O projeto não carregou')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });
});
