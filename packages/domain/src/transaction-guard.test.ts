import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ALLOWED = [
  'core.ts',
  'scheduler.ts',
  'vault.ts',
  'services/activity.ts',
  'services/dream-boards.ts',
  'services/dream-images.ts',
  'services/finance-transactions.ts',
  'services/finance-import.ts',
  'services/exporter.ts',
  'services/finance-categories.ts',
  'services/files.ts',
  'services/google-accounts.ts',
  'services/google-sync-pull.ts',
  'services/google-sync-push.ts',
  'services/google-jobs.ts',
  'services/index.ts',
  'services/journal.ts',
  'services/mcp-approvals.ts',
  'services/note-databases.ts',
  'services/page-versions.ts',
  'services/pages-content.ts',
  'services/person-import.ts',
  'services/quotes.ts',
  'services/search.ts',
  'services/tags.ts',
  'services/travel-checklists.ts',
  'services/travel-money.ts',
];

const ROOT = import.meta.dirname;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
  });
}

describe('transações fora do mutate (ADR 0008)', () => {
  it('só os arquivos autorizados chamam transaction() direto', () => {
    const callers = sourceFiles(ROOT)
      .filter((file) => /\.transaction\(/u.test(readFileSync(file, 'utf8')))
      .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
      .sort();
    expect(callers).toEqual([...ALLOWED].sort());
  });
});
