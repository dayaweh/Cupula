import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { codeChallengeFor, createPkcePair, newState } from './pkce.ts';

/**
 * PKCE e `state` (contrato da fase 3, 2.2 e 6.2).
 */

const FIXED_RANDOM = (size: number): Buffer => Buffer.alloc(size, 7);

describe('pkce', () => {
  it('verifier tem 32 bytes em base64url (43 caracteres) e challenge é S256 sem padding', () => {
    const pair = createPkcePair(FIXED_RANDOM);
    expect(pair.verifier).toHaveLength(43);
    expect(pair.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(pair.challenge).toHaveLength(43);
    expect(pair.challenge).not.toContain('=');
    const expected = createHash('sha256').update(pair.verifier).digest('base64url');
    expect(pair.challenge).toBe(expected);
    expect(codeChallengeFor(pair.verifier)).toBe(expected);
  });

  it('dois pares usam fontes diferentes e não repetem', () => {
    const first = createPkcePair();
    const second = createPkcePair();
    expect(first.verifier).not.toBe(second.verifier);
    expect(first.challenge).not.toBe(second.challenge);
  });

  it('state tem 32 bytes em base64url e não repete', () => {
    const first = newState();
    const second = newState();
    expect(first).toHaveLength(43);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(first).not.toBe(second);
    expect(newState(FIXED_RANDOM)).toBe(FIXED_RANDOM(32).toString('base64url'));
  });
});
