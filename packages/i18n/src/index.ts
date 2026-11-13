// i18n da Cúpula: mínimo, tipado e sem dependência.
// O provider e o hook de React ficam em `@cupula/i18n/react`.

export {
  DEFAULT_LOCALE,
  createTranslator,
  dictionaries,
  interpolate,
  t,
  type Dictionary,
  type Locale,
  type MessageKey,
  type MessageVars,
  type PluralForms,
  type Translate,
} from './translate.ts';
export {
  FORMAT_LOCALE,
  TIME_ZONE,
  dayPeriod,
  formatCurrency,
  formatDate,
  formatDateLong,
  formatNumber,
  formatPercent,
  formatRelativeDate,
  formatTime,
  zonedParts,
  type DateInput,
  type DayPeriod,
} from './format.ts';
export { ptBR } from './locales/pt-BR.ts';
