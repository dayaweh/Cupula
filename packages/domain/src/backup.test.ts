import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { activityLog, dumpTable, newId } from '@cupula/db';
import { DEFAULT_TIME_ZONE, formatDay } from './calendar-time.ts';
import { importExport, restoreBackup } from './cli.ts';
import { IntegrityError, InvalidStateError, ValidationError } from './errors.ts';
import {
  cleanup,
  createClock,
  LIST,
  newVault,
  openVault,
  PASSWORD,
  rawHandle,
  tempDir,
  TEST_KDF,
} from './test-helpers.ts';
import type { OpenVault } from './test-helpers.ts';

afterEach(cleanup);

const SECRET_TEXT = 'conteúdo em claro do anexo';

async function populate(env: OpenVault) {
  const { services } = env.vault;
  const tag = services.tags.create(env.ctx, { name: 'Viagem' });
  const reminder = services.reminders.create(env.ctx, {
    title: 'Renovar passaporte',
    dueAt: env.clock.now() + 1000,
  });
  services.tags.setTaggings(env.ctx, {
    entityType: 'reminder',
    entityId: reminder.id,
    tagIds: [tag.id],
  });
  const file = await services.files.upload(env.ctx, {
    bytes: Buffer.from(SECRET_TEXT),
    originalName: 'anexo.txt',
  });
  return { tag, reminder, file };
}

function listRecursive(dir: string): string[] {
  return readdirSync(dir, { recursive: true })
    .map((entry) => String(entry).replaceAll('\\', '/'))
    .sort();
}

describe('backup', () => {
  it('cria a pasta com banco, cofre, blobs e manifesto, e verifica ok', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    const { backups } = env.vault.services;

    const backup = await backups.create(env.ctx, 'manual');
    expect(backup).toMatchObject({ kind: 'manual', verifiedAt: null });
    expect(path.dirname(backup.path)).toBe(path.join(env.dataDir, 'backups'));
    expect(path.basename(backup.path)).toMatch(/^\d{8}-\d{6}$/);

    const blob = `files/${file.id.slice(0, 2)}/${file.id}`;
    expect(
      listRecursive(backup.path).filter((entry) => !/^files(\/[0-9a-f]{2})?$/.test(entry)),
    ).toEqual(['cupula.db', blob, 'keystore.json', 'manifest.json'].sort());
    const manifest = JSON.parse(readFileSync(path.join(backup.path, 'manifest.json'), 'utf8')) as {
      items: { path: string; size: number; sha256: string }[];
    };
    expect(manifest.items.map((item) => item.path).sort()).toEqual(
      ['cupula.db', blob, 'keystore.json'].sort(),
    );
    expect(backup.size).toBe(manifest.items.reduce((total, item) => total + item.size, 0));
    for (const name of ['cupula.db', blob]) {
      const bytes = readFileSync(path.join(backup.path, name));
      expect(bytes.includes(SECRET_TEXT)).toBe(false);
      expect(bytes.includes('Renovar passaporte')).toBe(false);
      expect(bytes.includes('SQLite format 3')).toBe(false);
    }
    expect(readdirSync(path.join(env.dataDir, 'backups'))).toEqual([path.basename(backup.path)]);

    const check = await backups.verify(env.ctx, backup.id);
    expect(check).toEqual({ id: backup.id, ok: true, problems: [], verifiedAt: env.clock.now() });
    expect(backups.list(env.ctx, LIST).items).toMatchObject([
      { id: backup.id, verifiedAt: env.clock.now() },
    ]);

    const second = await backups.create(env.ctx, 'manual');
    expect(second.path).toBe(`${backup.path}-2`);
  });

  it('manifesto com prefixo de pasta diferente do id falha na verificação', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    const { backups } = env.vault.services;
    const backup = await backups.create(env.ctx, 'manual');
    const manifestPath = path.join(backup.path, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      items: { path: string }[];
    };
    const original = `files/${file.id.slice(0, 2)}/${file.id}`;
    const wrongPrefix = file.id.slice(0, 2) === 'ff' ? 'ee' : 'ff';
    const forged = `files/${wrongPrefix}/${file.id}`;
    mkdirSync(path.dirname(path.join(backup.path, forged)), { recursive: true });
    writeFileSync(path.join(backup.path, forged), readFileSync(path.join(backup.path, original)));
    const item = manifest.items.find((entry) => entry.path === original);
    if (item === undefined) throw new Error('Anexo ausente no manifesto.');
    item.path = forged;
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const check = await backups.verify(env.ctx, backup.id);
    expect(check.ok).toBe(false);
    expect(check.problems.length).toBeGreaterThan(0);
  });

  it('adulterar qualquer item faz a verificação falhar', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    const { backups } = env.vault.services;
    const blob = path.join('files', file.id.slice(0, 2), file.id);

    for (const name of ['cupula.db', 'keystore.json', blob]) {
      const backup = await backups.create(env.ctx, 'manual');
      const target = path.join(backup.path, name);
      const bytes = readFileSync(target);
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0x01;
      writeFileSync(target, bytes);
      const check = await backups.verify(env.ctx, backup.id);
      expect(check.ok).toBe(false);
      expect(check.problems).toHaveLength(1);
      expect(check.verifiedAt).toBeNull();
      bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 0x01;
      writeFileSync(target, bytes);
      expect((await backups.verify(env.ctx, backup.id)).ok).toBe(true);
    }

    const broken = await backups.create(env.ctx, 'manual');
    writeFileSync(path.join(broken.path, 'manifest.json'), '{"items": []}');
    expect((await backups.verify(env.ctx, broken.id)).ok).toBe(false);

    const hostile = await backups.create(env.ctx, 'manual');
    const manifestPath = path.join(hostile.path, 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      items: { path: string }[];
    };
    manifest.items.push({ ...manifest.items[0], path: '../../keystore.json' });
    writeFileSync(manifestPath, JSON.stringify(manifest));
    expect((await backups.verify(env.ctx, hostile.id)).ok).toBe(false);
  });

  it('prune mantém os N automáticos mais recentes e não toca nos manuais', async () => {
    const env = await openVault();
    const { backups } = env.vault.services;
    const manual = await backups.create(env.ctx, 'manual');
    const autos = [];
    for (let index = 0; index < 4; index += 1) {
      env.clock.advance(60_000);
      autos.push(await backups.create(env.ctx, 'auto'));
    }
    expect(await backups.prune(env.ctx, 2)).toEqual({ removed: 2 });
    expect(backups.list(env.ctx, LIST).items.map((item) => item.id)).toEqual([
      autos[3]?.id,
      autos[2]?.id,
      manual.id,
    ]);
    expect(existsSync(autos[0]?.path ?? '')).toBe(false);
    expect(existsSync(autos[1]?.path ?? '')).toBe(false);
    expect(existsSync(autos[2]?.path ?? '')).toBe(true);
    expect(existsSync(manual.path)).toBe(true);
    expect(await backups.prune(env.ctx, 2)).toEqual({ removed: 0 });

    env.vault.services.settings.patch(env.ctx, { backup: { keep: 1 } });
    expect(await backups.prune(env.ctx)).toEqual({ removed: 1 });
  });

  it('a pasta configurada é só a raiz; o caminho final é montado pelo servidor', async () => {
    const env = await openVault();
    const root = tempDir();
    env.vault.services.settings.patch(
      env.ctx,
      { backup: { dir: root } },
      { reauthenticated: true },
    );
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    expect(path.dirname(backup.path)).toBe(root);
    expect((await env.vault.services.backups.verify(env.ctx, backup.id)).ok).toBe(true);
  });

  it('migração pendente em banco existente gera backup pre_migration antes', async () => {
    const env = await openVault();
    await populate(env);
    env.vault.close();

    const handle = await rawHandle(env.dataDir);
    handle.sqlite.exec('DROP TABLE search_docs');
    handle.sqlite.exec('ALTER TABLE activity_log DROP COLUMN undoable');
    for (const table of [
      'weather_cache',
      'weekly_reviews',
      'task_focus',
      'special_pages',
      'search_recents',
      'quotes',
      'journal_days',
      'dream_board_items',
      'dream_links',
      'dream_boards',
      'dreams',
      'travel_checklist_items',
      'travel_checklists',
      'travel_checklist_template_items',
      'travel_checklist_templates',
      'travel_photos',
      'travel_companions',
      'travel_places',
      'travel_expenses',
      'travel_budgets',
      'travel_rates',
      'travel_reservations',
      'travel_itinerary_items',
      'travel_stops',
      'travel_trips',
      'person_circles',
      'person_interactions',
      'person_dates',
      'person_emails',
      'person_phones',
      'person_links',
      'event_people',
      'task_people',
      'people',
      'circles',
      'person_import_batches',
      'goal_finance_accounts',
      'finance_budget_alerts',
      'finance_budgets',
      'finance_transactions',
      'finance_import_batches',
      'finance_recurrences',
      'finance_categories',
      'finance_accounts',
      'goal_checkins',
      'goal_milestones',
      'goals',
      'habit_logs',
      'habits',
      'life_wheel_scores',
      'calendar_account_calendars',
      'calendar_outbox',
      'calendar_sync_conflicts',
      'calendar_mirror_series',
      'calendar_oauth_states',
      'calendar_accounts',
      'event_exceptions',
      'events',
      'calendars',
      'task_completions',
      'tasks',
      'routine_checks',
      'routine_steps',
      'routines',
      'note_db_rows',
      'note_db_fields',
      'page_versions',
      'page_contents',
      'note_templates',
      'pages',
      'project_member_areas',
      'project_milestones',
      'projects',
      'project_statuses',
      'cupola_members',
      'cupolas',
    ]) {
      handle.sqlite.exec(`DROP TABLE "${table}"`);
    }
    // O índice sai antes da coluna; o SQLite não deixa excluir coluna indexada.
    handle.sqlite.exec('DROP INDEX reminders_block_idx');
    handle.sqlite.exec('ALTER TABLE reminders DROP COLUMN block_id');
    handle.sqlite.exec('DROP INDEX reminders_occurrence_uq');
    handle.sqlite.exec('ALTER TABLE reminders DROP COLUMN occurrence_at');
    const lastApplied = handle.sqlite
      .prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at LIMIT 1 OFFSET 1')
      .get() as { created_at: number };
    handle.sqlite
      .prepare('DELETE FROM __drizzle_migrations WHERE created_at > ?')
      .run(lastApplied.created_at);
    handle.close();

    const reopened = newVault(env.dataDir, env.clock);
    const grant = await reopened.login(PASSWORD);
    const ctx = reopened.ctx(grant, 'r');
    const list = reopened.services.backups.list(ctx, LIST).items;
    expect(list).toMatchObject([{ kind: 'pre_migration' }]);
    expect((await reopened.services.backups.verify(ctx, list[0]?.id ?? '')).ok).toBe(true);
    expect(reopened.services.search.query(ctx, { q: 'passaporte', limit: 5 }).items).toHaveLength(
      1,
    );

    reopened.close();
    const third = newVault(env.dataDir, env.clock);
    const thirdGrant = await third.login(PASSWORD);
    expect(third.services.backups.list(third.ctx(thirdGrant, 'r'), LIST).items).toHaveLength(1);
  });
});

describe('restoreBackup', () => {
  it('restaura em outra pasta preservando o que estava lá', async () => {
    const env = await openVault();
    const { tag, reminder, file } = await populate(env);
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.services.tags.create(env.ctx, { name: 'Depois do backup' });
    env.vault.close();

    const targetDir = tempDir();
    const otherPassword = 'outra senha, de outro cofre';
    const previous = newVault(targetDir, env.clock);
    const previousGrant = await previous.setup(otherPassword);
    previous.services.tags.create(previous.ctx(previousGrant, 'r'), { name: 'Dado antigo' });
    await previous.services.files.upload(previous.ctx(previousGrant, 'r'), {
      bytes: Buffer.from('arquivo antigo'),
      originalName: 'antigo.txt',
    });
    previous.close();

    const result = await restoreBackup({
      dataDir: targetDir,
      backupDir: backup.path,
      now: env.clock.now,
    });
    expect(result.items).toBe(3);
    expect(result.preservedDir).not.toBeNull();
    const preserved = result.preservedDir ?? '';
    expect(path.dirname(preserved)).toBe(targetDir);
    expect(path.basename(preserved)).toMatch(/^_antes-da-restauracao-\d{8}-\d{6}$/);
    expect(readdirSync(preserved)).toEqual(
      expect.arrayContaining(['cupula.db', 'files', 'keystore.json']),
    );
    expect(readdirSync(targetDir).filter((name) => name.startsWith('.restauracao'))).toEqual([]);

    const restored = newVault(targetDir, env.clock);
    await expect(restored.login(otherPassword)).rejects.toThrow();
    const grant = await restored.login(PASSWORD);
    const ctx = restored.ctx(grant, 'r');
    expect(restored.services.tags.list(ctx).items).toMatchObject([{ id: tag.id, name: 'Viagem' }]);
    expect(restored.services.reminders.list(ctx, LIST).items).toMatchObject([{ id: reminder.id }]);
    expect(
      restored.services.tags.listTaggings(ctx, { entityType: 'reminder', entityId: reminder.id })
        .tagIds,
    ).toEqual([tag.id]);
    expect((await restored.services.files.getContent(ctx, file.id)).bytes.toString()).toBe(
      SECRET_TEXT,
    );
    expect(restored.services.search.query(ctx, { q: 'passaporte', limit: 5 }).items).toHaveLength(
      1,
    );
    restored.close();

    const old = newVault(preserved, env.clock);
    const oldGrant = await old.login(otherPassword);
    expect(old.services.tags.list(old.ctx(oldGrant, 'r')).items).toMatchObject([
      { name: 'Dado antigo' },
    ]);
  });

  it('restaura na própria pasta de dados e em pasta vazia', async () => {
    const env = await openVault();
    const { tag } = await populate(env);
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.services.tags.delete(env.ctx, tag.id);
    env.vault.close();

    const result = await restoreBackup({ dataDir: env.dataDir, backupDir: backup.path });
    expect(result.preservedDir).not.toBeNull();
    expect(existsSync(path.join(backup.path, 'manifest.json'))).toBe(true);
    const again = newVault(env.dataDir, env.clock);
    const grant = await again.login(PASSWORD);
    expect(again.services.tags.list(again.ctx(grant, 'r')).items).toHaveLength(1);
    again.close();

    const emptyDir = path.join(tempDir(), 'nova');
    expect(await restoreBackup({ dataDir: emptyDir, backupDir: backup.path })).toEqual({
      preservedDir: null,
      items: 3,
    });
    expect(newVault(emptyDir, env.clock).state).toBe('sealed');
  });

  it('backup adulterado é recusado antes de mexer em qualquer coisa', async () => {
    const env = await openVault();
    await populate(env);
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.close();
    const keystoreCopy = path.join(backup.path, 'keystore.json');
    writeFileSync(keystoreCopy, `${readFileSync(keystoreCopy, 'utf8')} `);

    const before = listRecursive(env.dataDir);
    const dbBefore = readFileSync(path.join(env.dataDir, 'cupula.db'));
    await expect(
      restoreBackup({ dataDir: env.dataDir, backupDir: backup.path }),
    ).rejects.toBeInstanceOf(IntegrityError);
    await expect(
      restoreBackup({ dataDir: env.dataDir, backupDir: path.join(env.dataDir, 'nao-existe') }),
    ).rejects.toBeInstanceOf(IntegrityError);
    expect(listRecursive(env.dataDir)).toEqual(before);
    expect(readFileSync(path.join(env.dataDir, 'cupula.db')).equals(dbBefore)).toBe(true);
  });
});

describe('exportação e importação', () => {
  it('exporta em claro, sem a tabela de sessões', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    const result = await env.vault.services.exporter.exportAll(env.ctx);

    expect(path.dirname(result.path)).toBe(path.join(env.dataDir, 'exports'));
    expect(result.files).toBe(1);
    const text = readFileSync(path.join(result.path, 'data.json'), 'utf8');
    const data = JSON.parse(text) as {
      format: string;
      version: number;
      exportedAt: number;
      tables: Record<string, unknown[]>;
    };
    expect(data).toMatchObject({
      format: 'cupula-export',
      version: 1,
      exportedAt: env.clock.now(),
    });
    expect(Object.keys(data.tables)).not.toContain('sessions');
    expect(Object.keys(data.tables)).toEqual(
      expect.arrayContaining(['users', 'tags', 'taggings', 'reminders', 'files', 'activity_log']),
    );
    expect(result.tables).toBe(Object.keys(data.tables).length);
    expect(data.tables.tags).toMatchObject([{ name: 'Viagem' }]);
    expect(text).not.toContain(env.grant.token);
    expect(text).not.toContain('token_hash');
    expect(readFileSync(path.join(result.path, 'files', file.id), 'utf8')).toBe(SECRET_TEXT);
  });

  it('o activity_log exportado não leva conteúdo de arquivo nem de modelo (SEG-1-01)', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    env.vault.services.files.delete(env.ctx, file.id);
    const templateMarker = 'DOCUMENTO-DE-MODELO-QUE-NAO-SAI-NA-EXPORTACAO';
    const template = env.vault.services.noteTemplates.create(env.ctx, {
      name: 'Modelo secreto',
      doc: {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: newId() },
            content: [{ type: 'text', text: templateMarker }],
          },
        ],
      },
    });
    env.vault.services.noteTemplates.delete(env.ctx, template.ref);

    const legacyMarker = 'RETRATO-ANTIGO-QUE-NAO-SAI-NA-EXPORTACAO';
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    try {
      handle.db
        .insert(activityLog)
        .values({
          id: newId(),
          userId: env.ctx.userId,
          createdAt: now,
          updatedAt: now,
          actorType: env.ctx.actor.type,
          actorId: env.ctx.actor.id ?? null,
          action: 'update',
          entityType: 'note_template',
          entityId: template.ref,
          summary: 'Retrato antigo',
          beforeJson: { contentJson: { text: legacyMarker } },
          afterJson: { contentJson: { text: legacyMarker } },
          requestId: null,
          undoOfId: null,
          undoable: true,
        })
        .run();
    } finally {
      handle.close();
    }

    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    const data: unknown = JSON.parse(readFileSync(path.join(exported.path, 'data.json'), 'utf8'));
    const tables = z
      .object({ tables: z.record(z.string(), z.array(z.unknown())) })
      .parse(data).tables;
    const exportedActivity = JSON.stringify(tables.activity_log);
    expect(exportedActivity).not.toContain(SECRET_TEXT);
    expect(exportedActivity).not.toContain(templateMarker);
    expect(exportedActivity).not.toContain(legacyMarker);
  });

  it('ida e volta em pasta nova, com outra senha', async () => {
    const env = await openVault();
    const { tag, reminder, file } = await populate(env);
    const deleted = env.vault.services.tags.create(env.ctx, { name: 'Excluída' });
    env.vault.services.tags.delete(env.ctx, deleted.id);
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    env.vault.close();

    const targetDir = path.join(tempDir(), 'importado');
    const newPassword = 'senha do cofre importado';
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: newPassword,
      now: env.clock.now,
      testKdf: TEST_KDF,
    });
    const data: unknown = JSON.parse(readFileSync(path.join(exported.path, 'data.json'), 'utf8'));
    const tables = z
      .object({ tables: z.record(z.string(), z.array(z.unknown())) })
      .parse(data).tables;
    const skipped = (tables.backups?.length ?? 0) + (tables.jobs?.length ?? 0);
    expect(result).toEqual({
      tables: exported.tables - 2,
      rows: exported.rows - skipped,
      files: 1,
      missingFiles: 0,
    });

    const imported = newVault(targetDir, env.clock);
    expect(imported.state).toBe('sealed');
    await expect(imported.login(PASSWORD)).rejects.toThrow();
    const grant = await imported.login(newPassword);
    expect(grant.userId).toBe(env.grant.userId);
    const ctx = imported.ctx(grant, 'r');
    const { services } = imported;

    expect(services.tags.list(ctx).items).toMatchObject([{ id: tag.id, name: 'Viagem' }]);
    expect(services.reminders.list(ctx, LIST).items).toMatchObject([
      { id: reminder.id, title: 'Renovar passaporte' },
    ]);
    expect(
      services.tags.listTaggings(ctx, { entityType: 'reminder', entityId: reminder.id }).tagIds,
    ).toEqual([tag.id]);
    expect(services.lifeAreas.list(ctx).items).toHaveLength(6);

    const content = await services.files.getContent(ctx, file.id);
    expect(content.bytes.toString()).toBe(SECRET_TEXT);
    expect(services.files.getMeta(ctx, file.id).sha256).toBe(file.sha256);
    const blob = readFileSync(path.join(targetDir, 'files', file.id.slice(0, 2), file.id));
    expect(blob.includes(SECRET_TEXT)).toBe(false);
    expect(
      blob.equals(readFileSync(path.join(env.dataDir, 'files', file.id.slice(0, 2), file.id))),
    ).toBe(false);

    expect(services.search.query(ctx, { q: 'passaporte', limit: 5 }).items).toHaveLength(1);
    const removal = services.activity
      .list(ctx, { limit: 10, entityId: deleted.id })
      .items.find((entry) => entry.action === 'delete');
    services.activity.undo(ctx, removal?.id ?? '');
    expect(services.tags.list(ctx).items).toHaveLength(2);

    imported.close();
    const handle = await rawHandle(targetDir, newPassword);
    try {
      expect(dumpTable(handle, 'sessions')).toHaveLength(1);
      expect(dumpTable(handle, 'users')).toHaveLength(1);
    } finally {
      handle.close();
    }
  });

  it('ida e volta leva as seis tabelas de hábitos, metas e Roda (I9)', async () => {
    const env = await openVault();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const month = today.slice(0, 7);
    const { services } = env.vault;
    const areas = services.lifeAreas.list(env.ctx).items;
    const first = areas[0];
    const second = areas[1];
    if (first === undefined || second === undefined) throw new Error('faltaram as áreas padrão');

    const habit = services.habits.create(env.ctx, {
      title: 'Hidratar',
      lifeAreaId: first.id,
      kind: 'quantity',
      target: 3000,
      unit: 'ml',
      step: 250,
      frequency: 'daily',
      startDay: today,
    });
    services.habits.setLog(env.ctx, habit.id, today, 1500);

    const numeric = services.goals.create(env.ctx, {
      title: 'Ler 600 páginas',
      description: 'até o fim do trimestre',
      lifeAreaId: first.id,
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
      startDay: today,
      dueDay: `${month}-28`,
    });
    services.goals.addCheckin(env.ctx, numeric.id, {
      day: today,
      value: 120,
      note: 'Primeiro dia',
    });

    const milestones = services.goals.create(env.ctx, {
      title: 'Organizar o escritório',
      lifeAreaId: second.id,
      kind: 'milestones',
      startDay: today,
    });
    services.goals.addMilestone(env.ctx, milestones.id, { title: 'Esvaziar a estante' });

    services.lifeWheel.save(env.ctx, month, {
      scores: [
        { lifeAreaId: first.id, score: 7, note: 'Bom ritmo' },
        { lifeAreaId: second.id, score: 5 },
      ],
    });

    const exported = await services.exporter.exportAll(env.ctx);
    env.vault.close();

    const data = JSON.parse(readFileSync(path.join(exported.path, 'data.json'), 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    for (const table of [
      'habits',
      'habit_logs',
      'goals',
      'goal_checkins',
      'goal_milestones',
      'life_wheel_scores',
    ]) {
      expect(data.tables[table]?.length ?? 0, `${table} na exportação`).toBeGreaterThan(0);
    }

    const targetDir = path.join(tempDir(), 'importado-metas');
    const result = await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: env.clock.now,
      testKdf: TEST_KDF,
    });
    expect(result.files).toBe(0);
    expect(result.missingFiles).toBe(0);

    const imported = newVault(targetDir, env.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'r');
    const restored = imported.services;

    expect(restored.habits.get(ctx, habit.id)).toMatchObject({
      title: 'Hidratar',
      lifeAreaId: first.id,
      target: 3000,
      unit: 'ml',
      step: 250,
    });
    expect(restored.habits.today(ctx, today).items).toEqual([
      expect.objectContaining({ habitId: habit.id, value: 1500, done: false }),
    ]);

    const restoredNumeric = restored.goals.get(ctx, numeric.id);
    expect(restoredNumeric).toMatchObject({
      title: 'Ler 600 páginas',
      description: 'até o fim do trimestre',
      lifeAreaId: first.id,
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
    });
    expect(restoredNumeric.checkins).toEqual([
      expect.objectContaining({ day: today, value: 120, note: 'Primeiro dia' }),
    ]);
    expect(restoredNumeric.progress).toMatchObject({ currentValue: 120, percent: 20 });

    expect(restored.goals.get(ctx, milestones.id).milestones).toEqual([
      expect.objectContaining({ title: 'Esvaziar a estante', doneAt: null }),
    ]);

    expect(restored.lifeWheel.get(ctx, month).scores).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ lifeAreaId: first.id, lifeAreaName: first.name, score: 7 }),
        expect.objectContaining({ lifeAreaId: second.id, lifeAreaName: second.name, score: 5 }),
      ]),
    );

    expect(restored.search.query(ctx, { q: 'hidratar', limit: 5 }).items[0]).toMatchObject({
      entityType: 'habit',
      entityId: habit.id,
    });

    imported.close();
    const handle = await rawHandle(targetDir);
    try {
      expect(dumpTable(handle, 'habit_logs')).toHaveLength(1);
      expect(dumpTable(handle, 'habit_logs')[0]).toMatchObject({ value: 1500, day: today });
    } finally {
      handle.close();
    }
  });

  it('leva e traz as tabelas de Finanças e o finance_metric da meta (I9)', async () => {
    const env = await openVault();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const { services } = env.vault;

    const account = services.financeAccounts.create(env.ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 200_000,
      openingDay: today,
    });
    const category = services.financeCategories.create(env.ctx, {
      name: 'Mercado',
      kind: 'expense',
    });
    services.financeBudgets.setDefault(env.ctx, category.id, 80_000, today.slice(0, 7));
    const transaction = services.financeTransactions.create(env.ctx, {
      kind: 'expense',
      day: today,
      amountCents: 4_590,
      accountId: account.id,
      categoryId: category.id,
      description: 'Mercado do mês',
      note: 'cupom guardado',
    });
    services.financeTransactions.create(env.ctx, {
      kind: 'income',
      day: today,
      amountCents: 10_000,
      accountId: account.id,
      categoryId: services.financeCategories.create(env.ctx, {
        name: 'Renda extra',
        kind: 'income',
      }).id,
      description: 'Freela',
    });
    const recurrence = services.financeRecurrences.create(env.ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId: category.id,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: today,
    });
    const goal = services.goals.create(env.ctx, {
      title: 'Reserva de emergência',
      kind: 'numeric',
      unit: 'R$',
      startValue: 0,
      targetValue: 1_000_000,
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [account.id],
      startDay: today,
    });

    const exported = await services.exporter.exportAll(env.ctx);
    env.vault.close();

    const data = JSON.parse(readFileSync(path.join(exported.path, 'data.json'), 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    for (const table of [
      'finance_accounts',
      'finance_categories',
      'finance_transactions',
      'finance_recurrences',
      'finance_budgets',
      'finance_budget_alerts',
      'finance_import_batches',
      'goal_finance_accounts',
    ]) {
      expect(data.tables[table], `${table} na exportação`).toBeDefined();
    }
    expect(data.tables.finance_accounts).toHaveLength(1);
    expect(data.tables.finance_transactions).toHaveLength(2);
    expect(data.tables.finance_recurrences).toHaveLength(1);
    expect(data.tables.finance_budgets).toHaveLength(1);
    expect(data.tables.goal_finance_accounts).toHaveLength(1);
    expect(data.tables.goals?.[0]).toMatchObject({ finance_metric: 'balance' });

    const targetDir = path.join(tempDir(), 'importado-financas');
    await importExport({
      dataDir: targetDir,
      exportDir: exported.path,
      password: PASSWORD,
      now: env.clock.now,
      testKdf: TEST_KDF,
    });

    const imported = newVault(targetDir, env.clock);
    const grant = await imported.login(PASSWORD);
    const ctx = imported.ctx(grant, 'r');
    const restored = imported.services;

    expect(restored.financeAccounts.get(ctx, account.id)).toMatchObject({
      name: 'Nubank',
      openingBalanceCents: 200_000,
      balanceCents: 200_000 - 4_590 + 10_000,
    });
    expect(restored.financeTransactions.get(ctx, transaction.id)).toMatchObject({
      description: 'Mercado do mês',
      note: 'cupom guardado',
      amountCents: 4_590,
    });
    expect(restored.financeRecurrences.get(ctx, recurrence.id)).toMatchObject({
      description: 'Aluguel',
      amountCents: 150_000,
    });
    expect(restored.financeCategories.list(ctx).items.some((item) => item.id === category.id)).toBe(
      true,
    );
    expect(restored.financeBudgets.month(ctx, today.slice(0, 7)).items).toContainEqual(
      expect.objectContaining({ categoryId: category.id, budgetCents: 80_000 }),
    );
    expect(restored.goals.get(ctx, goal.id)).toMatchObject({
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [account.id],
    });

    imported.close();
    const handle = await rawHandle(targetDir);
    try {
      expect(dumpTable(handle, 'finance_accounts')).toHaveLength(1);
      expect(dumpTable(handle, 'finance_transactions')).toHaveLength(2);
      expect(dumpTable(handle, 'finance_recurrences')).toHaveLength(1);
      expect(dumpTable(handle, 'goals')[0]).toMatchObject({ finance_metric: 'balance' });
      expect(dumpTable(handle, 'goal_finance_accounts')).toHaveLength(1);
    } finally {
      handle.close();
    }
  });

  it('recusa linha de Finanças fora do contrato e referência de outro dono (I9 e SEG-5-04)', async () => {
    const env = await openVault();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const { services } = env.vault;
    const account = services.financeAccounts.create(env.ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: today,
    });
    const category = services.financeCategories.create(env.ctx, {
      name: 'Mercado',
      kind: 'expense',
    });
    services.financeTransactions.create(env.ctx, {
      kind: 'expense',
      day: today,
      amountCents: 100,
      accountId: account.id,
      categoryId: category.id,
      description: 'Mercado',
    });
    services.financeRecurrences.create(env.ctx, {
      kind: 'expense',
      amountCents: 500,
      accountId: account.id,
      categoryId: category.id,
      description: 'Assinatura',
      rrule: 'FREQ=WEEKLY',
      startDay: today,
    });
    const exported = await services.exporter.exportAll(env.ctx);
    env.vault.close();
    const dataPath = path.join(exported.path, 'data.json');
    const original = readFileSync(dataPath, 'utf8');

    const OTHER_USER = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6a';
    const OTHER_ACCOUNT = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6b';
    type Row = Record<string, string | number | null>;
    type Tables = Record<string, Row[]>;

    const cases: readonly { readonly name: string; readonly mutate: (tables: Tables) => void }[] = [
      {
        name: 'lançamento acima do teto de centavos',
        mutate: (tables) => {
          const row = tables.finance_transactions?.[0];
          if (row === undefined) throw new Error('faltou o lançamento');
          row['amount_cents'] = 1e308;
        },
      },
      {
        name: 'lançamento em conta de outro dono',
        mutate: (tables) => {
          tables.users = [
            ...(tables.users ?? []),
            {
              id: OTHER_USER,
              created_at: 1,
              updated_at: 1,
              deleted_at: null,
              display_name: 'Outra pessoa',
              locale: 'pt-BR',
              timezone: 'UTC',
            },
          ];
          tables.finance_accounts = [
            ...(tables.finance_accounts ?? []),
            {
              id: OTHER_ACCOUNT,
              user_id: OTHER_USER,
              created_at: 1,
              updated_at: 1,
              deleted_at: null,
              name: 'Conta alheia',
              kind: 'checking',
              opening_balance_cents: 0,
              opening_day: '2026-01-01',
              color: '#7f9c84',
              icon: null,
              closing_day: null,
              due_day: null,
              credit_limit_cents: null,
              csv_mapping: null,
              archived_at: null,
              page_id: null,
              position: 0,
              revision: 1,
            },
          ];
          const row = tables.finance_transactions?.[0];
          if (row === undefined) throw new Error('faltou o lançamento');
          row['account_id'] = OTHER_ACCOUNT;
        },
      },
      {
        name: 'mapeamento de CSV fora do schema fechado',
        mutate: (tables) => {
          const row = tables.finance_accounts?.[0];
          if (row === undefined) throw new Error('faltou a conta');
          row['csv_mapping'] = JSON.stringify({
            evil: true,
            headerRows: 'muitas',
            dateColumn: -1,
          });
        },
      },
      {
        name: 'recorrência com frequência fora da lista financeira',
        mutate: (tables) => {
          const row = tables.finance_recurrences?.[0];
          if (row === undefined) throw new Error('faltou a recorrência');
          row['rrule'] = 'FREQ=DAILY;INTERVAL=2';
        },
      },
      {
        name: 'recorrência fora da gramática RRULE',
        mutate: (tables) => {
          const row = tables.finance_recurrences?.[0];
          if (row === undefined) throw new Error('faltou a recorrência');
          row['rrule'] = 'FREQ=HOURLY;INTERVAL=1';
        },
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const data = JSON.parse(original) as { tables: Tables };
      testCase.mutate(data.tables);
      writeFileSync(dataPath, JSON.stringify(data));
      const target = path.join(tempDir(), `financas-hostil-${String(index)}`);
      const outcome = await importExport({
        dataDir: target,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      expect(outcome, testCase.name).toBeInstanceOf(ValidationError);
    }

    writeFileSync(dataPath, original);
    const goodTarget = path.join(tempDir(), 'financas-honesta');
    await expect(
      importExport({
        dataDir: goodTarget,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }),
    ).resolves.toMatchObject({ missingFiles: 0 });
  });

  it('falha no meio da exportação não deixa cópia em claro', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    writeFileSync(
      path.join(env.dataDir, 'files', file.id.slice(0, 2), file.id),
      Buffer.from('não é um blob'),
    );
    await expect(env.vault.services.exporter.exportAll(env.ctx)).rejects.toThrow();
    expect(readdirSync(path.join(env.dataDir, 'exports'))).toEqual([]);
  });

  it('pasta provisória esquecida é apagada ao abrir o cofre e o resto fica', async () => {
    const env = await openVault();
    const exportsDir = path.join(env.dataDir, 'exports');
    const partial = path.join(exportsDir, '20240101-000000.partial');
    const kept = path.join(exportsDir, '20240101-000000');
    mkdirSync(path.join(partial, 'files'), { recursive: true });
    writeFileSync(path.join(partial, 'data.json'), 'conteúdo em claro');
    mkdirSync(kept, { recursive: true });
    writeFileSync(path.join(kept, 'data.json'), 'exportação completa');
    env.vault.close();

    const reopened = newVault(env.dataDir, env.clock);
    await reopened.login(PASSWORD);
    expect(existsSync(partial)).toBe(false);
    expect(existsSync(kept)).toBe(true);
  });

  it('só importa em pasta vazia e recusa exportação inválida sem deixar restos', async () => {
    const env = await openVault();
    const { file } = await populate(env);
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    env.vault.close();
    const options = { exportDir: exported.path, password: PASSWORD, testKdf: TEST_KDF };

    await expect(importExport({ ...options, dataDir: env.dataDir })).rejects.toBeInstanceOf(
      InvalidStateError,
    );

    const target = path.join(tempDir(), 'destino');
    await expect(
      importExport({ ...options, dataDir: target, exportDir: path.join(target, 'nada') }),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      importExport({ ...options, dataDir: target, password: 'curta' }),
    ).rejects.toBeInstanceOf(ValidationError);

    writeFileSync(path.join(exported.path, 'files', file.id), 'outro conteúdo');
    await expect(importExport({ ...options, dataDir: target })).rejects.toBeInstanceOf(
      IntegrityError,
    );
    expect(existsSync(target) ? readdirSync(target) : []).toEqual([]);
    expect(newVault(target, createClock()).state).toBe('uninitialized');

    writeFileSync(path.join(exported.path, 'files', file.id), SECRET_TEXT);
    const dataPath = path.join(exported.path, 'data.json');
    const data = JSON.parse(readFileSync(dataPath, 'utf8')) as { tables: Record<string, unknown> };
    data.tables.sqlite_master = [];
    writeFileSync(dataPath, JSON.stringify(data));
    await expect(importExport({ ...options, dataDir: target })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(existsSync(target) ? readdirSync(target) : []).toEqual([]);
  });

  it('recusa linha hostil nas seis tabelas novas sem restaurar pela metade (SEG-4-02)', async () => {
    const env = await openVault();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const month = today.slice(0, 7);
    const { services } = env.vault;
    const [first, second] = services.lifeAreas.list(env.ctx).items;
    if (first === undefined || second === undefined) throw new Error('faltaram as áreas padrão');
    const habit = services.habits.create(env.ctx, {
      title: 'Hidratar',
      lifeAreaId: first.id,
      kind: 'quantity',
      target: 3000,
      unit: 'ml',
      step: 250,
      frequency: 'daily',
      startDay: today,
    });
    services.habits.setLog(env.ctx, habit.id, today, 1500);
    const goal = services.goals.create(env.ctx, {
      title: 'Ler 600 páginas',
      lifeAreaId: first.id,
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
      startDay: today,
    });
    services.goals.addCheckin(env.ctx, goal.id, { day: today, value: 120 });
    const milestones = services.goals.create(env.ctx, {
      title: 'Organizar o escritório',
      lifeAreaId: second.id,
      kind: 'milestones',
      startDay: today,
    });
    services.goals.addMilestone(env.ctx, milestones.id, { title: 'Esvaziar a estante' });
    services.lifeWheel.save(env.ctx, month, {
      scores: [{ lifeAreaId: first.id, score: 7 }],
    });

    const exported = await services.exporter.exportAll(env.ctx);
    env.vault.close();
    const dataPath = path.join(exported.path, 'data.json');
    const original = readFileSync(dataPath, 'utf8');

    type Row = Record<string, string | number | null>;
    type Tables = Record<string, Row[]>;
    const OTHER_USER = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6a';
    const OTHER_AREA = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6b';
    const OTHER_HABIT = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6c';
    const OTHER_GOAL = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6d';

    function firstRow(tables: Tables, table: string): Row {
      const row = tables[table]?.[0];
      if (row === undefined) throw new Error(`a exportação não tem ${table}`);
      return row;
    }

    function addOtherUser(tables: Tables): void {
      tables.users = [
        ...(tables.users ?? []),
        {
          id: OTHER_USER,
          created_at: 1,
          updated_at: 1,
          deleted_at: null,
          display_name: 'Outra pessoa',
          locale: 'pt-BR',
          timezone: 'UTC',
        },
      ];
      tables.life_areas = [
        ...(tables.life_areas ?? []),
        {
          id: OTHER_AREA,
          user_id: OTHER_USER,
          created_at: 1,
          updated_at: 1,
          deleted_at: null,
          name: 'Área alheia',
          color: null,
          icon: null,
          position: 0,
        },
      ];
      tables.habits = [
        ...(tables.habits ?? []),
        {
          id: OTHER_HABIT,
          user_id: OTHER_USER,
          created_at: 1,
          updated_at: 1,
          deleted_at: null,
          title: 'Hábito alheio',
          icon: null,
          life_area_id: OTHER_AREA,
          kind: 'check',
          target: null,
          unit: null,
          step: null,
          frequency: 'daily',
          days_of_week: null,
          times_per_week: null,
          reminder_time: null,
          start_day: '2026-01-01',
          archived_at: null,
          page_id: null,
          position: 0,
          revision: 1,
        },
      ];
      tables.goals = [
        ...(tables.goals ?? []),
        {
          id: OTHER_GOAL,
          user_id: OTHER_USER,
          created_at: 1,
          updated_at: 1,
          deleted_at: null,
          title: 'Meta alheia',
          description: null,
          life_area_id: OTHER_AREA,
          kind: 'numeric',
          unit: 'un',
          start_value: 0,
          target_value: 10,
          source: 'manual',
          habit_id: null,
          habit_metric: null,
          start_day: '2026-01-01',
          due_day: null,
          completed_at: null,
          archived_at: null,
          page_id: null,
          position: 0,
          revision: 1,
        },
      ];
    }

    const cases: readonly { readonly name: string; readonly mutate: (tables: Tables) => void }[] = [
      {
        name: 'valor de registro acima do teto',
        mutate: (tables) => {
          firstRow(tables, 'habit_logs')['value'] = 1e308;
        },
      },
      {
        name: 'dia inexistente',
        mutate: (tables) => {
          firstRow(tables, 'habit_logs')['day'] = '2026-02-30';
        },
      },
      {
        name: 'hábito com meta negativa',
        mutate: (tables) => {
          firstRow(tables, 'habits')['target'] = -5;
        },
      },
      {
        name: 'meta com alvo acima do teto',
        mutate: (tables) => {
          firstRow(tables, 'goals')['target_value'] = 1e308;
        },
      },
      {
        name: 'início antes do piso',
        mutate: (tables) => {
          firstRow(tables, 'habits')['start_day'] = '0100-01-01';
        },
      },
      {
        name: 'hábito em área de outro dono',
        mutate: (tables) => {
          addOtherUser(tables);
          firstRow(tables, 'habits')['life_area_id'] = OTHER_AREA;
        },
      },
      {
        name: 'registro em hábito de outro dono',
        mutate: (tables) => {
          addOtherUser(tables);
          firstRow(tables, 'habit_logs')['habit_id'] = OTHER_HABIT;
        },
      },
      {
        name: 'registro de progresso em meta de outro dono',
        mutate: (tables) => {
          addOtherUser(tables);
          firstRow(tables, 'goal_checkins')['goal_id'] = OTHER_GOAL;
        },
      },
      {
        name: 'marco em meta de outro dono',
        mutate: (tables) => {
          addOtherUser(tables);
          firstRow(tables, 'goal_milestones')['goal_id'] = OTHER_GOAL;
        },
      },
      {
        name: 'nota da Roda em área de outro dono',
        mutate: (tables) => {
          addOtherUser(tables);
          firstRow(tables, 'life_wheel_scores')['life_area_id'] = OTHER_AREA;
        },
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const data = JSON.parse(original) as { tables: Tables };
      testCase.mutate(data.tables);
      writeFileSync(dataPath, JSON.stringify(data));

      const target = path.join(tempDir(), `hostil-${String(index)}`);
      const outcome = await importExport({
        dataDir: target,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      if (outcome === null) {
        throw new Error(`a importação aceitou a linha hostil: ${testCase.name}`);
      }
      expect(outcome, testCase.name).toBeInstanceOf(ValidationError);
      expect(existsSync(target) ? readdirSync(target) : [], testCase.name).toEqual([]);
      expect(newVault(target, createClock()).state).toBe('uninitialized');
    }

    writeFileSync(dataPath, original);
    const goodTarget = path.join(tempDir(), 'hostil-honesta');
    await expect(
      importExport({
        dataDir: goodTarget,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }),
    ).resolves.toMatchObject({ missingFiles: 0 });
  });

  it('recusa referência de viagem para outro dono na importação (REV-8-32)', async () => {
    const env = await openVault();
    const { services } = env.vault;
    const trip = services.travelTrips.create(env.ctx, {
      name: 'Lisboa 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    services.travelItinerary.create(env.ctx, trip.id, { day: '2027-03-04', title: 'Alfama' });
    const account = services.financeAccounts.create(env.ctx, {
      name: 'Conta da viagem',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-11-22',
    });
    services.travelTrips.setDefaultAccount(env.ctx, trip.id, account.id);
    const exported = await services.exporter.exportAll(env.ctx);
    env.vault.close();
    const dataPath = path.join(exported.path, 'data.json');
    const original = readFileSync(dataPath, 'utf8');

    type Row = Record<string, string | number | null>;
    type Tables = Record<string, Row[]>;
    const OTHER_USER = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6e';
    const OTHER_TRIP = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e6f';
    const OTHER_ACCOUNT = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e70';

    function firstRow(tables: Tables, table: string): Row {
      const row = tables[table]?.[0];
      if (row === undefined) throw new Error(`a exportação não tem ${table}`);
      return row;
    }

    function addOtherOwner(tables: Tables): void {
      tables.users = [
        ...(tables.users ?? []),
        {
          id: OTHER_USER,
          created_at: 1,
          updated_at: 1,
          deleted_at: null,
          display_name: 'Outra pessoa',
          locale: 'pt-BR',
          timezone: 'UTC',
        },
      ];
      tables.travel_trips = [
        ...(tables.travel_trips ?? []),
        {
          ...firstRow(tables, 'travel_trips'),
          id: OTHER_TRIP,
          user_id: OTHER_USER,
          name: 'Viagem alheia',
          cupola_id: null,
          cover_file_id: null,
          page_id: null,
          default_account_id: null,
          goal_id: null,
          wish_place_id: null,
        },
      ];
      tables.finance_accounts = [
        ...(tables.finance_accounts ?? []),
        {
          ...firstRow(tables, 'finance_accounts'),
          id: OTHER_ACCOUNT,
          user_id: OTHER_USER,
          name: 'Conta alheia',
        },
      ];
    }

    const cases: readonly { readonly name: string; readonly mutate: (tables: Tables) => void }[] = [
      {
        name: 'item de roteiro em viagem de outro dono',
        mutate: (tables) => {
          addOtherOwner(tables);
          firstRow(tables, 'travel_itinerary_items')['trip_id'] = OTHER_TRIP;
        },
      },
      {
        name: 'orçamento em viagem de outro dono',
        mutate: (tables) => {
          addOtherOwner(tables);
          firstRow(tables, 'travel_budgets')['trip_id'] = OTHER_TRIP;
        },
      },
      {
        name: 'checklist em viagem de outro dono',
        mutate: (tables) => {
          addOtherOwner(tables);
          firstRow(tables, 'travel_checklists')['trip_id'] = OTHER_TRIP;
        },
      },
      {
        name: 'conta padrão de outro dono',
        mutate: (tables) => {
          addOtherOwner(tables);
          firstRow(tables, 'travel_trips')['default_account_id'] = OTHER_ACCOUNT;
        },
      },
    ];

    for (const [index, testCase] of cases.entries()) {
      const data = JSON.parse(original) as { tables: Tables };
      testCase.mutate(data.tables);
      writeFileSync(dataPath, JSON.stringify(data));
      const target = path.join(tempDir(), `viagem-hostil-${String(index)}`);
      const outcome = await importExport({
        dataDir: target,
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }).then(
        () => null,
        (error: unknown) => error,
      );
      if (outcome === null) {
        throw new Error(`a importação aceitou a linha de viagem hostil: ${testCase.name}`);
      }
      expect(outcome, testCase.name).toBeInstanceOf(ValidationError);
    }

    writeFileSync(dataPath, original);
    await expect(
      importExport({
        dataDir: path.join(tempDir(), 'viagem-honesta'),
        exportDir: exported.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }),
    ).resolves.toMatchObject({ missingFiles: 0 });
  });
});
