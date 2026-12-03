import { copyFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const output = join(import.meta.dirname, '..', 'dist-demo');
renameSync(join(output, 'demo.html'), join(output, 'index.html'));
copyFileSync(join(output, 'index.html'), join(output, '404.html'));
