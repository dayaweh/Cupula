import { MONEY_MAX_CENTS } from '@cupula/contracts';

/**
 * Texto em reais vira centavos inteiros (contrato da fase 5, seções 2.1 e 7.2).
 *
 * O `@cupula/domain` tem o `parseBrl` de referência (`finance/money.ts`), mas o front não
 * depende dele — o pacote carrega banco e criptografia, que não têm lugar no navegador (8).
 * Este é, então, o **único** `parseBrl` do front: todo formulário de valor chama daqui, e
 * nenhuma tela reimplementa a regra.
 *
 * A conversão é por texto, sem `parseFloat` e sem soma de ponto flutuante: vírgula separa os
 * centavos, ponto só separa milhar em grupos de três (`45,90`, `1.500`, `R$ 3,00`). Ponto com
 * grupo de outro tamanho é recusado em vez de adivinhado (`45.90` não vira `45,90`). O retorno
 * é `null` quando o texto não presta: o formulário mostra a mensagem no campo, sem exceção
 * atravessando a tela.
 */

const CURRENCY_PREFIX = /^R\$/i;
const ALLOWED_BODY = /^[0-9.,]+$/;
const DIGITS_ONLY = /^\d+$/;
const THOUSAND_GROUP_SIZE = 3;
const MAX_FRACTION_DIGITS = 2;
const MAX_REAIS_DIGITS = String(Math.floor(MONEY_MAX_CENTS / 100)).length;

export interface ParseBrlOptions {
  /** Saldo inicial e orçamento aceitam zero; valor de lançamento não (2.1). */
  readonly allowZero?: boolean;
  /** Saldo inicial de conta aceita negativo; valor de lançamento não (2.2 e 2.3). */
  readonly allowNegative?: boolean;
}

/** Converte o texto em reais para centavos inteiros; `null` quando o texto não é válido. */
export function parseBrl(text: string, options: ParseBrlOptions = {}): number | null {
  let body = text.replace(/\u00a0/g, ' ').trim();
  let negative = false;

  // Sinal e prefixo em qualquer ordem: `-R$ 2,10` e `R$ -2,10` valem igual.
  for (;;) {
    if (body.startsWith('-') || body.startsWith('\u2212')) {
      negative = true;
      body = body.slice(1).trimStart();
      continue;
    }
    if (body.startsWith('+')) {
      body = body.slice(1).trimStart();
      continue;
    }
    if (CURRENCY_PREFIX.test(body)) {
      body = body.slice(2).trimStart();
      continue;
    }
    break;
  }

  if (body.length === 0 || !ALLOWED_BODY.test(body)) return null;
  if (negative && options.allowNegative !== true) return null;

  const commaAt = body.indexOf(',');
  if (commaAt !== -1 && body.indexOf(',', commaAt + 1) !== -1) return null;

  const integerText = commaAt === -1 ? body : body.slice(0, commaAt);
  const fractionText = commaAt === -1 ? '' : body.slice(commaAt + 1);

  if (fractionText.length > MAX_FRACTION_DIGITS) return null;
  if (commaAt !== -1 && (fractionText.length === 0 || integerText.length === 0)) return null;

  const groups = integerText.split('.');
  if (groups.length > 1) {
    const first = groups[0];
    if (first === undefined || first.length === 0 || first.length > THOUSAND_GROUP_SIZE) {
      return null;
    }
    for (let index = 1; index < groups.length; index += 1) {
      const group = groups[index];
      if (group === undefined || group.length !== THOUSAND_GROUP_SIZE) return null;
    }
  }

  const digits = groups.join('');
  if (!DIGITS_ONLY.test(digits)) return null;
  if (digits.length > MAX_REAIS_DIGITS) return null;

  const reais = Number(digits);
  const fraction = fractionText.length === 0 ? 0 : Number(fractionText.padEnd(2, '0'));
  const cents = reais * 100 + fraction;

  if (!Number.isSafeInteger(cents) || cents > MONEY_MAX_CENTS) return null;
  if (cents === 0 && options.allowZero !== true) return null;
  return negative ? -cents : cents;
}

const groupThousands = (digits: string): string => {
  let grouped = '';
  for (let index = 0; index < digits.length; index += 1) {
    const remaining = digits.length - index;
    grouped += digits[index] ?? '';
    if (remaining > 1 && remaining % THOUSAND_GROUP_SIZE === 1) grouped += '.';
  }
  return grouped;
};

/** Centavos viram o texto que o formulário mostra e aceita de volta (`1.234,56`). */
export function formatBrlInput(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const magnitude = Math.abs(cents);
  const reais = Math.floor(magnitude / 100);
  const fraction = String(magnitude % 100).padStart(2, '0');
  return `${sign}${groupThousands(String(reais))},${fraction}`;
}
