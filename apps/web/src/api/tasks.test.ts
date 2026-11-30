import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  completeTask,
  createTask,
  createTaskFromChecklist,
  deleteTask,
  getTask,
  isTaskConflict,
  linkTaskPage,
  listTasks,
  listTodayTasks,
  moveTask,
  reopenTask,
  updateTask,
} from './tasks.ts';

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

function titles(items: readonly { title: string }[]): string[] {
  return items.map((item) => item.title);
}

describe('cliente de Tarefas: listas', () => {
  it('separa Hoje, Próximos, Atrasadas e Sem data', async () => {
    const api = new FakeApi().install();
    api.addTask('Hoje', { dueDate: '2026-11-13' });
    api.addTask('Amanhã', { dueDate: '2026-11-14' });
    api.addTask('Atrasada', { dueDate: '2026-11-10', priority: 'high' });
    api.addTask('Sem data');
    api.addTask('Concluída hoje', { dueDate: '2026-11-13', status: 'done' });
    api.addTask('Hoje às 18h', { dueAt: Date.UTC(2026, 10, 13, 18, 0) });

    const today = await listTasks({ view: 'today' });
    expect(titles(today.items)).toEqual(['Hoje', 'Hoje às 18h']);

    expect(titles((await listTasks({ view: 'upcoming' })).items)).toEqual(['Amanhã']);
    expect(titles((await listTasks({ view: 'overdue' })).items)).toEqual(['Atrasada']);
    expect(titles((await listTasks({ view: 'no_date' })).items)).toEqual(['Sem data']);
    const all = await listTasks({ view: 'all' });
    expect(all.items).toHaveLength(6);
    expect(all.items.find((item) => item.title === 'Concluída hoje')?.status).toBe('done');
  });

  it('ordena por prioridade dentro do mesmo dia e pagina por cursor', async () => {
    const api = new FakeApi().install();
    api.addTask('Baixa', { dueDate: '2026-11-13', priority: 'low' });
    api.addTask('Alta', { dueDate: '2026-11-13', priority: 'high' });
    api.addTask('Média', { dueDate: '2026-11-13', priority: 'medium' });

    const first = await listTasks({ view: 'today', limit: 2 });
    expect(titles(first.items)).toEqual(['Alta', 'Média']);
    expect(first.nextCursor).not.toBeNull();
    if (first.nextCursor === null) throw new Error('Era para ter próxima página.');

    const second = await listTasks({ view: 'today', limit: 2, cursor: first.nextCursor });
    expect(titles(second.items)).toEqual(['Baixa']);
    expect(second.nextCursor).toBeNull();
  });

  it('filtra por tag e por nota, e esconde subtarefas das listas', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Projeto');
    const tag = { id: api.id(), name: 'casa', color: null, createdAt: api.now, updatedAt: api.now };
    api.tags.push(tag);
    const parent = api.addTask('Tarefa', {
      dueDate: '2026-11-13',
      tagIds: [tag.id],
      pageId: page.id,
    });
    api.addTask('Subtarefa', { parentId: parent.id, dueDate: '2026-11-13' });

    expect(titles((await listTasks({ view: 'today' })).items)).toEqual(['Tarefa']);
    expect(titles((await listTasks({ view: 'today', tagId: tag.id })).items)).toEqual(['Tarefa']);
    expect(titles((await listTasks({ view: 'today', pageId: page.id })).items)).toEqual(['Tarefa']);
    expect(titles((await listTasks({ view: 'today', parentId: parent.id })).items)).toEqual([
      'Subtarefa',
    ]);

    const detail = await getTask(parent.id);
    expect(detail.subtasks.map((item) => item.title)).toEqual(['Subtarefa']);
    expect(detail.tagIds).toEqual([tag.id]);
  });

  it('filtra pelo foco da semana pedido ao servidor', async () => {
    const api = new FakeApi().install();
    const focused = api.addTask('No foco');
    api.addTask('Fora do foco');
    api.taskFocus.push({ id: api.id(), taskId: focused.id, weekStart: '2026-11-09' });

    const result = await listTasks({ view: 'all', focusWeek: '2026-11-09' });

    expect(titles(result.items)).toEqual(['No foco']);
    expect(api.callsTo('GET', '/tasks')[0]?.query.get('focusWeek')).toBe('2026-11-09');
  });

  it('filtra pelo texto do título pedido ao servidor', async () => {
    const api = new FakeApi().install();
    api.addTask('Reunião com a equipe');
    api.addTask('Comprar pão');

    const result = await listTasks({ view: 'all', q: 'reuniao' });

    expect(titles(result.items)).toEqual(['Reunião com a equipe']);
    expect(api.callsTo('GET', '/tasks')[0]?.query.get('q')).toBe('reuniao');
  });

  it('devolve hoje e atrasadas no bloco da Início', async () => {
    const api = new FakeApi().install();
    api.addTask('Hoje', { dueDate: '2026-11-13' });
    api.addTask('Atrasada', { dueDate: '2026-11-01' });

    const block = await listTodayTasks();
    expect(titles(block.today)).toEqual(['Hoje']);
    expect(titles(block.overdue)).toEqual(['Atrasada']);
  });

  it('respeita o dia informado na consulta', async () => {
    const api = new FakeApi().install();
    api.addTask('Hoje', { dueDate: '2026-11-13' });
    api.addTask('Amanhã', { dueDate: '2026-11-14' });

    expect(titles((await listTasks({ view: 'today', date: '2026-11-14' })).items)).toEqual([
      'Amanhã',
    ]);
  });
});

describe('cliente de Tarefas: escritas', () => {
  it('cria, edita e sobe a revisão', async () => {
    new FakeApi().install();
    const created = await createTask({ title: 'Comprar pão', dueDate: '2026-11-13' });
    expect(created.status).toBe('open');
    expect(created.revision).toBe(1);

    const updated = await updateTask(created.id, {
      baseRevision: 1,
      priority: 'high',
      notes: 'Na padaria da esquina',
    });
    expect(updated.priority).toBe('high');
    expect(updated.revision).toBe(2);
    expect(updated.notes).toBe('Na padaria da esquina');
  });

  it('409 de revisão vira conflito de tarefa com currentRevision', async () => {
    const api = new FakeApi().install();
    const task = api.addTask('Tarefa');
    await updateTask(task.id, { baseRevision: 1, title: 'Tarefa nova' });

    const error = await failureOf(updateTask(task.id, { baseRevision: 1, title: 'Outra aba' }));
    expect(isTaskConflict(error)).toBe(true);
    if (!isTaskConflict(error)) throw new Error('Era para ser conflito de tarefa.');
    expect(error.entityId).toBe(task.id);
    expect(error.currentRevision).toBe(2);
    expect(error.updatedAt).toBe(api.now);
  });

  it('conclui tarefa simples e reabre', async () => {
    const api = new FakeApi().install();
    const task = api.addTask('Lavar louça', { dueDate: '2026-11-13' });

    const completed = await completeTask(task.id, { baseRevision: 1 });
    expect(completed.task.status).toBe('done');
    expect(completed.task.completedAt).toBe(api.now);
    expect(completed.next).toBeNull();
    expect((await listTasks({ view: 'overdue' })).items).toHaveLength(0);

    const reopened = await reopenTask(task.id, { baseRevision: completed.task.revision });
    expect(reopened.status).toBe('open');
    expect(reopened.completedAt).toBeNull();
  });

  it('concluir tarefa recorrente rola a data e mantém aberta', async () => {
    const api = new FakeApi().install();
    const task = api.addTask('Diária', { dueDate: '2026-11-10', rrule: 'FREQ=DAILY' });

    const completed = await completeTask(task.id, { baseRevision: 1 });
    expect(completed.task.status).toBe('open');
    expect(completed.task.dueDate).toBe('2026-11-14');
    expect(completed.next?.dueDate).toBe('2026-11-14');
  });

  it('reordena antes de outra tarefa', async () => {
    const api = new FakeApi().install();
    const um = api.addTask('Um', { dueDate: '2026-11-13' });
    const dois = api.addTask('Dois', { dueDate: '2026-11-13' });
    const tres = api.addTask('Três', { dueDate: '2026-11-13' });

    const moved = await moveTask(tres.id, { beforeId: um.id, baseRevision: 1 });
    expect(titles((await listTasks({ view: 'today' })).items)).toEqual(['Três', 'Um', 'Dois']);

    await moveTask(tres.id, { beforeId: null, baseRevision: moved.revision });
    expect(titles((await listTasks({ view: 'today' })).items)).toEqual(['Um', 'Dois', 'Três']);
    expect(dois.position).toBe(1);
  });

  it('cria tarefa a partir de item de checklist, ligada à nota', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Reunião');

    const task = await createTaskFromChecklist({
      pageId: page.id,
      blockId: api.id(),
      text: 'Enviar ata',
    });
    expect(task.title).toBe('Enviar ata');
    expect(task.pageId).toBe(page.id);
    expect(titles((await listTasks({ view: 'no_date' })).items)).toEqual(['Enviar ata']);
  });

  it('liga a nota, recusa nota inexistente e apaga a tarefa', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Projeto');
    const task = api.addTask('Tarefa');

    const linked = await linkTaskPage(task.id, { pageId: page.id });
    expect(linked.pageId).toBe(page.id);

    const missing = await failureOf(linkTaskPage(task.id, { pageId: api.id() }));
    expect(isApiError(missing) && missing.status === 404).toBe(true);

    expect(await deleteTask(task.id)).toEqual({ ok: true });
    const gone = await failureOf(getTask(task.id));
    expect(isApiError(gone) && gone.status === 404).toBe(true);
  });
});
