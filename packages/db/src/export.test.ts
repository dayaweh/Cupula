import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dumpTable, listTables, loadTable, UnknownTableError } from './export.ts';
import type { DatabaseHandle } from './open.ts';
import { settings, tags } from './schema/index.ts';
import { searchIndex } from './search.ts';
import { insertUser, openMemoryDatabase } from './test-helpers.ts';

describe('exportação genérica', () => {
  let source: DatabaseHandle;
  let target: DatabaseHandle;

  beforeEach(() => {
    source = openMemoryDatabase();
    target = openMemoryDatabase();
  });

  afterEach(() => {
    source.close();
    target.close();
  });

  it('lista só as tabelas de dados', () => {
    searchIndex.upsert(source, {
      userId: 'u',
      entityType: 'note',
      entityId: 'n',
      title: 't',
      body: 'b',
    });
    expect(listTables(source)).toEqual([
      'activity_log',
      'attachments',
      'backups',
      'calendar_account_calendars',
      'calendar_accounts',
      'calendar_mirror_series',
      'calendar_oauth_states',
      'calendar_outbox',
      'calendar_sync_conflicts',
      'calendars',
      'custom_field_defs',
      'custom_field_values',
      'event_exceptions',
      'events',
      'files',
      'finance_accounts',
      'finance_budget_alerts',
      'finance_budgets',
      'finance_categories',
      'finance_import_batches',
      'finance_recurrences',
      'finance_transactions',
      'goal_checkins',
      'goal_finance_accounts',
      'goal_milestones',
      'goals',
      'habit_logs',
      'habits',
      'jobs',
      'life_areas',
      'life_wheel_scores',
      'links',
      'note_db_fields',
      'note_db_rows',
      'note_templates',
      'notifications',
      'page_contents',
      'page_versions',
      'pages',
      'reminders',
      'routine_checks',
      'routine_steps',
      'routines',
      'sessions',
      'settings',
      'taggings',
      'tags',
      'task_completions',
      'tasks',
      'users',
    ]);
  });

  it('faz ida e volta de todas as tabelas', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Exportadora');
    source.db
      .insert(settings)
      .values({ userId, key: 'ui', valueJson: { theme: 'dark' }, createdAt: now, updatedAt: now })
      .run();
    source.db
      .insert(tags)
      .values([
        { userId, name: 'casa', nameKey: 'casa', color: '#fff', createdAt: now, updatedAt: now },
        {
          userId,
          name: 'antiga',
          nameKey: 'antiga',
          createdAt: now,
          updatedAt: now,
          deletedAt: now + 5,
        },
      ])
      .run();

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));
    expect(dump.get('users')).toHaveLength(1);
    expect(dump.get('tags')).toHaveLength(2);
    expect(dump.get('settings')?.[0]?.['value_json']).toBe('{"theme":"dark"}');
    // O resultado precisa caber em JSON sem perda.
    expect(JSON.parse(JSON.stringify(Object.fromEntries(dump)))).toEqual(Object.fromEntries(dump));

    const loadAll = target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      for (const table of tables) {
        loadTable(target, table, dump.get(table) ?? []);
      }
    });
    loadAll();

    for (const table of tables) {
      expect(dumpTable(target, table), table).toEqual(dump.get(table));
    }
  });

  it('recusa nome de tabela que não existe ou não é de dados', () => {
    const hostile = [
      'nao_existe',
      'users; DROP TABLE users',
      'users"',
      '"users"',
      'USERS',
      'sqlite_master',
      'search_fts',
      'search_fts_data',
      '__drizzle_migrations',
      '',
    ];
    for (const name of hostile) {
      expect(() => dumpTable(source, name), name).toThrow(UnknownTableError);
      expect(() => loadTable(source, name, []), name).toThrow(UnknownTableError);
    }
    expect(listTables(source)).toContain('users');
  });

  it('recusa coluna desconhecida e desfaz a carga inteira', () => {
    const now = 1_700_000_000_000;
    const good = {
      id: '018f0000-0000-7000-8000-000000000001',
      created_at: now,
      updated_at: now,
      deleted_at: null,
      display_name: 'A',
      locale: 'pt-BR',
      timezone: 'UTC',
    };
    const bad = { ...good, id: '018f0000-0000-7000-8000-000000000002', 'x") --': 1 };
    expect(() => loadTable(target, 'users', [good, bad])).toThrow();
    expect(dumpTable(target, 'users')).toEqual([]);
  });
});
