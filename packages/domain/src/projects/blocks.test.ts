import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { assertBlockWindow, blockEnd, blockOccurrenceOf, type ProjectBlockTask } from './blocks.ts';

/**
 * Bloco de tempo de tarefa (contrato da fase 6, seção 2.7).
 *
 * O bloco é evento **local** ligado à tarefa: horário no mesmo dia local, duração de 5 a
 * 480 minutos e nada de recorrência, dia inteiro ou calendário-espelho.
 */

const TZ = 'America/Sao_Paulo';
/** 19/11/2026 14:00 em São Paulo (UTC−3) = 17:00 UTC. */
const START_14 = Date.UTC(2026, 10, 19, 17, 0);

describe('fim do bloco a partir da duração', () => {
  it('soma a duração em minutos ao início', () => {
    expect(blockEnd(START_14, 30)).toBe(Date.UTC(2026, 10, 19, 17, 30));
    expect(blockEnd(START_14, 90)).toBe(Date.UTC(2026, 10, 19, 18, 30));
  });

  it('atravessa a meia-noite quando a duração passa do fim do dia', () => {
    const late = Date.UTC(2026, 10, 20, 2, 30); // 23:30 de 19/11 em São Paulo
    expect(blockEnd(late, 60)).toBe(Date.UTC(2026, 10, 20, 3, 30));
  });
});

describe('janela do bloco', () => {
  it('aceita duração entre 5 e 480 minutos no mesmo dia local', () => {
    expect(() => {
      assertBlockWindow(START_14, blockEnd(START_14, 5), TZ);
    }).not.toThrow();
    expect(() => {
      assertBlockWindow(START_14, blockEnd(START_14, 480), TZ);
    }).not.toThrow();
  });

  it('recusa menos de 5 e mais de 480 minutos', () => {
    expect(() => {
      assertBlockWindow(START_14, blockEnd(START_14, 4), TZ);
    }).toThrow(ValidationError);
    expect(() => {
      assertBlockWindow(START_14, blockEnd(START_14, 481), TZ);
    }).toThrow(ValidationError);
  });

  it('recusa fim antes do início ou igual a ele', () => {
    expect(() => {
      assertBlockWindow(START_14, START_14, TZ);
    }).toThrow(ValidationError);
    expect(() => {
      assertBlockWindow(START_14, START_14 - 30 * 60_000, TZ);
    }).toThrow(ValidationError);
  });

  it('recusa bloco que termina em outro dia local', () => {
    const late = Date.UTC(2026, 10, 20, 2, 30); // 23:30 de 19/11
    expect(() => {
      assertBlockWindow(late, blockEnd(late, 60), TZ);
    }).toThrow(ValidationError);
  });

  it('recusa instante fracionário ou não inteiro', () => {
    expect(() => {
      assertBlockWindow(START_14 + 0.5, blockEnd(START_14, 30), TZ);
    }).toThrow(ValidationError);
    expect(() => {
      assertBlockWindow(START_14, Number.NaN, TZ);
    }).toThrow(ValidationError);
  });
});

describe('ocorrência da tarefa no momento do bloco', () => {
  function task(overrides: Partial<ProjectBlockTask> = {}): ProjectBlockTask {
    return {
      dueAt: overrides.dueAt === undefined ? null : overrides.dueAt,
      dueDate: overrides.dueDate === undefined ? null : overrides.dueDate,
    };
  }

  it('com hora, usa o próprio dueAt', () => {
    const dueAt = Date.UTC(2026, 10, 19, 20, 0);
    expect(blockOccurrenceOf(task({ dueAt }), TZ)).toBe(dueAt);
  });

  it('com dia, usa a meia-noite local', () => {
    expect(blockOccurrenceOf(task({ dueDate: '2026-11-19' }), TZ)).toBe(
      Date.UTC(2026, 10, 19, 3, 0),
    );
  });

  it('sem prazo, a ocorrência é nula', () => {
    expect(blockOccurrenceOf(task(), TZ)).toBeNull();
  });

  it('meia-noite local respeita o fuso de verão de outro país', () => {
    expect(blockOccurrenceOf(task({ dueDate: '2026-07-01' }), 'America/New_York')).toBe(
      Date.UTC(2026, 6, 1, 4, 0),
    );
  });
});
