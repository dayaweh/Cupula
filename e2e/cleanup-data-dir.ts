import { rmSync } from 'node:fs';
import path from 'node:path';

const target = process.argv[2];
if (target === undefined || !path.basename(target).startsWith('cupula-e2e-')) {
  process.stderr.write('cleanup-data-dir: informe uma pasta cupula-e2e-*.');
  process.exitCode = 1;
} else {
  const MAX_ATTEMPTS = 120;
  let attempts = 0;
  const timer = setInterval(() => {
    attempts += 1;
    try {
      rmSync(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      clearInterval(timer);
    } catch {
      if (attempts >= MAX_ATTEMPTS) {
        clearInterval(timer);
        process.stderr.write(`cleanup-data-dir: desisti de remover ${target}.`);
      }
    }
  }, 500);
}
