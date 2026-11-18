import { LIMITS, MONEY_MAX_CENTS, parseBrl as parseBrlResult } from '@cupula/contracts';
import { ConflictError, ValidationError } from '../errors.ts';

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
 * - somas: cada passo conferido em `Number.isSafeInteger`; quando estoura, a resposta é o
 *   **conflito** da fase (`409`, 6.4), com mensagem fechada — nunca `400` (SEG-5-09);
 * - médias e projeções: arredondamento **meio para cima no módulo** no último passo
 *   (`2,5 → 3` e `−2,5 → −3`), que é o arredondamento escolar de valores monetários.
 *
 * O texto aceito usa a vírgula como separador decimal e o ponto apenas como separador de
 * milhar com grupos de três dígitos (`45,90`, `1.500`, `1.500,5`, `R$ 3,00`, `-2,10`).
 * Ponto com grupo de outro tamanho é recusado em vez de adivinhado: `45.90` não é lido
 * como `45,90`, para o formulário nunca aceitar um valor com outra intenção.
 *
 * A leitura é a **mesma** do front: a regra pura mora em `@cupula/contracts` (`money.ts`) e
 * este módulo só traduz o resultado para `ValidationError`, o erro do domínio (2.1 e 6.1).
 */

function invalid(message = 'Valor inválido.'): ValidationError {
  return new ValidationError(message);
}

/**
 * Mensagem fechada do teto de soma (2.1 e 6.4). Não ecoa valor, conta nem período: só diz o
 * que aconteceu e o que fazer.
 */
export const SUM_OVERFLOW_MESSAGE =
  'A soma dos valores passou do limite seguro de centavos. Reduza o valor ou o período.';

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
  // O domínio aceita sinal: saldo inicial, ajuste e os leitores de extrato usam negativo
  // (2.1, 2.2 e 2.9). Zero continua recusado, como antes.
  const result = parseBrlResult(text, { allowNegative: true });
  if (!result.ok) {
    throw invalid(result.message);
  }
  return result.cents;
}

/** Soma dois valores em centavos, conferindo o inteiro seguro do resultado (2.1 e 6.6). */
export function addCents(left: number, right: number): number {
  assertSafeInteger(left, 'Valor em centavos inválido.');
  assertSafeInteger(right, 'Valor em centavos inválido.');
  const total = left + right;
  if (!Number.isSafeInteger(total)) {
    // Soma acima de `Number.MAX_SAFE_INTEGER` é teto da fase, e teto da fase responde `409`
    // (6.4, como o total do filtro em `finance-transactions.ts`), não `400`: o dado é legal,
    // o estado (a soma) é que não cabe. A mensagem é fechada e diz o que fazer.
    throw new ConflictError(SUM_OVERFLOW_MESSAGE);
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
