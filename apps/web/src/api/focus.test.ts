import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { completeTask } from './tasks.ts';
import { listFocus, markTaskFocus, unmarkTaskFocus } from './focus.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente do Foco da semana', () => {
  it('marcar e desmarcar a mesma tarefa, com listagem por semana', async () => {
    const api = setup();
    const task = api.addTask('Terminar a proposta');

    await markTaskFocus(task.id, { weekStart: '2026-11-09' });
    await markTaskFocus(task.id, { weekStart: '2026-11-09' });

    const marked = await listFocus('2026-11-09');
    expect(marked.count).toBe(1);
    expect(marked.items.map((item) => item.id)).toEqual([task.id]);
    expect(marked.items[0]?.weekStart).toBe('2026-11-09');
    expect(api.callsTo('PUT', `/tasks/${task.id}/focus`)).toHaveLength(2);

    await unmarkTaskFocus(task.id, '2026-11-09');
    expect((await listFocus('2026-11-09')).count).toBe(0);
  });

  it('sem weekStart, lista a semana corrente do relógio do fake', async () => {
    const api = setup();
    const task = api.addTask('Foco da semana');
    await markTaskFocus(task.id, { weekStart: '2026-11-09' });

    expect((await listFocus()).items.map((item) => item.id)).toEqual([task.id]);
  });

  it('tarefa concluída continua no foco, marcada como feita', async () => {
    const api = setup();
    const task = api.addTask('Foco concluído');
    await markTaskFocus(task.id, { weekStart: '2026-11-09' });

    await completeTask(task.id, { baseRevision: task.revision });

    const focus = await listFocus('2026-11-09');
    expect(focus.items.map((item) => item.status)).toEqual(['done']);
  });

  it('tarefa apagada some da listagem', async () => {
    const api = setup();
    const task = api.addTask('Foco apagado');
    await markTaskFocus(task.id, { weekStart: '2026-11-09' });
    const record = api.tasks.find((item) => item.id === task.id);
    if (record !== undefined) record.deletedAt = api.now;

    expect((await listFocus('2026-11-09')).count).toBe(0);
  });

  it('tarefa fechada é recusada ao marcar', async () => {
    const api = setup();
    const task = api.addTask('Já feita');
    await completeTask(task.id, { baseRevision: task.revision });
    const done = api.tasks.find((item) => item.id === task.id);
    if (done !== undefined) done.status = 'done';

    await expect(markTaskFocus(task.id, { weekStart: '2026-11-09' })).rejects.toMatchObject({
      status: 400,
      code: 'focus_task_closed',
    });
  });

  it('teto duro de 50 tarefas por semana', async () => {
    const api = setup();
    for (let index = 0; index < 50; index += 1) {
      const task = api.addTask(`Foco ${String(index + 1)}`);
      await markTaskFocus(task.id, { weekStart: '2026-11-09' });
    }
    const extra = api.addTask('Foco 51');

    await expect(markTaskFocus(extra.id, { weekStart: '2026-11-09' })).rejects.toMatchObject({
      status: 400,
      code: 'focus_limit',
    });
    expect((await listFocus('2026-11-09')).count).toBe(50);
  });

  it('weekStart fora de segunda é recusado antes da chamada', () => {
    const api = setup();
    const task = api.addTask('Semana inválida');

    expect(() => markTaskFocus(task.id, { weekStart: '2026-11-10' })).toThrow();
    expect(api.callsTo('PUT', `/tasks/${task.id}/focus`)).toHaveLength(0);
  });
});
