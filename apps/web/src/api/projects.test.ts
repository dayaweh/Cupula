import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  createProject,
  createProjectStatus,
  createTimeBlock,
  deleteProject,
  deleteProjectStatus,
  getProject,
  getProjectAgenda,
  getProjectBoard,
  getProjectList,
  getProjectOverview,
  getProjectTasks,
  isProjectConflict,
  listProjectStatuses,
  listProjectTaskItems,
  reorderProjectStatuses,
  setProjectArea,
  updateProject,
  updateProjectStatus,
  addProjectMilestone,
  removeProjectMilestone,
} from './projects.ts';

/*
 * Cliente de Projetos (contrato da fase 6, seções 5.2, 5.3, 5.4 e 5.8).
 *
 * Progresso, contadores, atraso e papel são calculados pelo servidor (2.5); o fake segue a
 * regra da 2.5 e o que está em teste aqui é o formato de cada chamada, a validação das
 * respostas e as regras de escrita (status com `moveTo`, projeto que devolve tarefas para
 * "Avulsas", 404 para id inexistente).
 */

function setup(): FakeApi {
  return new FakeApi().install();
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Projetos: quadro e lista', () => {
  it('lê o quadro com os seis status e nenhum cancelado nas colunas', async () => {
    const api = setup();

    const board = await getProjectBoard();
    expect(board.cupola.isPersonal).toBe(true);
    expect(board.statuses.map((group) => group.status.name)).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
    ]);
    // O cancelado sai do quadro e vai para o arquivo (2.3).
    expect(board.statuses.map((group) => group.status.kind)).not.toContain('cancelled');
    expect(board.archiveCount).toBe(0);

    const statuses = await listProjectStatuses();
    expect(statuses.items.map((status) => status.name)).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
      'Cancelado',
    ]);

    api.addProject('Reforma da cozinha', { palette: 'amber', priority: 'high' });
    const withCard = await getProjectBoard();
    const idea = withCard.statuses.find((group) => group.status.name === 'Ideia');
    expect(idea?.projects.map((card) => card.name)).toEqual(['Reforma da cozinha']);
    expect(idea?.projects[0]?.progress).toEqual({
      percent: 0,
      mode: 'empty',
      done: 0,
      total: 0,
    });
    expect(idea?.projects[0]?.isOverdue).toBe(false);

    const list = await getProjectList();
    expect(list.items.map((card) => card.name)).toEqual(['Reforma da cozinha']);
    expect(api.callsTo('GET', '/projects')[0]?.query.get('view')).toBe('board');
    expect(api.callsTo('GET', '/projects')[1]?.query.get('view')).toBe('board');
    expect(api.callsTo('GET', '/projects')[2]?.query.get('view')).toBe('list');
  });

  it('progresso automático segue a 2.5: sem cancelada, sem subtarefa e sem recorrente', async () => {
    const api = setup();
    const created = await createProject({
      name: 'Reforma da cozinha',
      palette: 'amber',
      priority: 'high',
      startDay: '2026-11-01',
      dueDay: '2026-11-30',
      manualProgress: 40,
    });
    expect(created.manualProgress).toBe(40);
    expect(created.progress).toEqual({ percent: 40, mode: 'manual', done: 0, total: 0 });

    const done = api.addTask('Demolir', { projectId: created.id, status: 'done' });
    api.addTask('Pintar', { projectId: created.id });
    api.addTask('Cancelada', { projectId: created.id, status: 'cancelled' });
    api.addTask('Semanal', { projectId: created.id, rrule: 'FREQ=WEEKLY' });
    api.addTask('Subtarefa', { projectId: created.id, parentId: done.id });

    const detail = await getProject(created.id);
    expect(detail.progress).toEqual({ percent: 50, mode: 'tasks', done: 1, total: 2 });
    // A primeira tarefa contável limpa o manual (2.5).
    expect(detail.manualProgress).toBeNull();
    expect(detail.tasksOpen).toBe(2);
    expect(detail.tasksDone).toBe(1);
    expect(detail.tasksCancelled).toBe(1);
    expect(detail.tasksRecurring).toBe(1);

    const refused = await failureOf(
      updateProject(created.id, { baseRevision: 1, manualProgress: 70 }),
    );
    expect(isApiError(refused) && refused.status === 400).toBe(true);
  });

  it('cria, renomeia e reordena status; apagar com moveTo move projetos e recalcula o fechamento', async () => {
    const api = setup();
    const created = await createProjectStatus({
      name: 'Em revisão',
      kind: 'active',
      palette: 'teal',
    });
    expect(created.name).toBe('Em revisão');
    expect(created.position).toBe(6);

    const renamed = await updateProjectStatus(created.id, {
      baseRevision: 1,
      name: 'Revisão',
      palette: 'magenta',
    });
    expect(renamed.name).toBe('Revisão');
    expect(renamed.revision).toBe(2);

    const duplicate = await failureOf(
      createProjectStatus({ name: 'revisão', kind: 'paused', palette: 'red' }),
    );
    expect(isApiError(duplicate) && duplicate.status === 400).toBe(true);

    const statuses = await listProjectStatuses();
    const doing = statuses.items.find((item) => item.name === 'Em andamento');
    const paused = statuses.items.find((item) => item.name === 'Pausado');
    const cancelled = statuses.items.find((item) => item.name === 'Cancelado');
    if (doing === undefined || paused === undefined || cancelled === undefined) {
      throw new Error('Os status padrão não voltaram.');
    }
    const project = await createProject({ name: 'Reforma', statusId: doing.id });

    const withoutMove = await failureOf(deleteProjectStatus(doing.id));
    expect(isApiError(withoutMove) && withoutMove.status === 400).toBe(true);

    const afterDelete = await deleteProjectStatus(doing.id, paused.id);
    expect(afterDelete.items.map((item) => item.name)).not.toContain('Em andamento');
    expect((await getProject(project.id)).status.name).toBe('Pausado');

    // Cancelado fecha o projeto; sair do cancelado limpa o `closed_at` (2.3).
    const archived = await updateProject(project.id, {
      baseRevision: 2,
      statusId: cancelled.id,
    });
    expect(archived.closedAt).toBe(api.now);
    const reopened = await updateProject(project.id, {
      baseRevision: 3,
      statusId: paused.id,
    });
    expect(reopened.closedAt).toBeNull();

    const ordered = await reorderProjectStatuses(
      afterDelete.items.map((item) => item.id).reverse(),
    );
    expect(ordered.items.map((item) => item.id)).toEqual(
      afterDelete.items.map((item) => item.id).reverse(),
    );
  });

  it('marcos agrupam as tarefas e apagar o marco devolve tudo para "Sem marco"', async () => {
    const api = setup();
    const project = await createProject({ name: 'Reforma' });
    const withMilestone = await addProjectMilestone(project.id, {
      title: 'Demolição',
      day: '2026-11-20',
    });
    const milestone = withMilestone.milestones[0];
    if (milestone === undefined) throw new Error('O marco não voltou no detalhe.');

    api.addTask('Quebrar azulejo', { projectId: project.id, milestoneId: milestone.id });
    api.addTask('Comprar tinta', { projectId: project.id });

    const grouped = await getProjectTasks(project.id);
    expect(grouped.groups.map((group) => group.milestone?.title ?? null)).toEqual([
      'Demolição',
      null,
    ]);
    expect(grouped.groups[0]?.tasks.map((task) => task.title)).toEqual(['Quebrar azulejo']);
    expect(grouped.groups[1]?.tasks.map((task) => task.title)).toEqual(['Comprar tinta']);

    const afterDelete = await removeProjectMilestone(project.id, milestone.id);
    expect(afterDelete.milestones).toHaveLength(0);
    const loose = await getProjectTasks(project.id);
    expect(loose.groups).toHaveLength(1);
    expect(loose.groups[0]?.milestone).toBeNull();
    expect(loose.groups[0]?.tasks.map((task) => task.milestoneId)).toEqual([null, null]);
  });

  it('apaga o projeto devolvendo tarefas para "Avulsas" e a nota para o dono dos dados', async () => {
    const api = setup();
    const page = api.addPage('Diário da obra');
    const project = await createProject({ name: 'Reforma', pageId: page.id });
    expect(project.note).toEqual({
      pageId: page.id,
      title: 'Diário da obra',
      deletedAt: null,
      myRole: 'owner',
    });
    const task = api.addTask('Demolir', { projectId: project.id });

    expect(await deleteProject(project.id)).toEqual({ ok: true });
    expect(api.tasks.find((item) => item.id === task.id)?.projectId).toBeNull();
    expect(api.pages.find((item) => item.id === page.id)?.cupolaId).toBeNull();
    const missing = await failureOf(getProject(project.id));
    expect(isApiError(missing) && missing.status === 404).toBe(true);
  });

  it('envia a área do criador na criação e já a recebe no card', async () => {
    const api = setup();
    const house = {
      id: api.id(),
      name: 'Casa',
      color: null,
      icon: null,
      position: 0,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.lifeAreas.push(house);

    const created = await createProject({ name: 'Reforma', lifeAreaId: house.id });
    expect(created.lifeAreaId).toBe(house.id);
    expect(api.callsTo('POST', '/projects')[0]?.body).toMatchObject({ lifeAreaId: house.id });

    const withoutArea = await createProject({ name: 'Viagem', lifeAreaId: null });
    expect(withoutArea.lifeAreaId).toBeNull();
  });

  it('grava a área do próprio membro e filtra o quadro por ela', async () => {
    const api = setup();
    const house = {
      id: api.id(),
      name: 'Casa',
      color: null,
      icon: null,
      position: 0,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.lifeAreas.push(house);
    const project = await createProject({ name: 'Reforma' });
    const other = await createProject({ name: 'Viagem' });

    const withArea = await setProjectArea(project.id, { lifeAreaId: house.id });
    expect(withArea.lifeAreaId).toBe(house.id);

    const filtered = await getProjectBoard({ areaId: house.id });
    const names = filtered.statuses.flatMap((group) => group.projects.map((card) => card.name));
    expect(names).toEqual(['Reforma']);

    const cleared = await setProjectArea(project.id, { lifeAreaId: null });
    expect(cleared.lifeAreaId).toBeNull();
    const empty = await getProjectList({ areaId: house.id });
    expect(empty.items).toHaveLength(0);
    expect((await getProject(other.id)).lifeAreaId).toBeNull();
  });

  it('página a visão "Tarefas" por projeto e deixa as Avulsas no fim', async () => {
    const api = setup();
    const project = await createProject({ name: 'Reforma', palette: 'amber' });
    api.addTask('Demolir', { projectId: project.id });
    api.addTask('Avulsa');

    const firstPage = await listProjectTaskItems({ limit: 1 });
    expect(firstPage.items).toHaveLength(1);
    expect(firstPage.items[0]?.projectName).toBe('Reforma');
    expect(firstPage.items[0]?.projectPalette).toBe('amber');
    expect(firstPage.nextCursor).toBe('1');

    const secondPage = await listProjectTaskItems({ limit: 1, cursor: '1' });
    expect(secondPage.items[0]?.title).toBe('Avulsa');
    expect(secondPage.items[0]?.projectName).toBeNull();
    expect(secondPage.nextCursor).toBeNull();

    const cupola = (await listProjectStatuses()).items[0]?.cupolaId;
    if (cupola === undefined) throw new Error('A cúpula pessoal não voltou.');
    const onlyCupola = await listProjectTaskItems({ cupolaId: cupola, limit: 50 });
    expect(onlyCupola.items.map((item) => item.title)).toEqual(['Demolir']);

    const missing = await failureOf(
      getProjectBoard({ cupolaId: '00000000-0000-7000-8000-00000000dead' }),
    );
    expect(isApiError(missing) && missing.status === 404).toBe(true);
  });

  it('monta o cartão da Início com ativos e próximos prazos/marcos de 30 dias', async () => {
    const api = setup();
    const statuses = (await listProjectStatuses()).items;
    const statusOf = (kind: string) => {
      const status = statuses.find((item) => item.kind === kind);
      if (status === undefined) throw new Error(`Status ${kind} não voltou.`);
      return status.id;
    };
    const active = api.addProject('Reforma', {
      statusId: statusOf('active'),
      dueDay: '2026-11-25',
    });
    api.addProjectMilestone(active.id, 'Demolição', '2026-11-20');
    api.addProject('Pausado', {
      statusId: statusOf('paused'),
      dueDay: '2026-11-22',
    });
    api.addProject('Cancelado', {
      statusId: statusOf('cancelled'),
      dueDay: '2026-11-21',
    });
    api.addProject('Longe', { dueDay: '2027-03-01' });

    const overview = await getProjectOverview();
    expect(overview.active.map((card) => card.name)).toEqual(['Reforma']);
    expect(overview.upcoming.map((entry) => [entry.kind, entry.title, entry.day])).toEqual([
      ['milestone', 'Demolição', '2026-11-20'],
      ['deadline', 'Pausado', '2026-11-22'],
      ['deadline', 'Reforma', '2026-11-25'],
    ]);
  });

  it('monta a Agenda do projeto com marcadores, tarefas e blocos', async () => {
    const api = setup();
    const project = await createProject({
      name: 'Reforma',
      palette: 'amber',
      dueDay: '2026-11-25',
    });
    const withMilestone = await addProjectMilestone(project.id, {
      title: 'Demolição',
      day: '2026-11-20',
    });
    const milestone = withMilestone.milestones[0];
    if (milestone === undefined) throw new Error('O marco não voltou no detalhe.');
    const task = api.addTask('Comprar tinta', {
      projectId: project.id,
      dueDate: '2026-11-18',
    });
    const block = await createTimeBlock(task.id, {
      startAt: Date.UTC(2026, 10, 19, 14, 0),
      endAt: Date.UTC(2026, 10, 19, 15, 0),
    });
    expect(block.taskId).toBe(task.id);
    expect(block.allDay).toBe(false);
    expect(block.rrule).toBeNull();

    const agenda = await getProjectAgenda(project.id, {
      from: Date.UTC(2026, 10, 1),
      to: Date.UTC(2026, 11, 1),
    });
    expect(agenda.items.map((item) => [item.kind, item.title])).toEqual([
      ['task', 'Comprar tinta'],
      ['event', 'Comprar tinta'],
      ['project', 'Reforma · Demolição'],
      ['project', 'Reforma'],
    ]);
    const marker = agenda.items.find((item) => item.kind === 'project');
    expect(marker?.palette).toBe('amber');
    expect(marker?.icon).toBe('folder-kanban');
    expect(marker?.meta.projectItem).toBe('milestone');
    expect(marker?.meta.milestoneId).toBe(milestone.id);
    const taskItem = agenda.items.find((item) => item.kind === 'task');
    expect(taskItem?.meta.projectPalette).toBe('amber');
    expect(taskItem?.meta.projectName).toBe('Reforma');
    expect(agenda.items.find((item) => item.kind === 'event')?.meta.taskId).toBe(task.id);
  });

  it('bloco de tempo nasce local, ligado à tarefa, e some com a tarefa', async () => {
    const api = setup();
    const project = await createProject({ name: 'Reforma' });
    const task = api.addTask('Demolir', { projectId: project.id });

    const block = await createTimeBlock(task.id, {
      startAt: Date.UTC(2026, 10, 19, 14, 0),
      endAt: Date.UTC(2026, 10, 19, 15, 30),
    });
    expect(block).toMatchObject({
      taskId: task.id,
      taskOccurrenceAt: null,
      allDay: false,
      origin: 'local',
      startAt: Date.UTC(2026, 10, 19, 14, 0),
      endAt: Date.UTC(2026, 10, 19, 15, 30),
    });

    const tooLong = await failureOf(
      createTimeBlock(task.id, {
        startAt: Date.UTC(2026, 10, 19, 8, 0),
        endAt: Date.UTC(2026, 10, 19, 20, 0),
      }),
    );
    expect(isApiError(tooLong) && tooLong.status === 400).toBe(true);

    await api.constructor.prototype;
    const response = await fetch(`/api/v1/tasks/${task.id}`, {
      method: 'DELETE',
      headers: { 'X-Cupula-Request': '1' },
    });
    expect(response.ok).toBe(true);
    expect(api.events.find((item) => item.id === block.id)?.deletedAt).not.toBeNull();
  });

  it('traduz o 409 de revisão do projeto em conflito tipado', async () => {
    const api = setup();
    const project = await createProject({ name: 'Reforma' });
    await updateProject(project.id, { baseRevision: 1, name: 'Reforma 2' });

    const error = await failureOf(
      updateProject(project.id, { baseRevision: 1, name: 'Outra aba' }),
    );
    expect(isProjectConflict(error)).toBe(true);
    if (!isProjectConflict(error)) throw new Error('Era para ser conflito de projeto.');
    expect(error.projectId).toBe(project.id);
    expect(error.currentRevision).toBe(2);
    expect(api.projects[0]?.name).toBe('Reforma 2');
  });
});
