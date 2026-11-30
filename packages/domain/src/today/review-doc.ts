import type {
  BulletListNode,
  EditorBlock,
  EditorDoc,
  EditorInlineNode,
  HeadingNode,
  ListItemNode,
  ParagraphNode,
  ReviewQuestion,
  ReviewSummary,
  TextNode,
} from '@cupula/contracts';
import { newId } from '@cupula/db';

export interface ReviewDocumentInput {
  readonly weekStart: string;
  readonly questions: readonly ReviewQuestion[];
  readonly answers: Readonly<Record<string, string>>;
  readonly summary: ReviewSummary;
}

function text(value: string): TextNode {
  return { type: 'text', text: value };
}

function paragraph(content: readonly EditorInlineNode[] = []): ParagraphNode {
  return { type: 'paragraph', attrs: { blockId: newId() }, content };
}

function phrase(value: string): ParagraphNode {
  return value.length > 0 ? paragraph([text(value)]) : paragraph();
}

function heading(level: 1 | 2, value: string): HeadingNode {
  return { type: 'heading', attrs: { blockId: newId(), level }, content: [text(value)] };
}

function listItem(value: string): ListItemNode {
  return { type: 'listItem', content: [phrase(value)] };
}

function bulletList(items: readonly string[]): BulletListNode {
  return {
    type: 'bulletList',
    attrs: { blockId: newId() },
    content: items.map(listItem),
  };
}

function doc(...content: EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content };
}

export function reais(cents: number): string {
  const negative = cents < 0;
  const absolute = Math.abs(Math.trunc(cents));
  const decimals = String(absolute % 100).padStart(2, '0');
  const groups = String(Math.floor(absolute / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${groups},${decimals}`;
}

function decimal(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

const TRIP_MOMENTS: Readonly<Record<ReviewSummary['trips'][number]['moment'], string>> = {
  started: 'começou',
  ended: 'terminou',
  soon: 'está perto',
};

function numbersLines(summary: ReviewSummary): readonly string[] {
  return [
    `Tarefas concluídas: ${String(summary.numbers.tasksDone)}`,
    `Tarefas atrasadas: ${String(summary.numbers.tasksOverdue)}`,
    `Hábitos: ${String(summary.numbers.habitMarks)} de ${String(summary.numbers.habitExpected)}`,
    `Eventos: ${String(summary.numbers.events)}`,
    `Humor médio: ${summary.numbers.moodAverage === null ? '—' : decimal(summary.numbers.moodAverage)}`,
  ];
}

function moneyLines(summary: ReviewSummary): readonly string[] {
  const lines = [
    `Gasto na semana: ${reais(summary.money.weekSpentCents)}`,
    `Gasto no mês: ${reais(summary.money.monthSpentCents)}`,
  ];
  if (summary.money.monthBudgetCents !== null) {
    lines.push(`Orçamento do mês: ${reais(summary.money.monthBudgetCents)}`);
  }
  if (summary.money.topExpenses.length > 0) {
    lines.push(
      `Maiores despesas: ${summary.money.topExpenses
        .map((expense) => `${expense.description} (${reais(expense.amountCents)})`)
        .join('; ')}`,
    );
  }
  return lines;
}

function stepThreeBlocks(summary: ReviewSummary): readonly EditorBlock[] {
  const blocks: EditorBlock[] = [];
  for (const goal of summary.goals) {
    blocks.push(phrase(`Meta: ${goal.title} (${String(Math.round(goal.percent))}%)`));
  }
  for (const dream of summary.dreams) {
    blocks.push(phrase(`Sonho realizado: ${dream.title}`));
  }
  for (const trip of summary.trips) {
    blocks.push(phrase(`Viagem: ${trip.name} (${TRIP_MOMENTS[trip.moment]})`));
  }
  if (blocks.length === 0) {
    blocks.push(phrase('Sem metas, sonhos ou viagens na semana.'));
  }
  return blocks;
}

export function reviewDocument(input: ReviewDocumentInput): EditorDoc {
  const blocks: EditorBlock[] = [
    heading(1, 'A semana em números'),
    bulletList(numbersLines(input.summary)),
    heading(1, 'Dinheiro'),
    bulletList(moneyLines(input.summary)),
    heading(1, 'Metas, sonhos e viagens'),
    ...stepThreeBlocks(input.summary),
  ];
  for (const question of input.questions) {
    blocks.push(heading(2, question.text));
    blocks.push(phrase(input.answers[question.id] ?? ''));
  }
  return doc(...blocks);
}
