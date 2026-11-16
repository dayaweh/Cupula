import { createHash, randomBytes } from 'node:crypto';

/**
 * `state` e PKCE S256 (contrato da fase 3, seções 2.2 e 6.2).
 *
 * O `code_verifier` tem 32 bytes aleatórios em base64url (43 caracteres, dentro do limite
 * 43–128 do RFC 7636) e **nunca** é reutilizado. O `code_challenge` é
 * `BASE64URL(SHA256(verifier))` **sem padding** — `Buffer#toString('base64url')` já não
 * acrescenta `=`. O `state` também tem 32 bytes e só o SHA-256 dele vai ao banco.
 *
 * A fonte aleatória é injetável para o teste provar o cálculo com um vetor fixo; produção
 * chama `randomBytes` do `node:crypto` (nenhuma dependência nova).
 */

/** Fonte de bytes aleatórios; o padrão é `crypto.randomBytes`. */
export type RandomBytes = (size: number) => Buffer;

const VERIFIER_BYTES = 32;
const STATE_BYTES = 32;

function defaultRandom(size: number): Buffer {
  return randomBytes(size);
}

/** Par PKCE de um fluxo de conexão. */
export interface PkcePair {
  readonly verifier: string;
  readonly challenge: string;
}

/** `BASE64URL(SHA256(verifier))` sem padding, para conferir um verifier recebido. */
export function codeChallengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** Cria o par PKCE de um fluxo novo. */
export function createPkcePair(random: RandomBytes = defaultRandom): PkcePair {
  const verifier = random(VERIFIER_BYTES).toString('base64url');
  return { verifier, challenge: codeChallengeFor(verifier) };
}

/** Cria um `state` novo, base64url de 43 caracteres. */
export function newState(random: RandomBytes = defaultRandom): string {
  return random(STATE_BYTES).toString('base64url');
}
