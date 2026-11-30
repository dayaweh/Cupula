import { describe, expect, it } from 'vitest';
import type { EditorDoc, ReviewSummary } from '@cupula/contracts';
import { DEFAULT_REVIEW_QUESTIONS } from '@cupula/contracts';
import { reviewDocument } from './review-doc.ts';

function summary(overrides: Partial<ReviewSummary> = {}): ReviewSummary {
  return {
    weekStart: '2026-11-23',
    weekEnd: '2026-11-29',
    numbers: {
      tasksDone: 0,
      tasksOverdue: 0,
      habitMarks: 0,
      habitExpected: 0,
      events: 0,
      moodAverage: null,
    },
    previous: null,
    mood: [null, null, null, null, null, null, null],
    money: {
      weekSpentCents: 0,
      monthSpentCents: 0,
      monthBudgetCents: null,
      topExpenses: [],
    },
    goals: [],
    dreams: [],
    trips: [],
    focusLeft: [],
    ...overrides,
  };
}

function texts(doc: EditorDoc): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
      return;
    }
    if (typeof value !== 'object' || value === null) {
      return;
    }
    const node = value as { type?: unknown; text?: unknown; content?: unknown };
    if (node.type === 'text' && typeof node.text === 'string') {
      out.push(node.text);
    }
    walk(node.content);
  };
  walk(doc);
  return out;
}

describe('documento da nota da revisão (2.6)', () => {
  it('escreve os números da semana como texto fixo', () => {
    const doc = reviewDocument({
      weekStart: '2026-11-23',
      questions: DEFAULT_REVIEW_QUESTIONS,
      answers: {},
      summary: summary({
        numbers: {
          tasksDone: 7,
          tasksOverdue: 2,
          habitMarks: 9,
          habitExpected: 14,
          events: 3,
          moodAverage: 3.5,
        },
      }),
    });

    const lines = texts(doc);
    expect(lines).toContain('A semana em números');
    expect(lines).toContain('Tarefas concluídas: 7');
    expect(lines).toContain('Tarefas atrasadas: 2');
    expect(lines).toContain('Hábitos: 9 de 14');
    expect(lines).toContain('Eventos: 3');
    expect(lines).toContain('Humor médio: 3,5');
  });

  it('escreve o dinheiro da semana e do mês em reais', () => {
    const doc = reviewDocument({
      weekStart: '2026-11-23',
      questions: DEFAULT_REVIEW_QUESTIONS,
      answers: {},
      summary: summary({
        money: {
          weekSpentCents: 123_456,
          monthSpentCents: 200_000,
          monthBudgetCents: 300_000,
          topExpenses: [
            {
              transactionId: 't1',
              day: '2026-11-24',
              description: 'Mercado',
              amountCents: 100_000,
              categoryId: null,
              accountId: 'a1',
            },
          ],
        },
      }),
    });

    const lines = texts(doc);
    expect(lines).toContain('Dinheiro');
    expect(lines).toContain('Gasto na semana: R$ 1.234,56');
    expect(lines).toContain('Gasto no mês: R$ 2.000,00');
    expect(lines).toContain('Orçamento do mês: R$ 3.000,00');
    expect(lines).toContain('Maiores despesas: Mercado (R$ 1.000,00)');
  });

  it('escreve metas, sonhos e viagens da semana', () => {
    const doc = reviewDocument({
      weekStart: '2026-11-23',
      questions: DEFAULT_REVIEW_QUESTIONS,
      answers: {},
      summary: summary({
        goals: [{ id: 'g1', title: 'Ler dez livros', percent: 40 }],
        dreams: [{ id: 'd1', title: 'Ver o mar', status: 'realized' }],
        trips: [{ id: 'v1', name: 'Lisboa', moment: 'started' }],
      }),
    });

    const lines = texts(doc);
    expect(lines).toContain('Metas, sonhos e viagens');
    expect(lines).toContain('Meta: Ler dez livros (40%)');
    expect(lines).toContain('Sonho realizado: Ver o mar');
    expect(lines).toContain('Viagem: Lisboa (começou)');
  });

  it('escreve uma seção por pergunta com a resposta', () => {
    const doc = reviewDocument({
      weekStart: '2026-11-23',
      questions: DEFAULT_REVIEW_QUESTIONS,
      answers: { good: 'Rendeu o livro.', highlight: 'A viagem de trem.' },
      summary: summary(),
    });

    const lines = texts(doc);
    expect(lines).toContain('O que foi bom?');
    expect(lines).toContain('Rendeu o livro.');
    expect(lines).toContain('O que travou?');
    expect(lines).toContain('Destaque da semana');
    expect(lines).toContain('A viagem de trem.');
  });
});
