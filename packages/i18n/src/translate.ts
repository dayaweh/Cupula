import { formatNumber } from './format.ts';
import { ptBR } from './locales/pt-BR.ts';

/** Formas de plural de uma mensagem. `zero` é opcional e tem prioridade quando count = 0. */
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

/**
 * Formato que todo dicionário precisa seguir. Nasce do `pt-BR`, que é a fonte
 * da verdade: um idioma novo que esquecer uma chave não compila.
 */
export type Dictionary = Widen<typeof ptBR>;

type KeysOf<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string | { readonly other: string }
    ? `${Prefix}${K}`
    : KeysOf<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

/** Toda chave válida, em notação de ponto: `'nav.areas.home'`. */
export type MessageKey = KeysOf<typeof ptBR>;

export type MessageVars = Readonly<Record<string, string | number>>;

/** Para acrescentar um idioma: crie `locales/xx.ts` com `Dictionary` e registre aqui. */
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

/** Troca `{nome}` pelo valor em `vars`. Marcador sem valor fica como está, para o erro aparecer. */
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
      // Plural sem `count` numérico é erro de quem chamou: cai na forma geral.
      const form = typeof count === 'number' ? pickPlural(message, count, rules) : message.other;
      return interpolate(form, vars);
    }
    // Chave inexistente só acontece se o tipo for burlado; devolver a chave deixa o furo visível.
    return key;
  };
}

/** Tradutor do idioma padrão, para uso fora do React. */
export const t: Translate = createTranslator();
