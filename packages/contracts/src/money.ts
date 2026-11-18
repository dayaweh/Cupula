import { MONEY_MAX_CENTS } from './finance.ts';

/**
 * Conversão de texto em reais para centavos inteiros (contrato da fase 5, seções 2.1 e 6.1).
 *
 * A regra é **uma só** para o domínio e para o front: o texto vira centavos por manipulação
 * de string, sem `parseFloat`, então nenhum `0,1 + 0,2` aparece no caminho. A função daqui é
 * pura — não conhece HTTP, banco nem erro de aplicação — e devolve um resultado fechado:
 * `ok` com os centavos ou `ok` falso com a mensagem em português. Cada consumidor adapta o
 * resultado ao seu jeito (`ValidationError` no domínio, `null` no formulário), sem repetir a
 * regra de leitura.
 *
 * O texto aceito usa a vírgula como separador decimal e o ponto apenas como separador de
 * milhar com grupos de três dígitos (`45,90`, `1.500`, `1.500,5`, `R$ 3,00`, `-2,10`).
 * Ponto com grupo de outro tamanho é recusado em vez de adivinhado: `45.90` não é lido como
 * `45,90`, para o formulário nunca aceitar um valor com outra intenção.
 */

const CURRENCY_PREFIX = /^R\$/i;
const ALLOWED_BODY = /^[0-9.,]+$/;
const DIGITS_ONLY = /^\d+$/;
const THOUSAND_GROUP_SIZE = 3;
const MAX_FRACTION_DIGITS = 2;
/** Maior parte inteira em reais: `MONEY_MAX_CENTS` dividido por 100, arredondado para baixo. */
const MAX_REAIS_DIGITS = String(Math.floor(MONEY_MAX_CENTS / 100)).length;

/** Mensagens fechadas do `parseBrl`; a tela pode trocar por tradução se precisar. */
export const PARSE_BRL_MESSAGES = Object.freeze({
  invalid: 'Valor inválido.',
  fraction: 'Use no máximo duas casas decimais.',
  tooLarge: 'Use no máximo R$ 999.999.999,99.',
  zero: 'O valor precisa ser diferente de zero.',
  negative: 'O valor não pode ser negativo.',
});

export interface ParseBrlOptions {
  /** Saldo inicial e orçamento aceitam zero; valor de lançamento não (2.1). */
  readonly allowZero?: boolean;
  /** O formulário de lançamento recusa negativo; ajuste de saldo aceita (2.2 e 2.3). */
  readonly allowNegative?: boolean;
}

export type ParseBrlResult =
  { readonly ok: true; readonly cents: number } | { readonly ok: false; readonly message: string };

function invalid(message: string): ParseBrlResult {
  return { ok: false, message };
}

/**
 * Converte o texto em reais para centavos inteiros, sem `parseFloat` (2.1).
 *
 * Aceita `R$` antes ou depois do sinal, espaços nas pontas e espaço não separável (o
 * teclado do celular costuma enviá-lo). Recusa texto fora do alfabeto numérico, mais de
 * duas casas decimais, milhar malformado (inclusive `000.000.001`), sinal ou prefixo
 * repetidos, zero (salvo `allowZero`), negativo (salvo `allowNegative`) e valor acima do
 * teto.
 */
export function parseBrl(text: string, options: ParseBrlOptions = {}): ParseBrlResult {
  let body = text.replace(/\u00a0/g, ' ').trim();
  let negative = false;
  let sawSign = false;
  let sawPrefix = false;

  // Sinal e prefixo podem vir em qualquer ordem: `-R$ 2,10` e `R$ -2,10` valem igual. Mas
  // cada um aparece no máximo uma vez: `++5`, `+-5`, `--5` e `R$R$5` são recusados (SEG-5-08).
  for (;;) {
    if (body.startsWith('-') || body.startsWith('\u2212')) {
      if (sawSign) {
        return invalid(PARSE_BRL_MESSAGES.invalid);
      }
      sawSign = true;
      negative = true;
      body = body.slice(1).trimStart();
      continue;
    }
    if (body.startsWith('+')) {
      if (sawSign) {
        return invalid(PARSE_BRL_MESSAGES.invalid);
      }
      sawSign = true;
      body = body.slice(1).trimStart();
      continue;
    }
    if (CURRENCY_PREFIX.test(body)) {
      if (sawPrefix) {
        return invalid(PARSE_BRL_MESSAGES.invalid);
      }
      sawPrefix = true;
      body = body.slice(2).trimStart();
      continue;
    }
    break;
  }

  if (body.length === 0 || !ALLOWED_BODY.test(body)) {
    return invalid(PARSE_BRL_MESSAGES.invalid);
  }
  if (negative && options.allowNegative !== true) {
    return invalid(PARSE_BRL_MESSAGES.negative);
  }

  const commaAt = body.indexOf(',');
  if (commaAt !== -1 && body.indexOf(',', commaAt + 1) !== -1) {
    return invalid(PARSE_BRL_MESSAGES.invalid);
  }

  const integerText = commaAt === -1 ? body : body.slice(0, commaAt);
  const fractionText = commaAt === -1 ? '' : body.slice(commaAt + 1);

  if (fractionText.length > MAX_FRACTION_DIGITS) {
    return invalid(PARSE_BRL_MESSAGES.fraction);
  }
  if (commaAt !== -1 && (fractionText.length === 0 || integerText.length === 0)) {
    return invalid(PARSE_BRL_MESSAGES.invalid);
  }

  const groups = integerText.split('.');
  if (groups.length > 1) {
    const first = groups[0];
    if (first === undefined || first.length === 0 || first.length > THOUSAND_GROUP_SIZE) {
      return invalid(PARSE_BRL_MESSAGES.invalid);
    }
    // Zero à esquerda com milhar (`000.000.001`) não é valor: o grupo inicial não pode ser
    // só zeros (SEG-5-08).
    if (/^0+$/.test(first)) {
      return invalid(PARSE_BRL_MESSAGES.invalid);
    }
    for (let index = 1; index < groups.length; index += 1) {
      const group = groups[index];
      if (group === undefined || group.length !== THOUSAND_GROUP_SIZE) {
        return invalid(PARSE_BRL_MESSAGES.invalid);
      }
    }
  }

  const digits = groups.join('');
  if (!DIGITS_ONLY.test(digits)) {
    return invalid(PARSE_BRL_MESSAGES.invalid);
  }
  if (digits.length > MAX_REAIS_DIGITS) {
    return invalid(PARSE_BRL_MESSAGES.tooLarge);
  }

  const reais = Number(digits);
  const fraction = fractionText.length === 0 ? 0 : Number(fractionText.padEnd(2, '0'));
  const cents = reais * 100 + fraction;

  if (!Number.isSafeInteger(cents) || cents > MONEY_MAX_CENTS) {
    return invalid(PARSE_BRL_MESSAGES.tooLarge);
  }
  if (cents === 0 && options.allowZero !== true) {
    return invalid(PARSE_BRL_MESSAGES.zero);
  }
  return { ok: true, cents: negative ? -cents : cents };
}
