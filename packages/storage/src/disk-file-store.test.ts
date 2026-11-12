import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from './disk-file-store.ts';
import { FileAlreadyExistsError, FileNotFoundError, InvalidStorageKeyError } from './errors.ts';

const KEY_A = '0192f0c1-7a3b-7c4d-8e5f-0123456789ab';
const KEY_B = 'ab92f0c1-7a3b-7c4d-8e5f-0123456789ab';
const KEY_C = 'abffffff-7a3b-7c4d-8e5f-0123456789ab';

let sandbox: string;
let root: string;
let store: DiskFileStore;

beforeEach(async () => {
  // A raiz fica um nível abaixo da pasta temporária para dar para ver se algo escapou dela.
  sandbox = await mkdtemp(path.join(os.tmpdir(), 'cupula-storage-'));
  root = path.join(sandbox, 'files');
  store = new DiskFileStore(root);
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

async function collect(source: AsyncIterable<string>): Promise<string[]> {
  const items: string[] = [];
  for await (const item of source) {
    items.push(item);
  }
  return items.sort();
}

describe('DiskFileStore', () => {
  it('grava e lê de volta os mesmos bytes', async () => {
    const data = Buffer.from([0, 1, 2, 255, 254, 0, 10, 13]);
    await store.put(KEY_A, data);
    expect((await store.get(KEY_A)).equals(data)).toBe(true);
    expect(await store.exists(KEY_A)).toBe(true);
  });

  it('usa a pasta dos dois primeiros caracteres e não deixa temporário', async () => {
    await store.put(KEY_A, Buffer.from('a'));
    expect(await readdir(root)).toEqual(['01']);
    expect(await readdir(path.join(root, '01'))).toEqual([KEY_A]);
  });

  it('aceita conteúdo vazio', async () => {
    await store.put(KEY_A, Buffer.alloc(0));
    expect(await store.get(KEY_A)).toHaveLength(0);
    expect(await store.stat(KEY_A)).toEqual({ size: 0 });
  });

  it('blobs são imutáveis: put em chave existente falha e preserva o conteúdo', async () => {
    await store.put(KEY_A, Buffer.from('original'));
    await expect(store.put(KEY_A, Buffer.from('outro'))).rejects.toBeInstanceOf(
      FileAlreadyExistsError,
    );
    expect((await store.get(KEY_A)).toString()).toBe('original');
    expect(await readdir(path.join(root, '01'))).toEqual([KEY_A]);
  });

  it('em gravações simultâneas da mesma chave só uma vence', async () => {
    const results = await Promise.allSettled(
      ['um', 'dois', 'tres', 'quatro'].map((text) => store.put(KEY_A, Buffer.from(text))),
    );
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);
    for (const result of results) {
      if (result.status === 'rejected') {
        expect(result.reason).toBeInstanceOf(FileAlreadyExistsError);
      }
    }
    expect(await readdir(path.join(root, '01'))).toEqual([KEY_A]);
  });

  it('get e stat de chave inexistente lançam FileNotFoundError', async () => {
    await expect(store.get(KEY_A)).rejects.toBeInstanceOf(FileNotFoundError);
    await expect(store.stat(KEY_A)).rejects.toBeInstanceOf(FileNotFoundError);
    expect(await store.exists(KEY_A)).toBe(false);
  });

  it('stat devolve o tamanho', async () => {
    await store.put(KEY_A, Buffer.alloc(1234, 7));
    expect(await store.stat(KEY_A)).toEqual({ size: 1234 });
  });

  it('delete apaga e é idempotente', async () => {
    await store.put(KEY_A, Buffer.from('a'));
    await store.delete(KEY_A);
    expect(await store.exists(KEY_A)).toBe(false);
    await expect(store.get(KEY_A)).rejects.toBeInstanceOf(FileNotFoundError);
    await expect(store.delete(KEY_A)).resolves.toBeUndefined();
    await expect(store.delete(KEY_B)).resolves.toBeUndefined();
  });

  it('permite gravar de novo depois de apagar', async () => {
    await store.put(KEY_A, Buffer.from('a'));
    await store.delete(KEY_A);
    await store.put(KEY_A, Buffer.from('b'));
    expect((await store.get(KEY_A)).toString()).toBe('b');
  });

  it('list devolve as chaves gravadas', async () => {
    expect(await collect(store.list())).toEqual([]);
    await store.put(KEY_A, Buffer.from('a'));
    await store.put(KEY_B, Buffer.from('b'));
    await store.put(KEY_C, Buffer.from('c'));
    expect(await collect(store.list())).toEqual([KEY_A, KEY_B, KEY_C].sort());
    await store.delete(KEY_B);
    expect(await collect(store.list())).toEqual([KEY_A, KEY_C].sort());
  });

  it('list ignora temporários e arquivos estranhos', async () => {
    await store.put(KEY_A, Buffer.from('a'));
    await writeFile(path.join(root, '01', `${KEY_A}.deadbeef.tmp`), 'lixo');
    await writeFile(path.join(root, '01', 'notas.txt'), 'lixo');
    await writeFile(path.join(root, 'solto.txt'), 'lixo');
    expect(await collect(store.list())).toEqual([KEY_A]);
  });
});

describe('DiskFileStore: chaves maliciosas', () => {
  const malicious: [string, string][] = [
    ['sobe um nível', '../x'],
    ['sobe um nível com barra invertida', '..\\x'],
    ['caminho absoluto POSIX', '/etc/passwd'],
    ['caminho absoluto Windows', 'C:\\x'],
    ['UNC', '\\\\servidor\\pasta\\x'],
    ['vazia', ''],
    ['com NUL', `${KEY_A}\0`],
    ['NUL no meio', `0192f0c1-7a3b-7c4d-8e5f-0123456789a\0`],
    ['maiúsculas', KEY_A.toUpperCase()],
    ['UUID com sufixo /..', `${KEY_A}/..`],
    ['UUID com sufixo \\..', `${KEY_A}\\..`],
    ['UUID com prefixo ../', `../${KEY_A}`],
    ['UUID sem hifens', KEY_A.replaceAll('-', '')],
    ['UUID com espaço', `${KEY_A} `],
    ['UUID com quebra de linha', `${KEY_A}\n`],
    ['dígito não hexadecimal', `g${KEY_A.slice(1)}`],
    ['só pontos', '..'],
    ['nome reservado do Windows', 'CON'],
    ['fluxo alternativo NTFS', `${KEY_A}:x`],
  ];

  it.each(malicious)('recusa %s em todas as operações sem tocar no disco', async (_name, key) => {
    await expect(store.put(key, Buffer.from('x'))).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(store.get(key)).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(store.delete(key)).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(store.exists(key)).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(store.stat(key)).rejects.toBeInstanceOf(InvalidStorageKeyError);
    // Nem a raiz foi criada: a recusa aconteceu antes de qualquer acesso a disco.
    expect(await readdir(sandbox)).toEqual([]);
  });

  it('a recusa não apaga nem expõe arquivos fora da raiz', async () => {
    const outside = path.join(sandbox, 'x');
    await writeFile(outside, 'fora da raiz');
    await expect(store.delete('../x')).rejects.toBeInstanceOf(InvalidStorageKeyError);
    await expect(store.get('../x')).rejects.toBeInstanceOf(InvalidStorageKeyError);
    expect(await readdir(sandbox)).toEqual(['x']);
  });

  it('a mensagem de erro não repete a chave recebida', async () => {
    const error: unknown = await store.get('../segredo').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(InvalidStorageKeyError);
    expect(String(error)).not.toContain('segredo');
  });
});
