import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  checkRoutineStep,
  createRoutine,
  deleteRoutine,
  getRoutine,
  isRoutineConflict,
  listRoutineDay,
  listRoutines,
  replaceRoutineSteps,
  updateRoutine,
} from './routines.ts';

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Rotinas: consultas', () => {
  it('lista as rotinas com passos, na ordem', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { startTime: '07:00', steps: ['Água', 'Alongar', 'Café'] });
    api.addRoutine('Noite', { startTime: '21:30', daysOfWeek: [0], position: 1 });

    const listed = await listRoutines();
    expect(listed.items.map((item) => item.title)).toEqual(['Manhã', 'Noite']);
    expect(listed.items[0]?.steps.map((step) => step.title)).toEqual(['Água', 'Alongar', 'Café']);
    expect(listed.items[1]?.steps).toEqual([]);
  });

  it('devolve só as rotinas ativas do dia com o estado dos passos', async () => {
    const api = new FakeApi().install();
    const rotina = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água', 'Alongar'] });
    api.addRoutine('Só domingo', { daysOfWeek: [0], steps: ['Planejar'] });
    api.addRoutine('Pausada', { daysOfWeek: [5], isActive: false, steps: ['Nada'] });

    const sexta = await listRoutineDay('2026-11-13');
    expect(sexta.items.map((item) => item.title)).toEqual(['Manhã']);
    expect(sexta.items[0]?.total).toBe(2);
    expect(sexta.items[0]?.checked).toBe(0);
    expect(sexta.items[0]?.done).toBe(false);
    expect(sexta.items[0]?.routineId).toBe(rotina.id);

    expect((await listRoutineDay('2026-11-12')).items).toEqual([]);
  });

  it('recusa data inválida no dia', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    expect((await listRoutineDay('2026-11-13')).items).toHaveLength(1);

    const error = await failureOf(listRoutineDay('2026-02-30'));
    expect(isApiError(error) && error.status === 400).toBe(true);
  });
});

describe('cliente de Rotinas: escritas', () => {
  it('cria rotina com os padrões do contrato', async () => {
    new FakeApi().install();
    const created = await createRoutine({
      title: 'Manhã',
      startTime: '07:00',
      daysOfWeek: [1, 2, 3, 4, 5],
    });
    expect(created.durationMinutes).toBe(60);
    expect(created.isActive).toBe(true);
    expect(created.steps).toEqual([]);
    expect(created.revision).toBe(1);
  });

  it('altera horário, dias e lembrete', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [1, 5] });

    const updated = await updateRoutine(routine.id, {
      baseRevision: 1,
      startTime: '06:30',
      daysOfWeek: [5],
      durationMinutes: 30,
      reminderOffsetMinutes: 15,
    });
    expect(updated.startTime).toBe('06:30');
    expect(updated.daysOfWeek).toEqual([5]);
    expect(updated.durationMinutes).toBe(30);
    expect(updated.reminderOffsetMinutes).toBe(15);
    expect(updated.revision).toBe(2);
  });

  it('substitui a lista de passos, mantendo o id de quem ficou', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', {
      daysOfWeek: [5],
      steps: ['Água', 'Alongar', 'Café'],
    });
    const [agua, alongar] = routine.steps;
    if (agua === undefined || alongar === undefined) throw new Error('Faltaram passos no fake.');

    const updated = await replaceRoutineSteps(routine.id, {
      baseRevision: 1,
      steps: [
        { id: agua.id, title: 'Água com limão' },
        { id: alongar.id, title: 'Alongar' },
        { title: 'Respirar' },
      ],
    });
    expect(updated.steps.map((step) => step.title)).toEqual([
      'Água com limão',
      'Alongar',
      'Respirar',
    ]);
    expect(updated.steps[0]?.id).toBe(agua.id);
    expect(updated.steps.map((step) => step.position)).toEqual([0, 1, 2]);
    expect(updated.revision).toBe(2);
  });

  it('409 de revisão vira conflito de rotina', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    await replaceRoutineSteps(routine.id, { baseRevision: 1, steps: [{ title: 'Água' }] });

    const error = await failureOf(
      replaceRoutineSteps(routine.id, { baseRevision: 1, steps: [{ title: 'Outra aba' }] }),
    );
    expect(isRoutineConflict(error)).toBe(true);
    if (!isRoutineConflict(error)) throw new Error('Era para ser conflito de rotina.');
    expect(error.entityId).toBe(routine.id);
    expect(error.currentRevision).toBe(2);
  });

  it('marca e desmarca passo no dia, com a contagem do dia', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água', 'Alongar'] });
    const [agua, alongar] = routine.steps;
    if (agua === undefined || alongar === undefined) throw new Error('Faltaram passos no fake.');

    const first = await checkRoutineStep(routine.id, {
      stepId: agua.id,
      day: '2026-11-13',
      checked: true,
    });
    expect(first.checked).toBe(1);
    expect(first.done).toBe(false);
    expect(first.steps[0]?.checkedAt).toBe(api.now);

    const second = await checkRoutineStep(routine.id, {
      stepId: alongar.id,
      day: '2026-11-13',
      checked: true,
    });
    expect(second.checked).toBe(2);
    expect(second.done).toBe(true);

    const unchecked = await checkRoutineStep(routine.id, {
      stepId: agua.id,
      day: '2026-11-13',
      checked: false,
    });
    expect(unchecked.checked).toBe(1);
    expect(unchecked.done).toBe(false);

    const day = await listRoutineDay('2026-11-13');
    expect(day.items[0]?.checked).toBe(1);
  });

  it('recusa marcação fora do intervalo de um ano e passo inexistente', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    const step = routine.steps[0];
    if (step === undefined) throw new Error('Faltou passo no fake.');

    const far = await failureOf(
      checkRoutineStep(routine.id, { stepId: step.id, day: '2028-06-01', checked: true }),
    );
    expect(isApiError(far) && far.status === 400).toBe(true);

    const missing = await failureOf(
      checkRoutineStep(routine.id, { stepId: api.id(), day: '2026-11-13', checked: true }),
    );
    expect(isApiError(missing) && missing.status === 404).toBe(true);
  });

  it('apaga a rotina e some da lista e do dia', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });

    expect(await deleteRoutine(routine.id)).toEqual({ ok: true });
    expect((await listRoutines()).items).toEqual([]);
    expect((await listRoutineDay('2026-11-13')).items).toEqual([]);
    const gone = await failureOf(getRoutine(routine.id));
    expect(isApiError(gone) && gone.status === 404).toBe(true);
  });
});
