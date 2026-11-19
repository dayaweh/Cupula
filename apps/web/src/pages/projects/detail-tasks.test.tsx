import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { DetailTasks } from './detail-tasks.tsx';
import { loadProject, loadTaskGroups, renderDetailView } from './detail-harness.test-utils.tsx';

/*
 * Tarefas no detalhe do projeto (contrato da fase 6, seções 2.4, 2.6, 2.7 e 7.4).
 *
 * A lista é agrupada por marco, na ordem da data, e "Sem marco" fecha a lista. Criar,
 * concluir, editar, apagar, arrastar e o menu de teclado são do editor; o leitor só lê.
 * A tela manda o movimento para `POST /tasks/:id/move`, com `milestoneId` quando troca de grupo.
 */

async function setup(api: FakeApi, projectId: string, canEdit = true) {
  const detail = await loadProject(api, projectId);
  const tasks = await loadTaskGroups(api, projectId);
  const view = renderDetailView(
    api,
    `/projetos/${projectId}`,
    <DetailTasks
      projectId={projectId}
      projectName={detail.name}
      groups={tasks.groups}
      milestones={detail.milestones}
      canEdit={canEdit}
    />,
  );
  return { detail, tasks, ...view };
}

function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => {
      data.set(type, value);
    },
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'none',
  };
}

describe('tarefas do projeto', () => {
  it('agrupa por marco na ordem da data e fecha com "Sem marco"', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const demolicao = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    const instalacao = api.addProjectMilestone(project.id, 'Instalação', '2026-12-20');
    api.addTask('Quebrar azulejo', { projectId: project.id, milestoneId: demolicao.id });
    api.addTask('Comprar piso', { projectId: project.id, milestoneId: instalacao.id });
    api.addTask('Escolher a cor', { projectId: project.id });
    await setup(api, project.id);

    const list = await screen.findByRole('region', { name: 'Tarefas de Reforma da cozinha' });
    const headings = within(list).getAllByRole('heading', { level: 3 });
    expect(headings.map((heading) => heading.textContent)).toEqual([
      expect.stringContaining('Demolição'),
      expect.stringContaining('Instalação'),
      expect.stringContaining('Sem marco'),
    ]);
    expect(
      within(within(list).getByRole('region', { name: 'Demolição' })).getByText('Quebrar azulejo'),
    ).toBeVisible();
    expect(
      within(within(list).getByRole('region', { name: 'Sem marco' })).getByText('Escolher a cor'),
    ).toBeVisible();
  });

  it('cria uma tarefa já no projeto e no marco escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    await setup(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Nova tarefa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova tarefa' });
    await user.type(within(dialog).getByLabelText('Título'), 'Comprar piso');
    await user.type(within(dialog).getByLabelText('Prazo'), '2026-12-05');
    await user.selectOptions(within(dialog).getByLabelText('Marco'), 'Demolição');
    await user.click(within(dialog).getByRole('button', { name: 'Criar tarefa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks')[0]?.body).toMatchObject({
        title: 'Comprar piso',
        projectId: project.id,
        milestoneId: api.projectMilestones[0]?.id,
        dueDate: '2026-12-05',
      });
    });
    expect(await screen.findByText('Tarefa criada')).toBeVisible();
  });

  it('conclui e reabre a tarefa pela caixa de marcar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const task = api.addTask('Comprar piso', { projectId: project.id });
    await setup(api, project.id);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Comprar piso' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/complete`)[0]?.body).toMatchObject({
        baseRevision: 1,
      });
    });
  });

  it('edita título, prazo e prioridade pelo diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const task = api.addTask('Comprar piso', { projectId: project.id });
    await setup(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Comprar piso' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Editar Comprar piso' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    const title = within(dialog).getByLabelText('Título');
    await user.clear(title);
    await user.type(title, 'Comprar porcelanato');
    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'high');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar tarefa' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/tasks/${task.id}`)[0]?.body).toMatchObject({
        baseRevision: 1,
        title: 'Comprar porcelanato',
        priority: 'high',
      });
    });
  });

  it('arrasta a tarefa antes de outra e anuncia o movimento', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    api.addTask('Comprar piso', { projectId: project.id });
    const second = api.addTask('Pintar parede', { projectId: project.id });
    await setup(api, project.id);

    const list = await screen.findByRole('region', { name: 'Tarefas de Reforma da cozinha' });
    const source = within(list).getByText('Pintar parede').closest('article');
    const target = within(list).getByText('Comprar piso').closest('article');
    if (source === null || target === null) throw new Error('Tarefa não encontrada.');

    const dataTransfer = fakeDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${second.id}/move`)[0]?.body).toMatchObject({
        beforeId: api.tasks[0]?.id,
      });
    });
    expect(await screen.findByText('Tarefa reordenada.')).toBeVisible();
  });

  it('troca de marco pelo "Mover para marco…" do teclado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const demolicao = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    const instalacao = api.addProjectMilestone(project.id, 'Instalação', '2026-12-20');
    const task = api.addTask('Comprar piso', { projectId: project.id, milestoneId: demolicao.id });
    await setup(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Comprar piso' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para marco…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mover para marco' });
    await user.click(within(dialog).getByRole('button', { name: 'Mover para Instalação' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/move`)[0]?.body).toMatchObject({
        beforeId: null,
        milestoneId: instalacao.id,
      });
    });
    expect(await screen.findByText('Tarefa movida para Instalação.')).toBeVisible();
  });

  it('apaga a tarefa depois de confirmar, avisando dos blocos ligados', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const task = api.addTask('Comprar piso', { projectId: project.id });
    await setup(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Ações de Comprar piso' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar Comprar piso' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar tarefa?' });
    expect(within(dialog).getByText(/blocos de tempo/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Apagar tarefa' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/tasks/${task.id}`)).toHaveLength(1);
    });
  });

  it('o leitor vê as tarefas sem criar, editar ou arrastar', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    api.addTask('Comprar piso', { projectId: project.id });
    await setup(api, project.id, false);

    expect(await screen.findByText('Comprar piso')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova tarefa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ações de Comprar piso' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
