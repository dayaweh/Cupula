import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasPendingMigrations, migrate } from './migrate.ts';
import type { DatabaseHandle } from './open.ts';
import {
  jobs,
  links,
  reminders,
  sessions,
  settings,
  taggings,
  tags,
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
];

function columnNames(handle: DatabaseHandle, table: string): string[] {
  return handle.sqlite
    .prepare('SELECT name FROM pragma_table_info(?)')
    .pluck()
    .all(table)
    .map(String);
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
    expect(migrate(handle)).toEqual({ applied: 2 });
    expect(hasPendingMigrations(handle)).toBe(false);
    expect(migrate(handle)).toEqual({ applied: 0 });
  });

  it('cria todas as tabelas do contrato com as colunas padrão', () => {
    migrate(handle);
    for (const table of CONTRACT_TABLES) {
      const columns = columnNames(handle, table);
      const expected = ['id', 'created_at', 'updated_at', 'deleted_at'];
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
    // SQL direto de propósito: o tipo do Drizzle já impediria o valor inválido.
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
    // SQL direto de propósito: o tipo do Drizzle já exigiria a coluna.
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

    // Outra entidade, outro tipo ou outra tag não colidem.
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
