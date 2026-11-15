import { isValidRrule, LIMITS } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Checkbox, Field, Input, Label, RadioGroup, RadioGroupItem, Select } from '@cupula/ui';
import { useId, useEffect, useRef, useState } from 'react';
import {
  WEEKDAY_CODES,
  dayOfMonthOf,
  dayOfWeekOf,
  endOfDayInstant,
  dayParts,
  monthOfDay,
  zonedDateTimeInputValue,
  type WeekdayCode,
} from './timezone-select.tsx';

/**
 * Editor de recorrência (contrato da fase 2, seções 2.1, 2.10, 6.1, 7.2 e 9.4/D4).
 *
 * Presets cobrem o uso comum e o modo personalizado cobre o resto. O que o editor
 * devolve é a **RRULE canônica** de `packages/contracts`: a ordem das partes é fixa
 * (FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, WKST) e o texto
 * passa por `isValidRrule` antes de sair — o servidor canonicaliza de novo na escrita,
 * então este texto é só uma prévia fiel, nunca a fonte da verdade.
 *
 * O editor não chama API: recebe a regra atual e devolve a nova por `onChange`.
 */

type RuleFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrenceMode =
  'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly' | 'custom';
type EndsMode = 'never' | 'count' | 'until';
type PreservedPartKey = 'BYDAY' | 'BYSETPOS' | 'WKST';

interface PreservedPart {
  readonly key: PreservedPartKey;
  readonly value: string;
}

interface RuleState {
  readonly mode: RecurrenceMode;
  readonly frequency: RuleFrequency;
  readonly interval: string;
  readonly weekDays: readonly WeekdayCode[];
  readonly monthDay: string;
  readonly month: string;
  readonly ends: EndsMode;
  readonly count: string;
  readonly untilDay: string;
  /** Partes que a interface não edita (BYSETPOS, WKST, BYDAY com ordinal) e preserva. */
  readonly preserved: readonly PreservedPart[];
}

/** Código de erro de uma regra personalizada; a mensagem sai do i18n no componente. */
type RuleError = 'interval' | 'weekDays' | 'monthDay' | 'month' | 'count' | 'until' | 'invalid';

interface RuleResult {
  readonly rule: string | null;
  readonly error: RuleError | null;
}

const MODE_KEYS: readonly { readonly mode: RecurrenceMode; readonly key: MessageKey }[] = [
  { mode: 'none', key: 'calendar.recurrence.modes.none' },
  { mode: 'daily', key: 'calendar.recurrence.modes.daily' },
  { mode: 'weekdays', key: 'calendar.recurrence.modes.weekdays' },
  { mode: 'weekly', key: 'calendar.recurrence.modes.weekly' },
  { mode: 'monthly', key: 'calendar.recurrence.modes.monthly' },
  { mode: 'yearly', key: 'calendar.recurrence.modes.yearly' },
  { mode: 'custom', key: 'calendar.recurrence.modes.custom' },
];

const FREQUENCIES: readonly { readonly value: RuleFrequency; readonly key: MessageKey }[] = [
  { value: 'DAILY', key: 'calendar.recurrence.frequencies.daily' },
  { value: 'WEEKLY', key: 'calendar.recurrence.frequencies.weekly' },
  { value: 'MONTHLY', key: 'calendar.recurrence.frequencies.monthly' },
  { value: 'YEARLY', key: 'calendar.recurrence.frequencies.yearly' },
];

const WEEKDAY_KEYS: Readonly<Record<WeekdayCode, MessageKey>> = {
  MO: 'calendar.recurrence.weekdays.MO',
  TU: 'calendar.recurrence.weekdays.TU',
  WE: 'calendar.recurrence.weekdays.WE',
  TH: 'calendar.recurrence.weekdays.TH',
  FR: 'calendar.recurrence.weekdays.FR',
  SA: 'calendar.recurrence.weekdays.SA',
  SU: 'calendar.recurrence.weekdays.SU',
};

const MONTH_KEYS: readonly MessageKey[] = [
  'calendar.recurrence.months.jan',
  'calendar.recurrence.months.feb',
  'calendar.recurrence.months.mar',
  'calendar.recurrence.months.apr',
  'calendar.recurrence.months.may',
  'calendar.recurrence.months.jun',
  'calendar.recurrence.months.jul',
  'calendar.recurrence.months.aug',
  'calendar.recurrence.months.sep',
  'calendar.recurrence.months.oct',
  'calendar.recurrence.months.nov',
  'calendar.recurrence.months.dec',
];

const UNIT_KEYS: Readonly<Record<RuleFrequency, MessageKey>> = {
  DAILY: 'calendar.recurrence.units.daily',
  WEEKLY: 'calendar.recurrence.units.weekly',
  MONTHLY: 'calendar.recurrence.units.monthly',
  YEARLY: 'calendar.recurrence.units.yearly',
};

const PRESERVED_KEYS: ReadonlySet<string> = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'BYSETPOS',
  'WKST',
]);

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function isWeekdayCode(value: string): value is WeekdayCode {
  return (
    value === 'MO' ||
    value === 'TU' ||
    value === 'WE' ||
    value === 'TH' ||
    value === 'FR' ||
    value === 'SA' ||
    value === 'SU'
  );
}

function sortWeekdays(days: readonly WeekdayCode[]): WeekdayCode[] {
  return [...days].sort(
    (left, right) => WEEKDAY_CODES.indexOf(left) - WEEKDAY_CODES.indexOf(right),
  );
}

function parsePositiveInteger(text: string, max: number): number | null {
  if (!/^\d{1,4}$/.test(text)) return null;
  const number = Number(text);
  if (number < 1 || number > max) return null;
  return number;
}

function formatUntil(instant: number): string {
  const date = new Date(instant);
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

/** `UNTIL` (instante UTC) → dia local do evento. */
function untilDayOf(value: string, timeZone: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const instant = Date.UTC(year, month - 1, day, hour, minute, second);
  const check = new Date(instant);
  if (check.getUTCDate() !== day || check.getUTCMonth() !== month - 1) return null;
  // O último instante do dia local fica no mesmo dia local, em qualquer fuso.
  return zonedDateTimeInputValue(instant, timeZone).slice(0, 10);
}

/**
 * Regra de um preset. É exportada para que o teste confira o texto canônico sem passar
 * pela interface; todos os presets assumem o padrão de término "nunca".
 */
export function ruleFromPreset(preset: RecurrenceMode, startDay: string): string | null {
  switch (preset) {
    case 'none':
      return null;
    case 'daily':
      return 'FREQ=DAILY';
    case 'weekdays':
      return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR';
    case 'weekly':
      return `FREQ=WEEKLY;BYDAY=${dayOfWeekOf(startDay)}`;
    case 'monthly':
      return `FREQ=MONTHLY;BYMONTHDAY=${dayOfMonthOf(startDay)}`;
    case 'yearly':
      return `FREQ=YEARLY;BYMONTHDAY=${dayOfMonthOf(startDay)};BYMONTH=${monthOfDay(startDay)}`;
    case 'custom':
      return null;
  }
}

function defaultState(startDay: string): RuleState {
  return {
    mode: 'none',
    frequency: 'WEEKLY',
    interval: '1',
    weekDays: [dayOfWeekOf(startDay)],
    monthDay: String(dayOfMonthOf(startDay)),
    month: String(monthOfDay(startDay)),
    ends: 'never',
    count: '10',
    untilDay: '',
    preserved: [],
  };
}

function splitParts(value: string): Map<string, string> {
  const parts = new Map<string, string>();
  for (const segment of value.split(';')) {
    const separator = segment.indexOf('=');
    if (separator <= 0) continue;
    const key = segment.slice(0, separator);
    if (!PRESERVED_KEYS.has(key)) continue;
    parts.set(key, segment.slice(separator + 1));
  }
  return parts;
}

function parseRuleState(value: string | null, startDay: string, timeZone: string): RuleState {
  const defaults = defaultState(startDay);
  if (value === null) return defaults;

  for (const mode of ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'] as const) {
    if (ruleFromPreset(mode, startDay) === value) return { ...defaults, mode };
  }

  const parts = splitParts(value);
  const frequencyText = parts.get('FREQ');
  const frequency: RuleFrequency =
    frequencyText === 'DAILY' ||
    frequencyText === 'WEEKLY' ||
    frequencyText === 'MONTHLY' ||
    frequencyText === 'YEARLY'
      ? frequencyText
      : 'WEEKLY';

  const weekDays: WeekdayCode[] = [];
  const preserved: PreservedPart[] = [];
  const byDayText = parts.get('BYDAY');
  const hasOrdinalByDay = byDayText !== undefined && !byDayText.split(',').every(isWeekdayCode);
  if (byDayText !== undefined) {
    if (hasOrdinalByDay) {
      preserved.push({ key: 'BYDAY', value: byDayText });
    } else {
      for (const item of byDayText.split(',')) {
        if (isWeekdayCode(item) && !weekDays.includes(item)) weekDays.push(item);
      }
    }
  }
  if (weekDays.length === 0 && frequency === 'WEEKLY' && !hasOrdinalByDay) {
    weekDays.push(dayOfWeekOf(startDay));
  }

  const bySetPos = parts.get('BYSETPOS');
  if (bySetPos !== undefined) preserved.push({ key: 'BYSETPOS', value: bySetPos });
  const wkst = parts.get('WKST');
  if (wkst !== undefined) preserved.push({ key: 'WKST', value: wkst });

  const countText = parts.get('COUNT') ?? '';
  const untilText = parts.get('UNTIL');
  const untilDay = untilText === undefined ? '' : (untilDayOf(untilText, timeZone) ?? '');
  const ends: EndsMode = untilDay !== '' ? 'until' : countText !== '' ? 'count' : 'never';

  return {
    mode: 'custom',
    frequency,
    interval: parts.get('INTERVAL') ?? '1',
    weekDays,
    monthDay: parts.get('BYMONTHDAY') ?? defaults.monthDay,
    month: parts.get('BYMONTH') ?? defaults.month,
    ends,
    count: countText === '' ? defaults.count : countText,
    untilDay,
    preserved,
  };
}

function customRule(state: RuleState, startDay: string, timeZone: string): RuleResult {
  const interval = parsePositiveInteger(state.interval, 366);
  if (interval === null) return { rule: null, error: 'interval' };

  const parts: string[] = [`FREQ=${state.frequency}`];
  if (interval !== 1) parts.push(`INTERVAL=${interval}`);

  if (state.ends === 'count') {
    const count = parsePositiveInteger(state.count, LIMITS.rruleCount);
    if (count === null) return { rule: null, error: 'count' };
    parts.push(`COUNT=${count}`);
  }
  if (state.ends === 'until') {
    if (dayParts(state.untilDay) === null || state.untilDay < startDay) {
      return { rule: null, error: 'until' };
    }
    const instant = endOfDayInstant(state.untilDay, timeZone);
    if (instant === null) return { rule: null, error: 'until' };
    parts.push(`UNTIL=${formatUntil(instant)}`);
  }

  const ordinalByDay = state.preserved.find((part) => part.key === 'BYDAY');
  if (state.frequency === 'WEEKLY') {
    const days = sortWeekdays(state.weekDays);
    if (days.length === 0 && ordinalByDay === undefined) {
      return { rule: null, error: 'weekDays' };
    }
    parts.push(`BYDAY=${ordinalByDay === undefined ? days.join(',') : ordinalByDay.value}`);
  } else if (ordinalByDay !== undefined) {
    parts.push(`BYDAY=${ordinalByDay.value}`);
  }

  if (state.frequency === 'MONTHLY' || state.frequency === 'YEARLY') {
    const monthDay = parsePositiveInteger(state.monthDay, 31);
    if (monthDay === null) return { rule: null, error: 'monthDay' };
    parts.push(`BYMONTHDAY=${monthDay}`);
  }
  if (state.frequency === 'YEARLY') {
    const month = parsePositiveInteger(state.month, 12);
    if (month === null) return { rule: null, error: 'month' };
    parts.push(`BYMONTH=${month}`);
  }

  const bySetPos = state.preserved.find((part) => part.key === 'BYSETPOS');
  if (bySetPos !== undefined) parts.push(`BYSETPOS=${bySetPos.value}`);
  const wkst = state.preserved.find((part) => part.key === 'WKST');
  if (wkst !== undefined) parts.push(`WKST=${wkst.value}`);

  const rule = parts.join(';');
  if (!isValidRrule(rule)) return { rule: null, error: 'invalid' };
  return { rule, error: null };
}

function ruleFor(state: RuleState, startDay: string, timeZone: string): RuleResult {
  if (state.mode === 'none') return { rule: null, error: null };
  if (state.mode !== 'custom') {
    return { rule: ruleFromPreset(state.mode, startDay), error: null };
  }
  return customRule(state, startDay, timeZone);
}

function seedFromMode(state: RuleState, mode: RecurrenceMode, startDay: string): RuleState {
  const frequency: RuleFrequency =
    mode === 'daily'
      ? 'DAILY'
      : mode === 'weekly' || mode === 'weekdays'
        ? 'WEEKLY'
        : mode === 'monthly'
          ? 'MONTHLY'
          : mode === 'yearly'
            ? 'YEARLY'
            : state.frequency;
  return {
    ...state,
    mode,
    frequency,
    weekDays:
      mode === 'weekdays'
        ? ['MO', 'TU', 'WE', 'TH', 'FR']
        : state.weekDays.length === 0
          ? [dayOfWeekOf(startDay)]
          : state.weekDays,
  };
}

const ERROR_KEYS: Readonly<Record<RuleError, MessageKey>> = {
  interval: 'calendar.recurrence.intervalInvalid',
  weekDays: 'calendar.recurrence.weekDaysRequired',
  monthDay: 'calendar.recurrence.monthDayInvalid',
  month: 'calendar.recurrence.monthInvalid',
  count: 'calendar.recurrence.countInvalid',
  until: 'calendar.recurrence.untilInvalid',
  invalid: 'calendar.recurrence.invalid',
};

export interface RecurrenceEditorProps {
  /** RRULE canônica atual; `null` = não repete. */
  readonly value: string | null;
  /** Início do evento (`AAAA-MM-DD`): base dos presets "toda semana", "todo mês"… */
  readonly startDay: string;
  /** Fuso do evento, usado para converter o fim da série em `UNTIL`. */
  readonly timeZone: string;
  readonly onChange: (rrule: string | null) => void;
  /** Avisa o diálogo quando a regra editada está inválida (bloqueia "Salvar"). */
  readonly onValidityChange?: ((valid: boolean) => void) | undefined;
  readonly disabled?: boolean | undefined;
}

export function RecurrenceEditor({
  value,
  startDay,
  timeZone,
  onChange,
  onValidityChange,
  disabled = false,
}: RecurrenceEditorProps) {
  const t = useT();
  const baseId = useId();
  const [state, setState] = useState<RuleState>(() => parseRuleState(value, startDay, timeZone));

  // Mudar a data de início (ou o fuso) de um preset muda a regra: "toda semana" passa a
  // cair no novo dia da semana e "até uma data" recalcula o `UNTIL` no novo fuso.
  const lastContext = useRef({ startDay, timeZone });
  useEffect(() => {
    const previous = lastContext.current;
    if (previous.startDay === startDay && previous.timeZone === timeZone) return;
    lastContext.current = { startDay, timeZone };
    if (state.mode === 'none') return;
    const result: RuleResult =
      state.mode === 'custom'
        ? customRule(state, startDay, timeZone)
        : { rule: ruleFromPreset(state.mode, startDay), error: null };
    onValidityChange?.(result.error === null);
    if (result.error === null && result.rule !== value) onChange(result.rule);
  }, [startDay, timeZone, state, value, onChange, onValidityChange]);

  const apply = (next: RuleState) => {
    setState(next);
    const result = ruleFor(next, startDay, timeZone);
    onValidityChange?.(result.error === null);
    if (result.error === null) onChange(result.rule);
  };

  const changeMode = (nextMode: RecurrenceMode) => {
    if (nextMode === 'custom') {
      apply(seedFromMode(state, nextMode, startDay));
      return;
    }
    apply({ ...state, mode: nextMode });
  };

  const changePreset = (text: string) => {
    const found = MODE_KEYS.find((item) => item.mode === text);
    if (found !== undefined) changeMode(found.mode);
  };

  const toggleWeekDay = (day: WeekdayCode, checked: boolean) => {
    const nextDays = checked
      ? sortWeekdays([...state.weekDays, day])
      : state.weekDays.filter((item) => item !== day);
    apply({ ...state, weekDays: nextDays });
  };

  const current = ruleFor(state, startDay, timeZone);
  const error = current.error === null ? null : t(ERROR_KEYS[current.error]);
  const preview = current.error === null ? current.rule : null;
  const unitKey = UNIT_KEYS[state.frequency];
  const intervalCount = /^\d+$/.test(state.interval) ? Number(state.interval) : 1;
  const endsCount = /^\d+$/.test(state.count) ? Number(state.count) : 1;

  return (
    <div className="grid gap-3">
      <Field label={t('calendar.recurrence.label')}>
        <Select
          value={state.mode}
          disabled={disabled}
          onChange={(event) => {
            changePreset(event.target.value);
          }}
        >
          {MODE_KEYS.map((item) => (
            <option key={item.mode} value={item.mode}>
              {t(item.key)}
            </option>
          ))}
        </Select>
      </Field>

      {state.mode === 'custom' ? (
        <div className="grid gap-4 rounded-lg border border-line bg-surface-2 p-3">
          <RadioGroup
            orientation="horizontal"
            aria-label={t('calendar.recurrence.frequencyLabel')}
            value={state.frequency}
            disabled={disabled}
            className="grid-flow-row grid-cols-2 gap-2"
            onValueChange={(next) => {
              const found = FREQUENCIES.find((item) => item.value === next);
              if (found !== undefined) apply({ ...state, frequency: found.value });
            }}
          >
            {FREQUENCIES.map((item) => {
              const id = `${baseId}-freq-${item.value}`;
              return (
                <div key={item.value} className="flex items-center gap-2">
                  <RadioGroupItem id={id} value={item.value} disabled={disabled} />
                  <Label htmlFor={id} className="font-normal text-ink-2">
                    {t(item.key)}
                  </Label>
                </div>
              );
            })}
          </RadioGroup>

          <Field
            label={t('calendar.recurrence.interval')}
            hint={t('calendar.recurrence.intervalHint')}
          >
            <div className="flex items-center gap-2">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={366}
                className="w-24"
                value={state.interval}
                disabled={disabled}
                onChange={(event) => {
                  apply({ ...state, interval: event.target.value });
                }}
              />
              <span className="text-sm text-ink-2">{t(unitKey, { count: intervalCount })}</span>
            </div>
          </Field>

          {state.frequency === 'WEEKLY' ? (
            <fieldset className="grid gap-2" disabled={disabled}>
              <legend className="mb-1 text-md font-medium text-ink">
                {t('calendar.recurrence.weekDays')}
              </legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {WEEKDAY_CODES.map((day) => {
                  const id = `${baseId}-day-${day}`;
                  const checked = state.weekDays.includes(day);
                  return (
                    <div key={day} className="flex items-center gap-2">
                      <Checkbox
                        id={id}
                        checked={checked}
                        disabled={disabled || (checked && state.weekDays.length === 1)}
                        onCheckedChange={(next) => {
                          toggleWeekDay(day, next === true);
                        }}
                      />
                      <Label htmlFor={id} className="font-normal text-ink-2">
                        {t(WEEKDAY_KEYS[day])}
                      </Label>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ) : null}

          {state.frequency === 'MONTHLY' || state.frequency === 'YEARLY' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {state.frequency === 'YEARLY' ? (
                <Field label={t('calendar.recurrence.monthLabel')}>
                  <Select
                    value={state.month}
                    disabled={disabled}
                    onChange={(event) => {
                      apply({ ...state, month: event.target.value });
                    }}
                  >
                    {MONTH_KEYS.map((key, index) => (
                      <option key={key} value={index + 1}>
                        {t(key)}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label={t('calendar.recurrence.monthDay')}>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={31}
                  value={state.monthDay}
                  disabled={disabled}
                  onChange={(event) => {
                    apply({ ...state, monthDay: event.target.value });
                  }}
                />
              </Field>
            </div>
          ) : null}

          <RadioGroup
            aria-label={t('calendar.recurrence.ends')}
            value={state.ends}
            disabled={disabled}
            className="gap-2"
            onValueChange={(next) => {
              if (next === 'never' || next === 'count' || next === 'until') {
                apply({ ...state, ends: next });
              }
            }}
          >
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${baseId}-ends-never`} value="never" disabled={disabled} />
              <Label htmlFor={`${baseId}-ends-never`} className="font-normal text-ink-2">
                {t('calendar.recurrence.endsNever')}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${baseId}-ends-count`} value="count" disabled={disabled} />
              <Label htmlFor={`${baseId}-ends-count`} className="font-normal text-ink-2">
                {t('calendar.recurrence.endsCount')}
              </Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id={`${baseId}-ends-until`} value="until" disabled={disabled} />
              <Label htmlFor={`${baseId}-ends-until`} className="font-normal text-ink-2">
                {t('calendar.recurrence.endsUntil')}
              </Label>
            </div>
          </RadioGroup>

          {state.ends === 'count' ? (
            <Field label={t('calendar.recurrence.countLabel')}>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={LIMITS.rruleCount}
                  className="w-24"
                  value={state.count}
                  disabled={disabled}
                  onChange={(event) => {
                    apply({ ...state, count: event.target.value });
                  }}
                />
                <span className="text-sm text-ink-2">
                  {t('calendar.recurrence.countUnit', { count: endsCount })}
                </span>
              </div>
            </Field>
          ) : null}

          {state.ends === 'until' ? (
            <Field label={t('calendar.recurrence.untilLabel')}>
              <Input
                type="date"
                min={startDay}
                className="w-44"
                value={state.untilDay}
                disabled={disabled}
                onChange={(event) => {
                  apply({ ...state, untilDay: event.target.value });
                }}
              />
            </Field>
          ) : null}
        </div>
      ) : null}

      <p className="text-xs text-ink-3">
        {preview === null
          ? t('calendar.recurrence.noRule')
          : t('calendar.recurrence.rulePreview', { rule: preview })}
      </p>

      {error === null ? null : (
        <p role="alert" className="text-sm font-medium text-danger-ink">
          {error}
        </p>
      )}
    </div>
  );
}
