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
