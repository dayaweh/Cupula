import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { DetailMilestones } from './detail-milestones.tsx';
import { renderDetailView } from './detail-harness.test-utils.tsx';

/*
 * Marcos no detalhe do projeto (contrato da fase 6, seções 2.6 e 7.4).
 *
 * A lista sai por data crescente, sem estado próprio de conclusão. Criar e editar são do
 * editor; apagar pede confirmação e diz quantas tarefas voltam para "Sem marco". O leitor
 * não vê nenhum botão de escrita.
 */

function harness(api: FakeApi, projectId: string, canEdit = true, entry?: string) {
  const milestones = api.projectMilestones
    .filter((item) => item.projectId === projectId && item.deletedAt === null)
    .sort((left, right) => left.day.localeCompare(right.day))
    .map((item) => ({
      id: item.id,
      projectId: item.projectId,
      title: item.title,
      day: item.day,
      revision: item.revision,
    }));
  const counts = new Map<string, number>();
  for (const task of api.tasks) {
    if (task.deletedAt !== null || task.milestoneId === null) continue;
    counts.set(task.milestoneId, (counts.get(task.milestoneId) ?? 0) + 1);
  }
  return renderDetailView(
    api,
    entry ?? `/projetos/${projectId}`,
    <DetailMilestones
      projectId={projectId}
      projectName={api.projects.find((item) => item.id === projectId)?.name ?? ''}
      milestones={milestones}
      taskCounts={counts}
      canEdit={canEdit}
    />,
  );
}

function stubScrollIntoView() {
  const scroll = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: scroll,
  });
  return {
    scroll,
    restore: () => {
      Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    },
  };
}

describe('marcos do projeto', () => {
  it('lista os marcos por data e conta as tarefas de cada um', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const later = api.addProjectMilestone(project.id, 'Instalação', '2026-12-20');
    api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    api.addTask('Quebrar azulejo', { projectId: project.id, milestoneId: later.id });
    harness(api, project.id);

    const list = await screen.findByRole('region', { name: 'Marcos de Reforma da cozinha' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Demolição');
    expect(items[1]).toHaveTextContent('Instalação');
    expect(items[1]).toHaveTextContent('1 tarefa');
  });

  it('cria um marco com nome e data', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    harness(api, project.id);

    await user.type(await screen.findByLabelText('Nome do marco'), 'Demolição');
    await user.type(screen.getByLabelText('Data'), '2026-12-01');
    await user.click(screen.getByRole('button', { name: 'Criar marco' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/projects/${project.id}/milestones`)[0]?.body).toMatchObject({
        title: 'Demolição',
        day: '2026-12-01',
      });
    });
    expect(await screen.findByText('Marco criado')).toBeVisible();
  });

  it('edita o marco pelo diálogo, com a revisão do servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const milestone = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    harness(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Editar Demolição' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar marco' });
    const title = within(dialog).getByLabelText('Nome do marco');
    await user.clear(title);
    await user.type(title, 'Quebradeira');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar marco' }));

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/projects/${project.id}/milestones/${milestone.id}`)[0]?.body,
      ).toMatchObject({ baseRevision: milestone.revision, title: 'Quebradeira' });
    });
  });

  it('apaga o marco depois de confirmar quantas tarefas voltam para "Sem marco"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    const milestone = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    api.addTask('Quebrar azulejo', { projectId: project.id, milestoneId: milestone.id });
    api.addTask('Tirar armário', { projectId: project.id, milestoneId: milestone.id });
    harness(api, project.id);

    await user.click(await screen.findByRole('button', { name: 'Apagar Demolição' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar marco?' });
    expect(
      within(dialog).getByText('"Demolição" será apagado. 2 tarefas voltam para "Sem marco".'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Apagar marco' }));

    await waitFor(() => {
      expect(
        api.callsTo('DELETE', `/projects/${project.id}/milestones/${milestone.id}`),
      ).toHaveLength(1);
    });
  });

  it('não oferece escrita ao leitor', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const project = api.addProject('Reforma da cozinha');
    api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
    harness(api, project.id, false);

    expect(await screen.findByText('Demolição')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Criar marco' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar Demolição' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Apagar Demolição' })).toBeNull();
  });

  it('dá id ao marco e rola até ele quando a URL tem #marco-<id>', async () => {
    const { scroll, restore } = stubScrollIntoView();
    try {
      const api = new FakeApi();
      api.now = Date.now();
      const project = api.addProject('Reforma da cozinha');
      const milestone = api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
      harness(api, project.id, true, `/projetos/${project.id}#marco-${milestone.id}`);

      expect(await screen.findByText('Demolição')).toBeVisible();
      expect(document.getElementById(`marco-${milestone.id}`)).not.toBeNull();
      await waitFor(() => {
        expect(scroll).toHaveBeenCalledTimes(1);
      });
    } finally {
      restore();
    }
  });

  it('sem #marco-<id> não mexe na rolagem', async () => {
    const { scroll, restore } = stubScrollIntoView();
    try {
      const api = new FakeApi();
      api.now = Date.now();
      const project = api.addProject('Reforma da cozinha');
      api.addProjectMilestone(project.id, 'Demolição', '2026-12-01');
      harness(api, project.id);

      expect(await screen.findByText('Demolição')).toBeVisible();
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });
});
