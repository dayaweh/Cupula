import { useT } from '@cupula/i18n/react';
import { Field, Input, Select } from '@cupula/ui';
import { ruleFromPreset } from '../calendar/recurrence-editor.tsx';
import { dayOfMonthOf, dayOfWeekOf, monthOfDay } from '../calendar/timezone-select.tsx';

/**
 * Regra da recorrência financeira (contrato da fase 5, seção 2.5).
 *
 * A gramática é a da fase 2 (`packages/contracts/src/rrule.ts`), restrita a `WEEKLY`,
 * `MONTHLY` e `YEARLY` com `INTERVAL`: nada de motor novo. O editor da fase 2
 * (`pages/calendar/recurrence-editor.tsx`) cobre também `DAILY`, `COUNT` e dias múltiplos, que
 * a recorrência financeira não aceita — por isso aqui os presets dele são reutilizados
 * (`ruleFromPreset`) e o resto da tela só oferece o que o contrato permite. O `endDay` não
 * entra na RRULE: ele é campo próprio da recorrência (`startDay`/`endDay`, 3.1).
 *
 * O dia da série vem da data de início: mensal no dia do início (31 cai no último dia dos
 * meses curtos pela expansão do domínio) e anual no mês e dia do início.
 */

export type FinanceRuleFrequency = 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export const FINANCE_RULE_FREQUENCIES: readonly FinanceRuleFrequency[] = [
  'WEEKLY',
  'MONTHLY',
  'YEARLY',
];

/** Intervalos do contrato: o mesmo teto do editor da fase 2. */
export const FINANCE_RULE_INTERVAL_MAX = 366;

export interface FinanceRuleState {
  readonly frequency: FinanceRuleFrequency;
  readonly interval: number;
}

const PRESET_BY_FREQUENCY = {
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  YEARLY: 'yearly',
} as const satisfies Record<FinanceRuleFrequency, 'weekly' | 'monthly' | 'yearly'>;

/**
 * RRULE canônica da recorrência. Com intervalo 1 sai direto do preset da fase 2 (mesma ordem
 * de partes do contrato); com intervalo maior, `INTERVAL` entra depois de `FREQ`.
 */
export function financeRrule(
  frequency: FinanceRuleFrequency,
  interval: number,
  startDay: string,
): string {
  const safeInterval =
    Number.isInteger(interval) && interval >= 1 && interval <= FINANCE_RULE_INTERVAL_MAX
      ? interval
      : 1;
  if (safeInterval === 1) {
    return ruleFromPreset(PRESET_BY_FREQUENCY[frequency], startDay) ?? `FREQ=${frequency}`;
  }

  const parts = [`FREQ=${frequency}`, `INTERVAL=${safeInterval}`];
  if (frequency === 'WEEKLY') {
    parts.push(`BYDAY=${dayOfWeekOf(startDay)}`);
    return parts.join(';');
  }
  parts.push(`BYMONTHDAY=${dayOfMonthOf(startDay)}`);
  if (frequency === 'YEARLY') parts.push(`BYMONTH=${monthOfDay(startDay)}`);
  return parts.join(';');
}

/** Lê a regra gravada de volta para os campos da tela; fora da gramática, assume mensal. */
export function parseFinanceRule(rrule: string): FinanceRuleState {
  const frequency = /(?:^|;)FREQ=(WEEKLY|MONTHLY|YEARLY)(?:;|$)/.exec(rrule)?.[1];
  const intervalText = /(?:^|;)INTERVAL=(\d+)(?:;|$)/.exec(rrule)?.[1];
  const interval = intervalText === undefined ? 1 : Number(intervalText);
  return {
    frequency:
      frequency === 'WEEKLY' || frequency === 'MONTHLY' || frequency === 'YEARLY'
        ? frequency
        : 'MONTHLY',
    interval:
      Number.isInteger(interval) && interval >= 1 && interval <= FINANCE_RULE_INTERVAL_MAX
        ? interval
        : 1,
  };
}

const FREQUENCY_KEY = {
  WEEKLY: 'finance.recurrences.rule.frequencies.weekly',
  MONTHLY: 'finance.recurrences.rule.frequencies.monthly',
  YEARLY: 'finance.recurrences.rule.frequencies.yearly',
} as const;

const UNIT_KEY = {
  WEEKLY: 'finance.recurrences.rule.units.weekly',
  MONTHLY: 'finance.recurrences.rule.units.monthly',
  YEARLY: 'finance.recurrences.rule.units.yearly',
} as const;

const SUMMARY_ONE_KEY = {
  WEEKLY: 'finance.recurrences.rule.summary.weeklyOne',
  MONTHLY: 'finance.recurrences.rule.summary.monthlyOne',
  YEARLY: 'finance.recurrences.rule.summary.yearlyOne',
} as const;

const MONTH_KEYS = [
  'finance.recurrences.months.jan',
  'finance.recurrences.months.feb',
  'finance.recurrences.months.mar',
  'finance.recurrences.months.apr',
  'finance.recurrences.months.may',
  'finance.recurrences.months.jun',
  'finance.recurrences.months.jul',
  'finance.recurrences.months.aug',
  'finance.recurrences.months.sep',
  'finance.recurrences.months.oct',
  'finance.recurrences.months.nov',
  'finance.recurrences.months.dec',
] as const;

export interface RecurrenceRuleProps {
  readonly frequency: FinanceRuleFrequency;
  /** Texto do campo, como o usuário digitou; o parse fica com o formulário. */
  readonly interval: string;
  readonly startDay: string;
  readonly disabled?: boolean | undefined;
  readonly onFrequencyChange: (frequency: FinanceRuleFrequency) => void;
  readonly onIntervalChange: (interval: string) => void;
  /** Erro do intervalo, já traduzido pelo formulário. */
  readonly error?: string | undefined;
}

/**
 * Campos da regra: frequência (semanal, mensal, anual), intervalo e a prévia em português.
 * O texto da RRULE não aparece na tela; quem grava é `financeRrule`, com a data de início.
 */
export function RecurrenceRuleFields({
  frequency,
  interval,
  startDay,
  disabled = false,
  onFrequencyChange,
  onIntervalChange,
  error,
}: RecurrenceRuleProps) {
  const t = useT();
  const intervalCount = /^\d+$/.test(interval) ? Number(interval) : 1;
  const day = dayOfMonthOf(startDay);
  const unit = t(UNIT_KEY[frequency], { count: intervalCount });
  const summary =
    intervalCount === 1
      ? t(SUMMARY_ONE_KEY[frequency], {
          day,
          month: t(MONTH_KEYS[monthOfDay(startDay) - 1] ?? MONTH_KEYS[0]),
        })
      : t('finance.recurrences.rule.summary.otherInterval', { count: intervalCount, unit, day });

  return (
    <div className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('finance.recurrences.rule.frequency')}>
          <Select
            value={frequency}
            disabled={disabled}
            onChange={(event) => {
              const found = FINANCE_RULE_FREQUENCIES.find((item) => item === event.target.value);
              if (found !== undefined) onFrequencyChange(found);
            }}
          >
            {FINANCE_RULE_FREQUENCIES.map((item) => (
              <option key={item} value={item}>
                {t(FREQUENCY_KEY[item])}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={t('finance.recurrences.rule.interval')}
          error={error}
          help={t('finance.recurrences.rule.intervalHint')}
        >
          <div className="flex items-center gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={FINANCE_RULE_INTERVAL_MAX}
              className="w-24"
              value={interval}
              disabled={disabled}
              onChange={(event) => {
                onIntervalChange(event.target.value);
              }}
            />
            <span className="text-sm text-ink-2">{unit}</span>
          </div>
        </Field>
      </div>

      <p className="text-sm text-ink-2">{summary}</p>
      <p className="text-xs text-ink-3">{t('finance.recurrences.rule.hint')}</p>
    </div>
  );
}
