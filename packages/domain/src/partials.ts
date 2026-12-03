import { lstat, readdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from './ctx.ts';

export const EXPORT_PARTIAL_NAME = /^\d{8}-\d{6}(-\d{1,3})?\.partial$/;
export const BACKUP_PARTIAL_NAME = /^\.\d{8}-\d{6}-[0-9a-f]{12}\.partial$/;
export const RESTORE_STAGE_PREFIX = '.restauracao-';
export const RESTORE_PARTIAL_NAME = /^\.restauracao-[0-9a-f]{12}$/;

export async function removeOrphanPartials(
  root: string,
  pattern: RegExp,
  logger: Logger,
): Promise<number> {
  let realRoot: string;
  try {
    const info = await lstat(root);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      return 0;
    }
    realRoot = await realpath(root);
  } catch {
    return 0;
  }

  let removed = 0;
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!pattern.test(entry.name)) {
      continue;
    }
    const target = path.join(root, entry.name);
    try {
      const info = await lstat(target);
      if (info.isSymbolicLink() || !info.isDirectory()) {
        continue;
      }
      const real = await realpath(target);
      if (
        path.relative(realRoot, path.dirname(real)) !== '' ||
        !pattern.test(path.basename(real))
      ) {
        continue;
      }
      await rm(real, { recursive: true, force: true });
      removed += 1;
    } catch {
      logger.warn('Não foi possível apagar uma pasta provisória que sobrou.', {
        event: 'partial.cleanup_failed',
      });
    }
  }
  if (removed > 0) {
    logger.info('Pastas provisórias que sobraram foram apagadas.', { removed });
  }
  return removed;
}
