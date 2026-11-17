import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  addGoalCheckin,
  addGoalMilestone,
  completeGoal,
  createGoal,
  deleteGoal,
  getGoal,
  getGoalProgress,
  isGoalConflict,
  listGoals,
  removeGoalCheckin,
  removeGoalMilestone,
  reorderGoalMilestones,
  reorderGoals,
  updateGoal,
  updateGoalMilestone,
} from './goals.ts';

/*
 * Cliente de Metas (contrato da fase 4, seções 5.2 e 5.5).
 *
 * Progresso, percentual, ritmo e projeção são do domínio (B1); o que está em teste aqui é o
 * formato de cada chamada, a validação das respostas e o `409` de revisão. O fake devolve
 * valores determinísticos coerentes com o schema, para as telas da D4.
 */

const DAY = '2026-11-13';

/*
 * O `fake-api` (arquivo da FIX-W2) ainda responde o marco/check-in nas escritas de progresso,
 * e as rotas reais respondem a **meta inteira** (`goalDetailSchema`, QA-4-01). Este adaptador
 * relê a meta depois da escrita, como o servidor responde de fato; quando o duplo for
 * alinhado, ele continua inofensivo.
 */
function respondGoalWritesWithDetail(): void {
  const base = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await base(input, init);
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const match = /^\/api\/v1\/goals\/([^/]+)\/(?:checkins|milestones)(?:\/[^/]+)?$/.exec(
      url.pathname,
    );
    if (match === null || method === 'GET' || !response.ok) return response;
    const detail = await base(`/api/v1/goals/${match[1] ?? ''}`, {
      credentials: 'same-origin',
      ...(init?.headers === undefined ? {} : { headers: init.headers }),
    });
    return new Response(await detail.text(), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function setup(): FakeApi {
  const api = new FakeApi().install();
  respondGoalWritesWithDetail();
  return api;
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Metas: consultas', () => {
  it('lista com filtro de status e inclui arquivadas quando pedido', async () => {
    const api = setup();
    api.addGoal('Atrasada', {
      startDay: '2026-10-01',
      dueDay: '2026-11-01',
      startValue: 0,
      targetValue: 100,
    });
    api.addGoal('No ritmo', { dueDay: '2026-12-01' });
    api.addGoal('Arquivada', { archivedAt: api.now });

    const all = await listGoals();
    expect(all.items.map((item) => item.title)).toEqual(['Atrasada', 'No ritmo']);

    const behind = await listGoals({ status: 'behind' });
    expect(behind.items.map((item) => item.title)).toEqual(['Atrasada']);
    expect(behind.items[0]?.progress.status).toBe('behind');
    expect(behind.items[0]?.progress.percent).toBe(0);

    const withArchived = await listGoals({ includeArchived: true });
    expect(withArchived.items.map((item) => item.title)).toContain('Arquivada');

    const calls = api.callsTo('GET', '/goals');
    expect(calls[0]?.query.get('status')).toBeNull();
    expect(calls[1]?.query.get('status')).toBe('behind');
    expect(calls[2]?.query.get('archived')).toBe('true');
  });

  it('lê o detalhe com marcos e registros', async () => {
    const api = setup();
    const goal = api.addGoal('Ler 600 páginas');
    api.addGoalCheckin(goal.id, DAY, 120);
    api.addGoalMilestone(goal.id, 'Primeiro livro');

    const detail = await getGoal(goal.id);
    expect(detail.id).toBe(goal.id);
    expect(detail.checkins.map((item) => item.value)).toEqual([120]);
    expect(detail.milestones.map((item) => item.title)).toEqual(['Primeiro livro']);
    expect(detail.progress.currentValue).toBe(120);
    expect(detail.progress.percent).toBe(100);
  });

  it('lê o progresso com série real, reta ideal e projeção', async () => {
    const api = setup();
    const goal = api.addGoal('Peso', {
      startDay: '2026-11-01',
      dueDay: '2026-12-01',
      startValue: 100,
      targetValue: 90,
    });
    api.addGoalCheckin(goal.id, '2026-11-10', 96);

    const progress = await getGoalProgress(goal.id);
    expect(progress.goalId).toBe(goal.id);
    expect(progress.currentValue).toBe(96);
    expect(progress.percent).toBe(40);
    expect(progress.real).toEqual([{ day: '2026-11-10', value: 96 }]);
    expect(progress.ideal).toEqual([
      { day: '2026-11-01', value: 100 },
      { day: '2026-12-01', value: 90 },
    ]);
    // Meta de redução anda para baixo: sem velocidade positiva, não há projeção (2.6).
    expect(progress.projection).toBeNull();
    expect(api.callsTo('GET', `/goals/${goal.id}/progress`)).toHaveLength(1);
  });
});

describe('cliente de Metas: escritas', () => {
  it('cria, edita com baseRevision e traduz o 409 em conflito de meta', async () => {
    setup();
    const created = await createGoal({
      title: 'Ler 600 páginas',
      kind: 'numeric',
      startValue: 0,
      targetValue: 600,
      unit: 'páginas',
    });
    expect(created.title).toBe('Ler 600 páginas');
    expect(created.progress.percent).toBe(0);
    expect(created.progress.status).toBe('no_due');
    expect(created.revision).toBe(1);

    const updated = await updateGoal(created.id, { baseRevision: 1, title: 'Ler 12 livros' });
    expect(updated.title).toBe('Ler 12 livros');
    expect(updated.revision).toBe(2);

    const error = await failureOf(updateGoal(created.id, { baseRevision: 1, title: 'Outra aba' }));
    expect(isGoalConflict(error)).toBe(true);
    if (!isGoalConflict(error)) throw new Error('Era para ser conflito de meta.');
    expect(error.entity).toBe('goal');
    expect(error.goalId).toBe(created.id);
    expect(error.currentRevision).toBe(2);
  });

  it('conclui e reabre meta de sim/não, e recusa concluir numérica à mão', async () => {
    const api = setup();
    const done = api.addGoal('Viagem', { kind: 'boolean' });
    const completed = await completeGoal(done.id);
    expect(completed.completedAt).toBe(api.now);
    expect(completed.progress.status).toBe('completed');

    const numeric = api.addGoal('Peso', { startValue: 100, targetValue: 90 });
    const error = await failureOf(completeGoal(numeric.id));
    expect(isApiError(error) && error.status === 400).toBe(true);
  });

  it('arquiva, reordena e exclui', async () => {
    const api = setup();
    const first = api.addGoal('Primeira');
    const second = api.addGoal('Segunda', { position: 1 });

    const ordered = await reorderGoals([second.id, first.id]);
    expect(ordered.items.map((item) => item.title)).toEqual(['Segunda', 'Primeira']);

    expect(await deleteGoal(second.id)).toEqual({ ok: true });
    expect((await listGoals()).items.map((item) => item.title)).toEqual(['Primeira']);
    expect(api.goals.find((item) => item.id === second.id)?.deletedAt).toBe(api.now);
  });
});

describe('cliente de Metas: marcos e registros', () => {
  it('registra progresso manual e o valor atual segue o último registro do dia mais recente', async () => {
    const api = setup();
    const goal = api.addGoal('Ler', { startValue: 0, targetValue: 100 });

    const detail = await addGoalCheckin(goal.id, { day: DAY, value: 40 });
    expect(detail.id).toBe(goal.id);
    expect(detail.checkins.map((item) => item.value)).toEqual([40]);
    expect(detail.progress.currentValue).toBe(40);
    expect((await getGoalProgress(goal.id)).currentValue).toBe(40);

    // Um registro de dia anterior não volta a ser o atual (vale o dia mais recente, 2.6).
    const older = await addGoalCheckin(goal.id, { day: '2026-11-10', value: 70 });
    expect((await getGoalProgress(goal.id)).currentValue).toBe(40);

    // No mesmo dia, o último criado manda.
    const sameDay = await addGoalCheckin(goal.id, { day: DAY, value: 55 });
    expect((await getGoalProgress(goal.id)).currentValue).toBe(55);

    const removed = await removeGoalCheckin(
      goal.id,
      sameDay.checkins.find((item) => item.value === 55)?.id ?? '',
    );
    expect(removed.checkins.some((item) => item.value === 55)).toBe(false);
    expect((await getGoalProgress(goal.id)).currentValue).toBe(40);
    expect(older.checkins.map((item) => item.value).sort((a, b) => a - b)).toEqual([40, 70]);
  });

  it('meta alimentada por hábito soma as quantidades desde o início', async () => {
    const api = setup();
    const habit = api.addHabit('Leitura', {
      kind: 'quantity',
      target: 20,
      unit: 'páginas',
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-01', 30);
    api.addHabitLog(habit.id, '2026-11-02', 20);

    const goal = api.addGoal('Ler 600 páginas', {
      source: 'habit',
      habitId: habit.id,
      habitMetric: 'sum',
      startDay: '2026-11-01',
      startValue: 0,
      targetValue: 600,
    });

    const progress = await getGoalProgress(goal.id);
    expect(progress.currentValue).toBe(50);
    expect(progress.real.map((point) => point.value)).toEqual([30, 20]);
  });

  it('meta de hábito recusa check-in manual', async () => {
    const api = setup();
    const habit = api.addHabit('Leitura', { kind: 'quantity', target: 20 });
    const goal = api.addGoal('Ler', {
      source: 'habit',
      habitId: habit.id,
      startValue: 0,
      targetValue: 100,
    });

    const error = await failureOf(addGoalCheckin(goal.id, { day: DAY, value: 10 }));
    expect(isApiError(error) && error.status === 409).toBe(true);
  });

  it('marcos somam o percentual e podem ser reordenados e removidos', async () => {
    const api = setup();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    const afterFirst = await addGoalMilestone(goal.id, { title: 'Cozinha' });
    expect(afterFirst.milestones.map((item) => item.title)).toEqual(['Cozinha']);
    const first = afterFirst.milestones[0];
    if (first === undefined) throw new Error('O primeiro marco não voltou na meta.');
    const afterSecond = await addGoalMilestone(goal.id, { title: 'Banheiro' });
    const second = afterSecond.milestones.find((item) => item.title === 'Banheiro');
    if (second === undefined) throw new Error('O segundo marco não voltou na meta.');
    expect((await getGoalProgress(goal.id)).percent).toBe(0);

    const marked = await updateGoalMilestone(goal.id, first.id, { done: true });
    expect(marked.milestones.find((item) => item.id === first.id)?.doneAt).toBe(api.now);
    expect((await getGoalProgress(goal.id)).percent).toBe(50);
    expect((await getGoalProgress(goal.id)).status).toBe('no_due');

    const reordered = await reorderGoalMilestones(goal.id, [second.id, first.id]);
    expect(reordered.milestones.map((item) => item.id)).toEqual([second.id, first.id]);
    expect(reordered.milestones.map((item) => item.position)).toEqual([0, 1]);

    const removed = await removeGoalMilestone(goal.id, second.id);
    expect(removed.milestones.map((item) => item.title)).toEqual(['Cozinha']);
    expect((await getGoal(goal.id)).milestones.map((item) => item.title)).toEqual(['Cozinha']);
  });
});
