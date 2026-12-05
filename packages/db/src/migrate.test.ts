import { readMigrationFiles } from 'drizzle-orm/migrator';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasPendingMigrations, migrate, MIGRATIONS_FOLDER, MIGRATIONS_TABLE } from './migrate.ts';
import type { DatabaseHandle } from './open.ts';
import { seedPersonalCupola } from './projects-seed.ts';
import { ensureDefaultCircles } from './people-seed.ts';
import { ensureTravelChecklistTemplates } from './travel-seed.ts';
import {
  calendarAccounts,
  calendarOutbox,
  calendars,
  events,
  jobs,
  links,
  reminders,
  sessions,
  settings,
  taggings,
  tags,
  tasks,
  users,
} from './schema/index.ts';
import { scoped, softDelete } from './scope.ts';
import { tagNameKey } from './tag-name.ts';
import { insertUser, openEmptyMemoryDatabase } from './test-helpers.ts';

const CONTRACT_TABLES = [
  'users',
  'sessions',
  'settings',
  'activity_log',
  'links',
  'tags',
  'taggings',
  'files',
  'attachments',
  'custom_field_defs',
  'custom_field_values',
  'life_areas',
  'reminders',
  'notifications',
  'jobs',
  'backups',
  'pages',
  'page_contents',
  'page_versions',
  'note_db_fields',
  'note_db_rows',
  'note_templates',
  'calendars',
  'events',
  'event_exceptions',
  'tasks',
  'task_completions',
  'routines',
  'routine_steps',
  'routine_checks',
  'calendar_accounts',
  'calendar_account_calendars',
  'calendar_oauth_states',
  'calendar_outbox',
  'calendar_sync_conflicts',
  'calendar_mirror_series',
  'habits',
  'habit_logs',
  'goals',
  'goal_checkins',
  'goal_milestones',
  'life_wheel_scores',
  'finance_accounts',
  'finance_categories',
  'finance_transactions',
  'finance_recurrences',
  'finance_budgets',
  'finance_import_batches',
  'finance_budget_alerts',
  'goal_finance_accounts',
  'cupolas',
  'cupola_members',
  'project_statuses',
  'projects',
  'project_milestones',
  'project_member_areas',
  'people',
  'circles',
  'person_circles',
  'person_interactions',
  'person_dates',
  'person_emails',
  'person_phones',
  'person_links',
  'event_people',
  'task_people',
  'person_import_batches',
  'travel_trips',
  'travel_stops',
  'travel_itinerary_items',
  'travel_reservations',
  'travel_expenses',
  'travel_budgets',
  'travel_rates',
  'travel_checklist_templates',
  'travel_checklist_template_items',
  'travel_checklists',
  'travel_checklist_items',
  'travel_photos',
  'travel_places',
  'travel_companions',
  'dream_boards',
  'dreams',
  'dream_board_items',
  'dream_links',
  'special_pages',
  'journal_days',
  'weekly_reviews',
  'task_focus',
  'search_recents',
  'quotes',
  'weather_cache',
  'mcp_clients',
  'mcp_approvals',
  'mcp_access_log',
];

function columnNames(handle: DatabaseHandle, table: string): string[] {
  return handle.sqlite
    .prepare('SELECT name FROM pragma_table_info(?)')
    .pluck()
    .all(table)
    .map(String);
}

function applyMigrationsUpTo(handle: DatabaseHandle, count: number): void {
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
  handle.sqlite.exec(
    `CREATE TABLE "${MIGRATIONS_TABLE}" (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`,
  );
  const recordMigration = handle.sqlite.prepare(
    `INSERT INTO "${MIGRATIONS_TABLE}" (hash, created_at) VALUES (?, ?)`,
  );
  for (const migration of migrations.slice(0, count)) {
    for (const statement of migration.sql) {
      handle.sqlite.exec(statement);
    }
    recordMigration.run(migration.hash, migration.folderMillis);
  }
}

function migrateUpTo(handle: DatabaseHandle, count: number): { applied: number } {
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
  const last = handle.sqlite
    .prepare(`SELECT created_at FROM "${MIGRATIONS_TABLE}" ORDER BY created_at DESC LIMIT 1`)
    .pluck()
    .get();
  const recordMigration = handle.sqlite.prepare(
    `INSERT INTO "${MIGRATIONS_TABLE}" (hash, created_at) VALUES (?, ?)`,
  );
  const pending = migrations
    .slice(0, count)
    .filter((migration) => typeof last !== 'number' || migration.folderMillis > last);
  for (const migration of pending) {
    for (const statement of migration.sql) {
      handle.sqlite.exec(statement);
    }
    recordMigration.run(migration.hash, migration.folderMillis);
  }
  return { applied: pending.length };
}

function indexSql(handle: DatabaseHandle, name: string): string {
  const row = handle.sqlite
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?")
    .pluck()
    .get(name);
  if (typeof row !== 'string') {
    throw new Error(`Índice ${name} não existe`);
  }
  return row;
}

function countRows(handle: DatabaseHandle, table: string): number {
  return Number(handle.sqlite.prepare(`SELECT count(*) FROM "${table}"`).pluck().get() ?? 0);
}

function withoutGoogleColumns(table: string, sql: string): string {
  if (table === 'events') {
    return sql.replace(', `google_sync_hash` text', '');
  }
  if (table === 'event_exceptions') {
    return sql.replace(
      ", `google_event_id` text, `google_etag` text, `google_sync_hash` text, `origin` text DEFAULT 'local' NOT NULL",
      '',
    );
  }
  return sql;
}

function tableSqlMap(handle: DatabaseHandle): Map<string, string> {
  const rows = handle.sqlite
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all();
  const map = new Map<string, string>();
  for (const row of rows) {
    if (typeof row === 'object' && row !== null && 'name' in row && 'sql' in row) {
      const { name, sql } = row;
      if (typeof name === 'string' && typeof sql === 'string') {
        map.set(name, sql);
      }
    }
  }
  return map;
}

describe('migrate', () => {
  let handle: DatabaseHandle;

  beforeEach(() => {
    handle = openEmptyMemoryDatabase();
  });

  afterEach(() => {
    handle.close();
  });

  it('aplica do zero e não reaplica', () => {
    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrate(handle)).toEqual({ applied: 19 });
    expect(hasPendingMigrations(handle)).toBe(false);
    expect(migrate(handle)).toEqual({ applied: 0 });
  });

  it('aplica 0002/0003 sobre banco já usado e mantém os dados', () => {
    applyMigrationsUpTo(handle, 2);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000010';
    const tagId = '018f0000-0000-7000-8000-000000000011';
    const entryId = '018f0000-0000-7000-8000-000000000012';
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, ?, 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now, 'Pessoa');
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(tagId, userId, now, now, 'Viagem', 'viagem');
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'system', 'update', 'reminder', ?, 'Lembrete disparado')`,
      )
      .run(entryId, userId, now, now, '018f0000-0000-7000-8000-000000000013');

    const insertDoc = handle.sqlite.prepare(
      'INSERT INTO search_fts (entity_type, entity_id, user_id, title, body) VALUES (?, ?, ?, ?, ?)',
    );
    insertDoc.run('tag', tagId, userId, 'Viagem antiga', '');
    insertDoc.run('tag', tagId, userId, 'Viagem', 'passaporte');

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrate(handle)).toEqual({ applied: 17 });
    expect(hasPendingMigrations(handle)).toBe(false);

    expect(handle.sqlite.prepare('SELECT name FROM tags WHERE id = ?').pluck().get(tagId)).toBe(
      'Viagem',
    );
    expect(
      handle.sqlite.prepare('SELECT summary FROM activity_log WHERE id = ?').pluck().get(entryId),
    ).toBe('Lembrete disparado');
    expect(
      handle.sqlite.prepare('SELECT undoable FROM activity_log WHERE id = ?').pluck().get(entryId),
    ).toBe(0);

    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM search_fts WHERE entity_type = ? AND entity_id = ?')
        .pluck()
        .get('tag', tagId),
    ).toBe(1);
    const ftsRowid = handle.sqlite
      .prepare('SELECT rowid FROM search_fts WHERE entity_type = ? AND entity_id = ?')
      .pluck()
      .get('tag', tagId);
    expect(
      handle.sqlite
        .prepare(
          'SELECT fts_rowid FROM search_docs WHERE user_id = ? AND entity_type = ? AND entity_id = ?',
        )
        .pluck()
        .get(userId, 'tag', tagId),
    ).toBe(ftsRowid);
  });

  it('aplica 0004 (Anotações) sobre banco 0003 populado sem perder linha nem índice', () => {
    applyMigrationsUpTo(handle, 4);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000100';
    const fileId = '018f0000-0000-7000-8000-000000000101';
    const otherFileId = '018f0000-0000-7000-8000-000000000102';
    const tagId = '018f0000-0000-7000-8000-000000000103';
    const linkId = '018f0000-0000-7000-8000-000000000104';
    const deletedLinkId = '018f0000-0000-7000-8000-000000000105';
    const reminderId = '018f0000-0000-7000-8000-000000000106';
    const looseReminderId = '018f0000-0000-7000-8000-000000000107';
    const activityId = '018f0000-0000-7000-8000-000000000108';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name, extracted_text, width, height)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 1234, 'foto.png', 'texto extraído', 640, 480)`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k2', 'h2', 'application/pdf', 2048, 'contrato.pdf')`,
      )
      .run(otherFileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Viagem', 'viagem')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'file', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000109', userId, now, now, tagId, fileId);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id, position)
         VALUES (?, ?, ?, ?, ?, 'reminder', ?, 2)`,
      )
      .run('018f0000-0000-7000-8000-00000000010a', userId, now, now, otherFileId, reminderId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, deleted_at, source_type, source_id, target_type, target_id, relation, meta_json)
         VALUES (?, ?, ?, ?, NULL, 'reminder', ?, 'tag', ?, 'related', '{"peso":2}')`,
      )
      .run(linkId, userId, now, now, reminderId, tagId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, deleted_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, ?, 'tag', ?, 'file', ?, 'mentions')`,
      )
      .run(deletedLinkId, userId, now, now, now + 1, tagId, fileId);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, title, due_at, status, snoozed_until)
         VALUES (?, ?, ?, ?, 'file', ?, 'Revisar contrato', ?, 'pending', ?)`,
      )
      .run(reminderId, userId, now, now, fileId, now + 60_000, now + 30_000);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders (id, user_id, created_at, updated_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'Lembrete solto', ?, 'done')`,
      )
      .run(looseReminderId, userId, now, now, now - 1);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary, before_json, after_json)
         VALUES (?, ?, ?, ?, 'user', 'update', 'tag', ?, 'Tag renomeada', '{"name":"A"}', '{"name":"B"}')`,
      )
      .run(activityId, userId, now, now, tagId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts, payload_json)
         VALUES (?, ?, ?, ?, 'backup.daily', ?, 'pending', 0, '{"origem":"teste"}')`,
      )
      .run('018f0000-0000-7000-8000-00000000010b', userId, now, now, now + 1000);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'tema', '"escuro"')`,
      )
      .run('018f0000-0000-7000-8000-00000000010c', userId, now, now);
    const insertDoc = handle.sqlite.prepare(
      'INSERT INTO search_fts (entity_type, entity_id, user_id, title, body) VALUES (?, ?, ?, ?, ?)',
    );
    insertDoc.run('tag', tagId, userId, 'Viagem', 'passaporte');
    insertDoc.run('file', fileId, userId, 'foto.png', 'texto extraído');
    const insertMap = handle.sqlite.prepare(
      `INSERT INTO search_docs
         (id, user_id, created_at, updated_at, deleted_at, entity_type, entity_id, fts_rowid)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?)`,
    );
    for (const [entityType, entityId] of [
      ['tag', tagId],
      ['file', fileId],
    ] as const) {
      const ftsRowid = handle.sqlite
        .prepare('SELECT rowid FROM search_fts WHERE entity_type = ? AND entity_id = ?')
        .pluck()
        .get(entityType, entityId);
      insertMap.run(
        `018f0000-0000-7000-8000-0000000001${entityType === 'tag' ? '0d' : '0e'}`,
        userId,
        now,
        now,
        entityType,
        entityId,
        ftsRowid,
      );
    }

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrate(handle)).toEqual({ applied: 15 });
    expect(hasPendingMigrations(handle)).toBe(false);

    const expectedCounts: Record<string, number> = {
      users: 1,
      files: 2,
      tags: 1,
      taggings: 1,
      attachments: 1,
      links: 2,
      reminders: 2,
      activity_log: 1,
      jobs: 1,
      settings: 1,
      search_fts: 2,
      search_docs: 2,
    };
    for (const [table, expected] of Object.entries(expectedCounts)) {
      expect(countRows(handle, table), table).toBe(expected);
    }

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, user_id, created_at, updated_at, deleted_at, source_type, source_id,
                  target_type, target_id, target_title_key, relation, meta_json
             FROM links ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: linkId,
        user_id: userId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
        source_type: 'reminder',
        source_id: reminderId,
        target_type: 'tag',
        target_id: tagId,
        target_title_key: null,
        relation: 'related',
        meta_json: '{"peso":2}',
      },
      {
        id: deletedLinkId,
        user_id: userId,
        created_at: now,
        updated_at: now,
        deleted_at: now + 1,
        source_type: 'tag',
        source_id: tagId,
        target_type: 'file',
        target_id: fileId,
        target_title_key: null,
        relation: 'mentions',
        meta_json: null,
      },
    ]);

    const linkColumns = handle.sqlite
      .prepare(`SELECT name, "notnull" AS nullable FROM pragma_table_info('links')`)
      .all();
    expect(linkColumns).toContainEqual({ name: 'target_id', nullable: 0 });
    expect(linkColumns).toContainEqual({ name: 'target_title_key', nullable: 0 });
    expect(
      handle.sqlite
        .prepare(
          `SELECT name, "notnull" AS nullable FROM pragma_table_info('reminders') WHERE name = 'block_id'`,
        )
        .all(),
    ).toEqual([{ name: 'block_id', nullable: 0 }]);
    expect(
      handle.sqlite
        .prepare('SELECT title, due_at, status, snoozed_until FROM reminders WHERE id = ?')
        .get(reminderId),
    ).toEqual({
      title: 'Revisar contrato',
      due_at: now + 60_000,
      status: 'pending',
      snoozed_until: now + 30_000,
    });
    expect(
      handle.sqlite
        .prepare('SELECT original_name, extracted_text, width, height FROM files WHERE id = ?')
        .get(fileId),
    ).toEqual({
      original_name: 'foto.png',
      extracted_text: 'texto extraído',
      width: 640,
      height: 480,
    });
    expect(
      handle.sqlite
        .prepare('SELECT summary FROM activity_log WHERE id = ?')
        .pluck()
        .get(activityId),
    ).toBe('Tag renomeada');

    expect(
      handle.sqlite
        .prepare(
          `SELECT count(*) FROM search_docs m
             JOIN search_fts f ON f.rowid = m.fts_rowid AND f.entity_id = m.entity_id
            WHERE m.user_id = ?`,
        )
        .pluck()
        .get(userId),
    ).toBe(2);

    expect(indexSql(handle, 'links_source_target_relation_uq')).toContain(
      'WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'links_target_idx')).not.toContain('WHERE');
    expect(indexSql(handle, 'links_pending_uq')).toContain(
      '"target_id" is null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'reminders_block_idx')).toContain(
      '(`user_id`,`entity_type`,`entity_id`,`block_id`)',
    );

    const insertPending = handle.sqlite.prepare(
      `INSERT INTO links
         (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_title_key, relation)
       VALUES (?, ?, ?, ?, 'reminder', ?, 'page', 'Viagem', 'mentions')`,
    );
    expect(() =>
      insertPending.run('018f0000-0000-7000-8000-000000000110', userId, now, now, reminderId),
    ).not.toThrow();
    expect(() =>
      insertPending.run('018f0000-0000-7000-8000-000000000111', userId, now, now, reminderId),
    ).toThrow(/UNIQUE/);

    for (const table of [
      'pages',
      'page_contents',
      'page_versions',
      'note_db_fields',
      'note_db_rows',
      'note_templates',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0006 (Agenda) sobre banco 0005 populado sem perder linha nem reconstruir tabela', () => {
    applyMigrationsUpTo(handle, 6);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000200';
    const pageId = '018f0000-0000-7000-8000-000000000201';
    const childPageId = '018f0000-0000-7000-8000-000000000202';
    const tagId = '018f0000-0000-7000-8000-000000000203';
    const reminderId = '018f0000-0000-7000-8000-000000000204';
    const recurringReminderId = '018f0000-0000-7000-8000-000000000205';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    const insertPage = handle.sqlite.prepare(
      `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key, parent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    insertPage.run(pageId, userId, now, now, 'Diário', 'diario', null);
    insertPage.run(childPageId, userId, now, now, 'Segunda', 'segunda', pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto da nota', 14, 'hash-1')`,
      )
      .run('018f0000-0000-7000-8000-000000000206', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Rotina', 'rotina')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-000000000207', userId, now, now, pageId, tagId);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, block_id, title, due_at, status)
         VALUES (?, ?, ?, ?, 'page', ?, 'b-1', 'Revisar bloco', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, pageId, now + 60_000);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders (id, user_id, created_at, updated_at, title, due_at, rrule, status)
         VALUES (?, ?, ?, ?, 'Semanal', ?, 'FREQ=WEEKLY', 'pending')`,
      )
      .run(recurringReminderId, userId, now, now, now + 120_000);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'page', ?, 'Nota criada')`,
      )
      .run('018f0000-0000-7000-8000-000000000208', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000000209', userId, now, now, now + 1000);

    const tablesBefore = tableSqlMap(handle);
    const remindersRootPageBefore = handle.sqlite
      .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'reminders'")
      .pluck()
      .get();

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 7)).toEqual({ applied: 1 });

    const expectedCounts: Record<string, number> = {
      users: 1,
      pages: 2,
      page_contents: 1,
      tags: 1,
      links: 1,
      reminders: 2,
      activity_log: 1,
      jobs: 1,
    };
    for (const [table, expected] of Object.entries(expectedCounts)) {
      expect(countRows(handle, table), table).toBe(expected);
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (name === 'reminders') {
        continue;
      }
      expect(tablesAfter.get(name), name).toBe(sql);
    }
    expect(tablesAfter.get('reminders')?.replace(', `occurrence_at` integer', '')).toBe(
      tablesBefore.get('reminders'),
    );
    expect(tablesAfter.get('reminders')).not.toContain('__new_');
    expect(
      handle.sqlite
        .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'reminders'")
        .pluck()
        .get(),
    ).toBe(remindersRootPageBefore);

    expect(
      handle.sqlite
        .prepare(
          'SELECT id, title, due_at, status, block_id, occurrence_at FROM reminders ORDER BY id',
        )
        .all(),
    ).toEqual([
      {
        id: reminderId,
        title: 'Revisar bloco',
        due_at: now + 60_000,
        status: 'pending',
        block_id: 'b-1',
        occurrence_at: null,
      },
      {
        id: recurringReminderId,
        title: 'Semanal',
        due_at: now + 120_000,
        status: 'pending',
        block_id: null,
        occurrence_at: null,
      },
    ]);
    expect(
      handle.sqlite
        .prepare(
          `SELECT name, "notnull" AS nullable FROM pragma_table_info('reminders') WHERE name = 'occurrence_at'`,
        )
        .all(),
    ).toEqual([{ name: 'occurrence_at', nullable: 0 }]);
    expect(
      handle.sqlite
        .prepare("SELECT summary FROM activity_log WHERE entity_type = 'page' AND entity_id = ?")
        .pluck()
        .get(pageId),
    ).toBe('Nota criada');
    expect(
      handle.sqlite.prepare('SELECT title_key FROM pages WHERE id = ?').pluck().get(childPageId),
    ).toBe('segunda');

    for (const table of [
      'calendars',
      'events',
      'event_exceptions',
      'tasks',
      'task_completions',
      'routines',
      'routine_steps',
      'routine_checks',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    expect(indexSql(handle, 'reminders_occurrence_uq')).toContain(
      '(`user_id`,`entity_type`,`entity_id`,`occurrence_at`,`due_at`)',
    );
    expect(indexSql(handle, 'reminders_occurrence_uq')).toContain(
      'WHERE "occurrence_at" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'events_range_idx')).toContain('WHERE "deleted_at" is null');
    expect(indexSql(handle, 'events_series_idx')).toContain(
      'WHERE "rrule" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'events_google_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'events_google_uq')).toContain(
      'WHERE "google_event_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'event_exceptions_uq')).toContain(
      '(`user_id`,`event_id`,`recurrence_at`)',
    );
    expect(indexSql(handle, 'tasks_due_idx')).toContain(
      'WHERE "status" = \'open\' and "deleted_at" is null',
    );
    expect(indexSql(handle, 'routine_checks_uq')).toContain('(`user_id`,`step_id`,`day`)');
    expect(indexSql(handle, 'calendars_pos_idx')).toContain('(`user_id`,`position`)');

    const insertOccurrence = handle.sqlite.prepare(
      `INSERT INTO reminders
         (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
       VALUES (?, ?, ?, ?, 'event', ?, ?, 'Aviso', ?, 'pending')`,
    );
    const eventId = '018f0000-0000-7000-8000-00000000020a';
    const occurrenceAt = now + 300_000;
    insertOccurrence.run(
      '018f0000-0000-7000-8000-00000000020b',
      userId,
      now,
      now,
      eventId,
      occurrenceAt,
      occurrenceAt - 600_000,
    );
    expect(() =>
      insertOccurrence.run(
        '018f0000-0000-7000-8000-00000000020c',
        userId,
        now,
        now,
        eventId,
        occurrenceAt,
        occurrenceAt - 600_000,
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertOccurrence.run(
        '018f0000-0000-7000-8000-00000000020d',
        userId,
        now,
        now,
        eventId,
        null,
        occurrenceAt,
      ),
    ).not.toThrow();
  });

  it('aplica 0007 (lembrete de tarefa) sobre banco 0006 com dados, sem reconstruir `tasks`', () => {
    applyMigrationsUpTo(handle, 7);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000300';
    const calendarId = '018f0000-0000-7000-8000-000000000301';
    const eventId = '018f0000-0000-7000-8000-000000000302';
    const taskId = '018f0000-0000-7000-8000-000000000303';
    const subtaskId = '018f0000-0000-7000-8000-000000000304';
    const routineId = '018f0000-0000-7000-8000-000000000305';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone, reminder_minutes)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo', '[10,60]')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    const insertTask = handle.sqlite.prepare(
      `INSERT INTO tasks
         (id, user_id, created_at, updated_at, title, due_date, status, priority, position, parent_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertTask.run(taskId, userId, now, now, 'Pagar conta', '2026-11-15', 'open', 'high', 0, null);
    insertTask.run(
      subtaskId,
      userId,
      now,
      now,
      'Conferir boleto',
      '2026-11-15',
      'open',
      'none',
      0,
      taskId,
    );
    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, reminder_offset_minutes, position)
         VALUES (?, ?, ?, ?, 'Rotina da manhã', '07:00', 60, '1,2,3,4,5', 15, 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'routine', ?, ?, 'Rotina da manhã', ?, 'pending')`,
      )
      .run(
        '018f0000-0000-7000-8000-000000000306',
        userId,
        now,
        now,
        routineId,
        now + 3_600_000,
        now + 2_700_000,
      );
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'task', ?, 'Tarefa criada')`,
      )
      .run('018f0000-0000-7000-8000-000000000307', userId, now, now, taskId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000000308', userId, now, now, now + 1000);

    const tablesBefore = tableSqlMap(handle);
    const tasksRootPageBefore = handle.sqlite
      .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")
      .pluck()
      .get();

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 10)).toEqual({ applied: 3 });

    const expectedCounts: Record<string, number> = {
      users: 1,
      calendars: 1,
      events: 1,
      tasks: 2,
      routines: 1,
      reminders: 1,
      activity_log: 1,
      jobs: 1,
    };
    for (const [table, expected] of Object.entries(expectedCounts)) {
      expect(countRows(handle, table), table).toBe(expected);
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (name === 'tasks') {
        continue;
      }
      expect(withoutGoogleColumns(name, tablesAfter.get(name) ?? ''), name).toBe(sql);
    }
    expect(
      tablesAfter
        .get('tasks')
        ?.replace(', `reminder_offset_minutes` integer', '')
        .replace(
          ', `due_key` integer DEFAULT 8000000000000000 NOT NULL, `priority_rank` integer DEFAULT 0 NOT NULL',
          '',
        ),
    ).toBe(tablesBefore.get('tasks'));
    expect(tablesAfter.get('tasks')).not.toContain('__new_');
    expect(
      handle.sqlite
        .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")
        .pluck()
        .get(),
    ).toBe(tasksRootPageBefore);

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, title, due_date, status, parent_id, reminder_offset_minutes
             FROM tasks ORDER BY id`,
        )
        .all(),
    ).toEqual([
      {
        id: taskId,
        title: 'Pagar conta',
        due_date: '2026-11-15',
        status: 'open',
        parent_id: null,
        reminder_offset_minutes: null,
      },
      {
        id: subtaskId,
        title: 'Conferir boleto',
        due_date: '2026-11-15',
        status: 'open',
        parent_id: taskId,
        reminder_offset_minutes: null,
      },
    ]);
    expect(
      handle.sqlite
        .prepare(
          `SELECT name, "notnull" AS nullable, type FROM pragma_table_info('tasks')
            WHERE name = 'reminder_offset_minutes'`,
        )
        .all(),
    ).toEqual([{ name: 'reminder_offset_minutes', nullable: 0, type: 'INTEGER' }]);
    expect(
      handle.sqlite
        .prepare('SELECT reminder_offset_minutes FROM routines WHERE id = ?')
        .pluck()
        .get(routineId),
    ).toBe(15);

    handle.sqlite.prepare('UPDATE tasks SET reminder_offset_minutes = 30 WHERE id = ?').run(taskId);
    expect(
      handle.sqlite
        .prepare('SELECT reminder_offset_minutes FROM tasks WHERE id = ?')
        .pluck()
        .get(taskId),
    ).toBe(30);
    expect(indexSql(handle, 'tasks_due_idx')).toContain(
      'WHERE "status" = \'open\' and "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0008 (ordem da lista) sobre banco 0007 com dados e preenche a chave', () => {
    applyMigrationsUpTo(handle, 8);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000400';
    const withHour = '018f0000-0000-7000-8000-000000000401';
    const withDay = '018f0000-0000-7000-8000-000000000402';
    const undated = '018f0000-0000-7000-8000-000000000403';
    const done = '018f0000-0000-7000-8000-000000000404';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    const insertTask = handle.sqlite.prepare(
      `INSERT INTO tasks
         (id, user_id, created_at, updated_at, title, due_at, due_date, status, priority, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertTask.run(
      withHour,
      userId,
      now,
      now,
      'Com hora',
      now + 3_600_000,
      null,
      'open',
      'high',
      0,
    );
    insertTask.run(withDay, userId, now, now, 'Por dia', null, '2026-11-15', 'open', 'low', 1);
    insertTask.run(undated, userId, now, now, 'Sem data', null, null, 'open', 'none', 2);
    insertTask.run(done, userId, now, now, 'Concluída', now + 7_200_000, null, 'done', 'medium', 3);

    const tablesBefore = tableSqlMap(handle);
    const tasksRootPageBefore = handle.sqlite
      .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")
      .pluck()
      .get();

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 10)).toEqual({ applied: 2 });

    expect(countRows(handle, 'tasks')).toBe(4);
    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (name === 'tasks') {
        continue;
      }
      expect(withoutGoogleColumns(name, tablesAfter.get(name) ?? ''), name).toBe(sql);
    }
    expect(tablesAfter.get('tasks')).not.toContain('__new_');
    expect(
      handle.sqlite
        .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'tasks'")
        .pluck()
        .get(),
    ).toBe(tasksRootPageBefore);

    expect(
      handle.sqlite.prepare(`SELECT id, due_key, priority_rank FROM tasks ORDER BY position`).all(),
    ).toEqual([
      { id: withHour, due_key: now + 3_600_000, priority_rank: 3 },
      { id: withDay, due_key: Date.UTC(2026, 10, 15), priority_rank: 1 },
      { id: undated, due_key: 8_000_000_000_000_000, priority_rank: 0 },
      { id: done, due_key: now + 7_200_000, priority_rank: 2 },
    ]);

    expect(indexSql(handle, 'tasks_order_idx')).toContain('"priority_rank" desc');
    expect(
      handle.sqlite
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT * FROM tasks
            WHERE user_id = ? AND deleted_at IS NULL
            ORDER BY due_key ASC, priority_rank DESC, position ASC, id ASC`,
        )
        .all(userId)
        .map((row) =>
          String(typeof row === 'object' && row !== null ? Reflect.get(row, 'detail') : ''),
        )
        .join(' | '),
    ).toContain('tasks_order_idx');
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0009 (Google Calendar) sobre banco 0008 com dados sem perder linha nem reconstruir tabela', () => {
    applyMigrationsUpTo(handle, 9);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000500';
    const pageId = '018f0000-0000-7000-8000-000000000501';
    const calendarId = '018f0000-0000-7000-8000-000000000502';
    const seriesId = '018f0000-0000-7000-8000-000000000503';
    const googleEventId = '018f0000-0000-7000-8000-000000000504';
    const overrideId = '018f0000-0000-7000-8000-000000000505';
    const cancelledId = '018f0000-0000-7000-8000-000000000506';
    const taskId = '018f0000-0000-7000-8000-000000000507';
    const routineId = '018f0000-0000-7000-8000-000000000508';
    const stepId = '018f0000-0000-7000-8000-000000000509';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto da nota', 14, 'hash-1')`,
      )
      .run('018f0000-0000-7000-8000-00000000050a', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type, revision, size)
         VALUES (?, ?, ?, ?, ?, 'Diário', '{"type":"doc"}', 'manual', 'user', 1, 14)`,
      )
      .run('018f0000-0000-7000-8000-00000000050b', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone, rrule)
         VALUES (?, ?, ?, ?, ?, 'Alongar', ?, ?, 'America/Sao_Paulo', 'FREQ=DAILY')`,
      )
      .run(seriesId, userId, now, now, calendarId, now + 3_600_000, now + 5_400_000);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone, origin, google_event_id)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo', 'google', 'g-1')`,
      )
      .run(googleEventId, userId, now, now, calendarId, now + 7_200_000, now + 10_800_000);
    const insertException = handle.sqlite.prepare(
      `INSERT INTO event_exceptions
         (id, user_id, created_at, updated_at, event_id, recurrence_at, kind, title)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertException.run(
      overrideId,
      userId,
      now,
      now,
      seriesId,
      now + 3_600_000,
      'override',
      'Outro',
    );
    insertException.run(
      cancelledId,
      userId,
      now,
      now,
      seriesId,
      now + 90_000_000,
      'cancelled',
      null,
    );
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title, due_date, status, priority, position)
         VALUES (?, ?, ?, ?, 'Pagar conta', '2026-11-15', 'open', 'high', 0)`,
      )
      .run(taskId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routines (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, position)
         VALUES (?, ?, ?, ?, 'Rotina da manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000050c', userId, now, now, routineId, stepId, now);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Alongar', ?, 'pending')`,
      )
      .run(
        '018f0000-0000-7000-8000-00000000050d',
        userId,
        now,
        now,
        seriesId,
        now + 3_600_000,
        now + 3_000_000,
      );
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'event', ?, 'Evento criado')`,
      )
      .run('018f0000-0000-7000-8000-00000000050e', userId, now, now, seriesId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-00000000050f', userId, now, now, now + 1000);

    const tablesBefore = tableSqlMap(handle);
    const eventsRootPageBefore = handle.sqlite
      .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'events'")
      .pluck()
      .get();
    const exceptionsRootPageBefore = handle.sqlite
      .prepare(
        "SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'event_exceptions'",
      )
      .pluck()
      .get();

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 10)).toEqual({ applied: 1 });

    const expectedCounts: Record<string, number> = {
      users: 1,
      pages: 1,
      page_contents: 1,
      page_versions: 1,
      calendars: 1,
      events: 2,
      event_exceptions: 2,
      tasks: 1,
      routines: 1,
      routine_steps: 1,
      routine_checks: 1,
      reminders: 1,
      activity_log: 1,
      jobs: 1,
    };
    for (const [table, expected] of Object.entries(expectedCounts)) {
      expect(countRows(handle, table), table).toBe(expected);
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      expect(withoutGoogleColumns(name, tablesAfter.get(name) ?? ''), name).toBe(sql);
      expect(tablesAfter.get(name), name).not.toContain('__new_');
    }
    expect(tablesAfter.get('events')).toContain(', `google_sync_hash` text');
    expect(tablesAfter.get('event_exceptions')).toContain(
      ", `origin` text DEFAULT 'local' NOT NULL",
    );
    expect(
      handle.sqlite
        .prepare("SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'events'")
        .pluck()
        .get(),
    ).toBe(eventsRootPageBefore);
    expect(
      handle.sqlite
        .prepare(
          "SELECT rootpage FROM sqlite_master WHERE type = 'table' AND name = 'event_exceptions'",
        )
        .pluck()
        .get(),
    ).toBe(exceptionsRootPageBefore);

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, event_id, recurrence_at, kind, title, origin, google_event_id,
                  google_etag, google_sync_hash
             FROM event_exceptions ORDER BY recurrence_at`,
        )
        .all(),
    ).toEqual([
      {
        id: overrideId,
        event_id: seriesId,
        recurrence_at: now + 3_600_000,
        kind: 'override',
        title: 'Outro',
        origin: 'local',
        google_event_id: null,
        google_etag: null,
        google_sync_hash: null,
      },
      {
        id: cancelledId,
        event_id: seriesId,
        recurrence_at: now + 90_000_000,
        kind: 'cancelled',
        title: null,
        origin: 'local',
        google_event_id: null,
        google_etag: null,
        google_sync_hash: null,
      },
    ]);
    expect(
      handle.sqlite.prepare('SELECT google_sync_hash FROM events ORDER BY id').pluck().all(),
    ).toEqual([null, null]);

    for (const table of [
      'calendar_accounts',
      'calendar_account_calendars',
      'calendar_oauth_states',
      'calendar_outbox',
      'calendar_sync_conflicts',
      'calendar_mirror_series',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    expect(indexSql(handle, 'calendar_accounts_provider_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'calendar_accounts_provider_uq')).toContain(
      '(`user_id`,`provider`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'calendar_accounts_poll_idx')).toContain(
      '(`user_id`,`next_attempt_at`) WHERE "deleted_at" is null and "status" = \'connected\'',
    );
    expect(indexSql(handle, 'calendar_account_calendars_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'calendar_account_calendars_uq')).toContain(
      '(`user_id`,`account_id`,`google_calendar_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'calendar_account_calendars_selected_idx')).toContain(
      'WHERE "is_selected" = 1 and "deleted_at" is null',
    );
    expect(indexSql(handle, 'calendar_oauth_states_hash_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'calendar_oauth_states_hash_uq')).toContain(
      'WHERE "consumed_at" is null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'calendar_oauth_states_expiry_idx')).toContain(
      'WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'calendar_outbox_pending_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'calendar_outbox_pending_uq')).toContain(
      '(`user_id`,`event_id`) WHERE "done_at" is null',
    );
    expect(indexSql(handle, 'calendar_outbox_due_idx')).toContain(
      '(`user_id`,`next_attempt_at`,`id`) WHERE "done_at" is null',
    );
    expect(indexSql(handle, 'calendar_sync_conflicts_recent_idx')).toContain('"resolved_at" desc');
    expect(indexSql(handle, 'calendar_sync_conflicts_event_idx')).toContain(
      '(`user_id`,`event_id`,`resolved_at`)',
    );
    expect(indexSql(handle, 'calendar_mirror_series_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'calendar_mirror_series_uq')).toContain(
      '(`user_id`,`calendar_id`,`google_event_id`) WHERE "deleted_at" is null',
    );

    const [account] = handle.db
      .insert(calendarAccounts)
      .values({ userId, provider: 'google', createdAt: now, updatedAt: now })
      .returning()
      .all();
    expect(account?.status).toBe('disconnected');
    expect(account?.consecutiveFailures).toBe(0);
    expect(account?.scanWatermark).toBe(0);
    expect(account?.revocationPending).toBe(false);
    expect(() =>
      handle.db
        .insert(calendarAccounts)
        .values({ userId, provider: 'google', createdAt: now, updatedAt: now })
        .run(),
    ).toThrow(/UNIQUE/);

    const outboxRow = {
      userId,
      accountId: account?.id ?? '',
      calendarId,
      eventId: seriesId,
      operation: 'upsert' as const,
      nextAttemptAt: now,
      createdAt: now,
      updatedAt: now,
    };
    const [pending] = handle.db.insert(calendarOutbox).values(outboxRow).returning().all();
    expect(() => handle.db.insert(calendarOutbox).values(outboxRow).run()).toThrow(/UNIQUE/);
    handle.db
      .update(calendarOutbox)
      .set({ doneAt: now + 1 })
      .where(eq(calendarOutbox.id, pending?.id ?? ''))
      .run();
    expect(() => handle.db.insert(calendarOutbox).values(outboxRow).run()).not.toThrow();
  });

  it('aplica 0010 (Metas e Hábitos) sobre banco 0009 com dados sem perder linha nem tocar tabela existente', () => {
    applyMigrationsUpTo(handle, 10);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000600';
    const lifeAreaId = '018f0000-0000-7000-8000-000000000601';
    const pageId = '018f0000-0000-7000-8000-000000000602';
    const tagId = '018f0000-0000-7000-8000-000000000603';
    const calendarId = '018f0000-0000-7000-8000-000000000604';
    const eventId = '018f0000-0000-7000-8000-000000000605';
    const taskId = '018f0000-0000-7000-8000-000000000606';
    const routineId = '018f0000-0000-7000-8000-000000000607';
    const stepId = '018f0000-0000-7000-8000-000000000608';
    const reminderId = '018f0000-0000-7000-8000-000000000609';
    const accountId = '018f0000-0000-7000-8000-00000000060a';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Saúde', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Rotina', 'rotina')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto da nota', 14, 'hash-1')`,
      )
      .run('018f0000-0000-7000-8000-00000000060b', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type, revision, size)
         VALUES (?, ?, ?, ?, ?, 'Rotina', '{"type":"doc"}', 'manual', 'user', 1, 14)`,
      )
      .run('018f0000-0000-7000-8000-00000000060c', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Rotina', 'rotina')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-00000000060d', userId, now, now, pageId, tagId);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'tema', '"escuro"')`,
      )
      .run('018f0000-0000-7000-8000-00000000060e', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO event_exceptions
           (id, user_id, created_at, updated_at, event_id, recurrence_at, kind, title)
         VALUES (?, ?, ?, ?, ?, ?, 'override', 'Outro horário')`,
      )
      .run('018f0000-0000-7000-8000-00000000060f', userId, now, now, eventId, now + 3_600_000);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title, due_date, status, priority, position)
         VALUES (?, ?, ?, ?, 'Pagar conta', '2026-11-15', 'open', 'high', 0)`,
      )
      .run(taskId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000610', userId, now, now, taskId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, position)
         VALUES (?, ?, ?, ?, 'Rotina da manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000611', userId, now, now, routineId, stepId, now);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Consulta', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, eventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO notifications (id, user_id, created_at, updated_at, reminder_id, title)
         VALUES (?, ?, ?, ?, ?, 'Consulta')`,
      )
      .run('018f0000-0000-7000-8000-000000000612', userId, now, now, reminderId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000000613', userId, now, now, now + 1000);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'event', ?, 'Evento criado')`,
      )
      .run('018f0000-0000-7000-8000-000000000614', userId, now, now, eventId);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_accounts (id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_account_calendars
           (id, user_id, created_at, updated_at, account_id, google_calendar_id, local_calendar_id, summary, access_role, is_selected)
         VALUES (?, ?, ?, ?, ?, 'g-1', ?, 'Pessoal', 'owner', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000000615', userId, now, now, accountId, calendarId);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_oauth_states
           (id, user_id, created_at, updated_at, state_hash, code_verifier_cipher, redirect_uri, expires_at)
         VALUES (?, ?, ?, ?, 'hash-1', 'cifra-1', 'http://127.0.0.1:1/cb', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000616', userId, now, now, now + 60_000);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_outbox
           (id, user_id, created_at, updated_at, account_id, calendar_id, event_id, operation, next_attempt_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'upsert', ?)`,
      )
      .run(
        '018f0000-0000-7000-8000-000000000617',
        userId,
        now,
        now,
        accountId,
        calendarId,
        eventId,
        now,
      );
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_sync_conflicts
           (id, user_id, created_at, updated_at, account_id, calendar_id, event_id, local_updated_at,
            remote_updated_at, winner, reason, fields, resolved_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'local', 'both_changed', '["title"]', ?)`,
      )
      .run(
        '018f0000-0000-7000-8000-000000000618',
        userId,
        now,
        now,
        accountId,
        calendarId,
        eventId,
        now,
        now + 1,
        now + 2,
      );
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_mirror_series
           (id, user_id, created_at, updated_at, account_id, calendar_id, google_event_id, summary, reason, rule_text)
         VALUES (?, ?, ?, ?, ?, ?, 'g-2', 'Alongar', 'unsupported_parts', 'FREQ=DAILY;X=1')`,
      )
      .run('018f0000-0000-7000-8000-000000000619', userId, now, now, accountId, calendarId);

    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 11)).toEqual({ applied: 1 });

    const expectedCounts: Record<string, number> = {
      users: 1,
      life_areas: 1,
      pages: 1,
      page_contents: 1,
      page_versions: 1,
      tags: 1,
      links: 1,
      settings: 1,
      calendars: 1,
      events: 1,
      event_exceptions: 1,
      tasks: 1,
      task_completions: 1,
      routines: 1,
      routine_steps: 1,
      routine_checks: 1,
      reminders: 1,
      notifications: 1,
      jobs: 1,
      activity_log: 1,
      calendar_accounts: 1,
      calendar_account_calendars: 1,
      calendar_oauth_states: 1,
      calendar_outbox: 1,
      calendar_sync_conflicts: 1,
      calendar_mirror_series: 1,
    };
    for (const [table, expected] of Object.entries(expectedCounts)) {
      expect(countRows(handle, table), table).toBe(expected);
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      expect(tablesAfter.get(name), name).toBe(sql);
      expect(tablesAfter.get(name), name).not.toContain('__new_');
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    for (const table of [
      'goals',
      'goal_checkins',
      'goal_milestones',
      'habits',
      'habit_logs',
      'life_wheel_scores',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }

    expect(indexSql(handle, 'habits_pos_idx')).toContain(
      '(`user_id`,`position`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'habits_page_idx')).toContain(
      'WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'habit_logs_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'habit_logs_uq')).toContain(
      '(`user_id`,`habit_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'habit_logs_day_idx')).toContain(
      '(`user_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'goal_checkins_day_idx')).toContain(
      '(`user_id`,`goal_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'life_wheel_scores_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'life_wheel_scores_uq')).toContain(
      '(`user_id`,`month`,`life_area_id`) WHERE "deleted_at" is null',
    );

    const insertHabit = handle.sqlite.prepare(
      `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
       VALUES (?, ?, ?, ?, 'Água', ?, ?, '2026-11-17')`,
    );
    expect(() =>
      insertHabit.run('018f0000-0000-7000-8000-000000000620', userId, now, now, 'bogus', 'daily'),
    ).toThrow(/CHECK/);
    expect(() =>
      insertHabit.run(
        '018f0000-0000-7000-8000-000000000621',
        userId,
        now,
        now,
        'quantity',
        'bogus',
      ),
    ).toThrow(/CHECK/);
    const habitId = '018f0000-0000-7000-8000-000000000622';
    expect(() => insertHabit.run(habitId, userId, now, now, 'quantity', 'daily')).not.toThrow();

    const insertGoal = handle.sqlite.prepare(
      `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, source, start_day)
       VALUES (?, ?, ?, ?, 'Ler 600 páginas', ?, ?, '2026-11-17')`,
    );
    expect(() =>
      insertGoal.run('018f0000-0000-7000-8000-000000000623', userId, now, now, 'bogus', 'manual'),
    ).toThrow(/CHECK/);
    expect(() =>
      insertGoal.run('018f0000-0000-7000-8000-000000000624', userId, now, now, 'numeric', 'bogus'),
    ).toThrow(/CHECK/);
    expect(() =>
      insertGoal.run('018f0000-0000-7000-8000-000000000625', userId, now, now, 'numeric', 'habit'),
    ).not.toThrow();

    const insertLog = handle.sqlite.prepare(
      `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
       VALUES (?, ?, ?, ?, ?, '2026-11-17', ?)`,
    );
    expect(() =>
      insertLog.run('018f0000-0000-7000-8000-000000000626', userId, now, now, habitId, -0.5),
    ).toThrow(/CHECK/);
    const logId = '018f0000-0000-7000-8000-000000000627';
    expect(() => insertLog.run(logId, userId, now, now, habitId, 0)).not.toThrow();
    expect(() =>
      insertLog.run('018f0000-0000-7000-8000-000000000628', userId, now, now, habitId, 1),
    ).toThrow(/UNIQUE/);
    handle.sqlite.prepare('UPDATE habit_logs SET deleted_at = ? WHERE id = ?').run(now + 1, logId);
    expect(() =>
      insertLog.run('018f0000-0000-7000-8000-000000000629', userId, now, now, habitId, 1),
    ).not.toThrow();

    const insertScore = handle.sqlite.prepare(
      `INSERT INTO life_wheel_scores (id, user_id, created_at, updated_at, month, life_area_id, score)
       VALUES (?, ?, ?, ?, '2026-11', ?, ?)`,
    );
    expect(() =>
      insertScore.run('018f0000-0000-7000-8000-00000000062a', userId, now, now, lifeAreaId, 11),
    ).toThrow(/CHECK/);
    expect(() =>
      insertScore.run('018f0000-0000-7000-8000-00000000062b', userId, now, now, lifeAreaId, 10),
    ).not.toThrow();
    expect(() =>
      insertScore.run('018f0000-0000-7000-8000-00000000062c', userId, now, now, lifeAreaId, 9),
    ).toThrow(/UNIQUE/);

    expect(() =>
      insertScore.run(
        '018f0000-0000-7000-8000-00000000062d',
        userId,
        now,
        now,
        '018f0000-0000-7000-8000-0000000006ff',
        5,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0011 (Finanças) sobre banco 0010 com metas e dados de todas as áreas sem perder linha', () => {
    applyMigrationsUpTo(handle, 11);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000700';
    const lifeAreaId = '018f0000-0000-7000-8000-000000000701';
    const pageId = '018f0000-0000-7000-8000-000000000702';
    const tagId = '018f0000-0000-7000-8000-000000000703';
    const fileId = '018f0000-0000-7000-8000-000000000704';
    const calendarId = '018f0000-0000-7000-8000-000000000705';
    const eventId = '018f0000-0000-7000-8000-000000000706';
    const taskId = '018f0000-0000-7000-8000-000000000707';
    const routineId = '018f0000-0000-7000-8000-000000000708';
    const stepId = '018f0000-0000-7000-8000-000000000709';
    const reminderId = '018f0000-0000-7000-8000-00000000070a';
    const habitId = '018f0000-0000-7000-8000-00000000070b';
    const manualGoalId = '018f0000-0000-7000-8000-00000000070c';
    const habitGoalId = '018f0000-0000-7000-8000-00000000070d';
    const milestoneGoalId = '018f0000-0000-7000-8000-00000000070e';
    const calendarAccountId = '018f0000-0000-7000-8000-00000000070f';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Finanças', 1)`,
      )
      .run(lifeAreaId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Reserva', 'reserva')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1')`,
      )
      .run('018f0000-0000-7000-8000-000000000710', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Casa', 'casa')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-000000000711', userId, now, now, pageId, tagId);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'tema', '"claro"')`,
      )
      .run('018f0000-0000-7000-8000-000000000712', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 100, 'cupom.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000713', userId, now, now, fileId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title, due_date, status, priority, position)
         VALUES (?, ?, ?, ?, 'Pagar conta', '2026-11-15', 'open', 'high', 0)`,
      )
      .run(taskId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000714', userId, now, now, taskId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000715', userId, now, now, routineId, stepId, now);
    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Consulta', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, eventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO notifications (id, user_id, created_at, updated_at, reminder_id, title)
         VALUES (?, ?, ?, ?, ?, 'Consulta')`,
      )
      .run('018f0000-0000-7000-8000-000000000716', userId, now, now, reminderId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000000717', userId, now, now, now + 1000);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'goal', ?, 'Meta criada')`,
      )
      .run('018f0000-0000-7000-8000-000000000718', userId, now, now, manualGoalId);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_accounts (id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(calendarAccountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_mirror_series
           (id, user_id, created_at, updated_at, account_id, calendar_id, google_event_id, summary, reason, rule_text)
         VALUES (?, ?, ?, ?, ?, ?, 'g-1', 'Alongar', 'unsupported_parts', 'FREQ=DAILY;X=1')`,
      )
      .run('018f0000-0000-7000-8000-000000000719', userId, now, now, calendarAccountId, calendarId);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-00000000071a', userId, now, now, habitId);
    const insertGoal = handle.sqlite.prepare(
      `INSERT INTO goals
         (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value, target_value,
          source, habit_id, habit_metric, start_day, due_day, page_id, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertGoal.run(
      manualGoalId,
      userId,
      now,
      now,
      'Ler 600 páginas',
      lifeAreaId,
      'numeric',
      'páginas',
      0,
      600,
      'manual',
      null,
      null,
      '2026-01-01',
      '2026-12-31',
      pageId,
      0,
      3,
    );
    insertGoal.run(
      habitGoalId,
      userId,
      now,
      now,
      'Beber 2 L por dia',
      null,
      'numeric',
      'ml',
      0,
      2000,
      'habit',
      habitId,
      'sum',
      '2026-01-01',
      null,
      null,
      1,
      2,
    );
    insertGoal.run(
      milestoneGoalId,
      userId,
      now,
      now,
      'Mudança de casa',
      null,
      'milestones',
      null,
      null,
      null,
      'manual',
      null,
      null,
      '2026-02-01',
      null,
      null,
      2,
      1,
    );
    const insertCheckin = handle.sqlite.prepare(
      `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertCheckin.run(
      '018f0000-0000-7000-8000-00000000071b',
      userId,
      now,
      now,
      manualGoalId,
      '2026-11-10',
      20,
      'de manhã',
    );
    insertCheckin.run(
      '018f0000-0000-7000-8000-00000000071c',
      userId,
      now,
      now,
      manualGoalId,
      '2026-11-11',
      15,
      null,
    );
    insertCheckin.run(
      '018f0000-0000-7000-8000-00000000071d',
      userId,
      now,
      now,
      habitGoalId,
      '2026-11-12',
      2200,
      null,
    );
    const insertMilestone = handle.sqlite.prepare(
      `INSERT INTO goal_milestones (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertMilestone.run(
      '018f0000-0000-7000-8000-00000000071e',
      userId,
      now,
      now,
      milestoneGoalId,
      'Contrato assinado',
      '2026-03-01',
      now,
      0,
    );
    insertMilestone.run(
      '018f0000-0000-7000-8000-00000000071f',
      userId,
      now,
      now,
      milestoneGoalId,
      'Mudança feita',
      null,
      null,
      1,
    );
    handle.sqlite
      .prepare(
        `INSERT INTO life_wheel_scores (id, user_id, created_at, updated_at, month, life_area_id, score)
         VALUES (?, ?, ?, ?, '2026-11', ?, 7)`,
      )
      .run('018f0000-0000-7000-8000-000000000720', userId, now, now, lifeAreaId);

    const populated = [
      'users',
      'life_areas',
      'pages',
      'page_contents',
      'tags',
      'links',
      'settings',
      'files',
      'attachments',
      'calendars',
      'events',
      'tasks',
      'task_completions',
      'routines',
      'routine_steps',
      'routine_checks',
      'reminders',
      'notifications',
      'jobs',
      'activity_log',
      'calendar_accounts',
      'calendar_mirror_series',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'life_wheel_scores',
    ];
    const countsBefore = new Map(populated.map((table) => [table, countRows(handle, table)]));
    const goalsBefore = handle.sqlite
      .prepare(
        `SELECT id, title, source, habit_id, habit_metric, start_day, due_day, position, revision
           FROM goals ORDER BY id`,
      )
      .all();
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 13)).toEqual({ applied: 2 });

    for (const [table, expected] of countsBefore) {
      expect(countRows(handle, table), table).toBe(expected);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const goalsAfter = handle.sqlite
      .prepare(
        `SELECT id, title, source, habit_id, habit_metric, start_day, due_day, position, revision
           FROM goals ORDER BY id`,
      )
      .all();
    expect(goalsAfter).toEqual(goalsBefore);
    expect(
      handle.sqlite.prepare('SELECT finance_metric FROM goals ORDER BY id').pluck().all(),
    ).toEqual([null, null, null]);
    expect(
      handle.sqlite.prepare('SELECT goal_id, day, value FROM goal_checkins ORDER BY id').all(),
    ).toEqual([
      { goal_id: manualGoalId, day: '2026-11-10', value: 20 },
      { goal_id: manualGoalId, day: '2026-11-11', value: 15 },
      { goal_id: habitGoalId, day: '2026-11-12', value: 2200 },
    ]);
    expect(
      handle.sqlite
        .prepare('SELECT id, goal_id, title, done_at FROM goal_milestones ORDER BY position')
        .all(),
    ).toEqual([
      {
        id: '018f0000-0000-7000-8000-00000000071e',
        goal_id: milestoneGoalId,
        title: 'Contrato assinado',
        done_at: now,
      },
      {
        id: '018f0000-0000-7000-8000-00000000071f',
        goal_id: milestoneGoalId,
        title: 'Mudança feita',
        done_at: null,
      },
    ]);

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (name === 'goals') {
        continue;
      }
      expect(tablesAfter.get(name), name).toBe(sql);
      expect(tablesAfter.get(name), name).not.toContain('__new_');
    }
    expect(tablesAfter.get('goals')).toContain('`finance_metric` text');
    expect(tablesAfter.get('goals')).toContain(
      "CHECK(\"source\" in ('manual', 'habit', 'finance'))",
    );
    expect(tablesAfter.get('goals')).not.toContain('__new_');
    for (const index of ['goals_pos_idx', 'goals_habit_idx', 'goals_page_idx']) {
      expect(indexSql(handle, index), index).toContain('WHERE');
    }

    for (const table of [
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'finance_recurrences',
      'finance_budgets',
      'finance_import_batches',
      'finance_budget_alerts',
      'goal_finance_accounts',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const insertSourceGoal = handle.sqlite.prepare(
      `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, source, finance_metric, start_day)
       VALUES (?, ?, ?, ?, 'Reserva', 'numeric', ?, 'balance', '2026-11-18')`,
    );
    expect(() =>
      insertSourceGoal.run('018f0000-0000-7000-8000-000000000721', userId, now, now, 'bogus'),
    ).toThrow(/CHECK/);
    expect(() =>
      insertSourceGoal.run('018f0000-0000-7000-8000-000000000722', userId, now, now, 'finance'),
    ).not.toThrow();

    expect(indexSql(handle, 'finance_transactions_account_idx')).toContain(
      '(`user_id`,`account_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_transfer_idx')).toContain(
      '(`user_id`,`transfer_account_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_category_idx')).toContain(
      '(`user_id`,`category_id`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_statement_idx')).toContain(
      '(`user_id`,`account_id`,`statement_month`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_installment_idx')).toContain(
      '(`user_id`,`installment_group_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_recurrence_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'finance_transactions_recurrence_uq')).toContain(
      '(`recurrence_id`,`occurrence_day`) WHERE "recurrence_id" is not null and "occurrence_day" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_external_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'finance_transactions_external_uq')).toContain(
      '(`account_id`,`external_id`) WHERE "external_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_budgets_month_uq')).toContain(
      'WHERE "month" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_budgets_default_uq')).toContain(
      'WHERE "month" is null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_budget_alerts_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'goal_finance_accounts_uq')).toContain(
      '(`user_id`,`goal_id`,`account_id`) WHERE "deleted_at" is null',
    );
  });

  it('aplica 0012 (índices da lista) sobre banco 0011 com dados e o plano usa os dois índices', () => {
    applyMigrationsUpTo(handle, 12);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000900';
    const accountId = '018f0000-0000-7000-8000-000000000901';
    const categoryId = '018f0000-0000-7000-8000-000000000902';
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories
           (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Mercado', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    const insertTransaction = handle.sqlite.prepare(
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 50000)
       INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
          description, status, auto_clear, revision)
       SELECT '018f0000-0000-7000-8000-0000000009' || printf('%04d', x), ?, ?, ?,
              case when x % 5 = 0 then 'income' else 'expense' end,
              date('2021-01-01', '+' || (x % 1800) || ' days'), 1000 + x, ?, ?, 'Feira',
              'cleared', 0, 1
         FROM n`,
    );
    insertTransaction.run(userId, now, now, accountId, categoryId);

    const tablesBefore = tableSqlMap(handle);
    expect(migrateUpTo(handle, 13).applied).toBe(1);
    expect(tableSqlMap(handle)).toEqual(tablesBefore);
    expect(countRows(handle, 'finance_transactions')).toBe(50_000);

    expect(indexSql(handle, 'finance_transactions_list_idx')).toContain(
      '(`user_id`,`day`,`created_at`,`id`,`kind`,`status`,`amount_cents`,`account_id`,`transfer_account_id`) WHERE "deleted_at" is null',
    );

    const plan = (sql: string, ...params: (string | number)[]): string =>
      handle.sqlite
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...params)
        .map((row) =>
          String(typeof row === 'object' && row !== null ? Reflect.get(row, 'detail') : ''),
        )
        .join(' | ');

    const totalsPlan = plan(
      `SELECT coalesce(sum(case when kind = 'income' then amount_cents else 0 end), 0),
              coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0)
         FROM finance_transactions
        WHERE user_id = ? AND deleted_at IS NULL AND day >= ? AND day <= ?`,
      userId,
      '2026-01-01',
      '2026-12-31',
    );
    expect(totalsPlan).toContain('finance_transactions_list_idx');
    const pagePlan = plan(
      `SELECT * FROM finance_transactions
        WHERE user_id = ? AND deleted_at IS NULL AND day >= ? AND day <= ?
        ORDER BY day DESC, created_at DESC, id DESC
        LIMIT 51`,
      userId,
      '2026-01-01',
      '2026-12-31',
    );
    expect(pagePlan).toContain('finance_transactions_list_idx');
    expect(pagePlan).not.toContain('TEMP B-TREE');
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0013 (Projetos) sobre banco 0012 com dados de todas as áreas sem perder linha', () => {
    applyMigrationsUpTo(handle, 13);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000001000';
    const lifeAreaId = '018f0000-0000-7000-8000-000000001001';
    const fileId = '018f0000-0000-7000-8000-000000001002';
    const pageId = '018f0000-0000-7000-8000-000000001003';
    const tagId = '018f0000-0000-7000-8000-000000001004';
    const calendarId = '018f0000-0000-7000-8000-000000001005';
    const localEventId = '018f0000-0000-7000-8000-000000001006';
    const googleEventId = '018f0000-0000-7000-8000-000000001007';
    const parentTaskId = '018f0000-0000-7000-8000-000000001008';
    const childTaskId = '018f0000-0000-7000-8000-000000001009';
    const recurringTaskId = '018f0000-0000-7000-8000-00000000100a';
    const routineId = '018f0000-0000-7000-8000-00000000100b';
    const stepId = '018f0000-0000-7000-8000-00000000100c';
    const habitId = '018f0000-0000-7000-8000-00000000100d';
    const manualGoalId = '018f0000-0000-7000-8000-00000000100e';
    const habitGoalId = '018f0000-0000-7000-8000-00000000100f';
    const financeGoalId = '018f0000-0000-7000-8000-000000001010';
    const accountId = '018f0000-0000-7000-8000-000000001011';
    const categoryId = '018f0000-0000-7000-8000-000000001012';
    const transactionId = '018f0000-0000-7000-8000-000000001013';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Casa', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 120, 'capa.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id, is_favorite)
         VALUES (?, ?, ?, ?, 'Reforma', 'reforma', ?, 1)`,
      )
      .run(pageId, userId, now, now, fileId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 2)`,
      )
      .run('018f0000-0000-7000-8000-000000001014', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type, revision, size)
         VALUES (?, ?, ?, ?, ?, 'Reforma', '{"type":"doc"}', 'auto', 'user', 1, 5)`,
      )
      .run('018f0000-0000-7000-8000-000000001015', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001016', userId, now, now, fileId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Casa', 'casa')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001017', userId, now, now, tagId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-000000001018', userId, now, now, pageId, tagId);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(localEventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone,
            origin, google_event_id)
         VALUES (?, ?, ?, ?, ?, 'Do Google', ?, ?, 'America/Sao_Paulo', 'google', 'g-1')`,
      )
      .run(googleEventId, userId, now, now, calendarId, now + 10, now + 20);

    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, due_date, status, priority, position, revision,
            due_key, priority_rank)
         VALUES (?, ?, ?, ?, 'Pintar', '2026-11-20', 'done', 'high', 0, 4, ?, 3)`,
      )
      .run(parentTaskId, userId, now, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, status, parent_id, position, revision,
            due_key, priority_rank)
         VALUES (?, ?, ?, ?, 'Comprar tinta', 'open', ?, 0, 2, 8000000000000000, 0)`,
      )
      .run(childTaskId, userId, now, now, parentTaskId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, status, rrule, position, revision,
            due_key, priority_rank)
         VALUES (?, ?, ?, ?, 'Revisar', 'open', 'FREQ=WEEKLY;BYDAY=MO', 1, 1, 8000000000000000, 0)`,
      )
      .run(recurringTaskId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001019', userId, now, now, parentTaskId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000101a', userId, now, now, recurringTaskId, now, now);

    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks
           (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000101b', userId, now, now, routineId, stepId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-00000000101c', userId, now, now, habitId);
    const insertGoal = handle.sqlite.prepare(
      `INSERT INTO goals
         (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value,
          target_value, source, habit_id, habit_metric, finance_metric, start_day, due_day,
          page_id, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertGoal.run(
      manualGoalId,
      userId,
      now,
      now,
      'Ler 600 páginas',
      lifeAreaId,
      'numeric',
      'páginas',
      0,
      600,
      'manual',
      null,
      null,
      null,
      '2026-01-01',
      '2026-12-31',
      pageId,
      0,
      3,
    );
    insertGoal.run(
      habitGoalId,
      userId,
      now,
      now,
      'Beber 2 L por dia',
      null,
      'numeric',
      'ml',
      0,
      2000,
      'habit',
      habitId,
      'sum',
      null,
      '2026-01-01',
      null,
      null,
      1,
      2,
    );
    insertGoal.run(
      financeGoalId,
      userId,
      now,
      now,
      'Reserva',
      null,
      'numeric',
      'R$',
      0,
      5000,
      'finance',
      null,
      null,
      'balance',
      '2026-01-01',
      null,
      null,
      2,
      1,
    );
    handle.sqlite
      .prepare(
        `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
         VALUES (?, ?, ?, ?, ?, '2026-11-10', 20, 'de manhã')`,
      )
      .run('018f0000-0000-7000-8000-00000000101d', userId, now, now, manualGoalId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_milestones
           (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
         VALUES (?, ?, ?, ?, ?, 'Primeiro capítulo', '2026-03-01', ?, 0)`,
      )
      .run('018f0000-0000-7000-8000-00000000101e', userId, now, now, manualGoalId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Mercado', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000101f', userId, now, now, financeGoalId, accountId);

    const populated = [
      'users',
      'life_areas',
      'files',
      'pages',
      'page_contents',
      'page_versions',
      'attachments',
      'tags',
      'taggings',
      'links',
      'calendars',
      'events',
      'tasks',
      'task_completions',
      'routines',
      'routine_steps',
      'routine_checks',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'goal_finance_accounts',
    ];
    const countsBefore = new Map(populated.map((table) => [table, countRows(handle, table)]));
    const tasksBefore = handle.sqlite
      .prepare(
        `SELECT id, title, status, parent_id, position, due_key, priority_rank, revision
           FROM tasks ORDER BY id`,
      )
      .all();
    const completionsBefore = handle.sqlite
      .prepare('SELECT id, task_id, occurrence_at, completed_at FROM task_completions ORDER BY id')
      .all();
    const goalsBefore = handle.sqlite
      .prepare(
        `SELECT id, title, source, habit_id, habit_metric, finance_metric, start_day, due_day,
                position, revision
           FROM goals ORDER BY id`,
      )
      .all();
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 14)).toEqual({ applied: 1 });

    for (const [table, expected] of countsBefore) {
      expect(countRows(handle, table), table).toBe(expected);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, title, status, parent_id, position, due_key, priority_rank, revision
             FROM tasks ORDER BY id`,
        )
        .all(),
    ).toEqual(tasksBefore);
    expect(handle.sqlite.prepare('SELECT milestone_id FROM tasks').pluck().all()).toEqual([
      null,
      null,
      null,
    ]);
    expect(handle.sqlite.prepare('SELECT project_id FROM tasks').pluck().all()).toEqual([
      null,
      null,
      null,
    ]);
    expect(
      handle.sqlite
        .prepare(
          'SELECT id, task_id, occurrence_at, completed_at FROM task_completions ORDER BY id',
        )
        .all(),
    ).toEqual(completionsBefore);

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, title, source, habit_id, habit_metric, finance_metric, start_day, due_day,
                  position, revision
             FROM goals ORDER BY id`,
        )
        .all(),
    ).toEqual(goalsBefore);
    expect(handle.sqlite.prepare('SELECT project_id FROM goals').pluck().all()).toEqual([
      null,
      null,
      null,
    ]);
    expect(countRows(handle, 'goal_finance_accounts')).toBe(1);
    expect(handle.sqlite.prepare('SELECT goal_id FROM goal_finance_accounts').pluck().get()).toBe(
      financeGoalId,
    );

    expect(handle.sqlite.prepare('SELECT cupola_id FROM pages').pluck().all()).toEqual([null]);
    expect(
      handle.sqlite.prepare('SELECT task_id, task_occurrence_at FROM events ORDER BY id').all(),
    ).toEqual([
      { task_id: null, task_occurrence_at: null },
      { task_id: null, task_occurrence_at: null },
    ]);

    const cupolaId = String(handle.sqlite.prepare('SELECT id FROM cupolas').pluck().get());
    expect(
      handle.sqlite.prepare('SELECT id, user_id, name, is_personal, revision FROM cupolas').all(),
    ).toEqual([{ id: cupolaId, user_id: userId, name: 'Pessoal', is_personal: 1, revision: 1 }]);
    expect(cupolaId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(
      handle.sqlite.prepare('SELECT user_id, cupola_id, role, revision FROM cupola_members').all(),
    ).toEqual([{ user_id: userId, cupola_id: cupolaId, role: 'owner', revision: 1 }]);
    expect(
      handle.sqlite
        .prepare(
          `SELECT cupola_id, name, kind, palette, position, revision FROM project_statuses
            ORDER BY position`,
        )
        .all(),
    ).toEqual([
      {
        cupola_id: cupolaId,
        name: 'Ideia',
        kind: 'not_started',
        palette: 'blue',
        position: 0,
        revision: 1,
      },
      {
        cupola_id: cupolaId,
        name: 'Planejado',
        kind: 'not_started',
        palette: 'violet',
        position: 1,
        revision: 1,
      },
      {
        cupola_id: cupolaId,
        name: 'Em andamento',
        kind: 'active',
        palette: 'amber',
        position: 2,
        revision: 1,
      },
      {
        cupola_id: cupolaId,
        name: 'Pausado',
        kind: 'paused',
        palette: 'orange',
        position: 3,
        revision: 1,
      },
      {
        cupola_id: cupolaId,
        name: 'Concluído',
        kind: 'done',
        palette: 'green',
        position: 4,
        revision: 1,
      },
      {
        cupola_id: cupolaId,
        name: 'Cancelado',
        kind: 'cancelled',
        palette: 'red',
        position: 5,
        revision: 1,
      },
    ]);
    for (const statusId of handle.sqlite.prepare('SELECT id FROM project_statuses').pluck().all()) {
      expect(String(statusId)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (['tasks', 'goals', 'pages', 'events'].includes(name)) {
        continue;
      }
      expect(tablesAfter.get(name), name).toBe(sql);
    }
    const rebuilt = ['tasks', 'goals'];
    for (const table of rebuilt) {
      expect(tablesAfter.get(table), table).toBeDefined();
      expect(tablesAfter.get(table), table).not.toContain('__new_');
    }
    expect(tablesAfter.get('tasks')).toContain('`milestone_id` text');
    expect(tablesAfter.get('tasks')).toContain('REFERENCES `projects`(`id`)');
    expect(tablesAfter.get('tasks')).toContain('REFERENCES `project_milestones`(`id`)');
    expect(tablesAfter.get('goals')).toContain('`project_id` text');
    expect(tablesAfter.get('goals')).toContain(
      "CHECK(\"source\" in ('manual', 'habit', 'finance', 'project'))",
    );
    expect(tablesAfter.get('pages')).toContain('`cupola_id` text');
    expect(tablesAfter.get('events')).toContain('`task_id` text');
    expect(tablesAfter.get('events')).toContain('`task_occurrence_at` integer');

    expect(indexSql(handle, 'cupolas_personal_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'cupolas_personal_uq')).toContain(
      'WHERE "is_personal" = 1 and "deleted_at" is null',
    );
    expect(indexSql(handle, 'cupola_members_owner_uq')).toContain(
      'WHERE "role" = \'owner\' and "deleted_at" is null',
    );
    expect(indexSql(handle, 'project_statuses_name_uq')).toContain('"name" collate nocase');
    expect(indexSql(handle, 'projects_page_uq')).toContain(
      'WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'tasks_project_order_idx')).toContain(
      '(`project_id`,`milestone_id`,`position`,`id`) WHERE "project_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'events_task_idx')).toContain(
      '(`user_id`,`task_id`) WHERE "task_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'pages_cupola_idx')).toContain(
      '(`cupola_id`,`updated_at`) WHERE "cupola_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'goals_project_idx')).toContain(
      '(`user_id`,`project_id`) WHERE "project_id" is not null and "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const insertSourceGoal = handle.sqlite.prepare(
      `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, source, start_day)
       VALUES (?, ?, ?, ?, 'Tarefas', 'numeric', ?, '2026-11-19')`,
    );
    expect(() =>
      insertSourceGoal.run('018f0000-0000-7000-8000-000000001020', userId, now, now, 'bogus'),
    ).toThrow(/CHECK/);
    expect(() =>
      insertSourceGoal.run('018f0000-0000-7000-8000-000000001021', userId, now, now, 'project'),
    ).not.toThrow();
  });

  it('aplica 0014 (Pessoas) sobre banco 0013 com dados de todas as áreas sem perder linha', () => {
    applyMigrationsUpTo(handle, 14);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000001100';
    const lifeAreaId = '018f0000-0000-7000-8000-000000001101';
    const fileId = '018f0000-0000-7000-8000-000000001102';
    const pageId = '018f0000-0000-7000-8000-000000001103';
    const childPageId = '018f0000-0000-7000-8000-000000001104';
    const tagId = '018f0000-0000-7000-8000-000000001105';
    const calendarId = '018f0000-0000-7000-8000-000000001106';
    const localEventId = '018f0000-0000-7000-8000-000000001107';
    const googleEventId = '018f0000-0000-7000-8000-000000001108';
    const parentTaskId = '018f0000-0000-7000-8000-000000001109';
    const childTaskId = '018f0000-0000-7000-8000-00000000110a';
    const routineId = '018f0000-0000-7000-8000-00000000110b';
    const stepId = '018f0000-0000-7000-8000-00000000110c';
    const habitId = '018f0000-0000-7000-8000-00000000110d';
    const goalId = '018f0000-0000-7000-8000-00000000110e';
    const financeAccountId = '018f0000-0000-7000-8000-00000000110f';
    const categoryId = '018f0000-0000-7000-8000-000000001110';
    const projectId = '018f0000-0000-7000-8000-000000001111';
    const milestoneId = '018f0000-0000-7000-8000-000000001112';
    const reminderId = '018f0000-0000-7000-8000-000000001113';
    const calendarAccountId = '018f0000-0000-7000-8000-000000001114';
    const otherUserId = '018f0000-0000-7000-8000-000000001128';
    const deletedUserId = '018f0000-0000-7000-8000-000000001129';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Outra', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(otherUserId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
         VALUES (?, ?, ?, ?, 'Excluída', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(deletedUserId, now, now, now - 1);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Casa', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 120, 'capa.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id)
         VALUES (?, ?, ?, ?, 'Reforma', 'reforma', ?)`,
      )
      .run(pageId, userId, now, now, fileId);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key, parent_id)
         VALUES (?, ?, ?, ?, 'Cozinha', 'cozinha', ?)`,
      )
      .run(childPageId, userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes, content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 2)`,
      )
      .run('018f0000-0000-7000-8000-000000001115', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type, revision, size)
         VALUES (?, ?, ?, ?, ?, 'Reforma', '{"type":"doc"}', 'auto', 'user', 1, 5)`,
      )
      .run('018f0000-0000-7000-8000-000000001116', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001117', userId, now, now, fileId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Casa', 'casa')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001118', userId, now, now, tagId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id, relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'page', ?, 'mentions')`,
      )
      .run('018f0000-0000-7000-8000-000000001119', userId, now, now, pageId, childPageId);

    const cupolaId = seedPersonalCupola(handle, { userId, now });
    const statusId = String(
      handle.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id,
            remind_enabled, manual_progress, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Reforma da cozinha', 'amber', ?, 1, 40, 2)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO project_milestones
           (id, user_id, created_at, updated_at, project_id, title, day, revision)
         VALUES (?, ?, ?, ?, ?, 'Demolição', '2026-12-01', 3)`,
      )
      .run(milestoneId, userId, now, now, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO project_member_areas
           (id, user_id, created_at, updated_at, project_id, life_area_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000111a', userId, now, now, projectId, lifeAreaId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, due_date, status, priority, position, revision,
            due_key, priority_rank, project_id, milestone_id)
         VALUES (?, ?, ?, ?, 'Pintar', '2026-11-20', 'done', 'high', 0, 4, ?, 3, ?, ?)`,
      )
      .run(parentTaskId, userId, now, now, now, projectId, milestoneId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, status, parent_id, position, revision,
            due_key, priority_rank, project_id)
         VALUES (?, ?, ?, ?, 'Comprar tinta', 'open', ?, 0, 2, 8000000000000000, 0, ?)`,
      )
      .run(childTaskId, userId, now, now, parentTaskId, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000111b', userId, now, now, parentTaskId, now, now);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone, task_id)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo', ?)`,
      )
      .run(
        localEventId,
        userId,
        now,
        now,
        calendarId,
        now + 3_600_000,
        now + 7_200_000,
        parentTaskId,
      );
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone,
            origin, google_event_id)
         VALUES (?, ?, ?, ?, ?, 'Do Google', ?, ?, 'America/Sao_Paulo', 'google', 'g-1')`,
      )
      .run(googleEventId, userId, now, now, calendarId, now + 10, now + 20);
    handle.sqlite
      .prepare(
        `INSERT INTO event_exceptions
           (id, user_id, created_at, updated_at, event_id, recurrence_at, kind, title)
         VALUES (?, ?, ?, ?, ?, ?, 'override', 'Outro')`,
      )
      .run('018f0000-0000-7000-8000-00000000111c', userId, now, now, localEventId, now + 3_600_000);

    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week, position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks
           (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000111d', userId, now, now, routineId, stepId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-00000000111e', userId, now, now, habitId);
    handle.sqlite
      .prepare(
        `INSERT INTO goals
           (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value,
            target_value, source, habit_id, habit_metric, start_day, due_day, page_id, position, revision)
         VALUES (?, ?, ?, ?, 'Ler 600 páginas', ?, 'numeric', 'páginas', 0, 600, 'habit', ?, 'sum',
                 '2026-01-01', '2026-12-31', ?, 0, 3)`,
      )
      .run(goalId, userId, now, now, lifeAreaId, habitId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
         VALUES (?, ?, ?, ?, ?, '2026-11-10', 20, 'de manhã')`,
      )
      .run('018f0000-0000-7000-8000-00000000111f', userId, now, now, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_milestones
           (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
         VALUES (?, ?, ?, ?, ?, 'Primeiro capítulo', '2026-03-01', ?, 0)`,
      )
      .run('018f0000-0000-7000-8000-000000001120', userId, now, now, goalId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(financeAccountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Mercado', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 2)`,
      )
      .run('018f0000-0000-7000-8000-000000001121', userId, now, now, financeAccountId, categoryId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000001122', userId, now, now, goalId, financeAccountId);

    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title, due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Consulta', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, localEventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO notifications (id, user_id, created_at, updated_at, reminder_id, title)
         VALUES (?, ?, ?, ?, ?, 'Consulta')`,
      )
      .run('018f0000-0000-7000-8000-000000001123', userId, now, now, reminderId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000001124', userId, now, now, now + 1000);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'event', ?, 'Evento criado')`,
      )
      .run('018f0000-0000-7000-8000-000000001125', userId, now, now, localEventId);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'tema', '"escuro"')`,
      )
      .run('018f0000-0000-7000-8000-000000001126', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_accounts (id, user_id, created_at, updated_at)
         VALUES (?, ?, ?, ?)`,
      )
      .run(calendarAccountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_mirror_series
           (id, user_id, created_at, updated_at, account_id, calendar_id, google_event_id, summary, reason, rule_text)
         VALUES (?, ?, ?, ?, ?, ?, 'g-2', 'Alongar', 'unsupported_parts', 'FREQ=DAILY;X=1')`,
      )
      .run('018f0000-0000-7000-8000-000000001127', userId, now, now, calendarAccountId, calendarId);

    const populated = [
      'users',
      'life_areas',
      'files',
      'pages',
      'page_contents',
      'page_versions',
      'attachments',
      'tags',
      'taggings',
      'links',
      'cupolas',
      'cupola_members',
      'project_statuses',
      'projects',
      'project_milestones',
      'project_member_areas',
      'calendars',
      'events',
      'event_exceptions',
      'tasks',
      'task_completions',
      'routines',
      'routine_steps',
      'routine_checks',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'goal_finance_accounts',
      'reminders',
      'notifications',
      'jobs',
      'activity_log',
      'settings',
      'calendar_accounts',
      'calendar_mirror_series',
    ];
    const countsBefore = new Map(populated.map((table) => [table, countRows(handle, table)]));
    const projectsBefore = handle.sqlite
      .prepare(
        `SELECT id, revision, status_id, page_id, manual_progress, updated_at
           FROM projects ORDER BY id`,
      )
      .all();
    const tasksBefore = handle.sqlite
      .prepare(
        `SELECT id, revision, project_id, milestone_id, parent_id, updated_at FROM tasks ORDER BY id`,
      )
      .all();
    const eventsBefore = handle.sqlite
      .prepare('SELECT id, revision, task_id, calendar_id, updated_at FROM events ORDER BY id')
      .all();
    const goalsBefore = handle.sqlite
      .prepare('SELECT id, revision, habit_id, page_id, life_area_id, updated_at FROM goals')
      .all();
    const pagesBefore = handle.sqlite
      .prepare('SELECT id, parent_id, cover_file_id FROM pages ORDER BY id')
      .all();
    const linksBefore = handle.sqlite
      .prepare('SELECT id, source_id, target_id, relation, updated_at FROM links')
      .all();
    const remindersBefore = handle.sqlite
      .prepare('SELECT id, entity_id, occurrence_at, status, updated_at FROM reminders')
      .all();
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 15)).toEqual({ applied: 1 });

    for (const [table, expected] of countsBefore) {
      expect(countRows(handle, table), table).toBe(expected);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    expect(
      handle.sqlite
        .prepare(
          `SELECT id, revision, status_id, page_id, manual_progress, updated_at
             FROM projects ORDER BY id`,
        )
        .all(),
    ).toEqual(projectsBefore);
    expect(
      handle.sqlite
        .prepare(
          `SELECT id, revision, project_id, milestone_id, parent_id, updated_at FROM tasks ORDER BY id`,
        )
        .all(),
    ).toEqual(tasksBefore);
    expect(
      handle.sqlite
        .prepare('SELECT id, revision, task_id, calendar_id, updated_at FROM events ORDER BY id')
        .all(),
    ).toEqual(eventsBefore);
    expect(
      handle.sqlite
        .prepare('SELECT id, revision, habit_id, page_id, life_area_id, updated_at FROM goals')
        .all(),
    ).toEqual(goalsBefore);
    expect(
      handle.sqlite.prepare('SELECT id, parent_id, cover_file_id FROM pages ORDER BY id').all(),
    ).toEqual(pagesBefore);
    expect(
      handle.sqlite
        .prepare('SELECT id, source_id, target_id, relation, updated_at FROM links')
        .all(),
    ).toEqual(linksBefore);
    expect(
      handle.sqlite
        .prepare('SELECT id, entity_id, occurrence_at, status, updated_at FROM reminders')
        .all(),
    ).toEqual(remindersBefore);

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      expect(tablesAfter.get(name), name).toBe(sql);
      expect(tablesAfter.get(name), name).not.toContain('__new_');
    }

    for (const table of [
      'people',
      'person_circles',
      'person_interactions',
      'person_dates',
      'person_emails',
      'person_phones',
      'person_links',
      'event_people',
      'task_people',
      'person_import_batches',
    ]) {
      expect(countRows(handle, table), table).toBe(0);
    }

    expect(
      handle.sqlite
        .prepare(
          `SELECT user_id, name, name_key, palette, position, revision
             FROM circles WHERE user_id = ? ORDER BY position`,
        )
        .all(userId),
    ).toEqual([
      {
        user_id: userId,
        name: 'Família',
        name_key: 'familia',
        palette: 'magenta',
        position: 0,
        revision: 1,
      },
      {
        user_id: userId,
        name: 'Amigos',
        name_key: 'amigos',
        palette: 'teal',
        position: 1,
        revision: 1,
      },
      {
        user_id: userId,
        name: 'Trabalho',
        name_key: 'trabalho',
        palette: 'blue',
        position: 2,
        revision: 1,
      },
      {
        user_id: userId,
        name: 'Conhecidos',
        name_key: 'conhecidos',
        palette: 'amber',
        position: 3,
        revision: 1,
      },
    ]);
    for (const id of handle.sqlite.prepare('SELECT id FROM circles').pluck().all()) {
      expect(String(id)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM circles WHERE user_id = ?')
        .pluck()
        .get(otherUserId),
    ).toBe(4);
    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM circles WHERE user_id = ?')
        .pluck()
        .get(deletedUserId),
    ).toBe(0);
    expect(countRows(handle, 'circles')).toBe(8);

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('pessoas: a semente dos círculos nasce uma vez por usuário e o círculo apagado não volta', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Semente');
    const otherUserId = insertUser(handle, 'Outro');

    expect(ensureDefaultCircles(handle, { userId, now })).toHaveLength(4);
    expect(ensureDefaultCircles(handle, { userId, now: now + 1 })).toEqual([]);
    expect(countRows(handle, 'circles')).toBe(4);

    expect(
      handle.sqlite
        .prepare(
          `SELECT name, name_key, palette, position, revision
             FROM circles WHERE user_id = ? ORDER BY position`,
        )
        .all(userId),
    ).toEqual([
      { name: 'Família', name_key: 'familia', palette: 'magenta', position: 0, revision: 1 },
      { name: 'Amigos', name_key: 'amigos', palette: 'teal', position: 1, revision: 1 },
      { name: 'Trabalho', name_key: 'trabalho', palette: 'blue', position: 2, revision: 1 },
      { name: 'Conhecidos', name_key: 'conhecidos', palette: 'amber', position: 3, revision: 1 },
    ]);

    expect(ensureDefaultCircles(handle, { userId: otherUserId, now })).toHaveLength(4);
    expect(countRows(handle, 'circles')).toBe(8);

    handle.sqlite
      .prepare('UPDATE circles SET deleted_at = ? WHERE user_id = ? AND name_key = ?')
      .run(now + 2, userId, 'amigos');
    expect(ensureDefaultCircles(handle, { userId, now: now + 3 })).toEqual([]);
    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM circles WHERE user_id = ? AND deleted_at is null')
        .pluck()
        .get(userId),
    ).toBe(3);
    expect(
      handle.sqlite.prepare('SELECT count(*) FROM circles WHERE user_id = ?').pluck().get(userId),
    ).toBe(4);

    expect(migrate(handle)).toEqual({ applied: 0 });
    expect(ensureDefaultCircles(handle, { userId, now: now + 4 })).toEqual([]);
    expect(
      handle.sqlite.prepare('SELECT count(*) FROM circles WHERE user_id = ?').pluck().get(userId),
    ).toBe(4);
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('pessoas: os índices únicos recusam duplicata e liberam depois da exclusão lógica', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Únicos');
    const pageId = '018f0000-0000-7000-8000-000000003001';
    const otherPageId = '018f0000-0000-7000-8000-000000003002';
    const fileId = '018f0000-0000-7000-8000-000000003003';
    const calendarId = '018f0000-0000-7000-8000-000000003004';
    const eventId = '018f0000-0000-7000-8000-000000003005';
    const taskId = '018f0000-0000-7000-8000-000000003006';
    const personId = '018f0000-0000-7000-8000-000000003007';
    const otherPersonId = '018f0000-0000-7000-8000-000000003008';
    const circleId = '018f0000-0000-7000-8000-000000003009';

    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Helena', 'helena')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Tomás', 'tomas')`,
      )
      .run(otherPageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 100, 'helena.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Almoço', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title, status, position)
         VALUES (?, ?, ?, ?, 'Ligar', 'open', 0)`,
      )
      .run(taskId, userId, now, now);

    const insertPerson = handle.sqlite.prepare(
      `INSERT INTO people
         (id, user_id, created_at, updated_at, name, name_key, page_id, photo_file_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertPerson.run(personId, userId, now, now, 'Helena Prado', 'helena prado', pageId, fileId);
    expect(() =>
      insertPerson.run(otherPersonId, userId, now, now, 'Tomás', 'tomas', pageId, null),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertPerson.run(otherPersonId, userId, now, now, 'Tomás', 'tomas', otherPageId, fileId),
    ).toThrow(/UNIQUE/);

    handle.sqlite.prepare('UPDATE people SET deleted_at = ? WHERE id = ?').run(now + 1, personId);
    expect(() =>
      insertPerson.run(otherPersonId, userId, now, now, 'Tomás', 'tomas', pageId, fileId),
    ).not.toThrow();
    handle.sqlite
      .prepare('UPDATE people SET deleted_at = ? WHERE id = ?')
      .run(now + 2, otherPersonId);

    const insertCircle = handle.sqlite.prepare(
      `INSERT INTO circles
         (id, user_id, created_at, updated_at, name, name_key, palette, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertCircle.run(circleId, userId, now, now, 'Trabalho', 'trabalho', 'blue', 0);
    expect(() =>
      insertCircle.run(
        '018f0000-0000-7000-8000-00000000300a',
        userId,
        now,
        now,
        'trabalho',
        'trabalho',
        'teal',
        1,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite.prepare('UPDATE circles SET deleted_at = ? WHERE id = ?').run(now + 3, circleId);
    expect(() =>
      insertCircle.run(
        '018f0000-0000-7000-8000-00000000300a',
        userId,
        now,
        now,
        'TRABALHO',
        'trabalho',
        'teal',
        1,
      ),
    ).not.toThrow();

    const insertMembership = handle.sqlite.prepare(
      `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    insertMembership.run(
      '018f0000-0000-7000-8000-00000000300b',
      userId,
      now,
      now,
      personId,
      circleId,
    );
    expect(() =>
      insertMembership.run(
        '018f0000-0000-7000-8000-00000000300c',
        userId,
        now,
        now,
        personId,
        circleId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE person_circles SET deleted_at = ? WHERE id = ?')
      .run(now + 4, '018f0000-0000-7000-8000-00000000300b');
    expect(() =>
      insertMembership.run(
        '018f0000-0000-7000-8000-00000000300c',
        userId,
        now,
        now,
        personId,
        circleId,
      ),
    ).not.toThrow();

    const insertEventPerson = handle.sqlite.prepare(
      `INSERT INTO event_people (id, user_id, created_at, updated_at, event_id, person_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    insertEventPerson.run(
      '018f0000-0000-7000-8000-00000000300d',
      userId,
      now,
      now,
      eventId,
      personId,
    );
    expect(() =>
      insertEventPerson.run(
        '018f0000-0000-7000-8000-00000000300e',
        userId,
        now,
        now,
        eventId,
        personId,
      ),
    ).toThrow(/UNIQUE/);

    const insertTaskPerson = handle.sqlite.prepare(
      `INSERT INTO task_people (id, user_id, created_at, updated_at, task_id, person_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    insertTaskPerson.run(
      '018f0000-0000-7000-8000-00000000300f',
      userId,
      now,
      now,
      taskId,
      personId,
    );
    expect(() =>
      insertTaskPerson.run(
        '018f0000-0000-7000-8000-000000003010',
        userId,
        now,
        now,
        taskId,
        personId,
      ),
    ).toThrow(/UNIQUE/);

    expect(indexSql(handle, 'people_page_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'people_page_uq')).toContain(
      'WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'people_photo_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'circles_user_name_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'person_circles_uq')).toContain(
      '(`person_id`,`circle_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'event_people_uq')).toContain(
      '(`event_id`,`person_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'task_people_uq')).toContain(
      '(`task_id`,`person_id`) WHERE "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('pessoas: as chaves estrangeiras recusam id inexistente e os CHECK recusam valor fora da faixa', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Chaves');
    const personId = '018f0000-0000-7000-8000-000000004001';
    const circleId = '018f0000-0000-7000-8000-000000004002';
    const missingId = '018f0000-0000-7000-8000-0000000040ff';

    handle.sqlite
      .prepare(
        `INSERT INTO circles
           (id, user_id, created_at, updated_at, name, name_key, palette, position, revision)
         VALUES (?, ?, ?, ?, 'Família', 'familia', 'magenta', 0, 1)`,
      )
      .run(circleId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, revision)
         VALUES (?, ?, ?, ?, 'Helena', 'helena', 1)`,
      )
      .run(personId, userId, now, now);

    const insertPerson = handle.sqlite.prepare(
      `INSERT INTO people
         (id, user_id, created_at, updated_at, name, name_key, photo_file_id, page_id, life_area_id,
          import_batch_id, revision)
       VALUES (?, ?, ?, ?, 'Tomás', 'tomas', ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertPerson.run(
        '018f0000-0000-7000-8000-000000004003',
        userId,
        now,
        now,
        missingId,
        null,
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertPerson.run(
        '018f0000-0000-7000-8000-000000004004',
        userId,
        now,
        now,
        null,
        missingId,
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertPerson.run(
        '018f0000-0000-7000-8000-000000004005',
        userId,
        now,
        now,
        null,
        null,
        missingId,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertPerson.run(
        '018f0000-0000-7000-8000-000000004006',
        userId,
        now,
        now,
        null,
        null,
        null,
        missingId,
      ),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004007', userId, now, now, missingId, circleId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004008', userId, now, now, personId, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO event_people (id, user_id, created_at, updated_at, event_id, person_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004009', userId, now, now, missingId, personId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO task_people (id, user_id, created_at, updated_at, task_id, person_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000400a', userId, now, now, missingId, personId),
    ).toThrow(/FOREIGN KEY/);

    const insertBirth = handle.sqlite.prepare(
      `INSERT INTO people
         (id, user_id, created_at, updated_at, name, name_key, birth_month, birth_day, birth_year,
          remind_days_before, contact_every_days, contact_snoozed_until, revision)
       VALUES (?, ?, ?, ?, 'X', 'x', ?, ?, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-00000000400b',
        userId,
        now,
        now,
        13,
        10,
        null,
        3,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-00000000400c',
        userId,
        now,
        now,
        11,
        32,
        null,
        3,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-00000000400d',
        userId,
        now,
        now,
        11,
        12,
        1700,
        3,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-00000000400e',
        userId,
        now,
        now,
        11,
        null,
        null,
        3,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-00000000400f',
        userId,
        now,
        now,
        11,
        12,
        1992,
        31,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-000000004010',
        userId,
        now,
        now,
        11,
        12,
        1992,
        3,
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-000000004011',
        userId,
        now,
        now,
        11,
        12,
        1992,
        3,
        3651,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-000000004012',
        userId,
        now,
        now,
        11,
        12,
        1992,
        3,
        30,
        '2026-11-1',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBirth.run(
        '018f0000-0000-7000-8000-000000004013',
        userId,
        now,
        now,
        2,
        29,
        1992,
        3,
        30,
        '2026-11-15',
      ),
    ).not.toThrow();

    const insertDate = handle.sqlite.prepare(
      `INSERT INTO person_dates
         (id, user_id, created_at, updated_at, person_id, label, month, day, year, yearly, revision)
       VALUES (?, ?, ?, ?, ?, 'Casamento', ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertDate.run(
        '018f0000-0000-7000-8000-000000004014',
        userId,
        now,
        now,
        personId,
        13,
        1,
        2018,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDate.run(
        '018f0000-0000-7000-8000-000000004015',
        userId,
        now,
        now,
        personId,
        4,
        0,
        2018,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDate.run(
        '018f0000-0000-7000-8000-000000004016',
        userId,
        now,
        now,
        personId,
        5,
        3,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDate.run(
        '018f0000-0000-7000-8000-000000004017',
        userId,
        now,
        now,
        personId,
        5,
        3,
        null,
        1,
      ),
    ).not.toThrow();

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_interactions
             (id, user_id, created_at, updated_at, person_id, kind, occurred_on, summary, revision)
           VALUES (?, ?, ?, ?, ?, 'bogus', '2026-11-15', 'Ligação', 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004018', userId, now, now, personId),
    ).toThrow(/CHECK/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_interactions
             (id, user_id, created_at, updated_at, person_id, kind, occurred_on, summary, revision)
           VALUES (?, ?, ?, ?, ?, 'call', '2026-11-15', 'Ligação', 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004019', userId, now, now, personId),
    ).not.toThrow();

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_emails
             (id, user_id, created_at, updated_at, person_id, label, address, address_key, revision)
           VALUES (?, ?, ?, ?, ?, 'Pessoal', 'helena@exemplo.com', 'helena@exemplo.com', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000401a', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_phones
             (id, user_id, created_at, updated_at, person_id, label, number, number_key, revision)
           VALUES (?, ?, ?, ?, ?, 'Celular', '+55 11 98765-4321', '5511987654321', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000401b', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO person_links
             (id, user_id, created_at, updated_at, person_id, label, url, revision)
           VALUES (?, ?, ?, ?, ?, 'Instagram', 'https://instagram.com/helena', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000401c', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('projetos: únicos parciais, semeadura idempotente e chaves estrangeiras', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle);

    const cupolaId = seedPersonalCupola(handle, { userId, now });
    expect(seedPersonalCupola(handle, { userId, now: now + 1 })).toBe(cupolaId);
    expect(countRows(handle, 'cupolas')).toBe(1);
    expect(countRows(handle, 'cupola_members')).toBe(1);
    expect(countRows(handle, 'project_statuses')).toBe(6);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO cupolas (id, user_id, created_at, updated_at, name, is_personal, revision)
           VALUES (?, ?, ?, ?, 'Outra', 1, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000002000', userId, now, now),
    ).toThrow(/UNIQUE/);

    const insertMember = handle.sqlite.prepare(
      `INSERT INTO cupola_members (id, user_id, created_at, updated_at, cupola_id, role, revision)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertMember.run('018f0000-0000-7000-8000-000000002001', userId, now, now, cupolaId, 'owner'),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertMember.run(
        '018f0000-0000-7000-8000-000000002002',
        userId,
        now,
        now,
        cupolaId,
        'viewer',
      ),
    ).toThrow(/UNIQUE/);

    const statusId = String(
      handle.sqlite.prepare('SELECT id FROM project_statuses WHERE position = 0').pluck().get(),
    );
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO project_statuses
             (id, user_id, created_at, updated_at, cupola_id, name, kind, palette, position, revision)
           VALUES (?, ?, ?, ?, ?, 'ideia', 'not_started', 'blue', 99, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000002003', userId, now, now, cupolaId),
    ).toThrow(/UNIQUE/);

    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Reforma', 'reforma')`,
      )
      .run('018f0000-0000-7000-8000-000000002004', userId, now, now);
    const insertProject = handle.sqlite.prepare(
      `INSERT INTO projects
         (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'amber', ?, 1)`,
    );
    insertProject.run(
      '018f0000-0000-7000-8000-000000002005',
      userId,
      now,
      now,
      cupolaId,
      statusId,
      'Cozinha',
      '018f0000-0000-7000-8000-000000002004',
    );
    expect(() =>
      insertProject.run(
        '018f0000-0000-7000-8000-000000002006',
        userId,
        now,
        now,
        cupolaId,
        statusId,
        'Banheiro',
        '018f0000-0000-7000-8000-000000002004',
      ),
    ).toThrow(/UNIQUE/);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run('018f0000-0000-7000-8000-000000002007', userId, now, now);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO tasks (id, user_id, created_at, updated_at, title, project_id)
           VALUES (?, ?, ?, ?, 'Órfã', ?)`,
        )
        .run(
          '018f0000-0000-7000-8000-000000002008',
          userId,
          now,
          now,
          '018f0000-0000-7000-8000-0000000020ff',
        ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO events
             (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone, task_id)
           VALUES (?, ?, ?, ?, ?, 'Bloco', ?, ?, 'America/Sao_Paulo', ?)`,
        )
        .run(
          '018f0000-0000-7000-8000-000000002009',
          userId,
          now,
          now,
          '018f0000-0000-7000-8000-000000002007',
          now,
          now + 1_800_000,
          '018f0000-0000-7000-8000-0000000020ff',
        ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key, cupola_id)
           VALUES (?, ?, ?, ?, 'Nota', 'nota', ?)`,
        )
        .run(
          '018f0000-0000-7000-8000-00000000200a',
          userId,
          now,
          now,
          '018f0000-0000-7000-8000-0000000020ff',
        ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO project_member_areas
             (id, user_id, created_at, updated_at, project_id, life_area_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(
          '018f0000-0000-7000-8000-00000000200b',
          userId,
          now,
          now,
          '018f0000-0000-7000-8000-000000002005',
          '018f0000-0000-7000-8000-0000000020ff',
        ),
    ).toThrow(/FOREIGN KEY/);

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('recusa valor inválido nas tabelas de finanças e mantém os únicos parciais', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000000800';
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Pessoa', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);

    const insertAccount = handle.sqlite.prepare(
      `INSERT INTO finance_accounts
         (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color,
          closing_day, due_day, credit_limit_cents)
       VALUES (?, ?, ?, ?, ?, ?, ?, '2026-01-01', '#5b7f6a', ?, ?, ?)`,
    );
    const checkingId = '018f0000-0000-7000-8000-000000000801';
    expect(() =>
      insertAccount.run(
        '018f0000-0000-7000-8000-000000000802',
        userId,
        now,
        now,
        'Carteira',
        'bogus',
        0,
        null,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertAccount.run(
        '018f0000-0000-7000-8000-000000000803',
        userId,
        now,
        now,
        'Corrente',
        'checking',
        0,
        29,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertAccount.run(
        '018f0000-0000-7000-8000-000000000804',
        userId,
        now,
        now,
        'Corrente',
        'checking',
        0,
        null,
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertAccount.run(
        '018f0000-0000-7000-8000-000000000805',
        userId,
        now,
        now,
        'Visa',
        'credit_card',
        0,
        3,
        10,
        -1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertAccount.run(
        checkingId,
        userId,
        now,
        now,
        'Corrente',
        'checking',
        200000,
        null,
        null,
        null,
      ),
    ).not.toThrow();
    const cardId = '018f0000-0000-7000-8000-000000000806';
    expect(() =>
      insertAccount.run(cardId, userId, now, now, 'Visa', 'credit_card', 0, 3, 10, 500000),
    ).not.toThrow();

    const insertCategory = handle.sqlite.prepare(
      `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, parent_id, color)
       VALUES (?, ?, ?, ?, ?, ?, ?, '#5b7f6a')`,
    );
    expect(() =>
      insertCategory.run(
        '018f0000-0000-7000-8000-000000000807',
        userId,
        now,
        now,
        'Neutra',
        'both',
        null,
      ),
    ).toThrow(/CHECK/);
    const foodId = '018f0000-0000-7000-8000-000000000808';
    expect(() =>
      insertCategory.run(foodId, userId, now, now, 'Alimentação', 'expense', null),
    ).not.toThrow();
    const marketId = '018f0000-0000-7000-8000-000000000809';
    expect(() =>
      insertCategory.run(marketId, userId, now, now, 'Mercado', 'expense', foodId),
    ).not.toThrow();
    const salaryId = '018f0000-0000-7000-8000-00000000080a';
    expect(() =>
      insertCategory.run(salaryId, userId, now, now, 'Salário', 'income', null),
    ).not.toThrow();

    const insertTransaction = handle.sqlite.prepare(
      `INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, transfer_account_id,
          category_id, description, payment_method, status, installment_index, installment_count,
          recurrence_id, occurrence_day, external_id, auto_clear)
       VALUES (?, ?, ?, ?, ?, '2026-11-18', ?, ?, ?, ?, 'Teste', ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-00000000080b',
        userId,
        now,
        now,
        'expense',
        4590,
        checkingId,
        null,
        marketId,
        'debit',
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).not.toThrow();
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-00000000080c',
        userId,
        now,
        now,
        'bogus',
        100,
        checkingId,
        null,
        marketId,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-00000000080d',
        userId,
        now,
        now,
        'expense',
        100,
        checkingId,
        null,
        marketId,
        null,
        'bogus',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-00000000080e',
        userId,
        now,
        now,
        'expense',
        100,
        checkingId,
        null,
        marketId,
        'cheque',
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    for (const [id, kind, cents] of [
      ['018f0000-0000-7000-8000-00000000080f', 'expense', 0],
      ['018f0000-0000-7000-8000-000000000810', 'income', -100],
      ['018f0000-0000-7000-8000-000000000811', 'expense', 100_000_000_000],
      ['018f0000-0000-7000-8000-000000000812', 'adjustment', 0],
    ] as const) {
      expect(() =>
        insertTransaction.run(
          id,
          userId,
          now,
          now,
          kind,
          cents,
          checkingId,
          null,
          kind === 'adjustment' ? null : marketId,
          null,
          'cleared',
          null,
          null,
          null,
          null,
          null,
          0,
        ),
      ).toThrow(/CHECK/);
    }
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-000000000813',
        userId,
        now,
        now,
        'adjustment',
        -1500,
        checkingId,
        null,
        null,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).not.toThrow();
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-000000000814',
        userId,
        now,
        now,
        'transfer',
        10000,
        checkingId,
        checkingId,
        null,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-000000000815',
        userId,
        now,
        now,
        'transfer',
        10000,
        checkingId,
        cardId,
        foodId,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-000000000816',
        userId,
        now,
        now,
        'expense',
        100,
        checkingId,
        null,
        null,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        0,
      ),
    ).toThrow(/CHECK/);
    for (const [id, index, count] of [
      ['018f0000-0000-7000-8000-000000000817', 1, 1],
      ['018f0000-0000-7000-8000-000000000818', 49, 49],
      ['018f0000-0000-7000-8000-000000000819', 4, 3],
    ] as const) {
      expect(() =>
        insertTransaction.run(
          id,
          userId,
          now,
          now,
          'expense',
          20000,
          cardId,
          null,
          marketId,
          'credit',
          'cleared',
          index,
          count,
          null,
          null,
          null,
          0,
        ),
      ).toThrow(/CHECK/);
    }
    expect(() =>
      insertTransaction.run(
        '018f0000-0000-7000-8000-00000000081a',
        userId,
        now,
        now,
        'expense',
        100,
        checkingId,
        null,
        marketId,
        null,
        'cleared',
        null,
        null,
        null,
        null,
        null,
        2,
      ),
    ).toThrow(/CHECK/);

    const insertRecurrence = handle.sqlite.prepare(
      `INSERT INTO finance_recurrences
         (id, user_id, created_at, updated_at, kind, amount_cents, account_id, transfer_account_id,
          category_id, description, rrule, start_day, remind_days_before, auto_clear, is_subscription)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Aluguel', 'FREQ=MONTHLY;BYMONTHDAY=5', '2026-01-05', ?, 0, 0)`,
    );
    const recurrenceId = '018f0000-0000-7000-8000-00000000081b';
    expect(() =>
      insertRecurrence.run(
        recurrenceId,
        userId,
        now,
        now,
        'expense',
        150000,
        checkingId,
        null,
        foodId,
        2,
      ),
    ).not.toThrow();
    expect(() =>
      insertRecurrence.run(
        '018f0000-0000-7000-8000-00000000081c',
        userId,
        now,
        now,
        'bogus',
        100,
        checkingId,
        null,
        foodId,
        2,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRecurrence.run(
        '018f0000-0000-7000-8000-00000000081d',
        userId,
        now,
        now,
        'expense',
        0,
        checkingId,
        null,
        foodId,
        2,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRecurrence.run(
        '018f0000-0000-7000-8000-00000000081e',
        userId,
        now,
        now,
        'expense',
        100,
        checkingId,
        null,
        foodId,
        31,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRecurrence.run(
        '018f0000-0000-7000-8000-00000000081f',
        userId,
        now,
        now,
        'transfer',
        100,
        checkingId,
        checkingId,
        null,
        2,
      ),
    ).toThrow(/CHECK/);

    const insertBatch = handle.sqlite.prepare(
      `INSERT INTO finance_import_batches
         (id, user_id, created_at, updated_at, account_id, format, file_name, row_count, imported_count, duplicate_count)
       VALUES (?, ?, ?, ?, ?, ?, 'extrato.csv', 10, 8, 2)`,
    );
    expect(() =>
      insertBatch.run('018f0000-0000-7000-8000-000000000820', userId, now, now, checkingId, 'xml'),
    ).toThrow(/CHECK/);
    const batchId = '018f0000-0000-7000-8000-000000000821';
    expect(() => insertBatch.run(batchId, userId, now, now, checkingId, 'csv')).not.toThrow();
    const insertBudget = handle.sqlite.prepare(
      `INSERT INTO finance_budgets
         (id, user_id, created_at, updated_at, category_id, month, start_month, amount_cents)
       VALUES (?, ?, ?, ?, ?, ?, '2026-01', ?)`,
    );
    expect(() =>
      insertBudget.run('018f0000-0000-7000-8000-000000000822', userId, now, now, foodId, null, -1),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBudget.run('018f0000-0000-7000-8000-000000000823', userId, now, now, foodId, null, 0),
    ).not.toThrow();
    expect(() =>
      insertBudget.run(
        '018f0000-0000-7000-8000-000000000824',
        userId,
        now,
        now,
        foodId,
        null,
        80000,
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertBudget.run(
        '018f0000-0000-7000-8000-000000000825',
        userId,
        now,
        now,
        foodId,
        '2026-11',
        80000,
      ),
    ).not.toThrow();
    expect(() =>
      insertBudget.run(
        '018f0000-0000-7000-8000-000000000826',
        userId,
        now,
        now,
        foodId,
        '2026-11',
        90000,
      ),
    ).toThrow(/UNIQUE/);

    const insertAlert = handle.sqlite.prepare(
      `INSERT INTO finance_budget_alerts (id, user_id, created_at, updated_at, category_id, month, threshold)
       VALUES (?, ?, ?, ?, ?, '2026-11', ?)`,
    );
    expect(() =>
      insertAlert.run('018f0000-0000-7000-8000-000000000827', userId, now, now, foodId, 50),
    ).toThrow(/CHECK/);
    expect(() =>
      insertAlert.run('018f0000-0000-7000-8000-000000000828', userId, now, now, foodId, 80),
    ).not.toThrow();
    expect(() =>
      insertAlert.run('018f0000-0000-7000-8000-000000000829', userId, now, now, foodId, 80),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertAlert.run('018f0000-0000-7000-8000-00000000082a', userId, now, now, foodId, 100),
    ).not.toThrow();

    const insertOccurrence = handle.sqlite.prepare(
      `INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
          description, status, recurrence_id, occurrence_day, auto_clear)
       VALUES (?, ?, ?, ?, 'expense', '2026-11-05', 150000, ?, ?, 'Aluguel', 'planned', ?, '2026-11-05', 0)`,
    );
    const occurrenceId = '018f0000-0000-7000-8000-00000000082b';
    expect(() =>
      insertOccurrence.run(occurrenceId, userId, now, now, checkingId, foodId, recurrenceId),
    ).not.toThrow();
    expect(() =>
      insertOccurrence.run(
        '018f0000-0000-7000-8000-00000000082c',
        userId,
        now,
        now,
        checkingId,
        foodId,
        recurrenceId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE finance_transactions SET deleted_at = ? WHERE id = ?')
      .run(now + 1, occurrenceId);
    expect(() =>
      insertOccurrence.run(
        '018f0000-0000-7000-8000-00000000082d',
        userId,
        now,
        now,
        checkingId,
        foodId,
        recurrenceId,
      ),
    ).not.toThrow();

    const insertExternal = handle.sqlite.prepare(
      `INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
          description, status, external_id, auto_clear)
       VALUES (?, ?, ?, ?, 'expense', '2026-11-06', 2500, ?, ?, 'Padaria', 'cleared', 'FIT-1', 0)`,
    );
    expect(() =>
      insertExternal.run(
        '018f0000-0000-7000-8000-00000000082e',
        userId,
        now,
        now,
        checkingId,
        foodId,
      ),
    ).not.toThrow();
    expect(() =>
      insertExternal.run(
        '018f0000-0000-7000-8000-00000000082f',
        userId,
        now,
        now,
        checkingId,
        foodId,
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertExternal.run('018f0000-0000-7000-8000-000000000830', userId, now, now, cardId, foodId),
    ).not.toThrow();

    const financeGoalId = '018f0000-0000-7000-8000-000000000831';
    handle.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, source, finance_metric, start_day, unit)
         VALUES (?, ?, ?, ?, 'Reserva', 'numeric', 'finance', 'balance', '2026-01-01', 'R$')`,
      )
      .run(financeGoalId, userId, now, now);
    const insertGoalAccount = handle.sqlite.prepare(
      `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertGoalAccount.run(
        '018f0000-0000-7000-8000-000000000832',
        userId,
        now,
        now,
        financeGoalId,
        checkingId,
      ),
    ).not.toThrow();
    expect(() =>
      insertGoalAccount.run(
        '018f0000-0000-7000-8000-000000000833',
        userId,
        now,
        now,
        financeGoalId,
        checkingId,
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertGoalAccount.run(
        '018f0000-0000-7000-8000-000000000834',
        userId,
        now,
        now,
        financeGoalId,
        cardId,
      ),
    ).not.toThrow();

    expect(() =>
      insertGoalAccount.run(
        '018f0000-0000-7000-8000-000000000835',
        userId,
        now,
        now,
        financeGoalId,
        '018f0000-0000-7000-8000-0000000008ff',
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0015 (Viagens) sobre banco 0014 com dados de todas as áreas sem perder linha', () => {
    applyMigrationsUpTo(handle, 15);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000002000';
    const otherUserId = '018f0000-0000-7000-8000-000000002001';
    const deletedUserId = '018f0000-0000-7000-8000-000000002002';
    const lifeAreaId = '018f0000-0000-7000-8000-000000002003';
    const fileId = '018f0000-0000-7000-8000-000000002004';
    const pageId = '018f0000-0000-7000-8000-000000002005';
    const tagId = '018f0000-0000-7000-8000-000000002006';
    const calendarId = '018f0000-0000-7000-8000-000000002007';
    const eventId = '018f0000-0000-7000-8000-000000002008';
    const googleEventId = '018f0000-0000-7000-8000-000000002009';
    const parentTaskId = '018f0000-0000-7000-8000-00000000200a';
    const childTaskId = '018f0000-0000-7000-8000-00000000200b';
    const routineId = '018f0000-0000-7000-8000-00000000200c';
    const stepId = '018f0000-0000-7000-8000-00000000200d';
    const habitId = '018f0000-0000-7000-8000-00000000200e';
    const goalId = '018f0000-0000-7000-8000-00000000200f';
    const accountId = '018f0000-0000-7000-8000-000000002010';
    const categoryId = '018f0000-0000-7000-8000-000000002011';
    const transactionId = '018f0000-0000-7000-8000-000000002012';
    const projectId = '018f0000-0000-7000-8000-000000002013';
    const milestoneId = '018f0000-0000-7000-8000-000000002014';
    const reminderId = '018f0000-0000-7000-8000-000000002015';
    const personId = '018f0000-0000-7000-8000-000000002016';
    const calendarAccountId = '018f0000-0000-7000-8000-000000002017';

    const insertUserRow = handle.sqlite.prepare(
      `INSERT INTO users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
       VALUES (?, ?, ?, ?, ?, 'pt-BR', 'America/Sao_Paulo')`,
    );
    insertUserRow.run(userId, now, now, null, 'Viajante');
    insertUserRow.run(otherUserId, now, now, null, 'Outra');
    insertUserRow.run(deletedUserId, now, now, now - 1, 'Excluída');

    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lazer', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 120, 'capa.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id)
         VALUES (?, ?, ?, ?, 'Lisboa', 'lisboa', ?)`,
      )
      .run(pageId, userId, now, now, fileId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text, content_bytes,
            content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 2)`,
      )
      .run('018f0000-0000-7000-8000-000000002018', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type,
            revision, size)
         VALUES (?, ?, ?, ?, ?, 'Lisboa', '{"type":"doc"}', 'auto', 'user', 1, 5)`,
      )
      .run('018f0000-0000-7000-8000-000000002019', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000201a', userId, now, now, fileId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Lazer', 'lazer')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000201b', userId, now, now, tagId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id,
            relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'page', ?, 'mentions')`,
      )
      .run('018f0000-0000-7000-8000-00000000201c', userId, now, now, pageId, pageId);

    const cupolaId = seedPersonalCupola(handle, { userId, now });
    const statusId = String(
      handle.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id,
            remind_enabled, manual_progress, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Viagem de férias', 'amber', ?, 1, 20, 2)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO project_milestones
           (id, user_id, created_at, updated_at, project_id, title, day, revision)
         VALUES (?, ?, ?, ?, ?, 'Reservar hotel', '2026-12-01', 3)`,
      )
      .run(milestoneId, userId, now, now, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, due_date, status, priority, position,
            revision, due_key, priority_rank, project_id, milestone_id)
         VALUES (?, ?, ?, ?, 'Comprar passagem', '2026-11-20', 'done', 'high', 0, 4, ?, 3, ?, ?)`,
      )
      .run(parentTaskId, userId, now, now, now, projectId, milestoneId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, status, parent_id, position, revision,
            due_key, priority_rank, project_id)
         VALUES (?, ?, ?, ?, 'Escolher assento', 'open', ?, 0, 2, 8000000000000000, 0, ?)`,
      )
      .run(childTaskId, userId, now, now, parentTaskId, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000201d', userId, now, now, parentTaskId, now, now);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone,
            task_id)
         VALUES (?, ?, ?, ?, ?, 'Consulta', ?, ?, 'America/Sao_Paulo', ?)`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000, parentTaskId);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone,
            origin, google_event_id)
         VALUES (?, ?, ?, ?, ?, 'Do Google', ?, ?, 'America/Sao_Paulo', 'google', 'g-1')`,
      )
      .run(googleEventId, userId, now, now, calendarId, now + 10, now + 20);
    handle.sqlite
      .prepare(
        `INSERT INTO event_exceptions
           (id, user_id, created_at, updated_at, event_id, recurrence_at, kind, title)
         VALUES (?, ?, ?, ?, ?, ?, 'override', 'Outro')`,
      )
      .run('018f0000-0000-7000-8000-00000000201e', userId, now, now, eventId, now + 3_600_000);

    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week,
            position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Beber água', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks
           (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000201f', userId, now, now, routineId, stepId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-000000002020', userId, now, now, habitId);
    handle.sqlite
      .prepare(
        `INSERT INTO goals
           (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value,
            target_value, source, habit_id, habit_metric, start_day, due_day, page_id, position,
            revision)
         VALUES (?, ?, ?, ?, 'Ler 600 páginas', ?, 'numeric', 'páginas', 0, 600, 'habit', ?, 'sum',
                 '2026-01-01', '2026-12-31', ?, 0, 3)`,
      )
      .run(goalId, userId, now, now, lifeAreaId, habitId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
         VALUES (?, ?, ?, ?, ?, '2026-11-10', 20, 'de manhã')`,
      )
      .run('018f0000-0000-7000-8000-000000002021', userId, now, now, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_milestones
           (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
         VALUES (?, ?, ?, ?, ?, 'Primeiro capítulo', '2026-03-01', ?, 0)`,
      )
      .run('018f0000-0000-7000-8000-000000002022', userId, now, now, goalId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Mercado', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000002023', userId, now, now, goalId, accountId);

    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, page_id, revision)
         VALUES (?, ?, ?, ?, 'Helena Prado', 'helena prado', ?, 3)`,
      )
      .run(personId, userId, now, now, pageId);
    expect(ensureDefaultCircles(handle, { userId, now })).toHaveLength(4);
    const circleId = String(
      handle.sqlite
        .prepare('SELECT id FROM circles WHERE user_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(userId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000002024', userId, now, now, personId, circleId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_interactions
           (id, user_id, created_at, updated_at, person_id, kind, occurred_on, summary, revision)
         VALUES (?, ?, ?, ?, ?, 'call', '2026-11-10', 'Combinamos a viagem', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000002025', userId, now, now, personId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_dates
           (id, user_id, created_at, updated_at, person_id, label, month, day, year, yearly, revision)
         VALUES (?, ?, ?, ?, ?, 'Aniversário', 11, 12, 1992, 1, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000002026', userId, now, now, personId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_emails
           (id, user_id, created_at, updated_at, person_id, label, address, address_key, revision)
         VALUES (?, ?, ?, ?, ?, 'Pessoal', 'helena@exemplo.com', 'helena@exemplo.com', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000002027', userId, now, now, personId);

    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title,
            due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Consulta', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, eventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO notifications (id, user_id, created_at, updated_at, reminder_id, title)
         VALUES (?, ?, ?, ?, ?, 'Consulta')`,
      )
      .run('018f0000-0000-7000-8000-000000002028', userId, now, now, reminderId);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000002029', userId, now, now, now + 1000);
    handle.sqlite
      .prepare(
        `INSERT INTO activity_log
           (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary)
         VALUES (?, ?, ?, ?, 'user', 'create', 'event', ?, 'Evento criado')`,
      )
      .run('018f0000-0000-7000-8000-00000000202a', userId, now, now, eventId);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'tema', '"escuro"')`,
      )
      .run('018f0000-0000-7000-8000-00000000202b', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_accounts (id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?)`,
      )
      .run(calendarAccountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO calendar_mirror_series
           (id, user_id, created_at, updated_at, account_id, calendar_id, google_event_id, summary,
            reason, rule_text)
         VALUES (?, ?, ?, ?, ?, ?, 'g-2', 'Alongar', 'unsupported_parts', 'FREQ=DAILY;X=1')`,
      )
      .run('018f0000-0000-7000-8000-00000000202c', userId, now, now, calendarAccountId, calendarId);
    handle.sqlite
      .prepare(
        `INSERT INTO custom_field_defs
           (id, user_id, created_at, updated_at, entity_type, key, label, field_type)
         VALUES (?, ?, ?, ?, 'page', 'idioma', 'Idioma', 'text')`,
      )
      .run('018f0000-0000-7000-8000-00000000202d', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_wheel_scores
           (id, user_id, created_at, updated_at, month, life_area_id, score)
         VALUES (?, ?, ?, ?, '2026-11', ?, 7)`,
      )
      .run('018f0000-0000-7000-8000-00000000202e', userId, now, now, lifeAreaId);
    handle.sqlite
      .prepare(
        `INSERT INTO note_templates
           (id, user_id, created_at, updated_at, name, name_key, content_json)
         VALUES (?, ?, ?, ?, 'Reunião', 'reuniao', '{"type":"doc"}')`,
      )
      .run('018f0000-0000-7000-8000-00000000202f', userId, now, now);

    const populated = [
      'users',
      'life_areas',
      'files',
      'pages',
      'page_contents',
      'page_versions',
      'attachments',
      'tags',
      'taggings',
      'links',
      'cupolas',
      'cupola_members',
      'project_statuses',
      'projects',
      'project_milestones',
      'calendars',
      'events',
      'event_exceptions',
      'tasks',
      'task_completions',
      'routines',
      'routine_steps',
      'routine_checks',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'goal_finance_accounts',
      'reminders',
      'notifications',
      'jobs',
      'activity_log',
      'settings',
      'calendar_accounts',
      'calendar_mirror_series',
      'custom_field_defs',
      'life_wheel_scores',
      'note_templates',
      'people',
      'circles',
      'person_circles',
      'person_interactions',
      'person_dates',
      'person_emails',
    ];
    const rowsBefore = new Map(
      populated.map((table) => [
        table,
        handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(),
      ]),
    );
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 16)).toEqual({ applied: 1 });

    for (const [table, rows] of rowsBefore) {
      if (table === 'finance_transactions') {
        continue;
      }
      expect(handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(), table).toEqual(
        rows,
      );
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      if (name === 'finance_transactions') {
        continue;
      }
      expect(tablesAfter.get(name), name).toBe(sql);
      expect(tablesAfter.get(name), name).not.toContain('__new_');
    }
    expect(tablesAfter.get('finance_transactions')).toContain(
      'CREATE TABLE `finance_transactions`',
    );
    expect(tablesAfter.get('finance_transactions')).not.toContain('__new_');
    expect(handle.sqlite.prepare('SELECT count(*) FROM finance_transactions').pluck().get()).toBe(
      1,
    );

    const travelTables = [
      'travel_trips',
      'travel_stops',
      'travel_itinerary_items',
      'travel_reservations',
      'travel_expenses',
      'travel_budgets',
      'travel_rates',
      'travel_checklist_templates',
      'travel_checklist_template_items',
      'travel_checklists',
      'travel_checklist_items',
      'travel_photos',
      'travel_places',
      'travel_companions',
    ];
    for (const table of travelTables) {
      expect(columnNames(handle, table), table).toEqual(
        expect.arrayContaining(['id', 'user_id', 'created_at', 'updated_at', 'deleted_at']),
      );
    }
    for (const table of travelTables.filter(
      (table) => !table.startsWith('travel_checklist_template'),
    )) {
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('viagens: a coluna do lançamento entra sem reconstruir a tabela e não perde lançamento', () => {
    applyMigrationsUpTo(handle, 15);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000002100';
    const accountId = '018f0000-0000-7000-8000-000000002101';
    const categoryId = '018f0000-0000-7000-8000-000000002102';
    const transactionId = '018f0000-0000-7000-8000-000000002103';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Lançamento', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Mercado', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);
    const before = handle.sqlite
      .prepare(
        `SELECT id, amount_cents, account_id, category_id, description, status, revision
           FROM finance_transactions`,
      )
      .all();

    expect(migrateUpTo(handle, 16)).toEqual({ applied: 1 });

    expect(columnNames(handle, 'finance_transactions')).toContain('travel_expense_id');
    expect(
      handle.sqlite
        .prepare(
          `SELECT id, amount_cents, account_id, category_id, description, status, revision,
                  travel_expense_id
             FROM finance_transactions`,
        )
        .all(),
    ).toEqual(
      before.map((row) => ({ ...(row as Record<string, unknown>), travel_expense_id: null })),
    );
    expect(tableSqlMap(handle).get('finance_transactions')).toContain(
      'CREATE TABLE `finance_transactions`',
    );
    expect(tableSqlMap(handle).get('finance_transactions')).not.toContain('__new_');
    expect(indexSql(handle, 'finance_transactions_travel_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'finance_transactions_travel_uq')).toContain(
      'WHERE "travel_expense_id" is not null and "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('viagens: os modelos de checklist nascem uma vez por usuário e o modelo apagado não volta', () => {
    applyMigrationsUpTo(handle, 15);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000002200';
    const otherUserId = '018f0000-0000-7000-8000-000000002201';
    const deletedUserId = '018f0000-0000-7000-8000-000000002202';

    const insertUserRow = handle.sqlite.prepare(
      `INSERT INTO users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
       VALUES (?, ?, ?, ?, ?, 'pt-BR', 'America/Sao_Paulo')`,
    );
    insertUserRow.run(userId, now, now, null, 'Mala');
    insertUserRow.run(otherUserId, now, now, null, 'Outra');
    insertUserRow.run(deletedUserId, now, now, now - 1, 'Excluída');

    expect(migrateUpTo(handle, 16)).toEqual({ applied: 1 });

    expect(
      handle.sqlite
        .prepare(
          `SELECT user_id, name, position, revision, deleted_at
             FROM travel_checklist_templates ORDER BY user_id, position`,
        )
        .all(),
    ).toEqual([
      { user_id: userId, name: 'Mala', position: 0, revision: 1, deleted_at: null },
      { user_id: userId, name: 'Antes de sair', position: 1, revision: 1, deleted_at: null },
      { user_id: otherUserId, name: 'Mala', position: 0, revision: 1, deleted_at: null },
      { user_id: otherUserId, name: 'Antes de sair', position: 1, revision: 1, deleted_at: null },
    ]);
    expect(
      handle.sqlite
        .prepare(
          `SELECT t.name AS template, i.title, i.position, i.revision, i.deleted_at
             FROM travel_checklist_template_items i
             JOIN travel_checklist_templates t ON t.id = i.template_id
            WHERE t.user_id = ?
            ORDER BY t.position, i.position`,
        )
        .all(userId),
    ).toEqual([
      { template: 'Mala', title: 'Documentos', position: 0, revision: 1, deleted_at: null },
      { template: 'Mala', title: 'Remédios', position: 1, revision: 1, deleted_at: null },
      { template: 'Mala', title: 'Carregadores', position: 2, revision: 1, deleted_at: null },
      { template: 'Mala', title: 'Roupas', position: 3, revision: 1, deleted_at: null },
      { template: 'Mala', title: 'Necessaire', position: 4, revision: 1, deleted_at: null },
      {
        template: 'Antes de sair',
        title: 'Reservas conferidas',
        position: 0,
        revision: 1,
        deleted_at: null,
      },
      {
        template: 'Antes de sair',
        title: 'Check-in feito',
        position: 1,
        revision: 1,
        deleted_at: null,
      },
      {
        template: 'Antes de sair',
        title: 'Documentos à mão',
        position: 2,
        revision: 1,
        deleted_at: null,
      },
      {
        template: 'Antes de sair',
        title: 'Casa fechada',
        position: 3,
        revision: 1,
        deleted_at: null,
      },
    ]);
    expect(countRows(handle, 'travel_checklist_templates')).toBe(4);
    expect(countRows(handle, 'travel_checklist_template_items')).toBe(18);
    for (const table of ['travel_checklist_templates', 'travel_checklist_template_items']) {
      for (const id of handle.sqlite.prepare(`SELECT id FROM "${table}"`).pluck().all()) {
        expect(String(id), table).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
        );
      }
    }

    expect(ensureTravelChecklistTemplates(handle, { userId, now })).toEqual([]);
    expect(ensureTravelChecklistTemplates(handle, { userId: otherUserId, now })).toEqual([]);
    expect(countRows(handle, 'travel_checklist_templates')).toBe(4);

    const newUserId = insertUser(handle, 'Depois da migração');
    expect(ensureTravelChecklistTemplates(handle, { userId: newUserId, now })).toHaveLength(2);
    expect(ensureTravelChecklistTemplates(handle, { userId: newUserId, now: now + 1 })).toEqual([]);
    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM travel_checklist_templates WHERE user_id = ?')
        .pluck()
        .get(newUserId),
    ).toBe(2);
    expect(
      handle.sqlite
        .prepare(
          `SELECT count(*) FROM travel_checklist_template_items i
             JOIN travel_checklist_templates t ON t.id = i.template_id
            WHERE t.user_id = ?`,
        )
        .pluck()
        .get(newUserId),
    ).toBe(9);

    handle.sqlite
      .prepare(
        'UPDATE travel_checklist_templates SET deleted_at = ? WHERE user_id = ? AND name = ?',
      )
      .run(now + 2, newUserId, 'Mala');
    expect(ensureTravelChecklistTemplates(handle, { userId: newUserId, now: now + 3 })).toEqual([]);
    expect(
      handle.sqlite
        .prepare('SELECT count(*) FROM travel_checklist_templates WHERE user_id = ?')
        .pluck()
        .get(newUserId),
    ).toBe(2);

    expect(migrate(handle)).toEqual({ applied: 3 });
    expect(countRows(handle, 'travel_checklist_templates')).toBe(6);
    expect(countRows(handle, 'travel_checklist_template_items')).toBe(27);
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('viagens: os índices únicos recusam duplicata e liberam depois da exclusão lógica', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Únicos da viagem');
    const pageId = '018f0000-0000-7000-8000-000000003100';
    const goalId = '018f0000-0000-7000-8000-000000003101';
    const accountId = '018f0000-0000-7000-8000-000000003102';
    const categoryId = '018f0000-0000-7000-8000-000000003103';
    const fileId = '018f0000-0000-7000-8000-000000003104';
    const personId = '018f0000-0000-7000-8000-000000003105';
    const tripId = '018f0000-0000-7000-8000-000000003106';
    const otherTripId = '018f0000-0000-7000-8000-000000003107';
    const reservationId = '018f0000-0000-7000-8000-000000003108';
    const transactionId = '018f0000-0000-7000-8000-000000003109';

    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Lisboa', 'lisboa')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, start_day)
         VALUES (?, ?, ?, ?, 'Viagem', 'numeric', '2026-01-01')`,
      )
      .run(goalId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Viagem', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 100, 'lisboa.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, revision)
         VALUES (?, ?, ?, ?, 'Helena', 'helena', 1)`,
      )
      .run(personId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 1)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);

    const insertTrip = handle.sqlite.prepare(
      `INSERT INTO travel_trips
         (id, user_id, created_at, updated_at, name, status, time_zone, page_id, goal_id,
          default_account_id, revision)
       VALUES (?, ?, ?, ?, 'Lisboa e Porto', 'planning', 'Europe/Lisbon', ?, ?, ?, 1)`,
    );
    insertTrip.run(tripId, userId, now, now, pageId, goalId, accountId);
    expect(() => insertTrip.run(otherTripId, userId, now, now, pageId, null, null)).toThrow(
      /UNIQUE/,
    );
    expect(() => insertTrip.run(otherTripId, userId, now, now, null, goalId, null)).toThrow(
      /UNIQUE/,
    );
    handle.sqlite
      .prepare('UPDATE travel_trips SET deleted_at = ? WHERE id = ?')
      .run(now + 1, tripId);
    expect(() => insertTrip.run(otherTripId, userId, now, now, pageId, goalId, null)).not.toThrow();

    const insertBudget = handle.sqlite.prepare(
      `INSERT INTO travel_budgets
         (id, user_id, created_at, updated_at, trip_id, category, planned_cents, revision)
       VALUES (?, ?, ?, ?, ?, 'transport', 120000, 1)`,
    );
    insertBudget.run('018f0000-0000-7000-8000-00000000310a', userId, now, now, otherTripId);
    expect(() =>
      insertBudget.run('018f0000-0000-7000-8000-00000000310b', userId, now, now, otherTripId),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE travel_budgets SET deleted_at = ? WHERE id = ?')
      .run(now + 2, '018f0000-0000-7000-8000-00000000310a');
    expect(() =>
      insertBudget.run('018f0000-0000-7000-8000-00000000310b', userId, now, now, otherTripId),
    ).not.toThrow();

    const insertPhoto = handle.sqlite.prepare(
      `INSERT INTO travel_photos
         (id, user_id, created_at, updated_at, trip_id, file_id, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1)`,
    );
    insertPhoto.run('018f0000-0000-7000-8000-00000000310c', userId, now, now, otherTripId, fileId);
    expect(() =>
      insertPhoto.run(
        '018f0000-0000-7000-8000-00000000310d',
        userId,
        now,
        now,
        otherTripId,
        fileId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE travel_photos SET deleted_at = ? WHERE id = ?')
      .run(now + 3, '018f0000-0000-7000-8000-00000000310c');
    expect(() =>
      insertPhoto.run(
        '018f0000-0000-7000-8000-00000000310d',
        userId,
        now,
        now,
        otherTripId,
        fileId,
      ),
    ).not.toThrow();

    handle.sqlite
      .prepare(
        `INSERT INTO travel_reservations
           (id, user_id, created_at, updated_at, trip_id, type, title, start_at, end_at, time_zone,
            status, revision)
         VALUES (?, ?, ?, ?, ?, 'flight', 'Voo TP123', ?, ?, 'Europe/Lisbon', 'confirmed', 1)`,
      )
      .run(reservationId, userId, now, now, otherTripId, now + 3_600_000, now + 7_200_000);

    const insertExpense = handle.sqlite.prepare(
      `INSERT INTO travel_expenses
         (id, user_id, created_at, updated_at, trip_id, category, description, day, amount_minor,
          currency, rate_scaled, rate_source, rate_day, brl_cents, account_id, paid_by_user_id,
          reservation_id, transaction_id, revision)
       VALUES (?, ?, ?, ?, ?, 'transport', 'Voo', '2026-11-15', 42000, 'EUR', 612000000, 'api',
               '2026-11-15', 257040, ?, ?, ?, ?, 1)`,
    );
    insertExpense.run(
      '018f0000-0000-7000-8000-00000000310e',
      userId,
      now,
      now,
      otherTripId,
      accountId,
      userId,
      reservationId,
      transactionId,
    );
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-00000000310f',
        userId,
        now,
        now,
        otherTripId,
        accountId,
        userId,
        reservationId,
        null,
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000003110',
        userId,
        now,
        now,
        otherTripId,
        accountId,
        userId,
        null,
        transactionId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE travel_expenses SET deleted_at = ? WHERE id = ?')
      .run(now + 4, '018f0000-0000-7000-8000-00000000310e');
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-00000000310f',
        userId,
        now,
        now,
        otherTripId,
        accountId,
        userId,
        reservationId,
        transactionId,
      ),
    ).not.toThrow();

    const insertCompanion = handle.sqlite.prepare(
      `INSERT INTO travel_companions (id, user_id, created_at, updated_at, trip_id, person_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, 1)`,
    );
    insertCompanion.run(
      '018f0000-0000-7000-8000-000000003111',
      userId,
      now,
      now,
      otherTripId,
      personId,
    );
    expect(() =>
      insertCompanion.run(
        '018f0000-0000-7000-8000-000000003112',
        userId,
        now,
        now,
        otherTripId,
        personId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE travel_companions SET deleted_at = ? WHERE id = ?')
      .run(now + 5, '018f0000-0000-7000-8000-000000003111');
    expect(() =>
      insertCompanion.run(
        '018f0000-0000-7000-8000-000000003112',
        userId,
        now,
        now,
        otherTripId,
        personId,
      ),
    ).not.toThrow();

    const insertRate = handle.sqlite.prepare(
      `INSERT INTO travel_rates
         (id, user_id, created_at, updated_at, currency, day, rate_scaled, source, fetched_at)
       VALUES (?, ?, ?, ?, 'EUR', '2026-11-15', 612000000, 'awesomeapi', ?)`,
    );
    insertRate.run('018f0000-0000-7000-8000-000000003113', userId, now, now, now);
    expect(() =>
      insertRate.run('018f0000-0000-7000-8000-000000003114', userId, now, now, now),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE travel_rates SET deleted_at = ? WHERE id = ?')
      .run(now + 6, '018f0000-0000-7000-8000-000000003113');
    expect(() =>
      insertRate.run('018f0000-0000-7000-8000-000000003114', userId, now, now, now),
    ).not.toThrow();

    expect(indexSql(handle, 'travel_trips_page_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'travel_trips_page_uq')).toContain(
      'WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_trips_goal_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'travel_budgets_uq')).toContain(
      '(`trip_id`,`category`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_photos_uq')).toContain(
      '(`trip_id`,`file_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_expenses_reservation_uq')).toContain(
      'WHERE "reservation_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_expenses_transaction_uq')).toContain(
      'WHERE "transaction_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_companions_uq')).toContain(
      '(`user_id`,`trip_id`,`person_id`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'travel_rates_uq')).toContain(
      '(`user_id`,`currency`,`day`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'finance_transactions_travel_uq')).toContain(
      'WHERE "travel_expense_id" is not null and "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('viagens: as chaves estrangeiras recusam id inexistente e os CHECK recusam valor fora da faixa', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Chaves da viagem');
    const missingId = '018f0000-0000-7000-8000-0000000040ff';
    const pageId = '018f0000-0000-7000-8000-000000004100';
    const goalId = '018f0000-0000-7000-8000-000000004101';
    const accountId = '018f0000-0000-7000-8000-000000004102';
    const categoryId = '018f0000-0000-7000-8000-000000004103';
    const fileId = '018f0000-0000-7000-8000-000000004104';
    const personId = '018f0000-0000-7000-8000-000000004105';
    const tripId = '018f0000-0000-7000-8000-000000004106';
    const reservationId = '018f0000-0000-7000-8000-000000004108';
    const transactionId = '018f0000-0000-7000-8000-000000004109';
    const checklistId = '018f0000-0000-7000-8000-00000000410a';

    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Lisboa', 'lisboa')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, start_day)
         VALUES (?, ?, ?, ?, 'Viagem', 'numeric', '2026-01-01')`,
      )
      .run(goalId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Viagem', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 100, 'lisboa.png')`,
      )
      .run(fileId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, revision)
         VALUES (?, ?, ?, ?, 'Helena', 'helena', 1)`,
      )
      .run(personId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Feira', 'cleared', 1)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);

    const insertTrip = handle.sqlite.prepare(
      `INSERT INTO travel_trips
         (id, user_id, created_at, updated_at, name, status, time_zone, cupola_id, cover_file_id,
          life_area_id, page_id, default_account_id, goal_id, wish_place_id, revision)
       VALUES (?, ?, ?, ?, 'Lisboa', 'planning', 'Europe/Lisbon', ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    for (const column of [0, 1, 2, 3, 4, 5, 6]) {
      const keys: (string | null)[] = [null, null, null, null, null, null, null];
      keys[column] = missingId;
      expect(
        () =>
          insertTrip.run(
            `018f0000-0000-7000-8000-0000000041${10 + column}`,
            userId,
            now,
            now,
            ...keys,
          ),
        String(column),
      ).toThrow(/FOREIGN KEY/);
    }
    insertTrip.run(tripId, userId, now, now, null, null, null, pageId, null, null, null);

    const insertStop = handle.sqlite.prepare(
      `INSERT INTO travel_stops
         (id, user_id, created_at, updated_at, trip_id, city, country, start_day, end_day, lat_e6,
          lon_e6, revision)
       VALUES (?, ?, ?, ?, ?, 'Lisboa', 'Portugal', ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertStop.run(
        '018f0000-0000-7000-8000-000000004120',
        userId,
        now,
        now,
        missingId,
        '2027-03-03',
        '2027-03-06',
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_itinerary_items
             (id, user_id, created_at, updated_at, trip_id, title, revision)
           VALUES (?, ?, ?, ?, ?, 'Torre de Belém', 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004121', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_reservations
             (id, user_id, created_at, updated_at, trip_id, type, title, start_at, end_at, time_zone,
              status, revision)
           VALUES (?, ?, ?, ?, ?, 'flight', 'Voo', ?, ?, 'Europe/Lisbon', 'confirmed', 1)`,
        )
        .run(
          '018f0000-0000-7000-8000-000000004122',
          userId,
          now,
          now,
          missingId,
          now,
          now + 3_600_000,
        ),
    ).toThrow(/FOREIGN KEY/);

    const insertExpense = handle.sqlite.prepare(
      `INSERT INTO travel_expenses
         (id, user_id, created_at, updated_at, trip_id, category, description, day, amount_minor,
          currency, rate_scaled, rate_source, rate_day, brl_cents, account_id, paid_by_user_id,
          reservation_id, transaction_id, revision)
       VALUES (?, ?, ?, ?, ?, 'transport', 'Voo', '2026-11-15', 42000, 'EUR', 612000000, 'api',
               '2026-11-15', 257040, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000004123',
        userId,
        now,
        now,
        missingId,
        accountId,
        userId,
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000004124',
        userId,
        now,
        now,
        tripId,
        missingId,
        userId,
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000004125',
        userId,
        now,
        now,
        tripId,
        accountId,
        missingId,
        null,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000004126',
        userId,
        now,
        now,
        tripId,
        accountId,
        userId,
        missingId,
        null,
      ),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      insertExpense.run(
        '018f0000-0000-7000-8000-000000004127',
        userId,
        now,
        now,
        tripId,
        accountId,
        userId,
        null,
        missingId,
      ),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_budgets
             (id, user_id, created_at, updated_at, trip_id, category, planned_cents, revision)
           VALUES (?, ?, ?, ?, ?, 'transport', 0, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004128', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_checklist_template_items
             (id, user_id, created_at, updated_at, template_id, title, position, revision)
           VALUES (?, ?, ?, ?, ?, 'Documentos', 0, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004129', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_checklists
             (id, user_id, created_at, updated_at, trip_id, template_id, name, revision)
           VALUES (?, ?, ?, ?, ?, NULL, 'Mala', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412a', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_checklist_items
             (id, user_id, created_at, updated_at, checklist_id, title, revision)
           VALUES (?, ?, ?, ?, ?, 'Roupas', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412b', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_photos
             (id, user_id, created_at, updated_at, trip_id, file_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412c', userId, now, now, missingId, fileId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_places
             (id, user_id, created_at, updated_at, name, city, country, kind, trip_id,
              itinerary_item_id, visited_day, revision)
           VALUES (?, ?, ?, ?, 'Lisboa', 'Lisboa', 'Portugal', 'wish', ?, NULL, NULL, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412d', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_places
             (id, user_id, created_at, updated_at, name, city, country, kind, trip_id,
              itinerary_item_id, visited_day, revision)
           VALUES (?, ?, ?, ?, 'Lisboa', 'Lisboa', 'Portugal', 'visited', NULL, ?, '2027-03-04', 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412e', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_companions
             (id, user_id, created_at, updated_at, trip_id, person_id, revision)
           VALUES (?, ?, ?, ?, ?, ?, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000412f', userId, now, now, tripId, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(() =>
      handle.sqlite
        .prepare('UPDATE finance_transactions SET travel_expense_id = ? WHERE id = ?')
        .run(missingId, transactionId),
    ).toThrow(/FOREIGN KEY/);

    const insertTripCheck = handle.sqlite.prepare(
      `INSERT INTO travel_trips
         (id, user_id, created_at, updated_at, name, status, time_zone, start_day, end_day,
          budget_total_cents, remind_enabled, revision)
       VALUES (?, ?, ?, ?, 'X', ?, 'Europe/Lisbon', ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004130',
        userId,
        now,
        now,
        'bogus',
        null,
        null,
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004131',
        userId,
        now,
        now,
        'planning',
        '2027-03-03',
        null,
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004132',
        userId,
        now,
        now,
        'planning',
        '2027-03-09',
        '2027-03-03',
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004133',
        userId,
        now,
        now,
        'planning',
        null,
        null,
        -1,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004134',
        userId,
        now,
        now,
        'planning',
        null,
        null,
        100000000000,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004135',
        userId,
        now,
        now,
        'planning',
        null,
        null,
        0,
        2,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertTripCheck.run(
        '018f0000-0000-7000-8000-000000004136',
        userId,
        now,
        now,
        'dream',
        null,
        null,
        0,
        1,
      ),
    ).not.toThrow();

    expect(() =>
      insertStop.run(
        '018f0000-0000-7000-8000-000000004137',
        userId,
        now,
        now,
        tripId,
        '2027-03-06',
        '2027-03-03',
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertStop.run(
        '018f0000-0000-7000-8000-000000004138',
        userId,
        now,
        now,
        tripId,
        '2027-03-03',
        '2027-03-06',
        90000001,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertStop.run(
        '018f0000-0000-7000-8000-000000004139',
        userId,
        now,
        now,
        tripId,
        '2027-03-03',
        '2027-03-06',
        null,
        -180000001,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertStop.run(
        '018f0000-0000-7000-8000-00000000413a',
        userId,
        now,
        now,
        tripId,
        '2027-03-03',
        '2027-03-06',
        -90000000,
        180000000,
      ),
    ).not.toThrow();

    const insertReservation = handle.sqlite.prepare(
      `INSERT INTO travel_reservations
         (id, user_id, created_at, updated_at, trip_id, type, title, start_at, end_at, time_zone,
          amount_minor, currency, status, paid, remind_minutes, revision)
       VALUES (?, ?, ?, ?, ?, ?, 'Voo', ?, ?, 'Europe/Lisbon', ?, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-00000000413b',
        userId,
        now,
        now,
        tripId,
        'bogus',
        now,
        now + 1000,
        null,
        null,
        'pending',
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-00000000413c',
        userId,
        now,
        now,
        tripId,
        'flight',
        now + 1000,
        now,
        null,
        null,
        'pending',
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-00000000413d',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        0,
        'EUR',
        'pending',
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-00000000413e',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        100,
        'XXX',
        'pending',
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-00000000413f',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        100,
        'EUR',
        'bogus',
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-000000004140',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        100,
        'EUR',
        'pending',
        2,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-000000004141',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        100,
        'EUR',
        'pending',
        0,
        -1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReservation.run(
        '018f0000-0000-7000-8000-000000004142',
        userId,
        now,
        now,
        tripId,
        'flight',
        now,
        now + 1000,
        100,
        'EUR',
        'pending',
        0,
        10081,
      ),
    ).toThrow(/CHECK/);
    insertReservation.run(
      reservationId,
      userId,
      now,
      now,
      tripId,
      'flight',
      now,
      now + 1000,
      100,
      'EUR',
      'confirmed',
      0,
      1440,
    );

    const insertExpenseCheck = handle.sqlite.prepare(
      `INSERT INTO travel_expenses
         (id, user_id, created_at, updated_at, trip_id, category, description, day, amount_minor,
          currency, rate_scaled, rate_source, rate_day, brl_cents, account_id, paid_by_user_id,
          revision)
       VALUES (?, ?, ?, ?, ?, ?, 'Voo', '2026-11-15', ?, 'EUR', ?, ?, '2026-11-15', ?, ?, ?, 1)`,
    );
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004144',
        userId,
        now,
        now,
        tripId,
        'bogus',
        42000,
        612000000,
        'api',
        257040,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004145',
        userId,
        now,
        now,
        tripId,
        'transport',
        42000,
        612000000,
        'bogus',
        257040,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004146',
        userId,
        now,
        now,
        tripId,
        'transport',
        0,
        612000000,
        'api',
        257040,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004147',
        userId,
        now,
        now,
        tripId,
        'transport',
        42000,
        0,
        'api',
        257040,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004148',
        userId,
        now,
        now,
        tripId,
        'transport',
        42000,
        612000000,
        'api',
        0,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertExpenseCheck.run(
        '018f0000-0000-7000-8000-000000004149',
        userId,
        now,
        now,
        tripId,
        'transport',
        42000,
        612000000,
        'api',
        100000000000,
        accountId,
        userId,
      ),
    ).toThrow(/CHECK/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_budgets
             (id, user_id, created_at, updated_at, trip_id, category, planned_cents, revision)
           VALUES (?, ?, ?, ?, ?, 'transport', -1, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000414a', userId, now, now, tripId),
    ).toThrow(/CHECK/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_budgets
             (id, user_id, created_at, updated_at, trip_id, category, planned_cents, revision)
           VALUES (?, ?, ?, ?, ?, 'bogus', 0, 1)`,
        )
        .run('018f0000-0000-7000-8000-00000000414b', userId, now, now, tripId),
    ).toThrow(/CHECK/);

    const insertPlace = handle.sqlite.prepare(
      `INSERT INTO travel_places
         (id, user_id, created_at, updated_at, name, city, country, kind, trip_id, itinerary_item_id,
          visited_day, lat_e6, lon_e6, revision)
       VALUES (?, ?, ?, ?, 'Lisboa', 'Lisboa', 'Portugal', ?, ?, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertPlace.run(
        '018f0000-0000-7000-8000-00000000414c',
        userId,
        now,
        now,
        'bogus',
        null,
        null,
        null,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertPlace.run(
        '018f0000-0000-7000-8000-00000000414d',
        userId,
        now,
        now,
        'visited',
        null,
        null,
        null,
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertPlace.run(
        '018f0000-0000-7000-8000-00000000414e',
        userId,
        now,
        now,
        'wish',
        null,
        null,
        null,
        90000001,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertPlace.run(
        '018f0000-0000-7000-8000-00000000414f',
        userId,
        now,
        now,
        'wish',
        null,
        null,
        null,
        null,
        -180000001,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertPlace.run(
        '018f0000-0000-7000-8000-000000004150',
        userId,
        now,
        now,
        'wish',
        tripId,
        null,
        null,
        38475800,
        -9136980,
      ),
    ).not.toThrow();

    handle.sqlite
      .prepare(
        `INSERT INTO travel_checklists
           (id, user_id, created_at, updated_at, trip_id, name, revision)
         VALUES (?, ?, ?, ?, ?, 'Mala', 1)`,
      )
      .run(checklistId, userId, now, now, tripId);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO travel_checklist_items
             (id, user_id, created_at, updated_at, checklist_id, title, checked, revision)
           VALUES (?, ?, ?, ?, ?, 'Roupas', 2, 1)`,
        )
        .run('018f0000-0000-7000-8000-000000004151', userId, now, now, checklistId),
    ).toThrow(/CHECK/);

    const insertRate = handle.sqlite.prepare(
      `INSERT INTO travel_rates
         (id, user_id, created_at, updated_at, currency, day, rate_scaled, source, fetched_at)
       VALUES (?, ?, ?, ?, ?, '2026-11-15', ?, 'awesomeapi', ?)`,
    );
    expect(() =>
      insertRate.run(
        '018f0000-0000-7000-8000-000000004152',
        userId,
        now,
        now,
        'eur',
        612000000,
        now,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRate.run('018f0000-0000-7000-8000-000000004153', userId, now, now, 'EUR', 0, now),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRate.run(
        '018f0000-0000-7000-8000-000000004154',
        userId,
        now,
        now,
        'EUR',
        612000000,
        now,
      ),
    ).not.toThrow();

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0016 (Quadro dos Sonhos) sobre banco 0015 com dados de todas as áreas sem perder linha e sem criar quadro', () => {
    applyMigrationsUpTo(handle, 16);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000005000';
    const otherUserId = '018f0000-0000-7000-8000-000000005001';
    const lifeAreaId = '018f0000-0000-7000-8000-000000005002';
    const coverFileId = '018f0000-0000-7000-8000-000000005003';
    const photoFileId = '018f0000-0000-7000-8000-000000005004';
    const pageId = '018f0000-0000-7000-8000-000000005005';
    const tagId = '018f0000-0000-7000-8000-000000005006';
    const calendarId = '018f0000-0000-7000-8000-000000005007';
    const eventId = '018f0000-0000-7000-8000-000000005008';
    const taskId = '018f0000-0000-7000-8000-000000005009';
    const routineId = '018f0000-0000-7000-8000-00000000500a';
    const stepId = '018f0000-0000-7000-8000-00000000500b';
    const habitId = '018f0000-0000-7000-8000-00000000500c';
    const goalId = '018f0000-0000-7000-8000-00000000500d';
    const accountId = '018f0000-0000-7000-8000-00000000500e';
    const categoryId = '018f0000-0000-7000-8000-00000000500f';
    const transactionId = '018f0000-0000-7000-8000-000000005010';
    const projectId = '018f0000-0000-7000-8000-000000005011';
    const milestoneId = '018f0000-0000-7000-8000-000000005012';
    const personId = '018f0000-0000-7000-8000-000000005013';
    const tripId = '018f0000-0000-7000-8000-000000005014';
    const stopId = '018f0000-0000-7000-8000-000000005015';
    const placeId = '018f0000-0000-7000-8000-000000005016';
    const travelPhotoId = '018f0000-0000-7000-8000-000000005017';
    const reminderId = '018f0000-0000-7000-8000-000000005018';
    const worksheetId = '018f0000-0000-7000-8000-000000005019';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Sonhadora', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
         VALUES (?, ?, ?, ?, 'Excluída', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(otherUserId, now, now, now - 1);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lar', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    const insertFile = handle.sqlite.prepare(
      `INSERT INTO files
         (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
       VALUES (?, ?, ?, ?, ?, ?, 'image/webp', 2048, ?)`,
    );
    insertFile.run(coverFileId, userId, now, now, 'capa', 'h-capa', 'capa.webp');
    insertFile.run(photoFileId, userId, now, now, 'foto', 'h-foto', 'lisboa.webp');
    handle.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id)
         VALUES (?, ?, ?, ?, 'Casa de pedra', 'casa de pedra', ?)`,
      )
      .run(pageId, userId, now, now, coverFileId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text,
            content_bytes, content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 1)`,
      )
      .run(worksheetId, userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501a', userId, now, now, photoFileId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Lar', 'lar')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501b', userId, now, now, tagId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id,
            relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-00000000501c', userId, now, now, pageId, tagId);

    const cupolaId = seedPersonalCupola(handle, { userId, now });
    const statusId = String(
      handle.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id,
            remind_enabled, manual_progress, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Reforma', 'amber', ?, 1, 40, 2)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO project_milestones
           (id, user_id, created_at, updated_at, project_id, title, day, revision)
         VALUES (?, ?, ?, ?, ?, 'Comprar tinta', '2026-12-01', 2)`,
      )
      .run(milestoneId, userId, now, now, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, due_date, status, priority, position,
            revision, due_key, priority_rank, project_id, milestone_id)
         VALUES (?, ?, ?, ?, 'Orçamento', '2026-11-20', 'open', 'high', 0, 2, ?, 3, ?, ?)`,
      )
      .run(taskId, userId, now, now, now, projectId, milestoneId);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501d', userId, now, now, taskId, now, now);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Visita ao terreno', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO event_exceptions
           (id, user_id, created_at, updated_at, event_id, recurrence_at, kind, title)
         VALUES (?, ?, ?, ?, ?, ?, 'override', 'Outro')`,
      )
      .run('018f0000-0000-7000-8000-00000000501e', userId, now, now, eventId, now + 3_600_000);
    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week,
            position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Alongar', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks
           (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501f', userId, now, now, routineId, stepId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-000000005020', userId, now, now, habitId);
    handle.sqlite
      .prepare(
        `INSERT INTO goals
           (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value,
            target_value, source, start_day, due_day, page_id, position, revision)
         VALUES (?, ?, ?, ?, 'Juntar a entrada', ?, 'numeric', 'R$', 0, 50000, 'manual',
                 '2026-01-01', '2027-12-31', ?, 0, 3)`,
      )
      .run(goalId, userId, now, now, lifeAreaId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
         VALUES (?, ?, ?, ?, ?, '2026-11-10', 2000, 'de manhã')`,
      )
      .run('018f0000-0000-7000-8000-000000005021', userId, now, now, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_milestones
           (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
         VALUES (?, ?, ?, ?, ?, 'Primeiro depósito', '2026-03-01', ?, 0)`,
      )
      .run('018f0000-0000-7000-8000-000000005022', userId, now, now, goalId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Poupança', 'savings', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Casa', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Tinta', 'cleared', 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000005023', userId, now, now, goalId, accountId);

    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, page_id, revision)
         VALUES (?, ?, ?, ?, 'Helena Prado', 'helena prado', ?, 2)`,
      )
      .run(personId, userId, now, now, pageId);
    expect(ensureDefaultCircles(handle, { userId, now })).toHaveLength(4);
    const circleId = String(
      handle.sqlite
        .prepare('SELECT id FROM circles WHERE user_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(userId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005024', userId, now, now, personId, circleId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_interactions
           (id, user_id, created_at, updated_at, person_id, kind, occurred_on, summary, revision)
         VALUES (?, ?, ?, ?, ?, 'call', '2026-11-10', 'Falamos da casa', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005025', userId, now, now, personId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_dates
           (id, user_id, created_at, updated_at, person_id, label, month, day, year, yearly, revision)
         VALUES (?, ?, ?, ?, ?, 'Aniversário', 11, 12, 1992, 1, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005026', userId, now, now, personId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_emails
           (id, user_id, created_at, updated_at, person_id, label, address, address_key, revision)
         VALUES (?, ?, ?, ?, ?, 'Pessoal', 'helena@exemplo.com', 'helena@exemplo.com', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005027', userId, now, now, personId);

    handle.sqlite
      .prepare(
        `INSERT INTO travel_trips
           (id, user_id, created_at, updated_at, cupola_id, name, cover_file_id, life_area_id,
            page_id, status, start_day, end_day, time_zone, goal_id, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra 2027', ?, ?, ?, 'dream', NULL, NULL, 'Europe/Lisbon', ?,
                 0, 3)`,
      )
      .run(tripId, userId, now, now, cupolaId, coverFileId, lifeAreaId, pageId, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_stops
           (id, user_id, created_at, updated_at, trip_id, city, country, country_code, start_day,
            end_day, time_zone, lat_e6, lon_e6, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra', 'Portugal', 'PT', '2027-03-03', '2027-03-06',
                 'Europe/Lisbon', 38800000, -9380000, 0, 2)`,
      )
      .run(stopId, userId, now, now, tripId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_photos
           (id, user_id, created_at, updated_at, trip_id, file_id, position, caption, taken_day, revision)
         VALUES (?, ?, ?, ?, ?, ?, 0, 'Palácio', '2027-03-04', 2)`,
      )
      .run(travelPhotoId, userId, now, now, tripId, photoFileId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_places
           (id, user_id, created_at, updated_at, name, city, country, country_code, lat_e6, lon_e6,
            note, kind, trip_id, visited_day, revision)
         VALUES (?, ?, ?, ?, 'Sintra', 'Sintra', 'Portugal', 'PT', 38800000, -9380000,
                 'Quero voltar', 'visited', ?, '2027-03-04', 2)`,
      )
      .run(placeId, userId, now, now, tripId);

    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title,
            due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Visita', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, eventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000005028', userId, now, now, now + 1000);

    const populated = [
      'users',
      'life_areas',
      'files',
      'pages',
      'page_contents',
      'attachments',
      'tags',
      'taggings',
      'links',
      'cupolas',
      'cupola_members',
      'project_statuses',
      'projects',
      'project_milestones',
      'tasks',
      'task_completions',
      'calendars',
      'events',
      'event_exceptions',
      'routines',
      'routine_steps',
      'routine_checks',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'goal_finance_accounts',
      'people',
      'circles',
      'person_circles',
      'person_interactions',
      'person_dates',
      'person_emails',
      'travel_trips',
      'travel_stops',
      'travel_photos',
      'travel_places',
      'reminders',
      'jobs',
    ];
    const rowsBefore = new Map(
      populated.map((table) => [
        table,
        handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(),
      ]),
    );
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 19)).toEqual({ applied: 3 });

    for (const [table, rows] of rowsBefore) {
      expect(handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(), table).toEqual(
        rows,
      );
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      expect(tablesAfter.get(name), name).toBe(sql);
    }

    for (const table of ['dream_boards', 'dreams', 'dream_board_items', 'dream_links']) {
      expect(columnNames(handle, table), table).toEqual(
        expect.arrayContaining(['id', 'user_id', 'created_at', 'updated_at', 'deleted_at']),
      );
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(migrate(handle)).toEqual({ applied: 0 });
    expect(countRows(handle, 'dream_boards')).toBe(0);
  });

  it('quadro dos sonhos: os índices únicos recusam duplicata e liberam depois da exclusão lógica', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Únicos do sonho');
    const otherUserId = insertUser(handle, 'Outra dona');
    const cupolaId = '018f0000-0000-7000-8000-000000006000';
    const otherCupolaId = '018f0000-0000-7000-8000-000000006001';
    const pageId = '018f0000-0000-7000-8000-000000006002';
    const otherPageId = '018f0000-0000-7000-8000-000000006003';

    const insertCupola = handle.sqlite.prepare(
      `INSERT INTO cupolas (id, user_id, created_at, updated_at, name, is_personal, revision)
       VALUES (?, ?, ?, ?, ?, 0, 1)`,
    );
    insertCupola.run(cupolaId, userId, now, now, 'Casa');
    insertCupola.run(otherCupolaId, userId, now, now, 'Família');
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Casa de pedra', 'casa de pedra')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Família', 'familia')`,
      )
      .run(otherPageId, userId, now, now);

    const insertBoard = handle.sqlite.prepare(
      `INSERT INTO dream_boards
         (id, user_id, created_at, updated_at, cupola_id, name, is_main, background, position, revision)
       VALUES (?, ?, ?, ?, ?, 'Meu quadro', ?, 'paper', 0, 1)`,
    );
    insertBoard.run('018f0000-0000-7000-8000-000000006010', userId, now, now, null, 1);
    expect(() =>
      insertBoard.run('018f0000-0000-7000-8000-000000006011', userId, now, now, null, 1),
    ).toThrow(/UNIQUE/);
    insertBoard.run('018f0000-0000-7000-8000-000000006011', userId, now, now, null, 0);
    expect(() =>
      insertBoard.run('018f0000-0000-7000-8000-000000006012', otherUserId, now, now, null, 1),
    ).not.toThrow();
    handle.sqlite
      .prepare('UPDATE dream_boards SET deleted_at = ? WHERE id = ?')
      .run(now + 1, '018f0000-0000-7000-8000-000000006010');
    expect(() =>
      insertBoard.run('018f0000-0000-7000-8000-000000006013', userId, now, now, null, 1),
    ).not.toThrow();

    insertBoard.run('018f0000-0000-7000-8000-000000006014', userId, now, now, cupolaId, 1);
    expect(() =>
      insertBoard.run('018f0000-0000-7000-8000-000000006015', userId, now, now, cupolaId, 1),
    ).toThrow(/UNIQUE/);
    insertBoard.run('018f0000-0000-7000-8000-000000006015', userId, now, now, cupolaId, 0);
    expect(() =>
      insertBoard.run('018f0000-0000-7000-8000-000000006016', userId, now, now, otherCupolaId, 1),
    ).not.toThrow();

    const insertDream = handle.sqlite.prepare(
      `INSERT INTO dreams
         (id, user_id, created_at, updated_at, cupola_id, title, horizon_kind, status, page_id,
          position, revision)
       VALUES (?, ?, ?, ?, ?, 'Casa de pedra', 'someday', 'dreaming', ?, 0, 1)`,
    );
    insertDream.run('018f0000-0000-7000-8000-000000006020', userId, now, now, null, pageId);
    expect(() =>
      insertDream.run('018f0000-0000-7000-8000-000000006021', userId, now, now, null, pageId),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertDream.run('018f0000-0000-7000-8000-000000006021', userId, now, now, null, null),
    ).not.toThrow();
    handle.sqlite
      .prepare('UPDATE dreams SET deleted_at = ? WHERE id = ?')
      .run(now + 2, '018f0000-0000-7000-8000-000000006020');
    expect(() =>
      insertDream.run('018f0000-0000-7000-8000-000000006022', userId, now, now, null, pageId),
    ).not.toThrow();

    const boardId = '018f0000-0000-7000-8000-000000006014';
    const dreamId = '018f0000-0000-7000-8000-000000006021';
    const insertItem = handle.sqlite.prepare(
      `INSERT INTO dream_board_items
         (id, user_id, created_at, updated_at, board_id, kind, dream_id, text, text_style,
          mosaic_position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0, 1)`,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-000000006030',
      userId,
      now,
      now,
      boardId,
      'dream',
      dreamId,
    );
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000006031',
        userId,
        now,
        now,
        boardId,
        'dream',
        dreamId,
      ),
    ).toThrow(/UNIQUE/);
    handle.sqlite
      .prepare('UPDATE dream_board_items SET deleted_at = ? WHERE id = ?')
      .run(now + 3, '018f0000-0000-7000-8000-000000006030');
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000006031',
        userId,
        now,
        now,
        boardId,
        'dream',
        dreamId,
      ),
    ).not.toThrow();

    const insertLink = handle.sqlite.prepare(
      `INSERT INTO dream_links
         (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertLink.run(
      '018f0000-0000-7000-8000-000000006040',
      userId,
      now,
      now,
      dreamId,
      'goal',
      '018f0000-0000-7000-8000-000000006041',
    );
    expect(() =>
      insertLink.run(
        '018f0000-0000-7000-8000-000000006042',
        userId,
        now,
        now,
        dreamId,
        'goal',
        '018f0000-0000-7000-8000-000000006041',
      ),
    ).toThrow(/UNIQUE/);
    expect(() =>
      insertLink.run(
        '018f0000-0000-7000-8000-000000006042',
        userId,
        now,
        now,
        dreamId,
        'project',
        '018f0000-0000-7000-8000-000000006041',
      ),
    ).not.toThrow();
    handle.sqlite
      .prepare('UPDATE dream_links SET deleted_at = ? WHERE id = ?')
      .run(now + 4, '018f0000-0000-7000-8000-000000006040');
    expect(() =>
      insertLink.run(
        '018f0000-0000-7000-8000-000000006043',
        userId,
        now,
        now,
        dreamId,
        'goal',
        '018f0000-0000-7000-8000-000000006041',
      ),
    ).not.toThrow();

    expect(indexSql(handle, 'dream_boards_main_personal_uq')).toMatch(/^CREATE UNIQUE INDEX/);
    expect(indexSql(handle, 'dream_boards_main_personal_uq')).toContain(
      '(`user_id`) WHERE "cupola_id" is null and "is_main" = 1 and "deleted_at" is null',
    );
    expect(indexSql(handle, 'dream_boards_main_cupola_uq')).toContain(
      '(`cupola_id`) WHERE "cupola_id" is not null and "is_main" = 1 and "deleted_at" is null',
    );
    expect(indexSql(handle, 'dreams_page_uq')).toContain(
      'WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'dream_board_items_uq')).toContain(
      '(`board_id`,`dream_id`) WHERE "dream_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'dream_links_uq')).toContain(
      '(`dream_id`,`target_type`,`target_id`) WHERE "deleted_at" is null',
    );
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('quadro dos sonhos: as chaves estrangeiras recusam id inexistente e os CHECK recusam valor fora da faixa', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Chaves do sonho');
    const missingId = '018f0000-0000-7000-8000-0000000070ff';
    const cupolaId = '018f0000-0000-7000-8000-000000007000';
    const fileId = '018f0000-0000-7000-8000-000000007001';
    const thumbId = '018f0000-0000-7000-8000-000000007002';
    const pageId = '018f0000-0000-7000-8000-000000007003';
    const lifeAreaId = '018f0000-0000-7000-8000-000000007004';
    const boardId = '018f0000-0000-7000-8000-000000007005';
    const dreamId = '018f0000-0000-7000-8000-000000007006';

    handle.sqlite
      .prepare(
        `INSERT INTO cupolas (id, user_id, created_at, updated_at, name, is_personal, revision)
         VALUES (?, ?, ?, ?, 'Casa', 0, 1)`,
      )
      .run(cupolaId, userId, now, now);
    const insertFile = handle.sqlite.prepare(
      `INSERT INTO files
         (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
       VALUES (?, ?, ?, ?, ?, ?, 'image/webp', 1024, 'foto.webp')`,
    );
    insertFile.run(fileId, userId, now, now, 'k1', 'h1');
    insertFile.run(thumbId, userId, now, now, 'k2', 'h2');
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Casa', 'casa')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lar', 0)`,
      )
      .run(lifeAreaId, userId, now, now);

    const insertBoard = handle.sqlite.prepare(
      `INSERT INTO dream_boards
         (id, user_id, created_at, updated_at, cupola_id, name, is_main, background,
          background_file_id, background_thumb_file_id, layout_revision, position, revision)
       VALUES (?, ?, ?, ?, ?, 'Meu quadro', ?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertBoard.run(
        '018f0000-0000-7000-8000-000000007010',
        userId,
        now,
        now,
        null,
        0,
        'bogus',
        null,
        null,
        1,
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBoard.run(
        '018f0000-0000-7000-8000-000000007011',
        userId,
        now,
        now,
        null,
        2,
        'paper',
        null,
        null,
        1,
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertBoard.run(
        '018f0000-0000-7000-8000-000000007012',
        userId,
        now,
        now,
        null,
        0,
        'image',
        null,
        null,
        1,
        0,
        1,
      ),
    ).toThrow(/CHECK/);
    insertBoard.run(boardId, userId, now, now, null, 0, 'paper', null, null, 5, 3, 2);
    expect(
      handle.sqlite
        .prepare(
          `SELECT is_main, background, layout_revision, position, revision FROM dream_boards
            WHERE id = ?`,
        )
        .get(boardId),
    ).toEqual({
      is_main: 0,
      background: 'paper',
      layout_revision: 5,
      position: 3,
      revision: 2,
    });
    insertBoard.run(
      '018f0000-0000-7000-8000-000000007013',
      userId,
      now,
      now,
      cupolaId,
      0,
      'image',
      fileId,
      thumbId,
      1,
      0,
      1,
    );
    handle.sqlite
      .prepare(
        `INSERT INTO dream_boards
           (id, user_id, created_at, updated_at, name)
         VALUES (?, ?, ?, ?, 'Padrão')`,
      )
      .run('018f0000-0000-7000-8000-000000007014', userId, now, now);
    expect(
      handle.sqlite
        .prepare(
          `SELECT is_main, background, layout_revision, position, revision FROM dream_boards
            WHERE id = ?`,
        )
        .get('018f0000-0000-7000-8000-000000007014'),
    ).toEqual({
      is_main: 0,
      background: 'paper',
      layout_revision: 1,
      position: 0,
      revision: 1,
    });

    const insertDream = handle.sqlite.prepare(
      `INSERT INTO dreams
         (id, user_id, created_at, updated_at, cupola_id, title, phrase, image_file_id,
          image_thumb_file_id, image_source, credit_creator, credit_license, life_area_id,
          horizon_kind, horizon_year, horizon_day, status, page_id, realized_day, realized_note,
          realized_file_id, realized_thumb_file_id, position, revision)
       VALUES (?, ?, ?, ?, ?, 'Casa de pedra', NULL, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, ?,
               ?, NULL, NULL, NULL, NULL, NULL, 0, 1)`,
    );
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007020',
        userId,
        now,
        now,
        null,
        'year',
        1999,
        null,
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007021',
        userId,
        now,
        now,
        null,
        'year',
        2201,
        null,
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007022',
        userId,
        now,
        now,
        null,
        'someday',
        2027,
        null,
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007023',
        userId,
        now,
        now,
        null,
        'date',
        null,
        null,
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007024',
        userId,
        now,
        now,
        null,
        'date',
        2027,
        '2027-03-15',
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007025',
        userId,
        now,
        now,
        null,
        'bogus',
        null,
        null,
        'dreaming',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007026',
        userId,
        now,
        now,
        null,
        'someday',
        null,
        null,
        'bogus',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertDream.run(
        '018f0000-0000-7000-8000-000000007027',
        userId,
        now,
        now,
        null,
        'someday',
        null,
        null,
        'realized',
      ),
    ).toThrow(/CHECK/);
    insertDream.run(dreamId, userId, now, now, null, 'year', 2027, null, 'dreaming');
    expect(
      handle.sqlite
        .prepare('SELECT status, position, revision, horizon_year FROM dreams WHERE id = ?')
        .get(dreamId),
    ).toEqual({ status: 'dreaming', position: 0, revision: 1, horizon_year: 2027 });
    handle.sqlite
      .prepare(
        `INSERT INTO dreams
           (id, user_id, created_at, updated_at, title, horizon_kind, horizon_day, status,
            realized_day, realized_note, position, revision)
         VALUES (?, ?, ?, ?, 'Casa realizada', 'date', '2027-03-15', 'realized', '2026-11-20',
                 'Foi lindo', 0, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000007028', userId, now, now);

    const updateDream = handle.sqlite.prepare(
      `UPDATE dreams SET image_file_id = ?, image_thumb_file_id = ?, image_source = ?,
              credit_creator = ?, credit_license = ?, life_area_id = ?, page_id = ?,
              realized_day = ?, realized_file_id = ?, realized_thumb_file_id = ?
        WHERE id = ?`,
    );
    expect(() =>
      updateDream.run(fileId, null, null, null, null, null, null, null, null, null, dreamId),
    ).toThrow(/CHECK/);
    expect(() =>
      updateDream.run(null, null, null, null, null, null, null, null, fileId, null, dreamId),
    ).toThrow(/CHECK/);
    expect(() =>
      updateDream.run(null, null, null, 'Autora', null, null, null, null, null, null, dreamId),
    ).toThrow(/CHECK/);
    expect(() =>
      updateDream.run(null, null, 'upload', 'Autora', null, null, null, null, null, null, dreamId),
    ).toThrow(/CHECK/);
    expect(() =>
      updateDream.run(null, null, null, null, 'by-nc', null, null, null, null, null, dreamId),
    ).toThrow(/CHECK/);
    expect(() =>
      updateDream.run(
        fileId,
        thumbId,
        'openverse',
        'Autora',
        'by',
        null,
        null,
        null,
        null,
        null,
        dreamId,
      ),
    ).not.toThrow();
    expect(() =>
      updateDream.run(fileId, thumbId, null, null, null, null, null, null, null, null, dreamId),
    ).not.toThrow();
    expect(() =>
      updateDream.run(
        null,
        null,
        null,
        null,
        null,
        lifeAreaId,
        pageId,
        '2026-11-20',
        fileId,
        thumbId,
        dreamId,
      ),
    ).not.toThrow();

    const insertItem = handle.sqlite.prepare(
      `INSERT INTO dream_board_items
         (id, user_id, created_at, updated_at, board_id, kind, dream_id, text, text_style,
          image_file_id, image_thumb_file_id, image_source, credit_creator, credit_license, x, y,
          width, height, rotation, z, mosaic_position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007030',
        userId,
        now,
        now,
        boardId,
        'bogus',
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007031',
        userId,
        now,
        now,
        boardId,
        'dream',
        dreamId,
        'Frase no sonho',
        null,
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007032',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        null,
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007033',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'bogus',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007034',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        '',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007035',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'a'.repeat(281),
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007036',
        userId,
        now,
        now,
        boardId,
        'image',
        null,
        null,
        null,
        fileId,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007037',
        userId,
        now,
        now,
        boardId,
        'image',
        null,
        null,
        null,
        fileId,
        thumbId,
        'upload',
        'Autora',
        null,
        0,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007038',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        20001,
        0,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-000000007039',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        -20001,
        240,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-00000000703a',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        39,
        180,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-00000000703b',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        4001,
        0,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertItem.run(
        '018f0000-0000-7000-8000-00000000703c',
        userId,
        now,
        now,
        boardId,
        'text',
        null,
        'Frase',
        'phrase',
        null,
        null,
        null,
        null,
        null,
        0,
        0,
        240,
        180,
        181,
        0,
        0,
      ),
    ).toThrow(/CHECK/);
    insertItem.run(
      '018f0000-0000-7000-8000-00000000703d',
      userId,
      now,
      now,
      boardId,
      'dream',
      dreamId,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      -20000,
      20000,
      40,
      4000,
      -180,
      3,
      1,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-00000000703e',
      userId,
      now,
      now,
      boardId,
      'text',
      null,
      '2027 é o ano da casa',
      'title',
      null,
      null,
      null,
      null,
      null,
      0,
      0,
      240,
      180,
      8,
      0,
      2,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-00000000703f',
      userId,
      now,
      now,
      boardId,
      'image',
      null,
      null,
      null,
      fileId,
      thumbId,
      'openverse',
      'Autora',
      'by-sa',
      0,
      0,
      240,
      180,
      0,
      0,
      3,
    );
    expect(
      handle.sqlite
        .prepare(
          `SELECT x, y, width, height, rotation, z, mosaic_position, revision
             FROM dream_board_items WHERE id = ?`,
        )
        .get('018f0000-0000-7000-8000-00000000703d'),
    ).toEqual({
      x: -20000,
      y: 20000,
      width: 40,
      height: 4000,
      rotation: -180,
      z: 3,
      mosaic_position: 1,
      revision: 1,
    });

    const insertLink = handle.sqlite.prepare(
      `INSERT INTO dream_links
         (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
       VALUES (?, ?, ?, ?, ?, ?, '018f0000-0000-7000-8000-0000000070fe', 1)`,
    );
    expect(() =>
      insertLink.run('018f0000-0000-7000-8000-000000007040', userId, now, now, dreamId, 'bogus'),
    ).toThrow(/CHECK/);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_boards
             (id, user_id, created_at, updated_at, cupola_id, name)
           VALUES (?, ?, ?, ?, ?, 'Órfão')`,
        )
        .run('018f0000-0000-7000-8000-000000007050', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_boards
             (id, user_id, created_at, updated_at, background_file_id, name)
           VALUES (?, ?, ?, ?, ?, 'Órfão')`,
        )
        .run('018f0000-0000-7000-8000-000000007051', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_boards
             (id, user_id, created_at, updated_at, background_thumb_file_id, name)
           VALUES (?, ?, ?, ?, ?, 'Órfão')`,
        )
        .run('018f0000-0000-7000-8000-000000007052', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    const insertDreamKey = handle.sqlite.prepare(
      `INSERT INTO dreams
         (id, user_id, created_at, updated_at, cupola_id, title, image_file_id, image_thumb_file_id,
          life_area_id, horizon_kind, page_id, realized_file_id, realized_thumb_file_id)
       VALUES (?, ?, ?, ?, ?, 'Órfão', ?, ?, ?, 'someday', ?, ?, ?)`,
    );
    for (const [index, keys] of [
      [0, [missingId, null, null, null, null, null, null]],
      [1, [null, missingId, thumbId, null, null, null, null]],
      [2, [null, fileId, missingId, null, null, null, null]],
      [3, [null, null, null, missingId, null, null, null]],
      [4, [null, null, null, null, missingId, null, null]],
      [5, [null, null, null, null, null, missingId, thumbId]],
      [6, [null, null, null, null, null, fileId, missingId]],
    ] as const) {
      expect(
        () =>
          insertDreamKey.run(
            `018f0000-0000-7000-8000-00000000706${index}`,
            userId,
            now,
            now,
            ...keys,
          ),
        String(index),
      ).toThrow(/FOREIGN KEY/);
    }

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_board_items
             (id, user_id, created_at, updated_at, board_id, kind, text, text_style)
           VALUES (?, ?, ?, ?, ?, 'text', 'Frase', 'phrase')`,
        )
        .run('018f0000-0000-7000-8000-000000007070', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_board_items
             (id, user_id, created_at, updated_at, board_id, kind, dream_id)
           VALUES (?, ?, ?, ?, ?, 'dream', ?)`,
        )
        .run('018f0000-0000-7000-8000-000000007071', userId, now, now, boardId, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_board_items
             (id, user_id, created_at, updated_at, board_id, kind, image_file_id, image_thumb_file_id)
           VALUES (?, ?, ?, ?, ?, 'image', ?, ?)`,
        )
        .run('018f0000-0000-7000-8000-000000007072', userId, now, now, boardId, missingId, thumbId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_board_items
             (id, user_id, created_at, updated_at, board_id, kind, image_file_id, image_thumb_file_id)
           VALUES (?, ?, ?, ?, ?, 'image', ?, ?)`,
        )
        .run('018f0000-0000-7000-8000-000000007073', userId, now, now, boardId, fileId, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO dream_links
             (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
           VALUES (?, ?, ?, ?, ?, 'goal', 'alvo', 1)`,
        )
        .run('018f0000-0000-7000-8000-000000007074', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('aplica 0017 (Início, diário e revisão) sobre banco 0016 com dados de todas as áreas sem perder linha e sem criar dado novo', () => {
    applyMigrationsUpTo(handle, 17);

    const now = 1_700_000_000_000;
    const userId = '018f0000-0000-7000-8000-000000005000';
    const otherUserId = '018f0000-0000-7000-8000-000000005001';
    const lifeAreaId = '018f0000-0000-7000-8000-000000005002';
    const coverFileId = '018f0000-0000-7000-8000-000000005003';
    const photoFileId = '018f0000-0000-7000-8000-000000005004';
    const pageId = '018f0000-0000-7000-8000-000000005005';
    const tagId = '018f0000-0000-7000-8000-000000005006';
    const calendarId = '018f0000-0000-7000-8000-000000005007';
    const eventId = '018f0000-0000-7000-8000-000000005008';
    const taskId = '018f0000-0000-7000-8000-000000005009';
    const routineId = '018f0000-0000-7000-8000-00000000500a';
    const stepId = '018f0000-0000-7000-8000-00000000500b';
    const habitId = '018f0000-0000-7000-8000-00000000500c';
    const goalId = '018f0000-0000-7000-8000-00000000500d';
    const accountId = '018f0000-0000-7000-8000-00000000500e';
    const categoryId = '018f0000-0000-7000-8000-00000000500f';
    const transactionId = '018f0000-0000-7000-8000-000000005010';
    const projectId = '018f0000-0000-7000-8000-000000005011';
    const milestoneId = '018f0000-0000-7000-8000-000000005012';
    const personId = '018f0000-0000-7000-8000-000000005013';
    const tripId = '018f0000-0000-7000-8000-000000005014';
    const stopId = '018f0000-0000-7000-8000-000000005015';
    const placeId = '018f0000-0000-7000-8000-000000005016';
    const travelPhotoId = '018f0000-0000-7000-8000-000000005017';
    const reminderId = '018f0000-0000-7000-8000-000000005018';
    const worksheetId = '018f0000-0000-7000-8000-000000005019';
    const boardId = '018f0000-0000-7000-8000-000000005030';
    const dreamId = '018f0000-0000-7000-8000-000000005031';
    const dreamItemId = '018f0000-0000-7000-8000-000000005032';
    const dreamLinkId = '018f0000-0000-7000-8000-000000005033';

    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, display_name, locale, timezone)
         VALUES (?, ?, ?, 'Sonhadora', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
         VALUES (?, ?, ?, ?, 'Excluída', 'pt-BR', 'America/Sao_Paulo')`,
      )
      .run(otherUserId, now, now, now - 1);
    handle.sqlite
      .prepare(
        `INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json)
         VALUES (?, ?, ?, ?, 'ui', '{"theme":"dark"}')`,
      )
      .run('018f0000-0000-7000-8000-00000000501a', userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lar', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    const insertFile = handle.sqlite.prepare(
      `INSERT INTO files
         (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
       VALUES (?, ?, ?, ?, ?, ?, 'image/webp', 2048, ?)`,
    );
    insertFile.run(coverFileId, userId, now, now, 'capa', 'h-capa', 'capa.webp');
    insertFile.run(photoFileId, userId, now, now, 'foto', 'h-foto', 'lisboa.webp');
    handle.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id)
         VALUES (?, ?, ?, ?, 'Casa de pedra', 'casa de pedra', ?)`,
      )
      .run(pageId, userId, now, now, coverFileId);
    handle.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text,
            content_bytes, content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 1)`,
      )
      .run(worksheetId, userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'Lar', 'lar')`,
      )
      .run(tagId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501b', userId, now, now, tagId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id,
            relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', ?, 'related')`,
      )
      .run('018f0000-0000-7000-8000-00000000501c', userId, now, now, pageId, tagId);

    const cupolaId = seedPersonalCupola(handle, { userId, now });
    const statusId = String(
      handle.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id,
            remind_enabled, manual_progress, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Reforma', 'amber', ?, 1, 40, 2)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO project_milestones
           (id, user_id, created_at, updated_at, project_id, title, day, revision)
         VALUES (?, ?, ?, ?, ?, 'Comprar tinta', '2026-12-01', 2)`,
      )
      .run(milestoneId, userId, now, now, projectId);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, due_date, status, priority, position,
            revision, due_key, priority_rank, project_id, milestone_id)
         VALUES (?, ?, ?, ?, 'Orçamento', '2026-11-20', 'open', 'high', 0, 2, ?, 3, ?, ?)`,
      )
      .run(taskId, userId, now, now, now, projectId, milestoneId);
    handle.sqlite
      .prepare(
        `INSERT INTO task_completions
           (id, user_id, created_at, updated_at, task_id, occurrence_at, completed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501d', userId, now, now, taskId, now, now);

    handle.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'green')`,
      )
      .run(calendarId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Visita ao terreno', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now + 3_600_000, now + 7_200_000);
    handle.sqlite
      .prepare(
        `INSERT INTO routines
           (id, user_id, created_at, updated_at, title, start_time, duration_minutes, days_of_week,
            position)
         VALUES (?, ?, ?, ?, 'Manhã', '07:00', 60, '1,2,3,4,5', 0)`,
      )
      .run(routineId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_steps (id, user_id, created_at, updated_at, routine_id, title, position)
         VALUES (?, ?, ?, ?, ?, 'Alongar', 0)`,
      )
      .run(stepId, userId, now, now, routineId);
    handle.sqlite
      .prepare(
        `INSERT INTO routine_checks
           (id, user_id, created_at, updated_at, routine_id, step_id, day, checked_at)
         VALUES (?, ?, ?, ?, ?, ?, '2026-11-16', ?)`,
      )
      .run('018f0000-0000-7000-8000-00000000501e', userId, now, now, routineId, stepId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO habits (id, user_id, created_at, updated_at, title, kind, frequency, start_day)
         VALUES (?, ?, ?, ?, 'Água', 'quantity', 'daily', '2026-01-01')`,
      )
      .run(habitId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO habit_logs (id, user_id, created_at, updated_at, habit_id, day, value)
         VALUES (?, ?, ?, ?, ?, '2026-11-16', 2.5)`,
      )
      .run('018f0000-0000-7000-8000-00000000501f', userId, now, now, habitId);
    handle.sqlite
      .prepare(
        `INSERT INTO goals
           (id, user_id, created_at, updated_at, title, life_area_id, kind, unit, start_value,
            target_value, source, start_day, due_day, page_id, position, revision)
         VALUES (?, ?, ?, ?, 'Juntar a entrada', ?, 'numeric', 'R$', 0, 50000, 'manual',
                 '2026-01-01', '2027-12-31', ?, 0, 3)`,
      )
      .run(goalId, userId, now, now, lifeAreaId, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_checkins (id, user_id, created_at, updated_at, goal_id, day, value, note)
         VALUES (?, ?, ?, ?, ?, '2026-11-10', 2000, 'de manhã')`,
      )
      .run('018f0000-0000-7000-8000-000000005020', userId, now, now, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_milestones
           (id, user_id, created_at, updated_at, goal_id, title, due_day, done_at, position)
         VALUES (?, ?, ?, ?, ?, 'Primeiro depósito', '2026-03-01', ?, 0)`,
      )
      .run('018f0000-0000-7000-8000-000000005021', userId, now, now, goalId, now);

    handle.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Poupança', 'savings', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Casa', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, status, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 4200, ?, ?, 'Tinta', 'cleared', 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId);
    handle.sqlite
      .prepare(
        `INSERT INTO goal_finance_accounts (id, user_id, created_at, updated_at, goal_id, account_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run('018f0000-0000-7000-8000-000000005022', userId, now, now, goalId, accountId);

    handle.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, page_id, revision)
         VALUES (?, ?, ?, ?, 'Helena Prado', 'helena prado', ?, 2)`,
      )
      .run(personId, userId, now, now, pageId);
    expect(ensureDefaultCircles(handle, { userId, now })).toHaveLength(4);
    const circleId = String(
      handle.sqlite
        .prepare('SELECT id FROM circles WHERE user_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(userId),
    );
    handle.sqlite
      .prepare(
        `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005023', userId, now, now, personId, circleId);
    handle.sqlite
      .prepare(
        `INSERT INTO person_emails
           (id, user_id, created_at, updated_at, person_id, label, address, address_key, revision)
         VALUES (?, ?, ?, ?, ?, 'Pessoal', 'helena@exemplo.com', 'helena@exemplo.com', 1)`,
      )
      .run('018f0000-0000-7000-8000-000000005024', userId, now, now, personId);

    handle.sqlite
      .prepare(
        `INSERT INTO travel_trips
           (id, user_id, created_at, updated_at, cupola_id, name, cover_file_id, life_area_id,
            page_id, status, start_day, end_day, time_zone, goal_id, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra 2027', ?, ?, ?, 'dream', NULL, NULL, 'Europe/Lisbon', ?,
                 0, 3)`,
      )
      .run(tripId, userId, now, now, cupolaId, coverFileId, lifeAreaId, pageId, goalId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_stops
           (id, user_id, created_at, updated_at, trip_id, city, country, country_code, start_day,
            end_day, time_zone, lat_e6, lon_e6, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra', 'Portugal', 'PT', '2027-03-03', '2027-03-06',
                 'Europe/Lisbon', 38800000, -9380000, 0, 2)`,
      )
      .run(stopId, userId, now, now, tripId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_photos
           (id, user_id, created_at, updated_at, trip_id, file_id, position, caption, taken_day, revision)
         VALUES (?, ?, ?, ?, ?, ?, 0, 'Palácio', '2027-03-04', 2)`,
      )
      .run(travelPhotoId, userId, now, now, tripId, photoFileId);
    handle.sqlite
      .prepare(
        `INSERT INTO travel_places
           (id, user_id, created_at, updated_at, name, city, country, country_code, lat_e6, lon_e6,
            note, kind, trip_id, visited_day, revision)
         VALUES (?, ?, ?, ?, 'Sintra', 'Sintra', 'Portugal', 'PT', 38800000, -9380000,
                 'Quero voltar', 'visited', ?, '2027-03-04', 2)`,
      )
      .run(placeId, userId, now, now, tripId);

    handle.sqlite
      .prepare(
        `INSERT INTO dream_boards
           (id, user_id, created_at, updated_at, name, is_main, background, position, revision)
         VALUES (?, ?, ?, ?, 'Meu quadro', 1, 'paper', 0, 2)`,
      )
      .run(boardId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO dreams
           (id, user_id, created_at, updated_at, title, horizon_kind, status, page_id, position,
            revision)
         VALUES (?, ?, ?, ?, 'Casa de pedra', 'year', 'dreaming', ?, 0, 1)`,
      )
      .run(dreamId, userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO dream_board_items
           (id, user_id, created_at, updated_at, board_id, kind, dream_id, revision)
         VALUES (?, ?, ?, ?, ?, 'dream', ?, 1)`,
      )
      .run(dreamItemId, userId, now, now, boardId, dreamId);
    handle.sqlite
      .prepare(
        `INSERT INTO dream_links
           (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
         VALUES (?, ?, ?, ?, ?, 'goal', ?, 1)`,
      )
      .run(dreamLinkId, userId, now, now, dreamId, goalId);

    handle.sqlite
      .prepare(
        `INSERT INTO reminders
           (id, user_id, created_at, updated_at, entity_type, entity_id, occurrence_at, title,
            due_at, status)
         VALUES (?, ?, ?, ?, 'event', ?, ?, 'Visita', ?, 'pending')`,
      )
      .run(reminderId, userId, now, now, eventId, now + 3_600_000, now + 3_000_000);
    handle.sqlite
      .prepare(
        `INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status, attempts)
         VALUES (?, ?, ?, ?, 'agenda.reminder_horizon', ?, 'pending', 0)`,
      )
      .run('018f0000-0000-7000-8000-000000005025', userId, now, now, now + 1000);

    const populated = [
      'users',
      'settings',
      'life_areas',
      'files',
      'pages',
      'page_contents',
      'tags',
      'taggings',
      'links',
      'cupolas',
      'cupola_members',
      'project_statuses',
      'projects',
      'project_milestones',
      'tasks',
      'task_completions',
      'calendars',
      'events',
      'routines',
      'routine_steps',
      'routine_checks',
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'goal_finance_accounts',
      'people',
      'circles',
      'person_circles',
      'person_emails',
      'travel_trips',
      'travel_stops',
      'travel_photos',
      'travel_places',
      'dream_boards',
      'dreams',
      'dream_board_items',
      'dream_links',
      'reminders',
      'jobs',
    ];
    const rowsBefore = new Map(
      populated.map((table) => [
        table,
        handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(),
      ]),
    );
    const tablesBefore = tableSqlMap(handle);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 19)).toEqual({ applied: 2 });

    for (const [table, rows] of rowsBefore) {
      expect(handle.sqlite.prepare(`SELECT * FROM "${table}" ORDER BY id`).all(), table).toEqual(
        rows,
      );
    }

    const tablesAfter = tableSqlMap(handle);
    for (const [name, sql] of tablesBefore) {
      expect(tablesAfter.get(name), name).toBe(sql);
    }

    for (const table of [
      'special_pages',
      'journal_days',
      'weekly_reviews',
      'task_focus',
      'search_recents',
      'quotes',
      'weather_cache',
    ]) {
      expect(columnNames(handle, table), table).toEqual(
        expect.arrayContaining(['id', 'user_id', 'created_at', 'updated_at']),
      );
      expect(countRows(handle, table), table).toBe(0);
    }
    expect(columnNames(handle, 'weather_cache')).not.toContain('deleted_at');
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(migrate(handle)).toEqual({ applied: 0 });
    expect(countRows(handle, 'journal_days')).toBe(0);
  });

  it('aplica 0018 (MCP) sobre banco 0017 com dados sem perder linha e sem criar dado novo', () => {
    applyMigrationsUpTo(handle, 18);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'MCP');
    const tagId = '018f0000-0000-7000-8000-000000008170';
    handle.sqlite
      .prepare(
        `INSERT INTO tags (id, user_id, created_at, updated_at, name, name_key)
         VALUES (?, ?, ?, ?, 'mcp', 'mcp')`,
      )
      .run(tagId, userId, now, now);

    expect(hasPendingMigrations(handle)).toBe(true);
    expect(migrateUpTo(handle, 19)).toEqual({ applied: 1 });

    expect(handle.sqlite.prepare('SELECT name FROM tags WHERE id = ?').pluck().get(tagId)).toBe(
      'mcp',
    );

    for (const [table, columns] of [
      [
        'mcp_clients',
        [
          'id',
          'user_id',
          'created_at',
          'updated_at',
          'deleted_at',
          'name',
          'token_hash',
          'scope',
          'last_used_at',
          'revoked_at',
        ],
      ],
      [
        'mcp_approvals',
        [
          'id',
          'user_id',
          'created_at',
          'updated_at',
          'deleted_at',
          'client_id',
          'tool',
          'args_json',
          'summary',
          'status',
          'result_json',
          'expires_at',
          'decided_at',
        ],
      ],
      [
        'mcp_access_log',
        [
          'id',
          'user_id',
          'created_at',
          'client_id',
          'tool',
          'entity_type',
          'entity_ids_json',
          'outcome',
        ],
      ],
    ] as const) {
      expect(columnNames(handle, table), table).toEqual(expect.arrayContaining([...columns]));
      expect(countRows(handle, table), table).toBe(0);
    }

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(migrate(handle)).toEqual({ applied: 0 });
  });

  it('início: os índices únicos recusam duplicata e liberam depois da exclusão lógica', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Única');
    const otherUserId = insertUser(handle, 'Outra');
    const pageId = '018f0000-0000-7000-8000-000000008100';
    const otherPageId = '018f0000-0000-7000-8000-000000008101';
    const taskId = '018f0000-0000-7000-8000-000000008102';
    const otherTaskId = '018f0000-0000-7000-8000-000000008103';
    const insertPage = handle.sqlite.prepare(
      `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
       VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
    );
    insertPage.run(pageId, userId, now, now);
    insertPage.run(otherPageId, otherUserId, now, now);
    const insertTask = handle.sqlite.prepare(
      `INSERT INTO tasks (id, user_id, created_at, updated_at, title)
       VALUES (?, ?, ?, ?, 'Foco')`,
    );
    insertTask.run(taskId, userId, now, now);
    insertTask.run(otherTaskId, otherUserId, now, now);

    const insertSpecialPage = handle.sqlite.prepare(
      `INSERT INTO special_pages (id, user_id, created_at, updated_at, kind, page_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insertSpecialPage.run(
      '018f0000-0000-7000-8000-000000008110',
      userId,
      now,
      now,
      'journal',
      pageId,
    );
    expect(() =>
      insertSpecialPage.run(
        '018f0000-0000-7000-8000-000000008111',
        userId,
        now,
        now,
        'journal',
        pageId,
      ),
    ).toThrow(/UNIQUE/);
    insertSpecialPage.run(
      '018f0000-0000-7000-8000-000000008112',
      userId,
      now,
      now,
      'reviews',
      pageId,
    );
    insertSpecialPage.run(
      '018f0000-0000-7000-8000-000000008113',
      otherUserId,
      now,
      now,
      'journal',
      otherPageId,
    );
    handle.sqlite
      .prepare('UPDATE special_pages SET deleted_at = ? WHERE id = ?')
      .run(now + 1, '018f0000-0000-7000-8000-000000008110');
    expect(() =>
      insertSpecialPage.run(
        '018f0000-0000-7000-8000-000000008114',
        userId,
        now,
        now,
        'journal',
        pageId,
      ),
    ).not.toThrow();

    const insertJournalDay = handle.sqlite.prepare(
      `INSERT INTO journal_days (id, user_id, created_at, updated_at, day)
       VALUES (?, ?, ?, ?, ?)`,
    );
    insertJournalDay.run('018f0000-0000-7000-8000-000000008120', userId, now, now, '2026-11-30');
    expect(() =>
      insertJournalDay.run('018f0000-0000-7000-8000-000000008121', userId, now, now, '2026-11-30'),
    ).toThrow(/UNIQUE/);
    insertJournalDay.run(
      '018f0000-0000-7000-8000-000000008122',
      otherUserId,
      now,
      now,
      '2026-11-30',
    );
    handle.sqlite
      .prepare('UPDATE journal_days SET deleted_at = ? WHERE id = ?')
      .run(now + 2, '018f0000-0000-7000-8000-000000008120');
    expect(() =>
      insertJournalDay.run('018f0000-0000-7000-8000-000000008123', userId, now, now, '2026-11-30'),
    ).toThrow(/UNIQUE/);

    const insertReview = handle.sqlite.prepare(
      `INSERT INTO weekly_reviews (id, user_id, created_at, updated_at, week_start, status)
       VALUES (?, ?, ?, ?, ?, 'done')`,
    );
    insertReview.run('018f0000-0000-7000-8000-000000008130', userId, now, now, '2026-11-23');
    expect(() =>
      insertReview.run('018f0000-0000-7000-8000-000000008131', userId, now, now, '2026-11-23'),
    ).toThrow(/UNIQUE/);
    insertReview.run('018f0000-0000-7000-8000-000000008132', otherUserId, now, now, '2026-11-23');
    handle.sqlite
      .prepare('UPDATE weekly_reviews SET deleted_at = ? WHERE id = ?')
      .run(now + 3, '018f0000-0000-7000-8000-000000008130');
    expect(() =>
      insertReview.run('018f0000-0000-7000-8000-000000008133', userId, now, now, '2026-11-23'),
    ).not.toThrow();

    const insertFocus = handle.sqlite.prepare(
      `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    insertFocus.run('018f0000-0000-7000-8000-000000008140', userId, now, now, taskId, '2026-11-23');
    expect(() =>
      insertFocus.run(
        '018f0000-0000-7000-8000-000000008141',
        userId,
        now,
        now,
        taskId,
        '2026-11-23',
      ),
    ).toThrow(/UNIQUE/);
    insertFocus.run(
      '018f0000-0000-7000-8000-000000008142',
      otherUserId,
      now,
      now,
      taskId,
      '2026-11-23',
    );
    insertFocus.run('018f0000-0000-7000-8000-000000008143', userId, now, now, taskId, '2026-11-30');
    handle.sqlite
      .prepare('UPDATE task_focus SET deleted_at = ? WHERE id = ?')
      .run(now + 4, '018f0000-0000-7000-8000-000000008140');
    expect(() =>
      insertFocus.run(
        '018f0000-0000-7000-8000-000000008144',
        userId,
        now,
        now,
        taskId,
        '2026-11-23',
      ),
    ).not.toThrow();

    const insertRecent = handle.sqlite.prepare(
      `INSERT INTO search_recents (id, user_id, created_at, updated_at, query, query_key, used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    insertRecent.run('018f0000-0000-7000-8000-000000008150', userId, now, now, 'Café', 'cafe', now);
    expect(() =>
      insertRecent.run(
        '018f0000-0000-7000-8000-000000008151',
        userId,
        now,
        now,
        'cafe',
        'cafe',
        now + 1,
      ),
    ).toThrow(/UNIQUE/);
    insertRecent.run(
      '018f0000-0000-7000-8000-000000008152',
      otherUserId,
      now,
      now,
      'Café',
      'cafe',
      now,
    );
    handle.sqlite
      .prepare('UPDATE search_recents SET deleted_at = ? WHERE id = ?')
      .run(now + 5, '018f0000-0000-7000-8000-000000008150');
    expect(() =>
      insertRecent.run(
        '018f0000-0000-7000-8000-000000008153',
        userId,
        now,
        now,
        'cafe',
        'cafe',
        now + 2,
      ),
    ).toThrow(/UNIQUE/);

    const insertWeather = handle.sqlite.prepare(
      `INSERT INTO weather_cache
         (id, user_id, created_at, updated_at, latitude, longitude, payload_json, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, '{}', ?)`,
    );
    insertWeather.run(
      '018f0000-0000-7000-8000-000000008160',
      userId,
      now,
      now,
      -2355000,
      -4663000,
      now,
    );
    expect(() =>
      insertWeather.run(
        '018f0000-0000-7000-8000-000000008161',
        userId,
        now,
        now,
        -2355000,
        -4663000,
        now,
      ),
    ).toThrow(/UNIQUE/);
    insertWeather.run(
      '018f0000-0000-7000-8000-000000008162',
      otherUserId,
      now,
      now,
      -2355000,
      -4663000,
      now,
    );

    expect(indexSql(handle, 'special_pages_kind_uq')).toContain(
      '(`user_id`,`kind`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'journal_days_starred_idx')).toContain(
      '(`user_id`,`starred`) WHERE "starred" = 1',
    );
    expect(indexSql(handle, 'journal_days_page_idx')).toContain(
      '(`user_id`,`page_id`) WHERE "page_id" is not null and "deleted_at" is null',
    );
    expect(indexSql(handle, 'quotes_position_idx')).toContain(
      '(`user_id`,`position`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'task_focus_week_idx')).toContain('(`user_id`,`week_start`)');
    expect(indexSql(handle, 'search_recents_used_idx')).toContain('"used_at" desc');
  });

  it('início: os CHECK recusam humor fora de 1–5, semana que não é segunda e texto acima do teto', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Check');
    const pageId = '018f0000-0000-7000-8000-000000008200';
    const taskId = '018f0000-0000-7000-8000-000000008201';
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title) VALUES (?, ?, ?, ?, 'Foco')`,
      )
      .run(taskId, userId, now, now);

    const insertJournal = handle.sqlite.prepare(
      `INSERT INTO journal_days (id, user_id, created_at, updated_at, day, mood, starred, highlight)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertJournal.run(
        '018f0000-0000-7000-8000-000000008210',
        userId,
        now,
        now,
        '2026-11-01',
        0,
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertJournal.run(
        '018f0000-0000-7000-8000-000000008211',
        userId,
        now,
        now,
        '2026-11-01',
        6,
        0,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertJournal.run(
        '018f0000-0000-7000-8000-000000008212',
        userId,
        now,
        now,
        '2026-11-01',
        1,
        2,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertJournal.run(
        '018f0000-0000-7000-8000-000000008213',
        userId,
        now,
        now,
        '2026-11-01',
        1,
        0,
        'a'.repeat(281),
      ),
    ).toThrow(/CHECK/);
    insertJournal.run(
      '018f0000-0000-7000-8000-000000008214',
      userId,
      now,
      now,
      '2026-11-01',
      1,
      0,
      'a'.repeat(280),
    );
    insertJournal.run(
      '018f0000-0000-7000-8000-000000008215',
      userId,
      now,
      now,
      '2026-11-02',
      5,
      1,
      null,
    );
    expect(
      handle.sqlite
        .prepare('SELECT mood, starred FROM journal_days WHERE id = ?')
        .get('018f0000-0000-7000-8000-000000008215'),
    ).toEqual({ mood: 5, starred: 1 });

    const insertReview = handle.sqlite.prepare(
      `INSERT INTO weekly_reviews
         (id, user_id, created_at, updated_at, week_start, status, page_id, highlight)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008220',
        userId,
        now,
        now,
        '2026-12-01',
        'done',
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008221',
        userId,
        now,
        now,
        '2026-02-30',
        'done',
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008222',
        userId,
        now,
        now,
        '2026-1-5',
        'done',
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008223',
        userId,
        now,
        now,
        '2026-11-30',
        'bogus',
        null,
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008224',
        userId,
        now,
        now,
        '2026-11-30',
        'done',
        null,
        'a'.repeat(501),
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertReview.run(
        '018f0000-0000-7000-8000-000000008225',
        userId,
        now,
        now,
        '2026-11-30',
        'skipped',
        pageId,
        null,
      ),
    ).toThrow(/CHECK/);
    insertReview.run(
      '018f0000-0000-7000-8000-000000008226',
      userId,
      now,
      now,
      '2026-11-30',
      'done',
      pageId,
      'a'.repeat(500),
    );
    insertReview.run(
      '018f0000-0000-7000-8000-000000008227',
      userId,
      now,
      now,
      '2026-12-07',
      'skipped',
      null,
      null,
    );

    const insertQuote = handle.sqlite.prepare(
      `INSERT INTO quotes (id, user_id, created_at, updated_at, text, author)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertQuote.run(
        '018f0000-0000-7000-8000-000000008230',
        userId,
        now,
        now,
        'a'.repeat(501),
        null,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertQuote.run('018f0000-0000-7000-8000-000000008231', userId, now, now, '', null),
    ).toThrow(/CHECK/);
    expect(() =>
      insertQuote.run(
        '018f0000-0000-7000-8000-000000008232',
        userId,
        now,
        now,
        'Frase',
        'a'.repeat(121),
      ),
    ).toThrow(/CHECK/);
    insertQuote.run(
      '018f0000-0000-7000-8000-000000008233',
      userId,
      now,
      now,
      'a'.repeat(500),
      'a'.repeat(120),
    );

    const insertRecent = handle.sqlite.prepare(
      `INSERT INTO search_recents (id, user_id, created_at, updated_at, query, query_key, used_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertRecent.run(
        '018f0000-0000-7000-8000-000000008240',
        userId,
        now,
        now,
        'a'.repeat(201),
        'a',
        now,
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertRecent.run('018f0000-0000-7000-8000-000000008241', userId, now, now, '', '', now),
    ).toThrow(/CHECK/);
    insertRecent.run(
      '018f0000-0000-7000-8000-000000008242',
      userId,
      now,
      now,
      'a'.repeat(200),
      'a',
      now,
    );

    const insertFocus = handle.sqlite.prepare(
      `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertFocus.run(
        '018f0000-0000-7000-8000-000000008250',
        userId,
        now,
        now,
        taskId,
        '2026-12-01',
      ),
    ).toThrow(/CHECK/);
    insertFocus.run('018f0000-0000-7000-8000-000000008251', userId, now, now, taskId, '2026-11-30');
  });

  it('início: as chaves estrangeiras recusam página, tarefa e dono inexistentes', () => {
    migrate(handle);

    const now = 1_700_000_000_000;
    const userId = insertUser(handle, 'Chaves de hoje');
    const missingId = '018f0000-0000-7000-8000-0000000082ff';
    const pageId = '018f0000-0000-7000-8000-000000008300';
    const taskId = '018f0000-0000-7000-8000-000000008301';
    handle.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
      )
      .run(pageId, userId, now, now);
    handle.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title) VALUES (?, ?, ?, ?, 'Foco')`,
      )
      .run(taskId, userId, now, now);

    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO special_pages (id, user_id, created_at, updated_at, kind, page_id)
           VALUES (?, ?, ?, ?, 'journal', ?)`,
        )
        .run('018f0000-0000-7000-8000-000000008310', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO journal_days (id, user_id, created_at, updated_at, day, page_id)
           VALUES (?, ?, ?, ?, '2026-11-30', ?)`,
        )
        .run('018f0000-0000-7000-8000-000000008311', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO weekly_reviews
             (id, user_id, created_at, updated_at, week_start, status, page_id)
           VALUES (?, ?, ?, ?, '2026-11-30', 'done', ?)`,
        )
        .run('018f0000-0000-7000-8000-000000008312', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
           VALUES (?, ?, ?, ?, ?, '2026-11-30')`,
        )
        .run('018f0000-0000-7000-8000-000000008313', userId, now, now, missingId),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO weather_cache
             (id, user_id, created_at, updated_at, latitude, longitude, payload_json, fetched_at)
           VALUES (?, ?, ?, ?, 0, 0, '{}', ?)`,
        )
        .run('018f0000-0000-7000-8000-000000008314', missingId, now, now, now),
    ).toThrow(/FOREIGN KEY/);
    expect(() =>
      handle.sqlite
        .prepare(
          `INSERT INTO quotes (id, user_id, created_at, updated_at, text)
           VALUES (?, ?, ?, ?, 'Frase')`,
        )
        .run('018f0000-0000-7000-8000-000000008315', missingId, now, now),
    ).toThrow(/FOREIGN KEY/);

    handle.sqlite
      .prepare(
        `INSERT INTO special_pages (id, user_id, created_at, updated_at, kind, page_id)
         VALUES (?, ?, ?, ?, 'journal', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000008320', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO journal_days (id, user_id, created_at, updated_at, day, page_id)
         VALUES (?, ?, ?, ?, '2026-11-30', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000008321', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO weekly_reviews
           (id, user_id, created_at, updated_at, week_start, status, page_id)
         VALUES (?, ?, ?, ?, '2026-11-30', 'done', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000008322', userId, now, now, pageId);
    handle.sqlite
      .prepare(
        `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
         VALUES (?, ?, ?, ?, ?, '2026-11-30')`,
      )
      .run('018f0000-0000-7000-8000-000000008323', userId, now, now, taskId);
    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('cria todas as tabelas do contrato com as colunas padrão', () => {
    migrate(handle);
    for (const table of CONTRACT_TABLES) {
      const columns = columnNames(handle, table);
      const expected = ['id', 'created_at'];
      if (table !== 'mcp_access_log') {
        expected.push('updated_at');
      }
      if (table !== 'weather_cache' && table !== 'mcp_access_log') {
        expected.push('deleted_at');
      }
      if (table !== 'users') {
        expected.push('user_id');
      }
      expect(columns, table).toEqual(expect.arrayContaining(expected));
    }
    expect(columnNames(handle, 'users')).not.toContain('user_id');
  });

  it('cria a tabela virtual de busca', () => {
    migrate(handle);
    const row = handle.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE name = 'search_fts'")
      .pluck()
      .get();
    expect(String(row)).toContain('fts5');
    expect(String(row)).toContain('remove_diacritics 2');
  });
});

describe('restrições do schema', () => {
  let handle: DatabaseHandle;
  let userId: string;
  const now = 1_700_000_000_000;
  const stamps = { createdAt: now, updatedAt: now };

  beforeEach(() => {
    handle = openEmptyMemoryDatabase();
    migrate(handle);
    userId = insertUser(handle);
  });

  afterEach(() => {
    handle.close();
  });

  it('recusa chave estrangeira inexistente', () => {
    expect(() =>
      handle.db
        .insert(settings)
        .values({
          userId: '018f0000-0000-7000-8000-000000000000',
          key: 'theme',
          valueJson: 'dark',
          ...stamps,
        })
        .run(),
    ).toThrow(/FOREIGN KEY/);
  });

  it('recusa valor fora da enumeração pelo CHECK do banco', () => {
    const insert = handle.sqlite.prepare(
      'INSERT INTO reminders (id, user_id, created_at, updated_at, title, due_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    expect(() =>
      insert.run('018f0000-0000-7000-8000-000000000001', userId, now, now, 'x', now, 'bogus'),
    ).toThrow(/CHECK/);
    expect(() =>
      insert.run('018f0000-0000-7000-8000-000000000002', userId, now, now, 'x', now, 'done'),
    ).not.toThrow();

    const insertJob = handle.sqlite.prepare(
      'INSERT INTO jobs (id, user_id, created_at, updated_at, kind, run_at, status) VALUES (?, ?, ?, ?, ?, ?, ?)',
    );
    expect(() =>
      insertJob.run('018f0000-0000-7000-8000-000000000003', userId, now, now, 'k', now, 'nope'),
    ).toThrow(/CHECK/);
    expect(() =>
      handle.sqlite
        .prepare(
          'INSERT INTO backups (id, user_id, created_at, updated_at, path, size, sha256, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run('018f0000-0000-7000-8000-000000000004', userId, now, now, 'p', 1, 'h', 'weekly'),
    ).toThrow(/CHECK/);
    expect(() =>
      handle.sqlite
        .prepare(
          'INSERT INTO activity_log (id, user_id, created_at, updated_at, actor_type, action, entity_type, entity_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          '018f0000-0000-7000-8000-000000000005',
          userId,
          now,
          now,
          'robot',
          'create',
          't',
          'i',
          '',
        ),
    ).toThrow(/CHECK/);
  });

  it('aplica os valores padrão e gera o id', () => {
    const [job] = handle.db
      .insert(jobs)
      .values({ userId, kind: 'backup.daily', runAt: now, ...stamps })
      .returning()
      .all();
    expect(job?.status).toBe('pending');
    expect(job?.attempts).toBe(0);
    expect(job?.id).toMatch(/^[0-9a-f-]{36}$/);

    const [reminder] = handle.db
      .insert(reminders)
      .values({ userId, title: 'x', dueAt: now, ...stamps })
      .returning()
      .all();
    expect(reminder?.status).toBe('pending');

    const [user] = handle.db.select().from(users).where(eq(users.id, userId)).all();
    expect(user?.timezone).toBe('America/Sao_Paulo');
    expect(user?.locale).toBe('pt-BR');
  });

  it('agenda: origin nasce local, colunas do Google ficam nulas e o evento do Google é único', () => {
    const [calendar] = handle.db
      .insert(calendars)
      .values({ userId, name: 'Pessoal', palette: 'blue', ...stamps })
      .returning()
      .all();
    expect(calendar?.origin).toBe('local');
    expect(calendar?.googleCalendarId).toBeNull();
    expect(calendar?.position).toBe(0);
    expect(calendar?.isVisible).toBe(true);
    expect(calendar?.isDefault).toBe(false);

    const [otherCalendar] = handle.db
      .insert(calendars)
      .values({ userId, name: 'Trabalho', palette: 'teal', position: 1, ...stamps })
      .returning()
      .all();
    const calendarId = calendar?.id ?? '';
    const otherCalendarId = otherCalendar?.id ?? '';

    const eventValues = {
      userId,
      calendarId,
      title: 'Reunião',
      startAt: now,
      endAt: now + 3_600_000,
      timeZone: 'America/Sao_Paulo',
      ...stamps,
    };
    const [event] = handle.db.insert(events).values(eventValues).returning().all();
    expect(event?.origin).toBe('local');
    expect(event?.status).toBe('confirmed');
    expect(event?.allDay).toBe(false);
    expect(event?.revision).toBe(1);
    expect(event?.reminderMinutes).toBeNull();
    expect(event?.googleEventId).toBeNull();
    expect(event?.googleEtag).toBeNull();
    expect(event?.googleRecurringEventId).toBeNull();
    expect(event?.externalUpdatedAt).toBeNull();

    const googleEvent = { ...eventValues, googleEventId: 'g-1' };
    const [first] = handle.db.insert(events).values(googleEvent).returning().all();
    expect(first?.origin).toBe('local');
    expect(() => handle.db.insert(events).values(googleEvent).run()).toThrow(/UNIQUE/);
    expect(() =>
      handle.db
        .insert(events)
        .values({ ...googleEvent, calendarId: otherCalendarId })
        .run(),
    ).not.toThrow();

    handle.db
      .update(events)
      .set(softDelete(now + 1))
      .where(eq(events.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(events).values(googleEvent).run()).not.toThrow();

    expect(() =>
      handle.sqlite
        .prepare(
          'INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run('018f0000-0000-7000-8000-000000000007', userId, now, now, 'Solto', '#ff0000'),
    ).toThrow(/CHECK/);

    const [task] = handle.db
      .insert(tasks)
      .values({ userId, title: 'Escrever', ...stamps })
      .returning()
      .all();
    expect(task?.priority).toBe('none');
    expect(task?.status).toBe('open');
    expect(task?.revision).toBe(1);
    expect(task?.projectId).toBeNull();
  });

  it('guarda e devolve colunas JSON', () => {
    handle.db
      .insert(settings)
      .values({ userId, key: 'ui', valueJson: { theme: 'dark', density: 2 }, ...stamps })
      .run();
    const [row] = handle.db
      .select()
      .from(settings)
      .where(and(scoped(settings, userId), eq(settings.key, 'ui')))
      .all();
    expect(row?.valueJson).toEqual({ theme: 'dark', density: 2 });
  });

  it('settings: chave única por usuário, liberada depois da exclusão lógica', () => {
    const values = { userId, key: 'theme', valueJson: 'dark', ...stamps };
    const [first] = handle.db.insert(settings).values(values).returning().all();
    expect(() => handle.db.insert(settings).values(values).run()).toThrow(/UNIQUE/);

    const otherUser = insertUser(handle, 'Outro');
    expect(() =>
      handle.db
        .insert(settings)
        .values({ ...values, userId: otherUser })
        .run(),
    ).not.toThrow();

    handle.db
      .update(settings)
      .set(softDelete(now + 1))
      .where(eq(settings.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(settings).values(values).run()).not.toThrow();
    expect(handle.db.select().from(settings).where(scoped(settings, userId)).all()).toHaveLength(1);
  });

  it('sessions: token_hash único', () => {
    const values = { userId, tokenHash: 'abc', expiresAt: now, lastSeenAt: now, ...stamps };
    handle.db.insert(sessions).values(values).run();
    expect(() => handle.db.insert(sessions).values(values).run()).toThrow(/UNIQUE/);
  });

  it('mcp: CHECK recusa escopo, estado e resultado fora da lista, e token_hash é único', () => {
    const insertClient = handle.sqlite.prepare(
      `INSERT INTO mcp_clients (id, user_id, created_at, updated_at, name, token_hash, scope)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    expect(() =>
      insertClient.run(
        '018f0000-0000-7000-8000-000000008400',
        userId,
        now,
        now,
        '',
        'hash-vazio',
        'read',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insertClient.run(
        '018f0000-0000-7000-8000-000000008401',
        userId,
        now,
        now,
        'Claude Code',
        'hash-1',
        'admin',
      ),
    ).toThrow(/CHECK/);
    insertClient.run(
      '018f0000-0000-7000-8000-000000008402',
      userId,
      now,
      now,
      'Claude Code',
      'hash-1',
      'read',
    );
    expect(() =>
      insertClient.run(
        '018f0000-0000-7000-8000-000000008403',
        userId,
        now,
        now,
        'Outro cliente',
        'hash-1',
        'write',
      ),
    ).toThrow(/UNIQUE/);

    const insertApproval = handle.sqlite.prepare(
      `INSERT INTO mcp_approvals
         (id, user_id, created_at, updated_at, client_id, tool, args_json, summary, status,
          expires_at)
       VALUES (?, ?, ?, ?, ?, 'apagar_tarefa', '{}', 'Apagar a tarefa', ?, ?)`,
    );
    expect(() =>
      insertApproval.run(
        '018f0000-0000-7000-8000-000000008410',
        userId,
        now,
        now,
        '018f0000-0000-7000-8000-000000008402',
        'done',
        now + 1,
      ),
    ).toThrow(/CHECK/);
    insertApproval.run(
      '018f0000-0000-7000-8000-000000008411',
      userId,
      now,
      now,
      '018f0000-0000-7000-8000-000000008402',
      'pending',
      now + 1,
    );

    const insertAccess = handle.sqlite.prepare(
      `INSERT INTO mcp_access_log
         (id, user_id, created_at, client_id, tool, entity_type, entity_ids_json, outcome)
       VALUES (?, ?, ?, ?, 'ler_nota', 'page', '[]', ?)`,
    );
    expect(() =>
      insertAccess.run(
        '018f0000-0000-7000-8000-000000008420',
        userId,
        now,
        '018f0000-0000-7000-8000-000000008402',
        'bogus',
      ),
    ).toThrow(/CHECK/);
    insertAccess.run(
      '018f0000-0000-7000-8000-000000008421',
      userId,
      now,
      '018f0000-0000-7000-8000-000000008402',
      'ok',
    );

    expect(handle.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('tags: nome único sem diferenciar maiúsculas nem acentos, liberado depois da exclusão lógica', () => {
    const tag = (name: string, owner = userId) => ({
      userId: owner,
      name,
      nameKey: tagNameKey(name),
      ...stamps,
    });
    const [first] = handle.db.insert(tags).values(tag('Ação')).returning().all();
    expect(first?.nameKey).toBe('acao');
    for (const name of ['AÇÃO', ' acao ', 'ação']) {
      expect(() => handle.db.insert(tags).values(tag(name)).run(), name).toThrow(/UNIQUE/);
    }
    expect(() => handle.db.insert(tags).values(tag('Acaso')).run()).not.toThrow();

    const otherUser = insertUser(handle, 'Outro');
    expect(() => handle.db.insert(tags).values(tag('AÇÃO', otherUser)).run()).not.toThrow();

    handle.db
      .update(tags)
      .set(softDelete(now + 1))
      .where(eq(tags.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(tags).values(tag('acao')).run()).not.toThrow();
  });

  it('tags: name_key é obrigatória', () => {
    expect(() =>
      handle.sqlite
        .prepare(
          'INSERT INTO tags (id, user_id, created_at, updated_at, name) VALUES (?, ?, ?, ?, ?)',
        )
        .run('018f0000-0000-7000-8000-000000000006', userId, now, now, 'x'),
    ).toThrow(/NOT NULL/);
  });

  it('taggings: a mesma tag só entra uma vez por entidade, liberada depois da exclusão lógica', () => {
    const newTag = (name: string) => {
      const [row] = handle.db
        .insert(tags)
        .values({ userId, name, nameKey: tagNameKey(name), ...stamps })
        .returning({ id: tags.id })
        .all();
      if (row === undefined) {
        throw new Error('Tag de teste não foi criada');
      }
      return row.id;
    };
    const tagId = newTag('casa');
    const values = { userId, tagId, entityType: 'note', entityId: 'n1', ...stamps };

    const [first] = handle.db.insert(taggings).values(values).returning().all();
    expect(() => handle.db.insert(taggings).values(values).run()).toThrow(/UNIQUE/);

    expect(() =>
      handle.db
        .insert(taggings)
        .values({ ...values, entityId: 'n2' })
        .run(),
    ).not.toThrow();
    expect(() =>
      handle.db
        .insert(taggings)
        .values({ ...values, entityType: 'task' })
        .run(),
    ).not.toThrow();
    expect(() =>
      handle.db
        .insert(taggings)
        .values({ ...values, tagId: newTag('rua') })
        .run(),
    ).not.toThrow();

    handle.db
      .update(taggings)
      .set(softDelete(now + 1))
      .where(eq(taggings.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(taggings).values(values).run()).not.toThrow();
  });

  it('links: único por origem, destino e relação', () => {
    const values = {
      userId,
      sourceType: 'note',
      sourceId: 'a',
      targetType: 'task',
      targetId: 'b',
      relation: 'related',
      ...stamps,
    };
    const [first] = handle.db.insert(links).values(values).returning().all();
    expect(() => handle.db.insert(links).values(values).run()).toThrow(/UNIQUE/);
    expect(() =>
      handle.db
        .insert(links)
        .values({ ...values, relation: 'blocks' })
        .run(),
    ).not.toThrow();

    handle.db
      .update(links)
      .set(softDelete(now + 1))
      .where(eq(links.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(links).values(values).run()).not.toThrow();
  });
});
