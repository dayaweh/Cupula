import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

/**
 * Dinheiro em centavos inteiros (contrato da fase 5, seções 2.1, 2.4, 2.6 e 4.1).
 *
 * Módulo **puro**: sem banco, sem relógio e sem `parseFloat`. O texto em reais vira
 * centavos por manipulação de string, então nenhum `0,1 + 0,2` aparece no caminho. As
 * regras escritas do contrato:
 *
 * - teto por valor: `1 ≤ |valor| ≤ MONEY_MAX_CENTS` (R$ 999.999.999,99). Zero é recusado:
 *   receita, despesa, transferência e ajuste nunca valem zero (2.1 e 2.3). Orçamentos, que
 *   aceitam zero, chegam como inteiro pela API e não passam por `parseBrl`;
 * - parcelas: divisão em partes iguais e **resto em centavos na primeira** (2.1);
 * - somas: cada passo conferido em `Number.isSafeInteger`, com erro de validação quando
 *   estoura (6.6);
 * - médias e projeções: arredondamento **meio para cima no módulo** no último passo
 *   (`2,5 → 3` e `−2,5 → −3`), que é o arredondamento escolar de valores monetários.
 *
 * O texto aceito usa a vírgula como separador decimal e o ponto apenas como separador de
 * milhar com grupos de três dígitos (`45,90`, `1.500`, `1.500,5`, `R$ 3,00`, `-2,10`).
 * Ponto com grupo de outro tamanho é recusado em vez de adivinhado: `45.90` não é lido
 * como `45,90`, para o formulário nunca aceitar um valor com outra intenção.
 */

const CURRENCY_PREFIX = /^R\$/i;
const ALLOWED_BODY = /^[0-9.,]+$/;
const DIGITS_ONLY = /^\d+$/;
const THOUSAND_GROUP_SIZE = 3;
const MAX_FRACTION_DIGITS = 2;
/** Maior parte inteira em reais: `MONEY_MAX_CENTS` dividido por 100, arredondado para baixo. */
const MAX_REAIS_DIGITS = String(Math.floor(MONEY_MAX_CENTS / 100)).length;

function invalid(message = 'Valor inválido.'): ValidationError {
  return new ValidationError(message);
}

function assertSafeInteger(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

/**
 * Converte o texto em reais para centavos inteiros, sem `parseFloat` (2.1).
 *
 * Aceita `R$` antes ou depois do sinal, espaços nas pontas e espaço não separável (o
 * teclado do celular costuma enviá-lo). Recusa texto fora do alfabeto numérico, mais de
 * duas casas decimais, milhar malformado, zero e valor acima do teto.
 */
export function parseBrl(text: string): number {
  let body = text.replace(/\u00a0/g, ' ').trim();
  let negative = false;

  // Sinal e prefixo podem vir em qualquer ordem: `-R$ 2,10` e `R$ -2,10` valem igual.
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

  if (body.length === 0 || !ALLOWED_BODY.test(body)) {
    throw invalid();
  }

  const commaAt = body.indexOf(',');
  if (commaAt !== -1 && body.indexOf(',', commaAt + 1) !== -1) {
    throw invalid();
  }

  const integerText = commaAt === -1 ? body : body.slice(0, commaAt);
  const fractionText = commaAt === -1 ? '' : body.slice(commaAt + 1);

  if (fractionText.length > MAX_FRACTION_DIGITS) {
    throw invalid('Use no máximo duas casas decimais.');
  }
  if (commaAt !== -1 && (fractionText.length === 0 || integerText.length === 0)) {
    throw invalid();
  }

  const groups = integerText.split('.');
  if (groups.length > 1) {
    const first = groups[0];
    if (first === undefined || first.length === 0 || first.length > THOUSAND_GROUP_SIZE) {
      throw invalid();
    }
    for (let index = 1; index < groups.length; index += 1) {
      const group = groups[index];
      if (group === undefined || group.length !== THOUSAND_GROUP_SIZE) {
        throw invalid();
      }
    }
  }

  const digits = groups.join('');
  if (!DIGITS_ONLY.test(digits)) {
    throw invalid();
  }
  if (digits.length > MAX_REAIS_DIGITS) {
    throw invalid('Use no máximo R$ 999.999.999,99.');
  }

  const reais = Number(digits);
  const fraction = fractionText.length === 0 ? 0 : Number(fractionText.padEnd(2, '0'));
  const cents = reais * 100 + fraction;

  if (!Number.isSafeInteger(cents) || cents > MONEY_MAX_CENTS) {
    throw invalid('Use no máximo R$ 999.999.999,99.');
  }
  if (cents === 0) {
    throw invalid('O valor precisa ser diferente de zero.');
  }
  return negative ? -cents : cents;
}

/** Soma dois valores em centavos, conferindo o inteiro seguro do resultado (6.6). */
export function addCents(left: number, right: number): number {
  assertSafeInteger(left, 'Valor em centavos inválido.');
  assertSafeInteger(right, 'Valor em centavos inválido.');
  const total = left + right;
  if (!Number.isSafeInteger(total)) {
    throw new ValidationError('A soma passou do limite seguro de centavos.');
  }
  return total;
}

/** Soma uma sequência de valores em centavos com conferência a cada passo (6.6). */
export function sumCents(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    total = addCents(total, value);
  }
  return total;
}

/**
 * Divide centavos com arredondamento meio para cima no módulo (2.1). Usada por médias,
 * projeções e custo equivalente de assinatura; o divisor precisa ser inteiro e positivo.
 */
export function divideCents(valueCents: number, divisor: number): number {
  assertSafeInteger(valueCents, 'Valor em centavos inválido.');
  if (!Number.isInteger(divisor) || divisor < 1) {
    throw new ValidationError('Divisor inválido.');
  }
  const magnitude = Math.abs(valueCents);
  const quotient = Math.floor(magnitude / divisor);
  const remainder = magnitude - quotient * divisor;
  const rounded = remainder * 2 >= divisor ? quotient + 1 : quotient;
  if (rounded === 0) {
    return 0;
  }
  return valueCents < 0 ? -rounded : rounded;
}

/** Média em centavos, arredondada meio para cima; lista vazia devolve zero. */
export function averageCents(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return divideCents(sumCents(values), values.length);
}

/**
 * Percentual de uma parte sobre o todo, com duas casas e meio para cima. Não é dinheiro: é
 * fração de exibição (painel de gastos e barra de orçamento), então a divisão em ponto
 * flutuante fica confinada aqui e nunca contamina centavos. Todo zerado devolve zero; quem
 * precisa tratar orçamento zerado como 100 % faz isso antes de chamar (2.6).
 */
export function percentOf(partCents: number, wholeCents: number): number {
  assertSafeInteger(partCents, 'Valor em centavos inválido.');
  assertSafeInteger(wholeCents, 'Valor em centavos inválido.');
  if (wholeCents <= 0) {
    return 0;
  }
  return Math.round((partCents / wholeCents) * 10_000) / 100;
}

/**
 * Divide o total de uma compra em parcelas iguais, com o resto em centavos na primeira
 * (2.1). A soma das parcelas é sempre o total; todas as parcelas depois da primeira são
 * iguais, e a primeira recebe até `n − 1` centavos de resto.
 */
export function splitInstallments(totalCents: number, count: number): number[] {
  assertSafeInteger(totalCents, 'Total da compra inválido.');
  if (totalCents <= 0 || totalCents > MONEY_MAX_CENTS) {
    throw new ValidationError('O total da compra precisa estar entre um centavo e o teto.');
  }
  if (!Number.isInteger(count) || count < 1 || count > LIMITS.financeInstallments) {
    throw new ValidationError(`Use de 1 a ${String(LIMITS.financeInstallments)} parcelas.`);
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const parts: number[] = [];
  for (let index = 0; index < count; index += 1) {
    parts.push(index === 0 ? base + remainder : base);
  }
  return parts;
}
