import { createHash, randomBytes } from 'node:crypto';

export type RandomBytes = (size: number) => Buffer;

const VERIFIER_BYTES = 32;
const STATE_BYTES = 32;

function defaultRandom(size: number): Buffer {
  return randomBytes(size);
}

export interface PkcePair {
  readonly verifier: string;
  readonly challenge: string;
}

export function codeChallengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function createPkcePair(random: RandomBytes = defaultRandom): PkcePair {
  const verifier = random(VERIFIER_BYTES).toString('base64url');
  return { verifier, challenge: codeChallengeFor(verifier) };
}

export function newState(random: RandomBytes = defaultRandom): string {
  return random(STATE_BYTES).toString('base64url');
}
