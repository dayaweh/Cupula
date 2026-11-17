import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  archiveHabit,
  clearHabitLog,
  createHabit,
  deleteHabit,
  getHabit,
  getHabitStats,
  incrementHabitLog,
  isHabitConflict,
  listHabitToday,
  listHabits,
  reorderHabits,
  setHabitLog,
  unarchiveHabit,
  updateHabit,
} from './habits.ts';

/*
 * Cliente de Hábitos (contrato da fase 4, seções 5.1 e 5.5).
 *
 * O que está em teste: o formato de cada chamada (método, caminho, query e corpo), a validação
 * da resposta pelos schemas de saída e a tradução do `409` de revisão. O cálculo de sequência
 * e calor é do domínio (B1) e não é refeito aqui.
 */

const DAY = '2026-11-13';

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Hábitos: consultas', () => {
  it('lista os hábitos vivos na ordem manual e inclui arquivados quando pedido', async () => {
    const api = new FakeApi().install();
    api.addHabit('Água', { kind: 'quantity', target: 2, unit: 'L' });
    api.addHabit('Ler', { position: 1 });
    api.addHabit('Antigo', { archivedAt: api.now, position: 2 });

    const active = await listHabits();
    expect(active.items.map((item) => item.title)).toEqual(['Água', 'Ler']);
    expect(active.items[0]?.revision).toBe(1);

    const all = await listHabits(true);
    expect(all.items.map((item) => item.title)).toEqual(['Água', 'Ler', 'Antigo']);

    const calls = api.callsTo('GET', '/habits');
    expect(calls).toHaveLength(2);
    expect(calls[0]?.query.get('archived')).toBeNull();
    expect(calls[1]?.query.get('archived')).toBe('true');
  });

  it('devolve os hábitos agendados no dia com valor, meta e semana', async () => {
    const api = new FakeApi().install();
    const agua = api.addHabit('Água', {
      kind: 'quantity',
      target: 2_000,
      unit: 'ml',
      step: 250,
    });
    api.addHabit('Só segunda', { frequency: 'weekdays', daysOfWeek: [1] });
    api.addHabitLog(agua.id, DAY, 1_500);

    const today = await listHabitToday(DAY);
    expect(today.day).toBe(DAY);
    expect(today.items.map((item) => item.title)).toEqual(['Água']);
    expect(today.items[0]?.habitId).toBe(agua.id);
    expect(today.items[0]?.value).toBe(1_500);
    expect(today.items[0]?.target).toBe(2_000);
    expect(today.items[0]?.done).toBe(false);
    expect(today.items[0]?.week).toEqual({ done: 0, target: 7 });
    expect(api.callsTo('GET', '/habits/today')[0]?.query.get('day')).toBe(DAY);
  });

  it('recusa dia que não existe na consulta do dia', async () => {
    new FakeApi().install();
    const error = await failureOf(listHabitToday('2026-02-30'));
    expect(isApiError(error) && error.status === 400).toBe(true);
  });

  it('lê o detalhe de um hábito', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Ler', { icon: 'book' });
    const detail = await getHabit(habit.id);
    expect(detail.id).toBe(habit.id);
    expect(detail.icon).toBe('book');
    expect(detail.frequency).toBe('daily');
  });

  it('pede a estatística com a janela e o balde, e valida a resposta', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', {
      kind: 'quantity',
      target: 2,
      unit: 'L',
      startDay: '2026-11-01',
    });
    api.addHabitLog(habit.id, '2026-11-11', 2);
    api.addHabitLog(habit.id, '2026-11-12', 1);
    api.addHabitLog(habit.id, DAY, 2);

    const stats = await getHabitStats(habit.id, {
      from: '2026-11-01',
      to: DAY,
      bucket: 'week',
    });

    expect(stats.habitId).toBe(habit.id);
    expect(stats.bucket).toBe('week');
    expect(stats.heatmap).toHaveLength(371);
    expect(stats.streak.unit).toBe('day');
    expect(stats.period.from).toBe('2026-11-01');
    expect(stats.period.done).toBe(2);
    expect(stats.series.length).toBeGreaterThan(0);

    const call = api.callsTo('GET', `/habits/${habit.id}/stats`)[0];
    expect(call?.query.get('from')).toBe('2026-11-01');
    expect(call?.query.get('to')).toBe(DAY);
    expect(call?.query.get('bucket')).toBe('week');
  });
});

describe('cliente de Hábitos: escritas de cadastro', () => {
  it('cria um hábito de quantidade com o incremento padrão da meta', async () => {
    new FakeApi().install();
    const created = await createHabit({
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      frequency: 'daily',
    });
    expect(created.title).toBe('Beber água');
    expect(created.target).toBe(3);
    expect(created.step).toBe(3);
    expect(created.revision).toBe(1);
    expect(created.archivedAt).toBeNull();
  });

  it('edita com baseRevision e traduz o 409 em conflito de hábito', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Ler');
    const updated = await updateHabit(habit.id, { baseRevision: 1, title: 'Ler mais' });
    expect(updated.title).toBe('Ler mais');
    expect(updated.revision).toBe(2);

    const error = await failureOf(updateHabit(habit.id, { baseRevision: 1, title: 'Outra aba' }));
    expect(isHabitConflict(error)).toBe(true);
    if (!isHabitConflict(error)) throw new Error('Era para ser conflito de hábito.');
    expect(error.entity).toBe('habit');
    expect(error.habitId).toBe(habit.id);
    expect(error.currentRevision).toBe(2);
    expect(api.habits[0]?.title).toBe('Ler mais');
  });

  it('arquiva, desarquiva e reordena', async () => {
    const api = new FakeApi().install();
    const agua = api.addHabit('Água');
    const ler = api.addHabit('Ler', { position: 1 });

    const archived = await archiveHabit(agua.id);
    expect(archived.archivedAt).toBe(api.now);
    expect((await listHabits()).items.map((item) => item.title)).toEqual(['Ler']);

    const restored = await unarchiveHabit(agua.id);
    expect(restored.archivedAt).toBeNull();

    const ordered = await reorderHabits([ler.id, agua.id]);
    expect(ordered.items.map((item) => item.title)).toEqual(['Ler', 'Água']);
    expect(ordered.items.map((item) => item.position)).toEqual([0, 1]);
  });

  it('exclui em definitivo pelo serviço e devolve a confirmação', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Ler');
    expect(await deleteHabit(habit.id)).toEqual({ ok: true });
    expect((await listHabits()).items).toEqual([]);
    expect(api.habits[0]?.deletedAt).toBe(api.now);
  });
});

describe('cliente de Hábitos: registro do dia', () => {
  it('define o valor absoluto do dia', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', { kind: 'quantity', target: 2_000, unit: 'ml' });

    const result = await setHabitLog(habit.id, DAY, { value: 1_500 });
    expect(result.value).toBe(1_500);
    expect(result.done).toBe(false);
    expect(result.target).toBe(2_000);

    const call = api.callsTo('PUT', `/habits/${habit.id}/logs/${DAY}`)[0];
    expect(call?.body).toEqual({ value: 1_500 });
    expect(call?.headers.get('X-Cupula-Request')).toBe('1');
  });

  it('incrementa duas vezes somando no servidor e aceita o botão de menos', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', { kind: 'quantity', target: 2_000, unit: 'ml', step: 250 });

    const first = await incrementHabitLog(habit.id, DAY, { delta: 250 });
    expect(first.value).toBe(250);
    const second = await incrementHabitLog(habit.id, DAY, { delta: 1_750 });
    expect(second.value).toBe(2_000);
    expect(second.done).toBe(true);
    const minus = await incrementHabitLog(habit.id, DAY, { delta: -100 });
    expect(minus.value).toBe(1_900);
    expect(minus.done).toBe(false);
    // O incremento nunca deixa o dia abaixo de zero (4.2).
    const floor = await incrementHabitLog(habit.id, DAY, { delta: -5_000 });
    expect(floor.value).toBe(0);
    expect(api.habitLogs).toEqual([]);
  });

  it('zera o dia apagando a linha', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', { kind: 'quantity', target: 2, unit: 'L' });
    await setHabitLog(habit.id, DAY, { value: 2 });
    expect(api.habitLogs).toHaveLength(1);

    const cleared = await clearHabitLog(habit.id, DAY);
    expect(cleared.value).toBe(0);
    expect(cleared.done).toBe(false);
    expect(api.habitLogs).toEqual([]);
  });

  it('recusa dia futuro e dia anterior ao início do hábito', async () => {
    const api = new FakeApi().install();
    const habit = api.addHabit('Água', { kind: 'quantity', target: 2, unit: 'L' });

    const future = await failureOf(setHabitLog(habit.id, '2026-11-14', { value: 1 }));
    expect(isApiError(future) && future.status === 400).toBe(true);

    const before = await failureOf(setHabitLog(habit.id, '2026-11-12', { value: 1 }));
    expect(isApiError(before) && before.status === 400).toBe(true);
  });
});
