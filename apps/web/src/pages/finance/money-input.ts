import { parseBrl as parseBrlResult } from '@cupula/contracts';

/**
 * Texto em reais vira centavos inteiros (contrato da fase 5, seções 2.1 e 7.2).
 *
 * A regra de leitura é **uma só** e mora em `@cupula/contracts` (`money.ts`), o mesmo pacote
 * que o domínio usa: o front não carrega banco nem criptografia (8), mas também não
 * reimplementa a conversão. Aqui o resultado fechado vira `null`, porque o formulário mostra
 * a mensagem no campo em vez de deixar uma exceção atravessar a tela.
 *
 * A conversão é por texto, sem `parseFloat` e sem soma de ponto flutuante: vírgula separa os
 * centavos, ponto só separa milhar em grupos de três (`45,90`, `1.500`, `R$ 3,00`). Ponto com
 * grupo de outro tamanho é recusado em vez de adivinhado (`45.90` não vira `45,90`).
 */

export interface ParseBrlOptions {
  /** Saldo inicial e orçamento aceitam zero; valor de lançamento não (2.1). */
  readonly allowZero?: boolean;
  /** Saldo inicial de conta aceita negativo; valor de lançamento não (2.2 e 2.3). */
  readonly allowNegative?: boolean;
}

/** Converte o texto em reais para centavos inteiros; `null` quando o texto não é válido. */
export function parseBrl(text: string, options: ParseBrlOptions = {}): number | null {
  const result = parseBrlResult(text, {
    allowZero: options.allowZero === true,
    allowNegative: options.allowNegative === true,
  });
  return result.ok ? result.cents : null;
}

const THOUSAND_GROUP_SIZE = 3;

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

/**
 * Centavos no formato curto do campo de orçamento, sem separador de milhar (`1200,00`):
 * é o mesmo texto que os testes e o editor já usavam, agora num leitor só de dinheiro.
 */
export function centsToInput(cents: number): string {
  const reais = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${String(reais)},${rest}`;
}
