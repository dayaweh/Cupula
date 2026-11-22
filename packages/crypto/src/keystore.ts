import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { hashRaw } from '@node-rs/argon2';
import { InvalidKeystoreError, InvalidPasswordError } from './errors.ts';
import {
  assertPasswordPolicy,
  MAX_PASSWORD_LENGTH,
  MAX_RAW_PASSWORD_LENGTH,
  normalizePassword,
} from './password.ts';
import { zeroize } from './zeroize.ts';

const KEYSTORE_VERSION = 1;
const KEY_BYTES = 32;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const TAG_BYTES = 16;
// `Algorithm.Argon2id` e `Version.V0x13` de @node-rs/argon2: `const enum` ambiente, que não
// pode ser importado com `isolatedModules`.
const ARGON2ID = 2;
const ARGON2_VERSION_0X13 = 1;

export interface KdfParams {
  readonly memoryKiB: number;
  readonly iterations: number;
  readonly parallelism: number;
}

export interface Keystore {
  readonly version: 1;
  readonly kdf: {
    readonly algorithm: 'argon2id';
    readonly memoryKiB: number;
    readonly iterations: number;
    readonly parallelism: number;
    readonly salt: string;
  };
  readonly wrappedKey: {
    readonly iv: string;
    readonly ciphertext: string;
    readonly tag: string;
  };
  readonly createdAt: string;
}

export const DEFAULT_KDF_PARAMS: KdfParams = Object.freeze({
  memoryKiB: 256 * 1024,
  iterations: 3,
  parallelism: 1,
});

export const MIN_KDF_PARAMS: KdfParams = Object.freeze({
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
});

export const MAX_KDF_PARAMS: KdfParams = Object.freeze({
  memoryKiB: 1024 * 1024,
  iterations: 10,
  parallelism: 4,
});

export interface CreateKeystoreOptions {
  readonly kdfParams?: KdfParams;
}

export interface ParseKeystoreOptions {
  readonly allowWeakKdfForTests?: boolean;
}

export interface RewrapKeystoreOptions extends CreateKeystoreOptions, ParseKeystoreOptions {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readRecord(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new InvalidKeystoreError(`Cofre inválido: "${field}" precisa ser um objeto.`);
  }
  return value;
}

function readInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new InvalidKeystoreError(`Cofre inválido: "${field}" precisa ser um inteiro.`);
  }
  return value;
}

function readBase64(value: unknown, field: string, expectedBytes: number): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new InvalidKeystoreError(`Cofre inválido: "${field}" precisa estar em base64.`);
  }
  const decoded = Buffer.from(value, 'base64');
  if (decoded.length !== expectedBytes || decoded.toString('base64') !== value) {
    throw new InvalidKeystoreError(`Cofre inválido: "${field}" tem tamanho ou formato inesperado.`);
  }
  return value;
}

function assertKdfParams(params: KdfParams, allowWeak: boolean): void {
  const { memoryKiB, iterations, parallelism } = params;
  if (
    !Number.isSafeInteger(memoryKiB) ||
    !Number.isSafeInteger(iterations) ||
    !Number.isSafeInteger(parallelism)
  ) {
    throw new InvalidKeystoreError('Parâmetros do KDF precisam ser inteiros.');
  }
  if (
    memoryKiB > MAX_KDF_PARAMS.memoryKiB ||
    iterations > MAX_KDF_PARAMS.iterations ||
    parallelism > MAX_KDF_PARAMS.parallelism
  ) {
    throw new InvalidKeystoreError('Parâmetros do KDF acima do teto permitido.');
  }
  if (parallelism < 1 || iterations < 1 || memoryKiB < 8 * parallelism) {
    throw new InvalidKeystoreError('Parâmetros do KDF inválidos.');
  }
  if (
    !allowWeak &&
    (memoryKiB < MIN_KDF_PARAMS.memoryKiB ||
      iterations < MIN_KDF_PARAMS.iterations ||
      parallelism < MIN_KDF_PARAMS.parallelism)
  ) {
    throw new InvalidKeystoreError('Parâmetros do KDF abaixo do mínimo de segurança.');
  }
}

export function parseKeystore(value: unknown, options: ParseKeystoreOptions = {}): Keystore {
  const root = readRecord(value, 'keystore');
  if (root.version !== KEYSTORE_VERSION) {
    throw new InvalidKeystoreError('Cofre inválido: versão não suportada.');
  }
  const kdf = readRecord(root.kdf, 'kdf');
  if (kdf.algorithm !== 'argon2id') {
    throw new InvalidKeystoreError('Cofre inválido: algoritmo de KDF não suportado.');
  }
  const params: KdfParams = {
    memoryKiB: readInteger(kdf.memoryKiB, 'kdf.memoryKiB'),
    iterations: readInteger(kdf.iterations, 'kdf.iterations'),
    parallelism: readInteger(kdf.parallelism, 'kdf.parallelism'),
  };
  assertKdfParams(params, options.allowWeakKdfForTests === true);

  const wrappedKey = readRecord(root.wrappedKey, 'wrappedKey');
  const createdAt = root.createdAt;
  if (
    typeof createdAt !== 'string' ||
    createdAt.length > 40 ||
    Number.isNaN(Date.parse(createdAt))
  ) {
    throw new InvalidKeystoreError('Cofre inválido: "createdAt" precisa ser uma data ISO.');
  }

  return {
    version: KEYSTORE_VERSION,
    kdf: {
      algorithm: 'argon2id',
      ...params,
      salt: readBase64(kdf.salt, 'kdf.salt', SALT_BYTES),
    },
    wrappedKey: {
      iv: readBase64(wrappedKey.iv, 'wrappedKey.iv', IV_BYTES),
      ciphertext: readBase64(wrappedKey.ciphertext, 'wrappedKey.ciphertext', KEY_BYTES),
      tag: readBase64(wrappedKey.tag, 'wrappedKey.tag', TAG_BYTES),
    },
    createdAt,
  };
}

async function deriveKek(password: string, salt: Buffer, params: KdfParams): Promise<Buffer> {
  const passwordBytes = Buffer.from(password, 'utf8');
  try {
    return await hashRaw(passwordBytes, {
      // Os enums do pacote não existem em tempo de execução (o objeto exportado é vazio); o número
      // literal é o único jeito de fixar algoritmo e versão.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
      algorithm: ARGON2ID,
      // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
      version: ARGON2_VERSION_0X13,
      salt,
      memoryCost: params.memoryKiB,
      timeCost: params.iterations,
      parallelism: params.parallelism,
      outputLen: KEY_BYTES,
    });
  } finally {
    zeroize(passwordBytes);
  }
}

function wrapAad(kdf: Keystore['kdf']): Buffer {
  return Buffer.from(
    `cupula/keystore/v${KEYSTORE_VERSION}|${kdf.algorithm}|m=${kdf.memoryKiB}|t=${kdf.iterations}|p=${kdf.parallelism}|salt=${kdf.salt}`,
    'utf8',
  );
}

async function wrapMasterKey(
  masterKey: Buffer,
  password: string,
  params: KdfParams,
  createdAt: string,
): Promise<Keystore> {
  const salt = randomBytes(SALT_BYTES);
  const kdf: Keystore['kdf'] = {
    algorithm: 'argon2id',
    memoryKiB: params.memoryKiB,
    iterations: params.iterations,
    parallelism: params.parallelism,
    salt: salt.toString('base64'),
  };
  const kek = await deriveKek(password, salt, params);
  try {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', kek, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(wrapAad(kdf));
    const ciphertext = Buffer.concat([cipher.update(masterKey), cipher.final()]);
    return {
      version: KEYSTORE_VERSION,
      kdf,
      wrappedKey: {
        iv: iv.toString('base64'),
        ciphertext: ciphertext.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
      },
      createdAt,
    };
  } finally {
    zeroize(kek);
  }
}

function resolveKdfParams(options: CreateKeystoreOptions): KdfParams {
  if (options.kdfParams === undefined) {
    return DEFAULT_KDF_PARAMS;
  }
  assertKdfParams(options.kdfParams, true);
  return options.kdfParams;
}

export async function createKeystore(
  password: string,
  options: CreateKeystoreOptions = {},
): Promise<{ keystore: Keystore; masterKey: Buffer }> {
  assertPasswordPolicy(password);
  const normalized = normalizePassword(password);
  const params = resolveKdfParams(options);
  const masterKey = randomBytes(KEY_BYTES);
  try {
    const keystore = await wrapMasterKey(masterKey, normalized, params, new Date().toISOString());
    return { keystore, masterKey };
  } catch (error) {
    zeroize(masterKey);
    throw error;
  }
}

export async function unlockKeystore(
  keystore: Keystore,
  password: string,
  options: ParseKeystoreOptions = {},
): Promise<Buffer> {
  const parsed = parseKeystore(keystore, options);
  if (password.length > MAX_RAW_PASSWORD_LENGTH) {
    throw new InvalidPasswordError();
  }
  const normalized = normalizePassword(password);
  if (normalized.length > MAX_PASSWORD_LENGTH) {
    throw new InvalidPasswordError();
  }
  const kek = await deriveKek(normalized, Buffer.from(parsed.kdf.salt, 'base64'), parsed.kdf);
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      kek,
      Buffer.from(parsed.wrappedKey.iv, 'base64'),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(wrapAad(parsed.kdf));
    decipher.setAuthTag(Buffer.from(parsed.wrappedKey.tag, 'base64'));
    const unverified = decipher.update(Buffer.from(parsed.wrappedKey.ciphertext, 'base64'));
    try {
      decipher.final();
    } catch {
      zeroize(unverified);
      throw new InvalidPasswordError();
    }
    return unverified;
  } finally {
    zeroize(kek);
  }
}

export async function rewrapKeystore(
  keystore: Keystore,
  currentPassword: string,
  newPassword: string,
  options: RewrapKeystoreOptions = {},
): Promise<Keystore> {
  assertPasswordPolicy(newPassword);
  const params = resolveKdfParams(options);
  const masterKey = await unlockKeystore(keystore, currentPassword, options);
  try {
    return await wrapMasterKey(
      masterKey,
      normalizePassword(newPassword),
      params,
      keystore.createdAt,
    );
  } finally {
    zeroize(masterKey);
  }
}
