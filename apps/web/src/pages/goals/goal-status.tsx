import type {
  GoalFinanceMetric,
  GoalHabitMetric,
  GoalKind,
  GoalSource,
  GoalStatus,
} from '@cupula/contracts';
import { formatCurrency, formatNumber, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';
import { CircleCheck, CircleDashed, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { dayKeyOf } from './habit-date.ts';

/**
 * Peças de leitura das metas (contrato da fase 4, seções 2.6 e 7.2).
 *
 * O status nunca aparece só por cor: cada um tem ícone e texto (7.5). Os rótulos vêm do
 * i18n; as datas e os números usam o `Intl` do app, no mesmo formato do resto das telas.
 * Percentual, ritmo e projeção são cálculo do servidor (2.6): aqui só se formata o que chega.
 */

/** Rótulos do status calculado na leitura (2.6). */
const STATUS_LABELS = {
  on_track: 'goals.goals.status.on_track',
  behind: 'goals.goals.status.behind',
  completed: 'goals.goals.status.completed',
  no_due: 'goals.goals.status.no_due',
} as const satisfies Record<GoalStatus, MessageKey>;

const STATUS_ICONS = {
  on_track: TrendingUp,
  behind: TrendingDown,
  completed: CircleCheck,
  no_due: CircleDashed,
} as const satisfies Record<GoalStatus, LucideIcon>;

type BadgeTone = 'neutral' | 'success' | 'warning' | 'info' | 'area' | 'danger';

const STATUS_TONES = {
  on_track: 'success',
  behind: 'warning',
  completed: 'success',
  no_due: 'neutral',
} as const satisfies Record<GoalStatus, BadgeTone>;

export const KINDS: readonly GoalKind[] = ['numeric', 'boolean', 'milestones'];

const KIND_LABELS = {
  numeric: 'goals.goals.kind.numeric',
  boolean: 'goals.goals.kind.boolean',
  milestones: 'goals.goals.kind.milestones',
} as const satisfies Record<GoalKind, MessageKey>;

const SOURCE_LABELS = {
  manual: 'goals.goals.source.manual',
  habit: 'goals.goals.source.habit',
  // Fase 5, I3: meta alimentada pelo saldo de uma ou mais contas.
  finance: 'finance.goals.source',
  // Fase 6, I4: meta de fonte `project` conta conclusões de tarefas do projeto (2.8).
  project: 'projetos.goals.sourceProject',
} as const satisfies Record<GoalSource, MessageKey>;

const METRIC_LABELS = {
  sum: 'goals.goals.metric.sum',
  days: 'goals.goals.metric.days',
} as const satisfies Record<GoalHabitMetric, MessageKey>;

/**
 * Métrica da fonte `finance` (contrato da fase 5, 2.7): saldo somado das contas ou o que entrou
 * líquido nelas desde o início da meta.
 */
const FINANCE_METRIC_LABELS = {
  balance: 'goals.goals.finance.metric.balance',
  saved: 'goals.goals.finance.metric.saved',
} as const satisfies Record<GoalFinanceMetric, MessageKey>;

/** Unidade fixa da meta financeira: os valores da fonte chegam em reais (2.7). */
export const FINANCE_UNIT = 'R$';

export function goalStatusText(status: GoalStatus, t: Translate): string {
  return t(STATUS_LABELS[status]);
}

export function goalKindText(kind: GoalKind, t: Translate): string {
  return t(KIND_LABELS[kind]);
}

export function goalSourceText(source: GoalSource, t: Translate): string {
  return t(SOURCE_LABELS[source]);
}

export function goalMetricText(metric: GoalHabitMetric, t: Translate): string {
  return t(METRIC_LABELS[metric]);
}

/** Rótulo da métrica de finanças (`balance` | `saved`). */
export function goalFinanceMetricText(metric: GoalFinanceMetric, t: Translate): string {
  return t(FINANCE_METRIC_LABELS[metric]);
}

export interface GoalStatusBadgeProps {
  readonly status: GoalStatus;
}

/** Status com ícone **e** texto: cor é reforço, nunca a única informação (7.5). */
export function GoalStatusBadge({ status }: GoalStatusBadgeProps) {
  const t = useT();
  const Icon = STATUS_ICONS[status];
  return (
    <Badge tone={STATUS_TONES[status]} size="md">
      <Icon aria-hidden="true" />
      {goalStatusText(status, t)}
    </Badge>
  );
}

/** Percentual inteiro, como a lista e o anel mostram. */
export function percentText(percent: number): string {
  return `${formatNumber(Math.round(percent))}%`;
}

/** Valor com a unidade quando existe: `600 páginas`, `72,5 kg`, `3`. */
export function valueText(value: number, unit: string | null): string {
  const number = formatNumber(value, { maximumFractionDigits: 4 });
  return unit === null || unit.trim().length === 0 ? number : `${number} ${unit}`;
}

/**
 * Centavos de um valor de meta em reais. A meta guarda reais (`target_value`, com até 4
 * casas) e a fonte financeira converte os centavos das contas na leitura (2.7); a tela faz o
 * caminho de volta só para formatar com `formatCurrency`, que exige inteiro.
 */
export function goalCents(value: number): number {
  return Math.round(value * 100);
}

/**
 * Valor da meta para leitura: moeda nas metas em reais (`formatCurrency`, contrato da fase 5,
 * 7.3) e `valor unidade` nas demais. Contas, alvo e o eixo do gráfico usam o mesmo formato.
 */
export function goalValueText(value: number, unit: string | null): string {
  return unit === FINANCE_UNIT ? formatCurrency(goalCents(value)) : valueText(value, unit);
}

const DAY_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const SHORT_DAY_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `AAAA-MM-DD` como `dd/mm/aaaa`, sem deslocar o dia pelo fuso. */
export function dayText(day: string): string {
  const match = DAY_PATTERN.exec(day);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return day;
  return DAY_FORMAT.format(new Date(Number(year), Number(month) - 1, Number(date), 12, 0, 0));
}

/** Dia válido do calendário (`2026-02-30` não passa), no formato gravado (2.2). */
export function isGoalDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return false;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date)));
  return (
    parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() === Number(month) - 1 &&
    parsed.getUTCDate() === Number(date)
  );
}

/**
 * Dia local de hoje no fuso **do usuário**, no mesmo formato gravado (2.2). O fuso chega por
 * parâmetro porque esta é uma função pura; a tela lê o dela em `useUserTimeZone` (7.5 e
 * REV-4-20), como as telas de hábito.
 */
export function todayDay(timeZone: string, now: number = Date.now()): string {
  return dayKeyOf(now, timeZone);
}

/** Ordem do dia no eixo do gráfico: dias desde a época, sem hora e sem fuso. */
export function dayOrdinal(day: string): number {
  const match = DAY_PATTERN.exec(day);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return 0;
  return Math.round(Date.UTC(Number(year), Number(month) - 1, Number(date)) / 86_400_000);
}

/** Rótulo curto de uma ordem do eixo: `12/11`. */
export function ordinalDayText(ordinal: number): string {
  return SHORT_DAY_FORMAT.format(new Date(Math.round(ordinal) * 86_400_000));
}

/** Números de meta aceitam até 4 casas e módulo até 1e9 (3.1 e 6.1). */
export function parseGoalNumber(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^-?\d+(\.\d{1,4})?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000_000) return null;
  return value;
}
