import { WeakPasswordError } from './errors.ts';

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 1024;
/**
 * Teto da senha ainda não normalizada. A NFKC pode encolher o texto (NFD vira NFC), então
 * o limite real só é conferido depois; este existe para não normalizar uma string enorme.
 */
export const MAX_RAW_PASSWORD_LENGTH = MAX_PASSWORD_LENGTH * 4;

/**
 * Ponto único de normalização da senha (NFKC). Sem isso, a mesma senha com acento digitada
 * em NFC e em NFD geraria chaves diferentes e trancaria o cofre sem recuperação.
 * Quem chama confere `MAX_RAW_PASSWORD_LENGTH` antes.
 */
export function normalizePassword(password: string): string {
  return password.normalize('NFKC');
}

/**
 * Lança `WeakPasswordError` se a senha estiver fora da política.
 * O tamanho é contado depois da normalização, que é a forma que vai para o KDF.
 */
export function assertPasswordPolicy(password: string): void {
  const tooLong = new WeakPasswordError(
    `A senha pode ter no máximo ${MAX_PASSWORD_LENGTH} caracteres.`,
  );
  if (password.length > MAX_RAW_PASSWORD_LENGTH) {
    throw tooLong;
  }
  const normalized = normalizePassword(password);
  // O teto conta unidades UTF-16 (limite de custo); o mínimo conta pontos de código,
  // para um emoji valer um caractere, não dois.
  if (normalized.length > MAX_PASSWORD_LENGTH) {
    throw tooLong;
  }
  if (Array.from(normalized).length < MIN_PASSWORD_LENGTH) {
    throw new WeakPasswordError(`A senha precisa ter no mínimo ${MIN_PASSWORD_LENGTH} caracteres.`);
  }
}
