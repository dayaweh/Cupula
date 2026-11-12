import { randomBytes, randomInt } from 'node:crypto';

const ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_SEQUENCE = 0xfff;

let lastMs = 0;
let sequence = 0;

/**
 * UUIDv7 em minúsculas. Os 12 bits de `rand_a` funcionam como contador dentro do mesmo
 * milissegundo, o que mantém os ids crescentes mesmo quando vários nascem juntos
 * ou o relógio do sistema recua.
 */
export function newId(): string {
  const now = Date.now();
  if (now > lastMs) {
    lastMs = now;
    // Começa na metade inferior para sobrar espaço de contagem no milissegundo.
    sequence = randomInt(0, 0x800);
  } else {
    sequence += 1;
    if (sequence > MAX_SEQUENCE) {
      // Contador esgotado: avança o relógio lógico em vez de repetir ou voltar.
      lastMs += 1;
      sequence = 0;
    }
  }

  const bytes = randomBytes(16);
  bytes.writeUIntBE(lastMs, 0, 6);
  bytes[6] = 0x70 | (sequence >> 8);
  bytes[7] = sequence & 0xff;
  bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function isId(value: unknown): value is string {
  return typeof value === 'string' && ID_PATTERN.test(value);
}
