import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from './open.ts';
import {
  links,
  noteDbFields,
  noteDbRows,
  noteTemplates,
  pageContents,
  pages,
  pageVersions,
  reminders,
} from './schema/index.ts';
import { scoped, softDelete } from './scope.ts';
import { tagNameKey } from './tag-name.ts';
import { insertUser, openMemoryDatabase } from './test-helpers.ts';

const now = 1_700_000_000_000;
const stamps = { createdAt: now, updatedAt: now };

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

/** Linhas de `EXPLAIN QUERY PLAN` como texto, sem confiar no formato do driver. */
function planLines(value: unknown): string {
  return JSON.stringify(value);
}

describe('esquema de Anotações', () => {
  let handle: DatabaseHandle;
  let userId: string;

  beforeEach(() => {
    handle = openMemoryDatabase();
    userId = insertUser(handle);
  });

  afterEach(() => {
    handle.close();
  });

  function insertPage(title: string, extra: Partial<typeof pages.$inferInsert> = {}): string {
    const [row] = handle.db
      .insert(pages)
      .values({ userId, title, titleKey: tagNameKey(title), ...stamps, ...extra })
      .returning({ id: pages.id })
      .all();
    if (row === undefined) {
      throw new Error('Página de teste não foi criada');
    }
    return row.id;
  }

  function insertContent(pageId: string): string {
    const [row] = handle.db
      .insert(pageContents)
      .values({
        userId,
        pageId,
        contentJson: { type: 'doc', content: [] },
        contentText: '',
        contentBytes: 31,
        contentHash: 'a'.repeat(64),
        ...stamps,
      })
      .returning({ id: pageContents.id })
      .all();
    if (row === undefined) {
      throw new Error('Conteúdo de teste não foi criado');
    }
    return row.id;
  }

  it('pages: os índices da árvore, do título, dos favoritos e da caixa de entrada são parciais', () => {
    expect(indexSql(handle, 'pages_parent_idx')).toContain(
      '(`user_id`,`parent_id`,`position`) WHERE "deleted_at" is null',
    );
    expect(indexSql(handle, 'pages_title_idx')).toContain('WHERE "deleted_at" is null');
    expect(indexSql(handle, 'pages_updated_idx')).toContain('WHERE "deleted_at" is null');
    expect(indexSql(handle, 'pages_favorite_idx')).toContain(
      '"is_favorite" = 1 and "deleted_at" is null',
    );
    expect(indexSql(handle, 'pages_inbox_idx')).toContain(
      '"inboxed_at" is not null and "deleted_at" is null',
    );
  });

  it('pages: o índice de recentes atende a ordenação sem B-tree temporária (REV-1-11)', () => {
    const sql = indexSql(handle, 'pages_content_updated_idx');
    expect(sql).toContain('(`user_id`,`content_updated_at`,`id`)');
    expect(sql).toContain('"content_updated_at" is not null and "deleted_at" is null');

    for (let index = 0; index < 5; index += 1) {
      insertPage(`Recente ${index}`, { contentUpdatedAt: now - index * 1_000 });
    }
    const plan = planLines(
      handle.sqlite
        .prepare(
          `EXPLAIN QUERY PLAN
           SELECT * FROM pages
            WHERE user_id = ? AND deleted_at IS NULL AND content_updated_at IS NOT NULL
            ORDER BY content_updated_at DESC, id DESC
            LIMIT 20`,
        )
        .all(userId),
    );
    expect(plan).toContain('pages_content_updated_idx');
    expect(plan).not.toContain('TEMP B-TREE');
  });

  it('pages: pai e capa são chaves estrangeiras reais', () => {
    const pageId = insertPage('Pai');
    const childId = insertPage('Filha', { parentId: pageId });
    expect(childId).not.toBe(pageId);

    expect(() => insertPage('Órfã', { parentId: '018f0000-0000-7000-8000-000000000000' })).toThrow(
      /FOREIGN KEY/,
    );
    expect(() =>
      insertPage('Capa', { coverFileId: '018f0000-0000-7000-8000-000000000001' }),
    ).toThrow(/FOREIGN KEY/);
  });

  it('page_contents: uma linha viva por página, liberada depois da exclusão lógica', () => {
    const pageId = insertPage('Nota');
    const contentId = insertContent(pageId);
    expect(() => insertContent(pageId)).toThrow(/UNIQUE/);

    handle.db
      .update(pageContents)
      .set(softDelete(now + 1))
      .where(eq(pageContents.id, contentId))
      .run();
    expect(() => insertContent(pageId)).not.toThrow();

    const [plain] = handle.db
      .select()
      .from(pageContents)
      .where(and(scoped(pageContents, userId), eq(pageContents.pageId, pageId)))
      .all();
    expect(plain?.revision).toBe(1);
    expect(plain?.contentJson).toEqual({ type: 'doc', content: [] });
  });

  it('page_contents: página inexistente é recusada pela chave estrangeira', () => {
    expect(() => insertContent('018f0000-0000-7000-8000-000000000002')).toThrow(/FOREIGN KEY/);
  });

  it('page_versions: kind e actor_type são fechados pelo CHECK', () => {
    const pageId = insertPage('Nota');
    const insert = handle.sqlite.prepare(
      `INSERT INTO page_versions
         (id, user_id, created_at, updated_at, page_id, title, content_json, kind, actor_type, revision, size)
       VALUES (?, ?, ?, ?, ?, 'Nota', '{}', ?, ?, 1, 2)`,
    );
    expect(() =>
      insert.run(
        '018f0000-0000-7000-8000-000000000010',
        userId,
        now,
        now,
        pageId,
        'weekly',
        'user',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insert.run('018f0000-0000-7000-8000-000000000011', userId, now, now, pageId, 'auto', 'robot'),
    ).toThrow(/CHECK/);
    expect(() =>
      insert.run(
        '018f0000-0000-7000-8000-000000000012',
        userId,
        now,
        now,
        pageId,
        'pre_restore',
        'system',
      ),
    ).not.toThrow();
    expect(
      handle.db.select().from(pageVersions).where(scoped(pageVersions, userId)).all(),
    ).toHaveLength(1);
  });

  it('note_db_fields: chave e tipo validados, mesma chave livre após exclusão lógica', () => {
    const pageId = insertPage('Base');
    const values = {
      userId,
      pageId,
      blockId: '018f0000-0000-7000-8000-000000000020',
      key: 'prazo',
      label: 'Prazo',
      fieldType: 'date' as const,
      ...stamps,
    };
    const [first] = handle.db.insert(noteDbFields).values(values).returning().all();
    expect(() => handle.db.insert(noteDbFields).values(values).run()).toThrow(/UNIQUE/);

    // Chave e tipo fora da regra são recusados mesmo por SQL direto.
    const insert = handle.sqlite.prepare(
      `INSERT INTO note_db_fields
         (id, user_id, created_at, updated_at, page_id, block_id, key, label, field_type, position)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Campo', ?, 0)`,
    );
    expect(() =>
      insert.run(
        '018f0000-0000-7000-8000-000000000021',
        userId,
        now,
        now,
        pageId,
        values.blockId,
        '1prazo',
        'text',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insert.run(
        '018f0000-0000-7000-8000-000000000022',
        userId,
        now,
        now,
        pageId,
        values.blockId,
        'Prazo',
        'text',
      ),
    ).toThrow(/CHECK/);
    expect(() =>
      insert.run(
        '018f0000-0000-7000-8000-000000000023',
        userId,
        now,
        now,
        pageId,
        values.blockId,
        'formula',
        'formula',
      ),
    ).toThrow(/CHECK/);

    handle.db
      .update(noteDbFields)
      .set(softDelete(now + 1))
      .where(eq(noteDbFields.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(noteDbFields).values(values).run()).not.toThrow();
  });

  it('note_db_rows: valores JSON por campo', () => {
    const pageId = insertPage('Base');
    const [row] = handle.db
      .insert(noteDbRows)
      .values({
        userId,
        pageId,
        blockId: '018f0000-0000-7000-8000-000000000030',
        valuesJson: { prazo: '2026-11-14', feito: true, horas: 2 },
        ...stamps,
      })
      .returning()
      .all();
    expect(row?.position).toBe(0);
    const [stored] = handle.db
      .select()
      .from(noteDbRows)
      .where(eq(noteDbRows.id, row?.id ?? ''))
      .all();
    expect(stored?.valuesJson).toEqual({ prazo: '2026-11-14', feito: true, horas: 2 });
  });

  it('note_templates: nome normalizado único por usuário, liberado após exclusão lógica', () => {
    const template = (name: string, owner = userId) => ({
      userId: owner,
      name,
      nameKey: tagNameKey(name),
      contentJson: { type: 'doc', content: [] },
      ...stamps,
    });
    const [first] = handle.db.insert(noteTemplates).values(template('Reunião')).returning().all();
    for (const name of ['REUNIÃO', 'reuniao', ' Reunião ']) {
      expect(() => handle.db.insert(noteTemplates).values(template(name)).run(), name).toThrow(
        /UNIQUE/,
      );
    }
    expect(() => handle.db.insert(noteTemplates).values(template('Diário')).run()).not.toThrow();

    const otherUser = insertUser(handle, 'Outro');
    expect(() =>
      handle.db.insert(noteTemplates).values(template('Reunião', otherUser)).run(),
    ).not.toThrow();

    handle.db
      .update(noteTemplates)
      .set(softDelete(now + 1))
      .where(eq(noteTemplates.id, first?.id ?? ''))
      .run();
    expect(() => handle.db.insert(noteTemplates).values(template('Reunião')).run()).not.toThrow();
  });

  it('links: destino nulo é a referência pendente; resolvedor e pendente têm índices próprios', () => {
    const base = {
      userId,
      sourceType: 'page',
      sourceId: '018f0000-0000-7000-8000-000000000040',
      targetType: 'page',
      relation: 'mentions',
      ...stamps,
    };
    // Resolvido continua único por origem, destino e relação.
    const resolved = { ...base, targetId: '018f0000-0000-7000-8000-000000000041' };
    handle.db.insert(links).values(resolved).run();
    expect(() => handle.db.insert(links).values(resolved).run()).toThrow(/UNIQUE/);

    // Pendente: mesmo título não duplica; outro título coexiste com o resolvido.
    const pending = { ...base, targetTitleKey: 'ideias' };
    handle.db.insert(links).values(pending).run();
    expect(() => handle.db.insert(links).values(pending).run()).toThrow(/UNIQUE/);
    expect(() =>
      handle.db
        .insert(links)
        .values({ ...pending, targetTitleKey: 'rascunhos' })
        .run(),
    ).not.toThrow();

    const rows = handle.db.select().from(links).where(scoped(links, userId)).all();
    expect(rows).toHaveLength(3);
    expect(rows.filter((row) => row.targetId === null)).toHaveLength(2);
    expect(rows.some((row) => row.targetId === resolved.targetId)).toBe(true);
    expect(indexSql(handle, 'links_pending_uq')).toContain(
      '"target_id" is null and "deleted_at" is null',
    );
  });

  it('reminders: block_id opcional, com índice próprio', () => {
    const [row] = handle.db
      .insert(reminders)
      .values({
        userId,
        entityType: 'page',
        entityId: '018f0000-0000-7000-8000-000000000050',
        blockId: '018f0000-0000-7000-8000-000000000051',
        title: 'Lembrar do bloco',
        dueAt: now,
        ...stamps,
      })
      .returning()
      .all();
    expect(row?.blockId).toBe('018f0000-0000-7000-8000-000000000051');
    expect(indexSql(handle, 'reminders_block_idx')).toContain(
      '(`user_id`,`entity_type`,`entity_id`,`block_id`)',
    );

    const [loose] = handle.db
      .insert(reminders)
      .values({ userId, title: 'Solto', dueAt: now, ...stamps })
      .returning()
      .all();
    expect(loose?.blockId).toBeNull();
  });
});
