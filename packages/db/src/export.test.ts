import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DreamImportError,
  DREAM_IMPORT_TABLES,
  dumpTable,
  listTables,
  loadTable,
  settleDreamImport,
  settleTodayImport,
  UnknownTableError,
} from './export.ts';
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
      'dream_board_items',
      'dream_boards',
      'dream_links',
      'dreams',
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
      'journal_days',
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
      'quotes',
      'reminders',
      'routine_checks',
      'routine_steps',
      'routines',
      'search_recents',
      'sessions',
      'settings',
      'special_pages',
      'taggings',
      'tags',
      'task_completions',
      'task_focus',
      'task_people',
      'tasks',
      'travel_budgets',
      'travel_checklist_items',
      'travel_checklist_template_items',
      'travel_checklist_templates',
      'travel_checklists',
      'travel_companions',
      'travel_expenses',
      'travel_itinerary_items',
      'travel_photos',
      'travel_places',
      'travel_rates',
      'travel_reservations',
      'travel_stops',
      'travel_trips',
      'users',
      'weekly_reviews',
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

  it('leva as tabelas de Viagens com filhos, fotos, anexos e a coluna do lançamento', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Viagens');

    const cupolaId = seedPersonalCupola(source, { userId, now });
    const lifeAreaId = '018f0000-0000-7000-8000-000000000250';
    const coverFileId = '018f0000-0000-7000-8000-000000000251';
    const photoFileId = '018f0000-0000-7000-8000-000000000252';
    const attachmentFileId = '018f0000-0000-7000-8000-000000000253';
    const pageId = '018f0000-0000-7000-8000-000000000254';
    const goalId = '018f0000-0000-7000-8000-000000000255';
    const accountId = '018f0000-0000-7000-8000-000000000256';
    const categoryId = '018f0000-0000-7000-8000-000000000257';
    const personId = '018f0000-0000-7000-8000-000000000258';
    const tripId = '018f0000-0000-7000-8000-000000000259';
    const stopId = '018f0000-0000-7000-8000-00000000025a';
    const itemId = '018f0000-0000-7000-8000-00000000025b';
    const reservationId = '018f0000-0000-7000-8000-00000000025c';
    const expenseId = '018f0000-0000-7000-8000-00000000025d';
    const transactionId = '018f0000-0000-7000-8000-00000000025e';
    const budgetId = '018f0000-0000-7000-8000-00000000025f';
    const rateId = '018f0000-0000-7000-8000-000000000260';
    const templateId = '018f0000-0000-7000-8000-000000000261';
    const templateItemId = '018f0000-0000-7000-8000-000000000262';
    const checklistId = '018f0000-0000-7000-8000-000000000263';
    const checklistItemId = '018f0000-0000-7000-8000-000000000264';
    const photoId = '018f0000-0000-7000-8000-000000000265';
    const placeId = '018f0000-0000-7000-8000-000000000266';
    const companionId = '018f0000-0000-7000-8000-000000000267';
    const attachmentId = '018f0000-0000-7000-8000-000000000268';

    source.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lazer', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    const insertFile = source.sqlite.prepare(
      `INSERT INTO files
         (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertFile.run(
      coverFileId,
      userId,
      now,
      now,
      'capa',
      'h-capa',
      'image/webp',
      1024,
      'capa.webp',
    );
    insertFile.run(
      photoFileId,
      userId,
      now,
      now,
      'foto',
      'h-foto',
      'image/webp',
      2048,
      'lisboa.webp',
    );
    insertFile.run(
      attachmentFileId,
      userId,
      now,
      now,
      'bilhete',
      'h-bilhete',
      'application/pdf',
      4096,
      'bilhete.pdf',
    );
    source.sqlite
      .prepare(
        `INSERT INTO pages
           (id, user_id, created_at, updated_at, title, title_key, cover_file_id)
         VALUES (?, ?, ?, ?, 'Lisboa e Porto', 'lisboa e porto', ?)`,
      )
      .run(pageId, userId, now, now, coverFileId);
    source.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, start_day)
         VALUES (?, ?, ?, ?, 'Viagem', 'numeric', '2026-01-01')`,
      )
      .run(goalId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO finance_accounts
           (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day,
            color)
         VALUES (?, ?, ?, ?, 'Corrente', 'checking', 0, '2026-01-01', '#5b7f6a')`,
      )
      .run(accountId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO finance_categories (id, user_id, created_at, updated_at, name, kind, color)
         VALUES (?, ?, ?, ?, 'Viagem', 'expense', '#8f9eb0')`,
      )
      .run(categoryId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO people (id, user_id, created_at, updated_at, name, name_key, revision)
         VALUES (?, ?, ?, ?, 'Helena Prado', 'helena prado', 1)`,
      )
      .run(personId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO travel_trips
           (id, user_id, created_at, updated_at, cupola_id, name, cover_file_id, life_area_id,
            page_id, status, start_day, end_day, time_zone, default_account_id, budget_total_cents,
            remind_enabled, goal_id, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Lisboa e Porto 2027', ?, ?, ?, 'planning', '2027-03-03',
                 '2027-03-09', 'Europe/Lisbon', ?, 120000, 1, ?, 0, 4)`,
      )
      .run(tripId, userId, now, now, cupolaId, coverFileId, lifeAreaId, pageId, accountId, goalId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_stops
           (id, user_id, created_at, updated_at, trip_id, city, country, country_code, start_day,
            end_day, time_zone, lat_e6, lon_e6, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Lisboa', 'Portugal', 'PT', '2027-03-03', '2027-03-06',
                 'Europe/Lisbon', 38475800, -9136980, 0, 2)`,
      )
      .run(stopId, userId, now, now, tripId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_itinerary_items
           (id, user_id, created_at, updated_at, trip_id, day, position, title, time, place, note,
            link, revision)
         VALUES (?, ?, ?, ?, ?, '2027-03-04', 0, 'Torre de Belém', '10:00', 'Belém',
                 'Levar água', 'https://exemplo.com/torre', 2)`,
      )
      .run(itemId, userId, now, now, tripId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_reservations
           (id, user_id, created_at, updated_at, trip_id, type, title, start_at, end_at, time_zone,
            place, confirmation_code, amount_minor, currency, status, paid, remind_minutes, note,
            airline, flight_number, origin, destination, revision)
         VALUES (?, ?, ?, ?, ?, 'flight', 'Voo TP123', ?, ?, 'Europe/Lisbon', 'Lisboa',
                 'ABC123', 42000, 'EUR', 'confirmed', 1, 1440, 'Janela', 'TAP', 'TP123',
                 'GRU', 'LIS', 3)`,
      )
      .run(reservationId, userId, now, now, tripId, now + 3_600_000, now + 7_200_000);
    source.sqlite
      .prepare(
        `INSERT INTO travel_expenses
           (id, user_id, created_at, updated_at, trip_id, category, description, day, amount_minor,
            currency, rate_scaled, rate_source, rate_day, brl_cents, account_id, paid_by_user_id,
            reservation_id, transaction_id, revision)
         VALUES (?, ?, ?, ?, ?, 'transport', 'Voo TP123', '2026-11-15', 42000, 'EUR', 612000000,
                 'api', '2026-11-15', 257040, ?, ?, ?, NULL, 2)`,
      )
      .run(expenseId, userId, now, now, tripId, accountId, userId, reservationId);
    source.sqlite
      .prepare(
        `INSERT INTO finance_transactions
           (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
            description, note, status, travel_expense_id, revision)
         VALUES (?, ?, ?, ?, 'expense', '2026-11-15', 257040, ?, ?, 'Voo TP123',
                 'Viagem: Lisboa e Porto 2027', 'cleared', ?, 2)`,
      )
      .run(transactionId, userId, now, now, accountId, categoryId, expenseId);
    source.sqlite
      .prepare('UPDATE travel_expenses SET transaction_id = ? WHERE id = ?')
      .run(transactionId, expenseId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_budgets
           (id, user_id, created_at, updated_at, trip_id, category, planned_cents, revision)
         VALUES (?, ?, ?, ?, ?, 'transport', 120000, 2)`,
      )
      .run(budgetId, userId, now, now, tripId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_rates
           (id, user_id, created_at, updated_at, currency, day, rate_scaled, source, fetched_at)
         VALUES (?, ?, ?, ?, 'EUR', '2026-11-15', 612000000, 'awesomeapi', ?)`,
      )
      .run(rateId, userId, now, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklist_templates
           (id, user_id, created_at, updated_at, name, position, revision)
         VALUES (?, ?, ?, ?, 'Mala', 0, 1)`,
      )
      .run(templateId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklist_template_items
           (id, user_id, created_at, updated_at, template_id, title, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Documentos', 0, 1)`,
      )
      .run(templateItemId, userId, now, now, templateId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklists
           (id, user_id, created_at, updated_at, trip_id, template_id, name, position,
            checked_count, item_count, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Mala', 0, 1, 2, 2)`,
      )
      .run(checklistId, userId, now, now, tripId, templateId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklist_items
           (id, user_id, created_at, updated_at, checklist_id, title, checked, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Documentos', 1, 0, 2)`,
      )
      .run(checklistItemId, userId, now, now, checklistId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklist_items
           (id, user_id, created_at, updated_at, checklist_id, title, checked, position, revision)
         VALUES (?, ?, ?, ?, ?, 'Roupas', 0, 1, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000000269', userId, now, now, checklistId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_photos
           (id, user_id, created_at, updated_at, trip_id, file_id, position, caption, taken_day,
            revision)
         VALUES (?, ?, ?, ?, ?, ?, 0, 'Mosteiro', '2027-03-04', 2)`,
      )
      .run(photoId, userId, now, now, tripId, photoFileId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_places
           (id, user_id, created_at, updated_at, name, city, country, country_code, lat_e6, lon_e6,
            note, kind, trip_id, itinerary_item_id, visited_day, revision)
         VALUES (?, ?, ?, ?, 'Torre de Belém', 'Lisboa', 'Portugal', 'PT', 38475800, -9136980,
                 'Vale a pena', 'visited', ?, ?, '2027-03-04', 2)`,
      )
      .run(placeId, userId, now, now, tripId, itemId);
    source.sqlite
      .prepare(
        `INSERT INTO travel_companions
           (id, user_id, created_at, updated_at, trip_id, person_id, revision)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(companionId, userId, now, now, tripId, personId);
    source.sqlite
      .prepare(
        `INSERT INTO attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id)
         VALUES (?, ?, ?, ?, ?, 'travel_reservation', ?)`,
      )
      .run(attachmentId, userId, now, now, attachmentFileId, reservationId);

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));

    expect(dump.get('travel_trips')).toHaveLength(1);
    expect(dump.get('travel_trips')?.[0]).toMatchObject({
      id: tripId,
      cupola_id: cupolaId,
      cover_file_id: coverFileId,
      life_area_id: lifeAreaId,
      page_id: pageId,
      default_account_id: accountId,
      goal_id: goalId,
      status: 'planning',
      budget_total_cents: 120000,
      revision: 4,
    });
    expect(dump.get('travel_stops')).toHaveLength(1);
    expect(dump.get('travel_itinerary_items')).toHaveLength(1);
    expect(dump.get('travel_reservations')?.[0]).toMatchObject({
      id: reservationId,
      type: 'flight',
      confirmation_code: 'ABC123',
      currency: 'EUR',
      amount_minor: 42000,
      paid: 1,
      revision: 3,
    });
    expect(dump.get('travel_expenses')?.[0]).toMatchObject({
      id: expenseId,
      reservation_id: reservationId,
      transaction_id: transactionId,
      rate_scaled: 612000000,
      brl_cents: 257040,
      revision: 2,
    });
    expect(dump.get('travel_budgets')).toHaveLength(1);
    expect(dump.get('travel_rates')).toHaveLength(1);
    expect(dump.get('travel_checklist_templates')).toHaveLength(1);
    expect(dump.get('travel_checklist_template_items')).toHaveLength(1);
    expect(dump.get('travel_checklists')).toHaveLength(1);
    expect(dump.get('travel_checklist_items')).toHaveLength(2);
    expect(dump.get('travel_photos')).toHaveLength(1);
    expect(dump.get('travel_places')).toHaveLength(1);
    expect(dump.get('travel_companions')).toHaveLength(1);
    expect(dump.get('finance_transactions')?.[0]?.['travel_expense_id']).toBe(expenseId);
    expect(dump.get('files')?.map((row) => row['id'])).toEqual(
      expect.arrayContaining([coverFileId, photoFileId, attachmentFileId]),
    );
    expect(dump.get('attachments')?.[0]).toMatchObject({
      entity_type: 'travel_reservation',
      entity_id: reservationId,
    });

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

  it('recalcula os contadores da checklist na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Contadores');
    const tripId = '018f0000-0000-7000-8000-000000000270';
    const checklistId = '018f0000-0000-7000-8000-000000000271';

    source.sqlite
      .prepare(
        `INSERT INTO travel_trips (id, user_id, created_at, updated_at, name, status, time_zone, revision)
         VALUES (?, ?, ?, ?, 'Lisboa', 'planning', 'Europe/Lisbon', 1)`,
      )
      .run(tripId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO travel_checklists
           (id, user_id, created_at, updated_at, trip_id, name, position, checked_count, item_count,
            revision)
         VALUES (?, ?, ?, ?, ?, 'Mala', 0, 7, 9, 1)`,
      )
      .run(checklistId, userId, now, now, tripId);
    const insertItem = source.sqlite.prepare(
      `INSERT INTO travel_checklist_items
         (id, user_id, created_at, updated_at, deleted_at, checklist_id, title, checked, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-000000000272',
      userId,
      now,
      now,
      null,
      checklistId,
      'Documentos',
      1,
      0,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-000000000273',
      userId,
      now,
      now,
      null,
      checklistId,
      'Roupas',
      0,
      1,
    );
    insertItem.run(
      '018f0000-0000-7000-8000-000000000274',
      userId,
      now,
      now,
      now + 1,
      checklistId,
      'Remédios',
      1,
      2,
    );

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));
    expect(dump.get('travel_checklists')?.[0]).toMatchObject({
      checked_count: 7,
      item_count: 9,
    });

    const loadAll = target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      for (const table of tables) {
        loadTable(target, table, dump.get(table) ?? []);
      }
    });
    loadAll();

    expect(dumpTable(target, 'travel_checklists')).toEqual([
      expect.objectContaining({ id: checklistId, checked_count: 1, item_count: 2 }),
    ]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('leva as tabelas do Quadro dos Sonhos com filhos, arquivos e ligações', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Sonhadora');
    const cupolaId = seedPersonalCupola(source, { userId, now });
    const lifeAreaId = '018f0000-0000-7000-8000-000000000300';
    const pageId = '018f0000-0000-7000-8000-000000000301';
    const imageFileId = '018f0000-0000-7000-8000-000000000302';
    const imageThumbFileId = '018f0000-0000-7000-8000-000000000303';
    const realizedFileId = '018f0000-0000-7000-8000-000000000304';
    const realizedThumbFileId = '018f0000-0000-7000-8000-000000000305';
    const backgroundFileId = '018f0000-0000-7000-8000-000000000306';
    const backgroundThumbFileId = '018f0000-0000-7000-8000-000000000307';
    const goalId = '018f0000-0000-7000-8000-000000000308';
    const projectId = '018f0000-0000-7000-8000-000000000309';
    const boardId = '018f0000-0000-7000-8000-00000000030a';
    const cupolaBoardId = '018f0000-0000-7000-8000-00000000030b';
    const dreamId = '018f0000-0000-7000-8000-00000000030c';
    const realizedDreamId = '018f0000-0000-7000-8000-00000000030d';
    const dreamItemId = '018f0000-0000-7000-8000-00000000030e';
    const textItemId = '018f0000-0000-7000-8000-00000000030f';
    const imageItemId = '018f0000-0000-7000-8000-000000000310';
    const goalLinkId = '018f0000-0000-7000-8000-000000000311';
    const projectLinkId = '018f0000-0000-7000-8000-000000000312';

    source.sqlite
      .prepare(
        `INSERT INTO life_areas (id, user_id, created_at, updated_at, name, position)
         VALUES (?, ?, ?, ?, 'Lar', 0)`,
      )
      .run(lifeAreaId, userId, now, now);
    const insertFile = source.sqlite.prepare(
      `INSERT INTO files
         (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
       VALUES (?, ?, ?, ?, ?, ?, 'image/webp', 2048, ?)`,
    );
    for (const [index, fileId] of [
      imageFileId,
      imageThumbFileId,
      realizedFileId,
      realizedThumbFileId,
      backgroundFileId,
      backgroundThumbFileId,
    ].entries()) {
      insertFile.run(fileId, userId, now, now, `k${index}`, `h${index}`, `foto-${index}.webp`);
    }
    source.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Casa de pedra', 'casa de pedra')`,
      )
      .run(pageId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, title, kind, start_day)
         VALUES (?, ?, ?, ?, 'Entrada da casa', 'numeric', '2026-01-01')`,
      )
      .run(goalId, userId, now, now);
    const statusId = String(
      source.sqlite
        .prepare('SELECT id FROM project_statuses WHERE cupola_id = ? ORDER BY position LIMIT 1')
        .pluck()
        .get(cupolaId),
    );
    source.sqlite
      .prepare(
        `INSERT INTO projects
           (id, user_id, created_at, updated_at, cupola_id, status_id, name, palette, revision)
         VALUES (?, ?, ?, ?, ?, ?, 'Reforma', 'amber', 1)`,
      )
      .run(projectId, userId, now, now, cupolaId, statusId);

    const insertBoard = source.sqlite.prepare(
      `INSERT INTO dream_boards
         (id, user_id, created_at, updated_at, cupola_id, name, is_main, background,
          background_file_id, background_thumb_file_id, layout_revision, position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)`,
    );
    insertBoard.run(
      boardId,
      userId,
      now,
      now,
      null,
      'Meu quadro',
      1,
      'image',
      backgroundFileId,
      backgroundThumbFileId,
      4,
    );
    insertBoard.run(cupolaBoardId, userId, now, now, cupolaId, 'Casa', 1, 'night', null, null, 2);

    source.sqlite
      .prepare(
        `INSERT INTO dreams
           (id, user_id, created_at, updated_at, cupola_id, title, phrase, image_file_id,
            image_thumb_file_id, image_source, credit_creator, credit_creator_url, credit_license,
            credit_license_version, credit_license_url, credit_landing_url, credit_source_id,
            life_area_id, horizon_kind, horizon_year, status, page_id, position, revision)
         VALUES (?, ?, ?, ?, NULL, 'Casa de pedra', 'Acordar com o mar', ?, ?, 'openverse',
                 'Autora', 'https://exemplo.com/autora', 'by-sa', '4.0',
                 'https://exemplo.com/licenca', 'https://exemplo.com/origem',
                 '018f0000-0000-7000-8000-000000000313', ?, 'year', 2027, 'dreaming', ?, 0, 3)`,
      )
      .run(dreamId, userId, now, now, imageFileId, imageThumbFileId, lifeAreaId, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO dreams
           (id, user_id, created_at, updated_at, cupola_id, title, horizon_kind, horizon_day,
            status, realized_day, realized_note, realized_file_id, realized_thumb_file_id,
            position, revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra', 'date', '2027-03-15', 'realized', '2026-11-20',
                 'Foi lindo', ?, ?, 1, 2)`,
      )
      .run(realizedDreamId, userId, now, now, cupolaId, realizedFileId, realizedThumbFileId);

    const insertItem = source.sqlite.prepare(
      `INSERT INTO dream_board_items
         (id, user_id, created_at, updated_at, board_id, kind, dream_id, text, text_style,
          image_file_id, image_thumb_file_id, image_source, x, y, width, height, rotation, z,
          mosaic_position, revision)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    insertItem.run(
      dreamItemId,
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
      -120,
      80,
      320,
      240,
      8,
      2,
      0,
      3,
    );
    insertItem.run(
      textItemId,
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
      200,
      40,
      400,
      120,
      -4,
      1,
      1,
      2,
    );
    insertItem.run(
      imageItemId,
      userId,
      now,
      now,
      boardId,
      'image',
      null,
      null,
      null,
      imageFileId,
      imageThumbFileId,
      'openverse',
      0,
      0,
      480,
      360,
      0,
      0,
      2,
      1,
    );

    source.sqlite
      .prepare(
        `INSERT INTO dream_links
           (id, user_id, created_at, updated_at, dream_id, target_type, target_id,
            suggestion_dismissed_at, revision)
         VALUES (?, ?, ?, ?, ?, 'goal', ?, ?, 2)`,
      )
      .run(goalLinkId, userId, now, now, dreamId, goalId, now + 10);
    source.sqlite
      .prepare(
        `INSERT INTO dream_links
           (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
         VALUES (?, ?, ?, ?, ?, 'project', ?, 1)`,
      )
      .run(projectLinkId, userId, now, now, dreamId, projectId);

    const tables = listTables(source);
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));

    expect(dump.get('dream_boards')).toHaveLength(2);
    expect(dump.get('dream_boards')?.[0]).toMatchObject({
      id: boardId,
      cupola_id: null,
      is_main: 1,
      background: 'image',
      background_file_id: backgroundFileId,
      background_thumb_file_id: backgroundThumbFileId,
      layout_revision: 4,
    });
    expect(dump.get('dreams')).toHaveLength(2);
    expect(dump.get('dreams')?.[0]).toMatchObject({
      id: dreamId,
      image_source: 'openverse',
      credit_license: 'by-sa',
      horizon_kind: 'year',
      horizon_year: 2027,
      status: 'dreaming',
      page_id: pageId,
      revision: 3,
    });
    expect(dump.get('dreams')?.find((row) => row['id'] === realizedDreamId)).toMatchObject({
      status: 'realized',
      realized_day: '2026-11-20',
      realized_file_id: realizedFileId,
      realized_thumb_file_id: realizedThumbFileId,
    });
    expect(dump.get('dream_board_items')).toHaveLength(3);
    expect(dump.get('dream_board_items')?.[0]).toMatchObject({
      id: dreamItemId,
      kind: 'dream',
      dream_id: dreamId,
      x: -120,
      y: 80,
      width: 320,
      height: 240,
      rotation: 8,
      z: 2,
      mosaic_position: 0,
      revision: 3,
    });
    expect(dump.get('dream_links')).toHaveLength(2);
    expect(dump.get('dream_links')?.[0]).toMatchObject({
      id: goalLinkId,
      target_type: 'goal',
      target_id: goalId,
      suggestion_dismissed_at: now + 10,
      revision: 2,
    });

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
    expect(settleDreamImport(target)).toEqual({ droppedLinks: 0 });
    expect(dumpTable(target, 'dream_links')).toHaveLength(2);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('importa exportação anterior à fase 9 sem criar quadro nem sonho', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Antiga');
    source.db
      .insert(tags)
      .values({ userId, name: 'casa', nameKey: 'casa', createdAt: now, updatedAt: now })
      .run();

    const tables = listTables(source).filter((table) => !DREAM_IMPORT_TABLES.includes(table));
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));

    const loadAll = target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      for (const table of tables) {
        loadTable(target, table, dump.get(table) ?? []);
      }
    });
    loadAll();

    expect(settleDreamImport(target)).toEqual({ droppedLinks: 0 });
    expect(dumpTable(target, 'dream_boards')).toEqual([]);
    expect(dumpTable(target, 'dreams')).toEqual([]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('mantém em UTF-8 as mensagens de erro da exportação', () => {
    expect(new DreamImportError().message).toBe('A exportação tem um sonho inválido.');
    expect(() => loadTable(target, 'tags', [{ id: true as unknown as string }])).toThrow(
      'Tipo de valor não suportado na exportação',
    );
  });

  it('recusa lista fechada, dia irreal, par de arquivos e geometria na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Alvo');
    const boardId = '018f0000-0000-7000-8000-000000000320';
    const dreamRow = (overrides: Record<string, string | number | null>) => ({
      id: '018f0000-0000-7000-8000-000000000321',
      user_id: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      title: 'Casa de pedra',
      horizon_kind: 'someday',
      horizon_year: null,
      horizon_day: null,
      status: 'dreaming',
      position: 0,
      revision: 1,
      ...overrides,
    });

    expect(() =>
      loadTable(target, 'dreams', [dreamRow({ horizon_kind: 'year', horizon_year: 1999 })]),
    ).toThrow(DreamImportError);
    expect(() =>
      loadTable(target, 'dreams', [dreamRow({ horizon_kind: 'date', horizon_day: '2026-02-30' })]),
    ).toThrow(DreamImportError);
    expect(() =>
      loadTable(target, 'dreams', [dreamRow({ status: 'realized', realized_day: null })]),
    ).toThrow(DreamImportError);
    expect(() =>
      loadTable(target, 'dreams', [
        dreamRow({ image_file_id: 'arquivo', image_thumb_file_id: null }),
      ]),
    ).toThrow(DreamImportError);
    expect(() =>
      loadTable(target, 'dreams', [dreamRow({ image_source: 'upload', credit_creator: 'Autora' })]),
    ).toThrow(DreamImportError);
    expect(() => loadTable(target, 'dreams', [dreamRow({ credit_license: 'by-nc' })])).toThrow(
      DreamImportError,
    );
    expect(() => loadTable(target, 'dreams', [dreamRow({ status: 'feito' })])).toThrow(
      DreamImportError,
    );

    const boardRow = (overrides: Record<string, string | number | null>) => ({
      id: boardId,
      user_id: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      cupola_id: null,
      name: 'Meu quadro',
      is_main: 0,
      background: 'paper',
      background_file_id: null,
      layout_revision: 1,
      position: 0,
      revision: 1,
      ...overrides,
    });
    expect(() => loadTable(target, 'dream_boards', [boardRow({ background: 'bogus' })])).toThrow(
      DreamImportError,
    );
    expect(() => loadTable(target, 'dream_boards', [boardRow({ background: 'image' })])).toThrow(
      DreamImportError,
    );
    expect(() => loadTable(target, 'dream_boards', [boardRow({ is_main: 2 })])).toThrow(
      DreamImportError,
    );

    const itemRow = (overrides: Record<string, string | number | null>) => ({
      id: '018f0000-0000-7000-8000-000000000322',
      user_id: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      board_id: boardId,
      kind: 'text',
      dream_id: null,
      text: 'Frase',
      text_style: 'phrase',
      image_file_id: null,
      image_thumb_file_id: null,
      image_source: null,
      credit_license: null,
      x: 0,
      y: 0,
      width: 240,
      height: 180,
      rotation: 0,
      z: 0,
      mosaic_position: 0,
      revision: 1,
      ...overrides,
    });
    expect(() => loadTable(target, 'dream_board_items', [itemRow({ x: 20001 })])).toThrow(
      DreamImportError,
    );
    expect(() => loadTable(target, 'dream_board_items', [itemRow({ width: 39 })])).toThrow(
      DreamImportError,
    );
    expect(() => loadTable(target, 'dream_board_items', [itemRow({ rotation: 181 })])).toThrow(
      DreamImportError,
    );
    expect(() =>
      loadTable(target, 'dream_board_items', [itemRow({ text_style: 'bogus' })]),
    ).toThrow(DreamImportError);
    expect(() => loadTable(target, 'dream_board_items', [itemRow({ dream_id: 'sonho' })])).toThrow(
      DreamImportError,
    );
    expect(() =>
      loadTable(target, 'dream_board_items', [itemRow({ text: 'a'.repeat(281) })]),
    ).toThrow(DreamImportError);

    expect(() =>
      loadTable(target, 'dream_links', [
        {
          id: '018f0000-0000-7000-8000-000000000323',
          user_id: userId,
          created_at: now,
          updated_at: now,
          deleted_at: null,
          dream_id: '018f0000-0000-7000-8000-000000000321',
          target_type: 'bogus',
          target_id: 'alvo',
          revision: 1,
        },
      ]),
    ).toThrow(DreamImportError);

    expect(dumpTable(target, 'dreams')).toEqual([]);
    expect(dumpTable(target, 'dream_boards')).toEqual([]);
    expect(dumpTable(target, 'dream_board_items')).toEqual([]);
    expect(dumpTable(target, 'dream_links')).toEqual([]);
  });

  it('recusa dois principais no mesmo escopo na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Principais');
    const row = (id: string, cupolaId: string | null, isMain: number) => ({
      id,
      user_id: userId,
      created_at: now,
      updated_at: now,
      deleted_at: null,
      cupola_id: cupolaId,
      name: 'Quadro',
      is_main: isMain,
      background: 'paper',
      background_file_id: null,
      layout_revision: 1,
      position: 0,
      revision: 1,
    });

    expect(() =>
      loadTable(target, 'dream_boards', [
        row('018f0000-0000-7000-8000-000000000330', null, 1),
        row('018f0000-0000-7000-8000-000000000331', null, 1),
      ]),
    ).toThrow(DreamImportError);
    expect(() =>
      loadTable(target, 'dream_boards', [
        row('018f0000-0000-7000-8000-000000000332', '018f0000-0000-7000-8000-00000000033a', 1),
        row('018f0000-0000-7000-8000-000000000333', '018f0000-0000-7000-8000-00000000033a', 1),
      ]),
    ).toThrow(DreamImportError);
    expect(dumpTable(target, 'dream_boards')).toEqual([]);
  });

  it('recusa item de sonho de outro escopo e descarta ligação órfã com aviso', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Escopos');
    const cupolaId = seedPersonalCupola(target, { userId, now });
    const boardId = '018f0000-0000-7000-8000-000000000340';
    const dreamId = '018f0000-0000-7000-8000-000000000341';
    const goalId = '018f0000-0000-7000-8000-000000000342';

    target.sqlite
      .prepare(
        `INSERT INTO dream_boards (id, user_id, created_at, updated_at, name, is_main, position)
         VALUES (?, ?, ?, ?, 'Meu quadro', 1, 0)`,
      )
      .run(boardId, userId, now, now);
    target.sqlite
      .prepare(
        `INSERT INTO dreams
           (id, user_id, created_at, updated_at, cupola_id, title, horizon_kind, status, position,
            revision)
         VALUES (?, ?, ?, ?, ?, 'Sintra', 'someday', 'dreaming', 0, 1)`,
      )
      .run(dreamId, userId, now, now, cupolaId);
    target.sqlite
      .prepare(
        `INSERT INTO dream_board_items
           (id, user_id, created_at, updated_at, board_id, kind, dream_id)
         VALUES (?, ?, ?, ?, ?, 'dream', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000343', userId, now, now, boardId, dreamId);

    expect(() => settleDreamImport(target)).toThrow(DreamImportError);

    target.sqlite
      .prepare('UPDATE dream_board_items SET deleted_at = ? WHERE board_id = ?')
      .run(now + 1, boardId);
    target.sqlite
      .prepare(
        `INSERT INTO goals (id, user_id, created_at, updated_at, deleted_at, title, kind, start_day)
         VALUES (?, ?, ?, ?, ?, 'Entrada', 'numeric', '2026-01-01')`,
      )
      .run(goalId, userId, now, now, now + 2);
    target.sqlite
      .prepare(
        `INSERT INTO dream_links
           (id, user_id, created_at, updated_at, dream_id, target_type, target_id, revision)
         VALUES (?, ?, ?, ?, ?, 'goal', ?, 1)`,
      )
      .run('018f0000-0000-7000-8000-000000000344', userId, now, now, dreamId, goalId);

    expect(settleDreamImport(target)).toEqual({ droppedLinks: 1 });
    expect(dumpTable(target, 'dream_links')).toEqual([]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('leva as seis tabelas de Início, diário e revisão e deixa o cache do clima fora', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Diário');
    const pageId = '018f0000-0000-7000-8000-000000000400';
    const taskId = '018f0000-0000-7000-8000-000000000401';
    const specialPageId = '018f0000-0000-7000-8000-000000000402';

    source.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
      )
      .run(pageId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title) VALUES (?, ?, ?, ?, 'Foco')`,
      )
      .run(taskId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO special_pages (id, user_id, created_at, updated_at, kind, page_id)
         VALUES (?, ?, ?, ?, 'journal', ?)`,
      )
      .run(specialPageId, userId, now, now, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO journal_days
           (id, user_id, created_at, updated_at, day, page_id, mood, starred, highlight)
         VALUES (?, ?, ?, ?, '2026-11-30', ?, 4, 1, 'Passeio no parque')`,
      )
      .run('018f0000-0000-7000-8000-000000000403', userId, now, now, pageId);
    source.sqlite
      .prepare(
        `INSERT INTO weekly_reviews
           (id, user_id, created_at, updated_at, week_start, status, page_id, answers_json,
            highlight, completed_at, revision)
         VALUES (?, ?, ?, ?, '2026-11-23', 'done', ?, '{"highlight":"Semana leve"}',
                 'Semana leve', ?, 3)`,
      )
      .run('018f0000-0000-7000-8000-000000000404', userId, now, now, pageId, now + 10);
    source.sqlite
      .prepare(
        `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
         VALUES (?, ?, ?, ?, ?, '2026-11-30')`,
      )
      .run('018f0000-0000-7000-8000-000000000405', userId, now, now, taskId);
    source.sqlite
      .prepare(
        `INSERT INTO search_recents (id, user_id, created_at, updated_at, query, query_key, used_at)
         VALUES (?, ?, ?, ?, 'Café', 'cafe', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000406', userId, now, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO quotes (id, user_id, created_at, updated_at, text, author, position)
         VALUES (?, ?, ?, ?, 'Devagar se vai longe.', 'Provérbio', 2)`,
      )
      .run('018f0000-0000-7000-8000-000000000407', userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO weather_cache
           (id, user_id, created_at, updated_at, latitude, longitude, payload_json, fetched_at)
         VALUES (?, ?, ?, ?, -2355000, -4663000, '{"current":{}}', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000408', userId, now, now, now);

    const tables = listTables(source);
    expect(tables).not.toContain('weather_cache');
    expect(tables).toEqual(
      expect.arrayContaining([
        'special_pages',
        'journal_days',
        'weekly_reviews',
        'task_focus',
        'search_recents',
        'quotes',
      ]),
    );
    expect(source.sqlite.prepare('SELECT count(*) FROM "weather_cache"').pluck().get()).toBe(1);

    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));
    expect(dump.get('special_pages')).toHaveLength(1);
    expect(dump.get('journal_days')?.[0]).toMatchObject({
      day: '2026-11-30',
      page_id: pageId,
      mood: 4,
      starred: 1,
      highlight: 'Passeio no parque',
    });
    expect(dump.get('weekly_reviews')?.[0]).toMatchObject({
      week_start: '2026-11-23',
      status: 'done',
      page_id: pageId,
      highlight: 'Semana leve',
      completed_at: now + 10,
      revision: 3,
    });
    expect(dump.get('task_focus')?.[0]).toMatchObject({
      task_id: taskId,
      week_start: '2026-11-30',
    });
    expect(dump.get('search_recents')?.[0]).toMatchObject({
      query: 'Café',
      query_key: 'cafe',
      used_at: now,
    });
    expect(dump.get('quotes')?.[0]).toMatchObject({
      text: 'Devagar se vai longe.',
      author: 'Provérbio',
      position: 2,
    });

    const loadAll = target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      for (const table of tables) {
        loadTable(target, table, dump.get(table) ?? []);
      }
    });
    loadAll();

    for (const table of [
      'special_pages',
      'journal_days',
      'weekly_reviews',
      'task_focus',
      'search_recents',
      'quotes',
    ]) {
      expect(dumpTable(target, table), table).toEqual(dump.get(table));
    }
    expect(target.sqlite.prepare('SELECT count(*) FROM "weather_cache"').pluck().get()).toBe(0);
    expect(settleTodayImport(target)).toEqual({
      detachedJournalDays: 0,
      detachedWeeklyReviews: 0,
      droppedSpecialPages: 0,
      droppedTaskFocus: 0,
    });
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('importa exportação anterior à fase 10 sem criar dado de Início, diário ou revisão', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'Antiga do hoje');
    source.db
      .insert(tags)
      .values({ userId, name: 'casa', nameKey: 'casa', createdAt: now, updatedAt: now })
      .run();

    const todayTables = [
      'special_pages',
      'journal_days',
      'weekly_reviews',
      'task_focus',
      'search_recents',
      'quotes',
    ];
    const tables = listTables(source).filter((table) => !todayTables.includes(table));
    const dump = new Map(tables.map((table) => [table, dumpTable(source, table)]));

    const loadAll = target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      for (const table of tables) {
        loadTable(target, table, dump.get(table) ?? []);
      }
    });
    loadAll();

    expect(settleTodayImport(target)).toEqual({
      detachedJournalDays: 0,
      detachedWeeklyReviews: 0,
      droppedSpecialPages: 0,
      droppedTaskFocus: 0,
    });
    for (const table of todayTables) {
      expect(dumpTable(target, table), table).toEqual([]);
    }
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('settle anula o page_id do dia de diário cuja página não veio na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Dia sem página');
    const pageId = '018f0000-0000-7000-8000-000000000500';
    const trashedPageId = '018f0000-0000-7000-8000-000000000501';
    const missingPageId = '018f0000-0000-7000-8000-00000000050f';
    const insertPage = target.sqlite.prepare(
      `INSERT INTO pages (id, user_id, created_at, updated_at, deleted_at, title, title_key)
       VALUES (?, ?, ?, ?, ?, 'Diário', 'diario')`,
    );
    insertPage.run(pageId, userId, now, now, null);
    insertPage.run(trashedPageId, userId, now, now, now + 1);

    target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      const insertDay = target.sqlite.prepare(
        `INSERT INTO journal_days (id, user_id, created_at, updated_at, day, page_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      insertDay.run('018f0000-0000-7000-8000-000000000510', userId, now, now, '2026-11-28', pageId);
      insertDay.run(
        '018f0000-0000-7000-8000-000000000511',
        userId,
        now,
        now,
        '2026-11-29',
        trashedPageId,
      );
      insertDay.run(
        '018f0000-0000-7000-8000-000000000512',
        userId,
        now,
        now,
        '2026-11-30',
        missingPageId,
      );

      expect(settleTodayImport(target)).toEqual({
        detachedJournalDays: 1,
        detachedWeeklyReviews: 0,
        droppedSpecialPages: 0,
        droppedTaskFocus: 0,
      });
    })();

    expect(dumpTable(target, 'journal_days').map((row) => [row['day'], row['page_id']])).toEqual([
      ['2026-11-28', pageId],
      ['2026-11-29', trashedPageId],
      ['2026-11-30', null],
    ]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('settle anula o page_id da revisão semanal cuja página não veio na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Revisão sem página');
    const pageId = '018f0000-0000-7000-8000-000000000520';
    const missingPageId = '018f0000-0000-7000-8000-00000000052f';
    target.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Revisão', 'revisao')`,
      )
      .run(pageId, userId, now, now);

    target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      const insertReview = target.sqlite.prepare(
        `INSERT INTO weekly_reviews (id, user_id, created_at, updated_at, week_start, status, page_id)
         VALUES (?, ?, ?, ?, ?, 'done', ?)`,
      );
      insertReview.run(
        '018f0000-0000-7000-8000-000000000530',
        userId,
        now,
        now,
        '2026-11-23',
        pageId,
      );
      insertReview.run(
        '018f0000-0000-7000-8000-000000000531',
        userId,
        now,
        now,
        '2026-11-16',
        missingPageId,
      );

      expect(settleTodayImport(target)).toEqual({
        detachedJournalDays: 0,
        detachedWeeklyReviews: 1,
        droppedSpecialPages: 0,
        droppedTaskFocus: 0,
      });
    })();

    expect(
      dumpTable(target, 'weekly_reviews').map((row) => [row['week_start'], row['page_id']]),
    ).toEqual([
      ['2026-11-23', pageId],
      ['2026-11-16', null],
    ]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('settle descarta a página-mãe cuja página não veio na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Mãe sem página');
    const pageId = '018f0000-0000-7000-8000-000000000540';
    const missingPageId = '018f0000-0000-7000-8000-00000000054f';
    target.sqlite
      .prepare(
        `INSERT INTO pages (id, user_id, created_at, updated_at, title, title_key)
         VALUES (?, ?, ?, ?, 'Diário', 'diario')`,
      )
      .run(pageId, userId, now, now);

    target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      const insertSpecial = target.sqlite.prepare(
        `INSERT INTO special_pages (id, user_id, created_at, updated_at, kind, page_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      insertSpecial.run(
        '018f0000-0000-7000-8000-000000000550',
        userId,
        now,
        now,
        'journal',
        pageId,
      );
      insertSpecial.run(
        '018f0000-0000-7000-8000-000000000551',
        userId,
        now,
        now,
        'reviews',
        missingPageId,
      );

      expect(settleTodayImport(target)).toEqual({
        detachedJournalDays: 0,
        detachedWeeklyReviews: 0,
        droppedSpecialPages: 1,
        droppedTaskFocus: 0,
      });
    })();

    expect(dumpTable(target, 'special_pages')).toEqual([
      expect.objectContaining({ kind: 'journal', page_id: pageId }),
    ]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('settle descarta o foco cuja tarefa não veio na importação', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(target, 'Foco sem tarefa');
    const taskId = '018f0000-0000-7000-8000-000000000560';
    const missingTaskId = '018f0000-0000-7000-8000-00000000056f';
    target.sqlite
      .prepare(
        `INSERT INTO tasks (id, user_id, created_at, updated_at, title) VALUES (?, ?, ?, ?, 'Foco')`,
      )
      .run(taskId, userId, now, now);

    target.sqlite.transaction(() => {
      target.sqlite.pragma('defer_foreign_keys = ON');
      const insertFocus = target.sqlite.prepare(
        `INSERT INTO task_focus (id, user_id, created_at, updated_at, task_id, week_start)
         VALUES (?, ?, ?, ?, ?, '2026-11-30')`,
      );
      insertFocus.run('018f0000-0000-7000-8000-000000000570', userId, now, now, taskId);
      insertFocus.run('018f0000-0000-7000-8000-000000000571', userId, now, now, missingTaskId);

      expect(settleTodayImport(target)).toEqual({
        detachedJournalDays: 0,
        detachedWeeklyReviews: 0,
        droppedSpecialPages: 0,
        droppedTaskFocus: 1,
      });
    })();

    expect(dumpTable(target, 'task_focus')).toEqual([
      expect.objectContaining({ task_id: taskId, week_start: '2026-11-30' }),
    ]);
    expect(target.sqlite.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
  });

  it('deixa clientes, pedidos e registro de acesso do MCP fora da exportação mesmo com linhas', () => {
    const now = 1_700_000_000_000;
    const userId = insertUser(source, 'MCP');
    const clientId = '018f0000-0000-7000-8000-000000000600';
    source.sqlite
      .prepare(
        `INSERT INTO mcp_clients (id, user_id, created_at, updated_at, name, token_hash, scope)
         VALUES (?, ?, ?, ?, 'Claude Code', 'sha256-do-token', 'write')`,
      )
      .run(clientId, userId, now, now);
    source.sqlite
      .prepare(
        `INSERT INTO mcp_approvals
           (id, user_id, created_at, updated_at, client_id, tool, args_json, summary, status,
            expires_at)
         VALUES (?, ?, ?, ?, ?, 'apagar_tarefa', '{"taskId":"x"}', 'Apagar a tarefa', 'pending', ?)`,
      )
      .run('018f0000-0000-7000-8000-000000000601', userId, now, now, clientId, now + 1);
    source.sqlite
      .prepare(
        `INSERT INTO mcp_access_log
           (id, user_id, created_at, client_id, tool, entity_type, entity_ids_json, outcome)
         VALUES (?, ?, ?, ?, 'ler_nota', 'page', '["x"]', 'ok')`,
      )
      .run('018f0000-0000-7000-8000-000000000602', userId, now, clientId);

    const tables = listTables(source);
    for (const table of ['mcp_clients', 'mcp_approvals', 'mcp_access_log']) {
      expect(tables, table).not.toContain(table);
      expect(() => dumpTable(source, table), table).toThrow(UnknownTableError);
      expect(source.sqlite.prepare(`SELECT count(*) FROM "${table}"`).pluck().get(), table).toBe(1);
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
      'weather_cache',
      'mcp_clients',
      'mcp_approvals',
      'mcp_access_log',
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
