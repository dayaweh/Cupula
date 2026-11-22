import { WeakPasswordError } from './errors.ts';

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 1024;
export const MAX_RAW_PASSWORD_LENGTH = MAX_PASSWORD_LENGTH * 4;

export function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

export function assertPasswordPolicy(password: string): void {
  const tooLong = new WeakPasswordError(
    `A senha pode ter no máximo ${MAX_PASSWORD_LENGTH} caracteres.`,
  );
  if (password.length > MAX_RAW_PASSWORD_LENGTH) {
    throw tooLong;
  }
  const normalized = normalizePassword(password);
  if (normalized.length > MAX_PASSWORD_LENGTH) {
    throw tooLong;
  }
  if (Array.from(normalized).length < MIN_PASSWORD_LENGTH) {
    throw new WeakPasswordError(`A senha precisa ter no mínimo ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
}
