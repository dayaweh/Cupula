import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { dumpTable, listTables, loadTable, UnknownTableError } from './export.ts';
import type { DatabaseHandle } from './open.ts';
import { seedPersonalCupola } from './projects-seed.ts';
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
      'circles',
      'cupola_members',
      'cupolas',
      'custom_field_defs',
      'custom_field_values',
      'event_exceptions',
      'event_people',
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
      'people',
      'person_circles',
      'person_dates',
      'person_emails',
      'person_import_batches',
      'person_interactions',
      'person_links',
      'person_phones',
      'project_member_areas',
      'project_milestones',
      'project_statuses',
      'projects',
      'reminders',
      'routine_checks',
      'routine_steps',
      'routines',
      'sessions',
      'settings',
      'taggings',
      'tags',
      'task_completions',
      'task_people',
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

    const cupolaId = seedPersonalCupola(source, { userId, now });
    const statusId = String(
      source.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    const lifeAreaId = '018f0000-0000-7000-8000-0000000000a0';
    const fileId = '018f0000-0000-7000-8000-0000000000a1';
    const pageId = '018f0000-0000-7000-8000-0000000000a2';
    const calendarId = '018f0000-0000-7000-8000-0000000000a3';
    const projectId = '018f0000-0000-7000-8000-0000000000a5';
    const milestoneId = '018f0000-0000-7000-8000-0000000000a6';
    const taskId = '018f0000-0000-7000-8000-0000000000a7';
    const eventId = '018f0000-0000-7000-8000-0000000000a8';
    source.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Casa', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'k1', 'h1', 'image/png', 100, 'capa.png')`,
      )
      .run(fileId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id, cupola_id)
         VALUES (?, ?, ?, ?, 'Reforma', 'reforma', ?, ?)`,
      )
      .run(pageId, userId, now, now, fileId, cupolaId);
    source.sqlite
      .prepare(
        `INSERT INTO page_contents
           (id, user_id, created_at, updated_at, page_id, content_json, content_text,
            content_bytes, content_hash, revision)
         VALUES (?, ?, ?, ?, ?, '{"type":"doc"}', 'texto', 5, 'hash-1', 1)`,
      )
      .run('018f0000-0000-7000-8000-0000000000a9', userId, now, now, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO page_versions
           (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type,
            revision, size)
         VALUES (?, ?, ?, ?, ?, 'Reforma', '{"type":"doc"}', 'auto', 'user', 1, 5)`,
      )
      .run('018f0000-0000-7000-8000-0000000000aa', userId, now, now, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-0000000000ab', userId, now, now, fileId, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO taggings (id, user_id, created_at, updated_at, tag_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, (SELECT id FROM tags WHERE user_id = ? AND name_key = 'casa'),
                 'page', ?)`,
      )
      .run('018f0000-0000-7000-8000-0000000000ac', userId, now, now, userId, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id,
            relation)
         VALUES (?, ?, ?, ?, 'page', ?, 'tag', (SELECT id FROM tags WHERE user_id = ? AND name_key = 'casa'), 'related')`,
      )
      .run('018f0000-0000-7000-8000-0000000000ad', userId, now, now, pageId, userId);
    source.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, page_id,
            remind_enabled, manual_progress, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Reforma da cozinha', 'amber', ?, 1, 40, 2)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO project_milestones
           (id, user_id, created_at, updated_at, project_id, title, day, revision)
         VALUES (?, ?, ?, ?, ?, 'Demolição', '2026-12-01', 3)`,
      )
      .run(milestoneId, userId, now, now, projectId);
    source.sqlite
      .prepare(
        `INSERT INTO project_member_areas
           (id, user_id, created_at, updated_at, project_id, life_area_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-0000000000ae', userId, now, now, projectId, lifeAreaId);
    source.sqlite
      .prepare(
        `INSERT INTO tasks
           (id, user_id, created_at, updated_at, title, status, project_id, milestone_id, position,
            revision, due_key, priority_rank)
         VALUES (?, ?, ?, ?, 'Quebrar azulejo', 'open', ?, ?, 0, 1, 8000000000000000, 0)`,
      )
      .run(taskId, userId, now, now, projectId, milestoneId);
    source.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone,
            task_id, task_occurrence_at)
         VALUES (?, ?, ?, ?, ?, 'Bloco', ?, ?, 'America/Sao_Paulo', ?, NULL)`,
      )
      .run(eventId, userId, now, now, calendarId, now, now + 1_800_000, taskId);

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));
    expect(dump.get('users')).toHaveLength(1);
    expect(dump.get('tags')).toHaveLength(2);
    expect(dump.get('settings')?.[0]?.['value_json']).toBe('{"theme":"dark"}');
    expect(dump.get('cupolas')).toHaveLength(1);
    expect(dump.get('cupola_members')).toHaveLength(1);
    expect(dump.get('project_statuses')).toHaveLength(6);
    expect(dump.get('projects')).toHaveLength(1);
    expect(dump.get('project_milestones')).toHaveLength(1);
    expect(dump.get('project_member_areas')).toHaveLength(1);
    expect(dump.get('page_contents')).toHaveLength(1);
    expect(dump.get('page_versions')).toHaveLength(1);
    expect(dump.get('attachments')).toHaveLength(1);
    expect(dump.get('links')).toHaveLength(1);
    expect(dump.get('taggings')).toHaveLength(1);
    expect(dump.get('files')).toHaveLength(1);
    expect(dump.get('sessions')).toEqual([]);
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

  it('leva as tabelas de Pessoas com filhos, foto e menção na ida e volta', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Pessoas');

    const lifeAreaId = '018f0000-0000-7000-8000-000000000150';
    const photoFileId = '018f0000-0000-7000-8000-000000000151';
    const pageId = '018f0000-0000-7000-8000-000000000152';
    const circleId = '018f0000-0000-7000-8000-000000000153';
    const batchId = '018f0000-0000-7000-8000-000000000154';
    const personId = '018f0000-0000-7000-8000-000000000155';
    const calendarId = '018f0000-0000-7000-8000-000000000156';
    const eventId = '018f0000-0000-7000-8000-000000000157';
    const taskId = '018f0000-0000-7000-8000-000000000158';

    source.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Casa', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO files
           (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
         VALUES (?, ?, ?, ?, 'foto-k', 'foto-h', 'image/webp', 2048, 'helena.webp')`,
      )
      .run(photoFileId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Helena', 'helena')`,
      )
      .run(pageId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO circles
           (id, user_id, created_at, updated_at, name, name_key, palette, position, revision)
         VALUES (?, ?, ?, ?, 'Família', 'familia', 'magenta', 0, 1)`,
      )
      .run(circleId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO person_import_batches
           (id, user_id, created_at, updated_at, file_name, contact_count, imported_count,
            duplicate_count, skipped_count)
         VALUES (?, ?, ?, ?, 'contatos.vcf', 10, 8, 1, 1)`,
      )
      .run(batchId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO people
           (id, user_id, created_at, updated_at, name, name_key, nickname, photo_file_id, company,
            role, met_where, page_id, life_area_id, birth_month, birth_day, birth_year,
            remind_days_before, contact_every_days, cadence_started_day, contact_snoozed_until,
            import_batch_id, revision)
         VALUES (?, ?, ?, ?, 'Helena Prado', 'helena prado', 'Hel', ?, 'Ateliê', 'Ceramista',
                 'Feira de arte', ?, ?, 11, 12, 1992, 3, 30, '2026-01-01', '2026-02-01', ?, 4)`,
      )
      .run(personId, userId, now, now, photoFileId, pageId, lifeAreaId, batchId);
    source.sqlite
      .prepare(
        `INSERT INTO person_circles (id, user_id, created_at, updated_at, person_id, circle_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 2)`,
      )
      .run('018f0000-0000-7000-8000-000000000159', userId, now, now, personId, circleId);
    source.sqlite
      .prepare(
        `INSERT INTO person_interactions
           (id, user_id, created_at, updated_at, person_id, kind, occurred_on, summary, revision)
         VALUES (?, ?, ?, ?, ?, 'meeting', '2026-11-10', 'Almoço no centro', 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000015a', userId, now, now, personId);
    source.sqlite
      .prepare(
        `INSERT INTO person_dates
           (id, user_id, created_at, updated_at, person_id, label, month, day, year, yearly, revision)
         VALUES (?, ?, ?, ?, ?, 'Casamento', 5, 3, 2018, 1, 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000015b', userId, now, now, personId);
    source.sqlite
      .prepare(
        `INSERT INTO person_emails
           (id, user_id, created_at, updated_at, person_id, label, address, address_key, revision)
         VALUES (?, ?, ?, ?, ?, 'Pessoal', 'Helena@Exemplo.com', 'helena@exemplo.com', 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000015c', userId, now, now, personId);
    source.sqlite
      .prepare(
        `INSERT INTO person_phones
           (id, user_id, created_at, updated_at, person_id, label, number, number_key, revision)
         VALUES (?, ?, ?, ?, ?, 'Celular', '+55 (11) 98765-4321', '5511987654321', 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000015d', userId, now, now, personId);
    source.sqlite
      .prepare(
        `INSERT INTO person_links
           (id, user_id, created_at, updated_at, person_id, label, url, revision)
         VALUES (?, ?, ?, ?, ?, 'Instagram', 'https://instagram.com/helena', 1)`,
      )
      .run('018f0000-0000-7000-8000-00000000015e', userId, now, now, personId);
    source.sqlite
      .prepare(
        `INSERT INTO links
           (id, user_id, created_at, updated_at, source_type, source_id, target_type, target_id,
            relation, meta_json)
         VALUES (?, ?, ?, ?, 'page', ?, 'person', ?, 'mentions', '{"name":"Helena Prado"}')`,
      )
      .run('018f0000-0000-7000-8000-00000000015f', userId, now, now, pageId, personId);
    source.sqlite
      .prepare(
        `INSERT INTO calendars (id, user_id, created_at, updated_at, name, palette)
         VALUES (?, ?, ?, ?, 'Pessoal', 'blue')`,
      )
      .run(calendarId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO events
           (id, user_id, created_at, updated_at, calendar_id, title, start_at, end_at, time_zone)
         VALUES (?, ?, ?, ?, ?, 'Almoço', ?, ?, 'America/Sao_Paulo')`,
      )
      .run(eventId, userId, now, now, calendarId, now - 3_600_000, now - 1_800_000);
    source.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title, status, position)
         VALUES (?, ?, ?, ?, 'Ligar para Helena', 'open', 0)`,
      )
      .run(taskId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO event_people (id, user_id, created_at, updated_at, event_id, person_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000000160', userId, now, now, eventId, personId);
    source.sqlite
      .prepare(
        `INSERT INTO task_people (id, user_id, created_at, updated_at, task_id, person_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000000161', userId, now, now, taskId, personId);

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));
    expect(dump.get('people')).toHaveLength(1);
    expect(dump.get('people')?.[0]).toMatchObject({
      id: personId,
      photo_file_id: photoFileId,
      page_id: pageId,
      life_area_id: lifeAreaId,
      import_batch_id: batchId,
      revision: 4,
    });
    expect(dump.get('circles')).toHaveLength(1);
    expect(dump.get('person_circles')).toHaveLength(1);
    expect(dump.get('person_interactions')).toHaveLength(1);
    expect(dump.get('person_dates')).toHaveLength(1);
    expect(dump.get('person_emails')).toHaveLength(1);
    expect(dump.get('person_phones')).toHaveLength(1);
    expect(dump.get('person_links')).toHaveLength(1);
    expect(dump.get('event_people')).toHaveLength(1);
    expect(dump.get('task_people')).toHaveLength(1);
    expect(dump.get('person_import_batches')).toHaveLength(1);
    expect(dump.get('files')?.map((row) => row['id'])).toContain(photoFileId);
    expect(dump.get('links')?.map((row) => row['relation'])).toContain('mentions');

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
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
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
