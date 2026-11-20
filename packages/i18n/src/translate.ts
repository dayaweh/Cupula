import { formatNumber } from './format.ts';
import { ptBR } from './locales/pt-BR.ts';

export interface PluralForms {
  readonly zero?: string;
  readonly one: string;
  readonly other: string;
}

type Widen<T> = T extends string
  ? string
  : T extends { readonly other: string }
    ? PluralForms
    : { readonly [K in keyof T]: Widen<T[K]> };

export type Dictionary = Widen<typeof ptBR>;

type KeysOf<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string | { readonly other: string }
    ? `${Prefix}${K}`
    : KeysOf<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type MessageKey = KeysOf<typeof ptBR>;

export type MessageVars = Readonly<Record<string, string | number>>;

export const dictionaries = { 'pt-BR': ptBR } as const satisfies Record<string, Dictionary>;

export type Locale = keyof typeof dictionaries;
export const DEFAULT_LOCALE: Locale = 'pt-BR';

export type Translate = (key: MessageKey, vars?: MessageVars) => string;

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isPluralForms(value: unknown): value is PluralForms {
  return isRecord(value) && typeof value['one'] === 'string' && typeof value['other'] === 'string';
}

function lookup(dictionary: Dictionary, key: string): unknown {
  let node: unknown = dictionary;
  for (const part of key.split('.')) {
    if (!isRecord(node) || !Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return node;
}

export function interpolate(template: string, vars: MessageVars = {}): string {
  return template.replace(/\{(\w+)\}/g, (marker, name: string) => {
    const value = Object.hasOwn(vars, name) ? vars[name] : undefined;
    if (value === undefined) return marker;
    return typeof value === 'number' ? formatNumber(value) : value;
  });
}

function pickPlural(forms: PluralForms, count: number, rules: Intl.PluralRules): string {
  if (count === 0 && forms.zero !== undefined) return forms.zero;
  return rules.select(count) === 'one' ? forms.one : forms.other;
}

export function createTranslator(locale: Locale = DEFAULT_LOCALE): Translate {
  const dictionary: Dictionary = dictionaries[locale];
  const rules = new Intl.PluralRules(locale);

  return (key, vars) => {
    const message = lookup(dictionary, key);
    if (typeof message === 'string') return interpolate(message, vars);
    if (isPluralForms(message)) {
      const count = vars?.['count'];
      const form = typeof count === 'number' ? pickPlural(message, count, rules) : message.other;
      return interpolate(form, vars);
    }
    return key;
  };
}

export const t: Translate = createTranslator();
