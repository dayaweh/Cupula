import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const TOKEN_BYTES = 32;

/** Token opaco de sessão: 32 bytes aleatórios em base64url. */
export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** SHA-256 do token em hexadecimal. É o que vai para o banco. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Compara duas strings em tempo constante. */
export function safeEqual(a: string, b: string): boolean {
  // Comparar os resumos iguala os tamanhos: `timingSafeEqual` exige isso, e assim
  // o tempo não revela nem o comprimento do valor esperado.
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}
