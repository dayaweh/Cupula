import { parseBrl as parseBrlResult } from '@cupula/contracts';

export interface ParseBrlOptions {
  readonly allowZero?: boolean;
  readonly allowNegative?: boolean;
}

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

export function formatBrlInput(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const magnitude = Math.abs(cents);
  const reais = Math.floor(magnitude / 100);
  const fraction = String(magnitude % 100).padStart(2, '0');
  return `${sign}${groupThousands(String(reais))},${fraction}`;
}

export function centsToInput(cents: number): string {
  const reais = Math.floor(cents / 100);
  const rest = String(cents % 100).padStart(2, '0');
  return `${String(reais)},${rest}`;
}
