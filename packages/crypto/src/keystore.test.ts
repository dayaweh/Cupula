import { createDecipheriv } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { describe, expect, it } from 'vitest';
import { InvalidKeystoreError, InvalidPasswordError, WeakPasswordError } from './errors.ts';
import {
  createKeystore,
  DEFAULT_KDF_PARAMS,
  MAX_KDF_PARAMS,
  MIN_KDF_PARAMS,
  parseKeystore,
  rewrapKeystore,
  unlockKeystore,
} from './keystore.ts';
import type { KdfParams, Keystore } from './keystore.ts';

const PASSWORD = 'senha-mestra-de-teste';
const OTHER_PASSWORD = 'outra-senha-de-teste';
// Parâmetros baratos para os testes não pagarem 64 MiB a cada derivação.
const TEST_KDF: KdfParams = { memoryKiB: 256, iterations: 1, parallelism: 1 };
const TEST = { kdfParams: TEST_KDF, allowWeakKdfForTests: true } as const;

function flipBase64(value: string): string {
  const bytes = Buffer.from(value, 'base64');
  bytes[0] = (bytes[0] ?? 0) ^ 0xff;
  return bytes.toString('base64');
}

async function expectTampered(keystore: Keystore): Promise<void> {
  await expect(unlockKeystore(keystore, PASSWORD, TEST)).rejects.toBeInstanceOf(
    InvalidPasswordError,
  );
}

describe('cofre de chaves', () => {
  it('cria e abre com a mesma senha', async () => {
    const { keystore, masterKey } = await createKeystore(PASSWORD, TEST);
    expect(masterKey).toHaveLength(32);
    expect(keystore.version).toBe(1);
    expect(keystore.kdf).toMatchObject({ algorithm: 'argon2id', ...TEST_KDF });
    expect(Buffer.from(keystore.kdf.salt, 'base64')).toHaveLength(16);
    expect(Buffer.from(keystore.wrappedKey.iv, 'base64')).toHaveLength(12);
    expect(Buffer.from(keystore.wrappedKey.tag, 'base64')).toHaveLength(16);
    expect(Buffer.from(keystore.wrappedKey.ciphertext, 'base64')).toHaveLength(32);

    const unlocked = await unlockKeystore(keystore, PASSWORD, TEST);
    expect(unlocked.equals(masterKey)).toBe(true);
  });

  it('deriva a KEK com Argon2id v1.3 e autentica versão e parâmetros como AAD', async () => {
    const { keystore, masterKey } = await createKeystore(PASSWORD, TEST);
    // Caminho independente: `hash` devolve a string PHC, que declara algoritmo e versão.
    // Abrir o embrulho à mão com essa KEK trava também o formato do AAD.
    const phc = await hash(PASSWORD, {
      salt: Buffer.from(keystore.kdf.salt, 'base64'),
      memoryCost: TEST_KDF.memoryKiB,
      timeCost: TEST_KDF.iterations,
      parallelism: TEST_KDF.parallelism,
      outputLen: 32,
    });
    expect(phc.startsWith('$argon2id$v=19$m=256,t=1,p=1$')).toBe(true);
    const kek = Buffer.from(phc.split('$')[5] ?? '', 'base64');
    expect(kek).toHaveLength(32);

    const open = (aad: string): Buffer => {
      const decipher = createDecipheriv(
        'aes-256-gcm',
        kek,
        Buffer.from(keystore.wrappedKey.iv, 'base64'),
      );
      decipher.setAAD(Buffer.from(aad, 'utf8'));
      decipher.setAuthTag(Buffer.from(keystore.wrappedKey.tag, 'base64'));
      return Buffer.concat([
        decipher.update(Buffer.from(keystore.wrappedKey.ciphertext, 'base64')),
        decipher.final(),
      ]);
    };
    const aad = `cupula/keystore/v1|argon2id|m=256|t=1|p=1|salt=${keystore.kdf.salt}`;
    expect(open(aad).equals(masterKey)).toBe(true);
    // Com a KEK certa, só o AAD diferente já basta para a autenticação falhar.
    expect(() => open(aad.replace('v1', 'v2'))).toThrow();
    expect(() => open(aad.replace('t=1', 't=2'))).toThrow();
    expect(() => open('')).toThrow();
  });

  it('a mesma senha em NFC e em NFD abre o mesmo cofre', async () => {
    const nfc = 'coração-maçã-avó'.normalize('NFC');
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);

    const fromNfc = await createKeystore(nfc, TEST);
    expect((await unlockKeystore(fromNfc.keystore, nfd, TEST)).equals(fromNfc.masterKey)).toBe(
      true,
    );

    const fromNfd = await createKeystore(nfd, TEST);
    expect((await unlockKeystore(fromNfd.keystore, nfc, TEST)).equals(fromNfd.masterKey)).toBe(
      true,
    );

    // Formas de compatibilidade também convergem (NFKC): "ﬁ" ligadura e largura total.
    const compat = await createKeystore('ﬁm-da-senha-ＡＢ', TEST);
    expect(
      (await unlockKeystore(compat.keystore, 'fim-da-senha-AB', TEST)).equals(compat.masterKey),
    ).toBe(true);
  });

  it('a troca de senha normaliza a senha atual e a nova', async () => {
    const oldNfc = 'senha-antiga-ção'.normalize('NFC');
    const newNfc = 'senha-nova-ímpar'.normalize('NFC');
    const { keystore, masterKey } = await createKeystore(oldNfc, TEST);
    const rewrapped = await rewrapKeystore(
      keystore,
      oldNfc.normalize('NFD'),
      newNfc.normalize('NFD'),
      TEST,
    );
    expect((await unlockKeystore(rewrapped, newNfc, TEST)).equals(masterKey)).toBe(true);
  });

  it('a política vale para a senha já normalizada', async () => {
    // Nove letras com acento: 18 pontos de código em NFD, 9 depois de normalizar.
    const nineInNfd = 'á'.repeat(9).normalize('NFD');
    expect(Array.from(nineInNfd)).toHaveLength(18);
    await expect(createKeystore(nineInNfd, TEST)).rejects.toBeInstanceOf(WeakPasswordError);
  });

  it('usa DEFAULT_KDF_PARAMS por padrão e sobrevive à serialização JSON', async () => {
    expect(DEFAULT_KDF_PARAMS).toEqual({ memoryKiB: 262144, iterations: 3, parallelism: 1 });
    expect(MIN_KDF_PARAMS).toEqual({ memoryKiB: 65536, iterations: 3, parallelism: 1 });
    const { keystore, masterKey } = await createKeystore(PASSWORD);
    expect(keystore.kdf).toMatchObject({ memoryKiB: 262144, iterations: 3, parallelism: 1 });

    const json = JSON.stringify(keystore);
    expect(json).not.toContain(masterKey.toString('base64'));
    const parsed = parseKeystore(JSON.parse(json));
    expect(parsed).toEqual(keystore);
    const unlocked = await unlockKeystore(parsed, PASSWORD);
    expect(unlocked.equals(masterKey)).toBe(true);
  });

  it('cofre no mínimo aceito abre sem opção de teste e a troca de senha sobe para o padrão', async () => {
    const { keystore, masterKey } = await createKeystore(PASSWORD, { kdfParams: MIN_KDF_PARAMS });
    expect(keystore.kdf.memoryKiB).toBe(65536);
    expect((await unlockKeystore(keystore, PASSWORD)).equals(masterKey)).toBe(true);

    const rewrapped = await rewrapKeystore(keystore, PASSWORD, OTHER_PASSWORD);
    expect(rewrapped.kdf).toMatchObject(DEFAULT_KDF_PARAMS);
    expect((await unlockKeystore(rewrapped, OTHER_PASSWORD)).equals(masterKey)).toBe(true);
  });

  it('gera chave mestra e sal diferentes a cada criação', async () => {
    const a = await createKeystore(PASSWORD, TEST);
    const b = await createKeystore(PASSWORD, TEST);
    expect(a.masterKey.equals(b.masterKey)).toBe(false);
    expect(a.keystore.kdf.salt).not.toBe(b.keystore.kdf.salt);
  });

  it('recusa senha errada', async () => {
    const { keystore } = await createKeystore(PASSWORD, TEST);
    await expect(unlockKeystore(keystore, OTHER_PASSWORD, TEST)).rejects.toBeInstanceOf(
      InvalidPasswordError,
    );
    await expect(unlockKeystore(keystore, 'x'.repeat(2000), TEST)).rejects.toBeInstanceOf(
      InvalidPasswordError,
    );
  });

  it('recusa senha fraca na criação', async () => {
    await expect(createKeystore('curta', TEST)).rejects.toBeInstanceOf(WeakPasswordError);
  });

  it('falha com o mesmo erro quando qualquer campo é adulterado', async () => {
    const { keystore } = await createKeystore(PASSWORD, TEST);
    const { kdf, wrappedKey } = keystore;

    await expectTampered({ ...keystore, kdf: { ...kdf, salt: flipBase64(kdf.salt) } });
    await expectTampered({
      ...keystore,
      wrappedKey: { ...wrappedKey, iv: flipBase64(wrappedKey.iv) },
    });
    await expectTampered({
      ...keystore,
      wrappedKey: { ...wrappedKey, tag: flipBase64(wrappedKey.tag) },
    });
    await expectTampered({
      ...keystore,
      wrappedKey: { ...wrappedKey, ciphertext: flipBase64(wrappedKey.ciphertext) },
    });
    await expectTampered({ ...keystore, kdf: { ...kdf, memoryKiB: kdf.memoryKiB + 8 } });
    await expectTampered({ ...keystore, kdf: { ...kdf, iterations: kdf.iterations + 1 } });
    await expectTampered({ ...keystore, kdf: { ...kdf, parallelism: kdf.parallelism + 1 } });
  });

  it('a mensagem de erro não revela a senha', async () => {
    const { keystore } = await createKeystore(PASSWORD, TEST);
    const error: unknown = await unlockKeystore(keystore, OTHER_PASSWORD, TEST).catch(
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(InvalidPasswordError);
    expect(String(error)).not.toContain(OTHER_PASSWORD);
  });

  it('unlock recusa cofre com KDF fraco sem a opção de teste', async () => {
    const { keystore } = await createKeystore(PASSWORD, TEST);
    await expect(unlockKeystore(keystore, PASSWORD)).rejects.toBeInstanceOf(InvalidKeystoreError);
  });
});

describe('troca de senha', () => {
  it('mantém a chave mestra, troca o sal e invalida a senha antiga', async () => {
    const { keystore, masterKey } = await createKeystore(PASSWORD, TEST);
    const rewrapped = await rewrapKeystore(keystore, PASSWORD, OTHER_PASSWORD, TEST);

    expect(rewrapped.kdf.salt).not.toBe(keystore.kdf.salt);
    expect(rewrapped.wrappedKey.ciphertext).not.toBe(keystore.wrappedKey.ciphertext);
    expect(rewrapped.createdAt).toBe(keystore.createdAt);

    const unlocked = await unlockKeystore(rewrapped, OTHER_PASSWORD, TEST);
    expect(unlocked.equals(masterKey)).toBe(true);
    await expect(unlockKeystore(rewrapped, PASSWORD, TEST)).rejects.toBeInstanceOf(
      InvalidPasswordError,
    );
  });

  it('exige a senha atual correta e uma senha nova válida', async () => {
    const { keystore } = await createKeystore(PASSWORD, TEST);
    await expect(
      rewrapKeystore(keystore, OTHER_PASSWORD, 'senha-nova-valida', TEST),
    ).rejects.toBeInstanceOf(InvalidPasswordError);
    await expect(rewrapKeystore(keystore, PASSWORD, 'curta', TEST)).rejects.toBeInstanceOf(
      WeakPasswordError,
    );
  });
});

describe('parseKeystore', () => {
  const valid: Keystore = {
    version: 1,
    kdf: {
      algorithm: 'argon2id',
      ...MIN_KDF_PARAMS,
      salt: Buffer.alloc(16, 1).toString('base64'),
    },
    wrappedKey: {
      iv: Buffer.alloc(12, 2).toString('base64'),
      ciphertext: Buffer.alloc(32, 3).toString('base64'),
      tag: Buffer.alloc(16, 4).toString('base64'),
    },
    createdAt: '2026-11-11T12:00:00.000Z',
  };

  it('aceita um cofre válido e descarta campos desconhecidos', () => {
    expect(parseKeystore({ ...valid, extra: 'x' })).toEqual(valid);
  });

  it.each([
    ['memória', { memoryKiB: 65535 }],
    ['iterações', { iterations: 2 }],
    ['paralelismo', { parallelism: 0 }],
  ])('recusa KDF abaixo do mínimo: %s', (_name, override) => {
    expect(() => parseKeystore({ ...valid, kdf: { ...valid.kdf, ...override } })).toThrow(
      InvalidKeystoreError,
    );
  });

  it('aceita KDF fraco só com allowWeakKdfForTests', () => {
    const weak = { ...valid, kdf: { ...valid.kdf, memoryKiB: 256, iterations: 1 } };
    expect(() => parseKeystore(weak)).toThrow(InvalidKeystoreError);
    expect(parseKeystore(weak, { allowWeakKdfForTests: true })).toEqual(weak);
  });

  it.each([
    ['memória', { memoryKiB: MAX_KDF_PARAMS.memoryKiB + 1 }],
    ['iterações', { iterations: MAX_KDF_PARAMS.iterations + 1 }],
    ['paralelismo', { parallelism: MAX_KDF_PARAMS.parallelism + 1 }],
  ])('recusa KDF acima do teto, mesmo em modo de teste: %s', (_name, override) => {
    const input = { ...valid, kdf: { ...valid.kdf, ...override } };
    expect(() => parseKeystore(input)).toThrow(InvalidKeystoreError);
    expect(() => parseKeystore(input, { allowWeakKdfForTests: true })).toThrow(
      InvalidKeystoreError,
    );
  });

  it.each([
    ['nulo', null],
    ['string', 'keystore'],
    ['lista', []],
    ['versão desconhecida', { ...valid, version: 2 }],
    ['sem kdf', { ...valid, kdf: undefined }],
    ['algoritmo desconhecido', { ...valid, kdf: { ...valid.kdf, algorithm: 'pbkdf2' } }],
    ['memória não inteira', { ...valid, kdf: { ...valid.kdf, memoryKiB: 65536.5 } }],
    ['memória em string', { ...valid, kdf: { ...valid.kdf, memoryKiB: '65536' } }],
    ['iterações NaN', { ...valid, kdf: { ...valid.kdf, iterations: Number.NaN } }],
    ['sal curto', { ...valid, kdf: { ...valid.kdf, salt: Buffer.alloc(8).toString('base64') } }],
    ['sal fora de base64', { ...valid, kdf: { ...valid.kdf, salt: '!!!!' } }],
    ['sal não string', { ...valid, kdf: { ...valid.kdf, salt: 123 } }],
    ['sem wrappedKey', { ...valid, wrappedKey: null }],
    ['iv longo', { ...valid, wrappedKey: { ...valid.wrappedKey, iv: valid.kdf.salt } }],
    ['tag curta', { ...valid, wrappedKey: { ...valid.wrappedKey, tag: valid.wrappedKey.iv } }],
    [
      'ciphertext curto',
      { ...valid, wrappedKey: { ...valid.wrappedKey, ciphertext: valid.kdf.salt } },
    ],
    ['createdAt inválido', { ...valid, createdAt: 'ontem' }],
    ['createdAt ausente', { ...valid, createdAt: undefined }],
  ])('recusa forma inválida: %s', (_name, input) => {
    expect(() => parseKeystore(input)).toThrow(InvalidKeystoreError);
  });
});
