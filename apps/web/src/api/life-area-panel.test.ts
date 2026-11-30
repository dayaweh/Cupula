import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getLifeAreaPanel } from './life-area-panel.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente do painel por área', () => {
  it('área desconhecida responde 404', async () => {
    setup();

    await expect(getLifeAreaPanel('00000000-0000-7000-8000-999999999999')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('traz projeto, tarefas, metas, hábitos, sonhos, viagens, pessoas e a roda', async () => {
    const api = setup();
    const area = api.addLifeArea('Trabalho');
    const project = api.addProject('Reforma', { lifeAreaId: area.id });
    const projectRecord = api.projects.find((item) => item.id === project.id);
    if (projectRecord !== undefined) projectRecord.manualProgress = 40;
    const tarefa = api.addTask('Rascunho', { dueDate: '2026-12-01' });
    const taskRecord = api.tasks.find((item) => item.id === tarefa.id);
    if (taskRecord !== undefined) taskRecord.lifeAreaId = area.id;
    const goal = api.addGoal('Publicar', { lifeAreaId: area.id });
    api.addHabit('Escrever', { lifeAreaId: area.id, icon: 'pen' });
    api.addDream('Morar fora', { lifeAreaId: area.id });
    api.addTravelTrip('Lisboa', { lifeAreaId: area.id });
    api.addPerson('Ana', { lifeAreaId: area.id });
    api.addLifeWheelScore('2026-10', area.id, 5);
    api.addLifeWheelScore('2026-11', area.id, 7);

    const panel = await getLifeAreaPanel(area.id);

    expect(panel.area.id).toBe(area.id);
    expect(panel.projects).toEqual([
      { id: project.id, name: 'Reforma', status: 'Ideia', percent: 40 },
    ]);
    expect(panel.tasks.items.map((item) => item.id)).toEqual([tarefa.id]);
    expect(panel.goals.map((item) => item.id)).toEqual([goal.id]);
    expect(panel.habits.map((item) => item.title)).toEqual(['Escrever']);
    expect(panel.dreams.map((item) => item.title)).toEqual(['Morar fora']);
    expect(panel.trips.map((item) => item.name)).toEqual(['Lisboa']);
    expect(panel.people.map((item) => item.name)).toEqual(['Ana']);
    expect(panel.wheel.map((item) => item.month)).toEqual(['2026-10', '2026-11']);
    expect(panel.wheel.map((item) => item.score)).toEqual([5, 7]);
  });

  it('conta tarefas concluídas nos últimos 30 dias e lista as notas dos itens', async () => {
    const api = setup();
    const area = api.addLifeArea('Casa');
    const page = api.addPage('Nota da meta');
    const goal = api.addGoal('Organizar', { lifeAreaId: area.id, pageId: page.id });
    const project = api.addProject('Armários', { lifeAreaId: area.id, pageId: page.id });
    const done = api.addTask('Limpar', { dueDate: '2026-11-01' });
    const doneRecord = api.tasks.find((item) => item.id === done.id);
    if (doneRecord !== undefined) {
      doneRecord.lifeAreaId = area.id;
      doneRecord.status = 'done';
      doneRecord.completedAt = Date.UTC(2026, 10, 1, 10, 0);
    }
    const old = api.addTask('Antiga', { dueDate: '2026-09-01' });
    const oldRecord = api.tasks.find((item) => item.id === old.id);
    if (oldRecord !== undefined) {
      oldRecord.lifeAreaId = area.id;
      oldRecord.status = 'done';
      oldRecord.completedAt = Date.UTC(2026, 8, 1, 10, 0);
    }

    const panel = await getLifeAreaPanel(area.id);

    expect(panel.tasks.doneLast30).toBe(1);
    expect(panel.notes).toEqual([
      { id: page.id, title: 'Nota da meta', updatedAt: page.updatedAt },
    ]);
    expect(panel.projects.map((item) => item.id)).toEqual([project.id]);
    expect(panel.goals.map((item) => item.id)).toEqual([goal.id]);
  });

  it('área apagada responde 404', async () => {
    const api = setup();
    const area = api.addLifeArea('Temporária');
    api.lifeAreas = api.lifeAreas.filter((item) => item.id !== area.id);

    await expect(getLifeAreaPanel(area.id)).rejects.toMatchObject({ status: 404 });
  });
});
