import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { ExportResult } from '@cupula/contracts';
import { decryptBlob } from '@cupula/crypto';
import { dumpTable, files, listTables } from '@cupula/db';
import type { JsonObject, TableRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { EXPORTS_DIR, FILES_DIR } from '../paths.ts';
import { redactActivityRow } from '../registry.ts';
import type { EntityRegistry } from '../registry.ts';
import { folderStamp } from '../time.ts';

export const EXPORT_DATA_FILE = 'data.json';
const PARTIAL_SUFFIX = '.partial';
export const EXPORT_EXCLUDED_TABLES: readonly string[] = [
  'sessions',
  'search_docs',
  'mcp_clients',
  'mcp_approvals',
  'mcp_access_log',
];
export const IMPORT_EXCLUDED_TABLES: readonly string[] = [
  'sessions',
  'backups',
  'jobs',
  'search_docs',
  'weather_cache',
  'mcp_clients',
  'mcp_approvals',
  'mcp_access_log',
];

export const exportDataSchema = z.strictObject({
  format: z.literal('cupula-export'),
  version: z.literal(1),
  exportedAt: z.int().min(0),
  tables: z.record(
    z.string().regex(/^[a-z][a-z0-9_]*$/),
    z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))),
  ),
});
export type ExportData = z.infer<typeof exportDataSchema>;

function parseSnapshot(value: string | number | null): JsonObject | null {
  if (typeof value !== 'string') {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  return Object.fromEntries(Object.entries(parsed));
}

function sanitizeActivityRow(registry: EntityRegistry, row: TableRow): TableRow {
  const entityType = row['entity_type'];
  const definition = typeof entityType === 'string' ? registry.find(entityType) : undefined;
  if (definition?.contentColumns === undefined) {
    return row;
  }
  const result: TableRow = { ...row };
  for (const key of ['before_json', 'after_json'] as const) {
    const snapshot = parseSnapshot(result[key] ?? null);
    if (snapshot !== null) {
      result[key] = JSON.stringify(redactActivityRow(definition, snapshot));
    }
  }
  return result;
}

export interface ExporterService {
  exportAll(ctx: Ctx): Promise<ExportResult>;
}

export function createExporterService(core: Core): ExporterService {
  return {
    async exportAll(ctx) {
      const now = ctx.now();
      const root = path.join(core.dataDir, EXPORTS_DIR);
      const stamp = folderStamp(now);
      let dir = path.join(root, stamp);
      for (
        let attempt = 2;
        existsSync(dir) || existsSync(`${dir}${PARTIAL_SUFFIX}`);
        attempt += 1
      ) {
        dir = path.join(root, `${stamp}-${attempt}`);
      }
      const partial = `${dir}${PARTIAL_SUFFIX}`;
      let tables: Record<string, TableRow[]> = {};
      let exported = 0;
      let finished = false;
      try {
        await mkdir(path.join(partial, FILES_DIR), { recursive: true, mode: 0o700 });

        tables = core.transaction(() => {
          const dump: Record<string, TableRow[]> = {};
          for (const table of listTables(core.handle)) {
            if (!EXPORT_EXCLUDED_TABLES.includes(table)) {
              const rows = dumpTable(core.handle, table);
              dump[table] =
                table === 'activity_log'
                  ? rows.map((row) => sanitizeActivityRow(core.registry, row))
                  : rows;
            }
          }
          return dump;
        });
        const data: ExportData = { format: 'cupula-export', version: 1, exportedAt: now, tables };
        await writeFile(
          path.join(partial, EXPORT_DATA_FILE),
          `${JSON.stringify(data, null, 2)}\n`,
          { flag: 'wx', mode: 0o600 },
        );

        const rows = core.db
          .select({ id: files.id, storageKey: files.storageKey })
          .from(files)
          .all();
        for (const row of rows) {
          if (!(await core.fileStore.exists(row.storageKey))) {
            continue;
          }
          const plain = decryptBlob(
            core.filesKey,
            await core.fileStore.get(row.storageKey),
            row.id,
          );
          await writeFile(path.join(partial, FILES_DIR, row.id), plain, {
            flag: 'wx',
            mode: 0o600,
          });
          exported += 1;
        }
        await rename(partial, dir);
        finished = true;
      } finally {
        if (!finished) {
          await rm(partial, { recursive: true, force: true }).catch(() => {
            core.logger.error('Não foi possível apagar a exportação incompleta.', {
              event: 'export.cleanup_failed',
            });
          });
        }
      }

      core.record(ctx, {
        entityType: 'export',
        entityId: ctx.userId,
        summary: 'Exportação completa em claro',
      });
      return {
        path: dir,
        tables: Object.keys(tables).length,
        rows: Object.values(tables).reduce((total, list) => total + list.length, 0),
        files: exported,
      };
    },
  };
}
