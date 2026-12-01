import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { createInput, createValues, editValues, updateInput } from './task-form-values.ts';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TODAY = '2026-11-18';

describe('valores do formulário de tarefa com pessoas', () => {
  it('leva as pessoas do detalhe para o formulário e para a entrada', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    const task = api.addTask('Almoço com a Helena', { personIds: [helena.id] });

    const values = editValues(task);
    expect(values.people?.map((person) => person.id)).toEqual([helena.id]);
    expect(updateInput(values, task.revision).personIds).toEqual([helena.id]);
  });

  it('cria sem pessoas e manda a lista vazia', () => {
    const values = createValues(TODAY);

    expect(values.people).toEqual([]);
    expect(createInput(values).personIds).toEqual([]);
  });

  it('não envia personIds quando o campo não é editável', () => {
    const values = { ...createValues(TODAY), people: null };

    expect(createInput(values)).not.toHaveProperty('personIds');
    expect(updateInput(values, 1)).not.toHaveProperty('personIds');
  });

  it('não envia personIds quando o detalhe não traz people', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const task = api.addTask('Sem pessoas');

    const values = editValues({ ...task, people: undefined });
    expect(values.people).toBeNull();
    expect(updateInput(values, task.revision)).not.toHaveProperty('personIds');
  });
});
