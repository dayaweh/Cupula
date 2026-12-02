import { fork } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { migrate, openDatabase } from '../packages/db/src/index.ts';

const key = () => Buffer.alloc(32, 7);
const PER_WORKER = Number(process.env.DIAG_N ?? 40);

function newDatabase(file: string): void {
  const handle = openDatabase({ path: file, key: key() });
  migrate(handle);
  handle.close();
}

if (process.argv[2] === 'worker') {
  const [, , , root = '', mode = ''] = process.argv;
  const base = mkdtempSync(path.join(root, 'diag-'));
  const model = path.join(base, 'modelo.db');
  newDatabase(model);
  const total: number[] = [];
  const closing: number[] = [];
  for (let i = 0; i < PER_WORKER; i++) {
    const dir = mkdtempSync(path.join(base, 'x-'));
    const file = path.join(dir, 'cupula.db');
    const start = performance.now();
    if (mode === 'modelo') copyFileSync(model, file);
    const handle = openDatabase({ path: file, key: key() });
    migrate(handle);
    handle.sqlite.exec('CREATE TABLE diag (a); INSERT INTO diag VALUES (1)');
    const before = performance.now();
    handle.close();
    closing.push(performance.now() - before);
    total.push(performance.now() - start);
    rmSync(dir, { recursive: true, force: true });
  }
  rmSync(base, { recursive: true, force: true });
  process.send?.({ total, closing });
} else {
  const roots = { C: process.env.DIAG_C ?? '', D: process.env.DIAG_D ?? '' };
  const stats = (v: number[]) => {
    const s = [...v].sort((a, b) => a - b);
    const at = (q: number) => (s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0).toFixed(0);
    return `mediana=${at(0.5)} p90=${at(0.9)} p99=${at(0.99)} max=${at(1)}`;
  };
  for (let round = 1; round <= 4; round++) {
    for (const [disk, root] of Object.entries(roots)) {
      for (const mode of ['migrar', 'modelo']) {
        const total: number[] = [];
        const closing: number[] = [];
        await Promise.all(
          [1, 2, 3, 4].map(
            () =>
              new Promise<void>((resolve, reject) => {
                const child = fork(import.meta.filename, ['worker', root, mode]);
                child.on('message', (m: { total: number[]; closing: number[] }) => {
                  total.push(...m.total);
                  closing.push(...m.closing);
                });
                child.on('exit', (code) =>
                  code === 0 ? resolve() : reject(new Error(String(code))),
                );
              }),
          ),
        );
        console.log(
          `[disco] rodada=${round} ${disk} ${mode} n=${total.length} total: ${stats(total)} | fechar: ${stats(closing)}`,
        );
      }
    }
  }
}
