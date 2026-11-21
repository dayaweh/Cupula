import { tagNameKey } from './tag-name.ts';

export function personNameKey(name: string): string {
  return tagNameKey(name);
}

export function emailKey(address: string): string {
  return address.trim().normalize('NFC').toLowerCase();
}

export function phoneDigits(number: string): string {
  return number.replace(/\D/g, '');
}
