import { spawn } from 'node:child_process';
import path from 'node:path';
import { dataDir } from './support.ts';

// O Playwright encerra o webServer depois do globalTeardown: a remoção precisa sobreviver a este processo.
export default function globalTeardown(): void {
  const dir = dataDir();
  const script = path.join(import.meta.dirname, 'cleanup-data-dir.ts');
  const child = spawn(process.execPath, [script, dir], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}
