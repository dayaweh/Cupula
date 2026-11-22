import {
  convertToBrlCents,
  MONEY_MAX_CENTS,
  RATE_SCALE,
  travelCurrencyInfo,
} from '@cupula/contracts';
import { ConflictError, ValidationError } from '../errors.ts';
import { SUM_OVERFLOW_MESSAGE } from '../finance/money.ts';

export interface TravelMoneyInput {
  readonly amountMinor: number;
  readonly currency: string;
  readonly rateScaled: number;
}

export function convertToBrl(money: TravelMoneyInput): number {
  const result = convertToBrlCents(money);
  if (result.ok) {
    if (result.brlCents > MONEY_MAX_CENTS) {
      throw new ConflictError(SUM_OVERFLOW_MESSAGE);
    }
    return result.brlCents;
  }
  switch (result.reason) {
    case 'invalid_currency':
      throw new ValidationError('Moeda fora da lista.');
    case 'invalid_amount':
      throw new ValidationError('O valor precisa ser maior que zero.');
    case 'invalid_rate':
      throw new ValidationError('A taxa precisa ser maior que zero.');
    case 'overflow':
      throw new ConflictError(SUM_OVERFLOW_MESSAGE);
  }
}

export function assertRateSafe(rateScaled: number): number {
  if (!Number.isSafeInteger(rateScaled) || rateScaled < 1) {
    throw new ValidationError('A taxa precisa ser maior que zero.');
  }
  return rateScaled;
}

export function rateFromText(text: string): number {
  const body = text.replace(/\u00a0/g, ' ').trim();
  const match = /^(\d+)(?:[.,](\d{1,8}))?$/.exec(body);
  if (match === null) {
    throw new ValidationError('Taxa inválida.');
  }
  const whole = match[1] ?? '';
  const fraction = (match[2] ?? '').padEnd(8, '0');
  const rateScaled = Number(`${whole}${fraction}`);
  if (!Number.isSafeInteger(rateScaled) || rateScaled < 1) {
    throw new ValidationError('A taxa precisa ser maior que zero.');
  }
  return rateScaled;
}

function groupDigits(digits: string): string {
  let grouped = '';
  for (let index = 0; index < digits.length; index += 1) {
    const remaining = digits.length - index;
    grouped += digits[index] ?? '';
    if (remaining > 1 && remaining % 3 === 1) {
      grouped += '.';
    }
  }
  return grouped;
}

function formatMinor(amountMinor: number, minorUnits: number): string {
  const negative = amountMinor < 0;
  const magnitude = Math.abs(amountMinor);
  const divisor = 10 ** minorUnits;
  const whole = Math.trunc(magnitude / divisor);
  const fraction = magnitude - whole * divisor;
  const wholeText = groupDigits(String(whole));
  const amountText =
    minorUnits === 0 ? wholeText : `${wholeText},${String(fraction).padStart(minorUnits, '0')}`;
  return negative ? `-${amountText}` : amountText;
}

function formatRate(rateScaled: number): string {
  const whole = Math.trunc(rateScaled / RATE_SCALE);
  const fraction = String(rateScaled - whole * RATE_SCALE)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return fraction.length === 0 ? String(whole) : `${String(whole)},${fraction}`;
}

export function formatOriginal(money: TravelMoneyInput): string {
  const currency = travelCurrencyInfo(money.currency);
  if (currency === undefined) {
    throw new ValidationError('Moeda fora da lista.');
  }
  assertRateSafe(money.rateScaled);
  return `${currency.symbol} ${formatMinor(money.amountMinor, currency.minorUnits)} a R$ ${formatRate(money.rateScaled)}`;
}
