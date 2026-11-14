import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import type { Clock } from './ctx.ts';
import { RateLimitedError } from './errors.ts';
import { writeFileAtomic } from './paths.ts';

/** A partir desta falha seguida começa a espera. */
export const THROTTLE_THRESHOLD = 5;
export const THROTTLE_BASE_MS = 30_000;
export const THROTTLE_MAX_MS = 15 * 60_000;

const stateSchema = z.strictObject({
  version: z.literal(1),
  failures: z.int().min(0).max(1_000_000),
  lockedUntil: z.int().min(0),
});
type ThrottleState = z.infer<typeof stateSchema>;

const EMPTY: ThrottleState = { version: 1, failures: 0, lockedUntil: 0 };

function delayFor(failures: number): number {
  if (failures < THROTTLE_THRESHOLD) {
    return 0;
  }
  // O expoente é limitado antes da conta para o resultado nunca estourar.
  const doublings = Math.min(failures - THROTTLE_THRESHOLD, 10);
  return Math.min(THROTTLE_MAX_MS, THROTTLE_BASE_MS * 2 ** doublings);
}

/**
 * Limite de tentativas de senha, guardado em `auth-state.json` (fora do banco) para valer
 * com o cofre selado e sobreviver a reinício. Vale para login, unlock e troca de senha.
 */
export class PasswordThrottle {
  readonly #file: string;
  readonly #now: Clock;

  constructor(file: string, now: Clock) {
    this.#file = file;
    this.#now = now;
  }

  async #read(): Promise<ThrottleState> {
    let text: string;
    try {
      text = await readFile(this.#file, 'utf8');
    } catch {
      return EMPTY;
    }
    try {
      const parsed = stateSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data : EMPTY;
    } catch {
      return EMPTY;
    }
  }

  /** Lança `RateLimitedError` enquanto a espera não terminar. Chamar antes de derivar a chave. */
  async assertAllowed(): Promise<void> {
    const state = await this.#read();
    // O teto protege contra relógio que voltou no tempo: a espera nunca passa do máximo.
    const remaining = Math.min(state.lockedUntil - this.#now(), THROTTLE_MAX_MS);
    if (remaining > 0) {
      throw new RateLimitedError(remaining);
    }
  }

  /** Conta uma falha. Devolve o total seguido e a espera que ela abriu (0 se nenhuma). */
  async registerFailure(): Promise<{ failures: number; delayMs: number }> {
    const state = await this.#read();
    const failures = state.failures + 1;
    const delay = delayFor(failures);
    await writeFileAtomic(
      this.#file,
      JSON.stringify({
        version: 1,
        failures,
        lockedUntil: delay > 0 ? this.#now() + delay : 0,
      } satisfies ThrottleState),
    );
    return { failures, delayMs: delay };
  }

  async reset(): Promise<void> {
    const state = await this.#read();
    if (state.failures !== 0 || state.lockedUntil !== 0) {
      await writeFileAtomic(this.#file, JSON.stringify(EMPTY));
    }
  }
}
