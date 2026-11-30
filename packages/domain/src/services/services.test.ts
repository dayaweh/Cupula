import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  activityLog,
  backups,
  dumpTable,
  files,
  jobs,
  lifeAreas,
  links,
  newId,
  notifications,
  pageContents,
  pages,
  reminders,
  searchIndex,
  settings,
  tagNameKey,
  tags,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type { EditorDoc } from '@cupula/contracts';
import { formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import {
  cleanup,
  LIST,
  openVault,
  PASSWORD,
  rawHandle,
  tempDir,
  TEST_KDF,
} from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFakeImageSearchClient } from '../test-support/dreams-fake-openverse.ts';
import { createFakeWeatherClient } from '../test-support/weather-fake.ts';
import { createCupula } from '../vault.ts';
import { linkTitleKey } from './links.ts';
import { JOB_KINDS } from './index.ts';
import type { Services } from './index.ts';

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

function activity(entityId?: string) {
  return services.activity.list(ctx, {
    limit: 100,
    ...(entityId === undefined ? {} : { entityId }),
  }).items;
}

describe('tags', () => {
  it('cria, lista em ordem, altera e exclui', () => {
    const work = services.tags.create(ctx, { name: 'Trabalho', color: '#112233' });
    const home = services.tags.create(ctx, { name: 'casa' });
    expect(services.tags.list(ctx).items.map((tag) => tag.name)).toEqual(['casa', 'Trabalho']);

    env.clock.advance(1000);
    const renamed = services.tags.update(ctx, work.id, { name: 'Escritório' });
    expect(renamed).toMatchObject({ name: 'Escritório', color: '#112233' });
    expect(renamed.updatedAt).toBe(work.updatedAt + 1000);
    expect(services.tags.update(ctx, work.id, { color: null }).color).toBeNull();

    services.tags.delete(ctx, home.id);
    expect(services.tags.list(ctx).items.map((tag) => tag.id)).toEqual([work.id]);
    expect(() => {
      services.tags.delete(ctx, home.id);
    }).toThrow(NotFoundError);
    expect(() => services.tags.update(ctx, home.id, { name: 'x' })).toThrow(NotFoundError);
  });

  it('duplicata por maiúscula, acento ou espaço é conflito', () => {
    const tag = services.tags.create(ctx, { name: 'Ação' });
    for (const name of ['ação', 'ACAO', 'acao', 'AÇÃO']) {
      expect(() => services.tags.create(ctx, { name })).toThrow(ConflictError);
    }
    const other = services.tags.create(ctx, { name: 'Outra' });
    expect(() => services.tags.update(ctx, other.id, { name: 'ACAO' })).toThrow(ConflictError);
    expect(services.tags.update(ctx, tag.id, { name: 'ACAO' }).name).toBe('ACAO');
    expect(activity(other.id).map((entry) => entry.action)).toEqual(['create']);
  });

  it('recriar depois de excluir funciona', () => {
    const first = services.tags.create(ctx, { name: 'Viagem' });
    services.tags.delete(ctx, first.id);
    const second = services.tags.create(ctx, { name: 'viagem' });
    expect(second.id).not.toBe(first.id);
    expect(services.tags.list(ctx).items).toHaveLength(1);
  });

  it('setTaggings substitui o conjunto e é idempotente', () => {
    const a = services.tags.create(ctx, { name: 'a' });
    const b = services.tags.create(ctx, { name: 'b' });
    const c = services.tags.create(ctx, { name: 'c' });
    const reminder = services.reminders.create(ctx, { title: 'Alvo', dueAt: env.clock.now() });
    const target = { entityType: 'reminder', entityId: reminder.id };
    const sorted = (ids: string[]) => [...ids].sort();

    const first = services.tags.setTaggings(ctx, { ...target, tagIds: [a.id, b.id, a.id] });
    expect(first.tagIds).toEqual(sorted([a.id, b.id]));
    const logged = activity(reminder.id).length;

    const again = services.tags.setTaggings(ctx, { ...target, tagIds: [b.id, a.id] });
    expect(again.tagIds).toEqual(sorted([a.id, b.id]));
    expect(activity(reminder.id)).toHaveLength(logged);

    expect(services.tags.setTaggings(ctx, { ...target, tagIds: [b.id, c.id] }).tagIds).toEqual(
      sorted([b.id, c.id]),
    );
    expect(services.tags.setTaggings(ctx, { ...target, tagIds: [a.id] }).tagIds).toEqual([a.id]);
    expect(services.tags.listTaggings(ctx, target).tagIds).toEqual([a.id]);

    services.tags.delete(ctx, a.id);
    expect(services.tags.listTaggings(ctx, target).tagIds).toEqual([]);
  });

  it('setTaggings valida entidade e tags', () => {
    const tag = services.tags.create(ctx, { name: 'a' });
    const reminder = services.reminders.create(ctx, { title: 'Alvo', dueAt: 1 });
    expect(() =>
      services.tags.setTaggings(ctx, { entityType: 'nave', entityId: reminder.id, tagIds: [] }),
    ).toThrow(ValidationError);
    expect(() =>
      services.tags.setTaggings(ctx, { entityType: 'reminder', entityId: newId(), tagIds: [] }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.tags.setTaggings(ctx, {
        entityType: 'reminder',
        entityId: reminder.id,
        tagIds: [tag.id, newId()],
      }),
    ).toThrow(NotFoundError);
    expect(
      services.tags.listTaggings(ctx, { entityType: 'reminder', entityId: reminder.id }).tagIds,
    ).toEqual([]);
  });
});

describe('log de atividades e desfazer', () => {
  it('create, update e delete de tag geram entradas com antes e depois', () => {
    const tag = services.tags.create(ctx, { name: 'Casa' });
    services.tags.update(ctx, tag.id, { name: 'Lar' });
    services.tags.delete(ctx, tag.id);

    const [removed, updated, created] = activity(tag.id);
    expect(created).toMatchObject({
      action: 'create',
      entityType: 'tag',
      actorType: 'user',
      actorId: ctx.userId,
      requestId: 'req-teste',
      before: null,
      undoable: true,
    });
    expect(created?.after).toMatchObject({ id: tag.id, name: 'Casa', nameKey: 'casa' });
    expect(updated).toMatchObject({ action: 'update' });
    expect(updated?.before).toMatchObject({ name: 'Casa' });
    expect(updated?.after).toMatchObject({ name: 'Lar', nameKey: 'lar' });
    expect(removed).toMatchObject({ action: 'delete' });
    expect(removed?.before).toMatchObject({ deletedAt: null });
    expect(removed?.after?.deletedAt).toBe(env.clock.now());
  });

  it('desfaz criação, alteração e exclusão; desfazer duas vezes é conflito', () => {
    const tag = services.tags.create(ctx, { name: 'Casa', color: '#000000' });
    services.tags.update(ctx, tag.id, { name: 'Lar', color: '#ffffff' });
    services.tags.delete(ctx, tag.id);
    const [removed, updated, created] = activity(tag.id);
    if (removed === undefined || updated === undefined || created === undefined) {
      throw new Error('faltou entrada no histórico');
    }

    const undoDelete = services.activity.undo(ctx, removed.id);
    expect(undoDelete).toMatchObject({ action: 'restore', undoOfId: removed.id });
    expect(services.tags.list(ctx).items).toMatchObject([{ id: tag.id, name: 'Lar' }]);
    expect(() => services.activity.undo(ctx, removed.id)).toThrow(ConflictError);

    const undoUpdate = services.activity.undo(ctx, updated.id);
    expect(undoUpdate).toMatchObject({ action: 'update', undoOfId: updated.id });
    expect(undoUpdate.after).toMatchObject({ name: 'Casa', nameKey: 'casa', color: '#000000' });
    expect(services.tags.list(ctx).items).toMatchObject([{ name: 'Casa', color: '#000000' }]);
    expect(() => services.activity.undo(ctx, updated.id)).toThrow(ConflictError);

    const undoCreate = services.activity.undo(ctx, created.id);
    expect(undoCreate).toMatchObject({ action: 'delete', undoOfId: created.id });
    expect(services.tags.list(ctx).items).toEqual([]);
    expect(() => services.activity.undo(ctx, created.id)).toThrow(ConflictError);

    const entries = activity(tag.id);
    expect(
      entries
        .filter((entry) => entry.undoneAt !== null)
        .map((entry) => entry.id)
        .sort(),
    ).toEqual([removed.id, updated.id, created.id].sort());
    services.activity.undo(ctx, undoCreate.id);
    expect(services.tags.list(ctx).items).toHaveLength(1);
  });

  it('desfazer A→B→C exige a ordem inversa: alteração mais nova primeiro', () => {
    const tag = services.tags.create(ctx, { name: 'A' });
    services.tags.update(ctx, tag.id, { name: 'B' });
    services.tags.update(ctx, tag.id, { name: 'C' });
    const entries = activity(tag.id);
    const toB = entries.find((entry) => entry.action === 'update' && entry.after?.name === 'B');
    const toC = entries.find((entry) => entry.action === 'update' && entry.after?.name === 'C');
    if (toB === undefined || toC === undefined) {
      throw new Error('faltou entrada no histórico');
    }

    expect(() => services.activity.undo(ctx, toB.id)).toThrow(ConflictError);
    expect(services.tags.list(ctx).items).toMatchObject([{ name: 'C' }]);
    expect(activity(tag.id).find((entry) => entry.id === toB.id)?.undoneAt).toBeNull();

    expect(services.activity.undo(ctx, toC.id).after).toMatchObject({ name: 'B' });
    expect(services.tags.list(ctx).items).toMatchObject([{ name: 'B' }]);
    expect(services.activity.undo(ctx, toB.id).after).toMatchObject({ name: 'A' });
    expect(services.tags.list(ctx).items).toMatchObject([{ name: 'A' }]);
  });

  it('desfazer que esbarra em nome já usado é conflito e não muda nada', () => {
    const tag = services.tags.create(ctx, { name: 'Casa' });
    services.tags.delete(ctx, tag.id);
    services.tags.create(ctx, { name: 'casa' });
    const removed = activity(tag.id)[0];
    if (removed === undefined) {
      throw new Error('faltou entrada');
    }
    expect(() => services.activity.undo(ctx, removed.id)).toThrow(ConflictError);
    expect(services.tags.list(ctx).items).toHaveLength(1);
    expect(activity(tag.id)[0]).toMatchObject({ id: removed.id, undoneAt: null });
  });

  it('recusa desfazer ações de autenticação, preferências e id inexistente', () => {
    services.settings.patch(ctx, { theme: 'dark' });
    const all = activity();
    const login = all.find((entry) => entry.entityType === 'session');
    const prefs = all.find((entry) => entry.entityType === 'settings');
    expect(login?.undoable).toBe(false);
    expect(prefs?.undoable).toBe(false);
    expect(() => services.activity.undo(ctx, login?.id ?? '')).toThrow(ValidationError);
    expect(() => services.activity.undo(ctx, prefs?.id ?? '')).toThrow(ValidationError);
    expect(() => services.activity.undo(ctx, newId())).toThrow(NotFoundError);
  });

  it('pagina por cursor e filtra por entidade', () => {
    const made = Array.from({ length: 5 }, (_, index) => {
      env.clock.advance(10);
      return services.tags.create(ctx, { name: `tag ${index}` });
    });
    const tagEntries = { entityType: 'tag', limit: 2 } as const;
    const first = services.activity.list(ctx, tagEntries);
    expect(first.items.map((entry) => entry.entityId)).toEqual([made[4]?.id, made[3]?.id]);
    if (first.nextCursor === null) {
      throw new Error('faltou cursor');
    }
    const second = services.activity.list(ctx, { ...tagEntries, cursor: first.nextCursor });
    expect(second.items.map((entry) => entry.entityId)).toEqual([made[2]?.id, made[1]?.id]);
    const third = services.activity.list(ctx, { ...tagEntries, cursor: second.nextCursor ?? '' });
    expect(third.items.map((entry) => entry.entityId)).toEqual([made[0]?.id]);
    expect(third.nextCursor).toBeNull();
    expect(() => services.activity.list(ctx, { limit: 2, cursor: 'lixo' })).toThrow(
      ValidationError,
    );
  });

  it('erro no meio da alteração não grava nada (transação)', () => {
    const before = activity().length;
    expect(() =>
      services.links.create(ctx, {
        sourceType: 'tag',
        sourceId: newId(),
        targetType: 'tag',
        targetId: newId(),
        relation: 'related',
      }),
    ).toThrow(NotFoundError);
    expect(activity()).toHaveLength(before);
  });
});

describe('áreas da vida', () => {
  it('CRUD com posição', () => {
    const created = services.lifeAreas.create(ctx, { name: 'Casa', icon: 'home' });
    expect(created.position).toBe(6);
    const moved = services.lifeAreas.update(ctx, created.id, { position: 0, color: '#abcdef' });
    expect(moved).toMatchObject({ position: 0, color: '#abcdef', icon: 'home', name: 'Casa' });
    const names = services.lifeAreas.list(ctx).items.map((area) => area.name);
    expect(names).toHaveLength(7);
    expect(names.slice(0, 2).sort()).toEqual(['Casa', 'Saúde']);
    services.lifeAreas.delete(ctx, created.id);
    expect(services.lifeAreas.list(ctx).items).toHaveLength(6);
    expect(() => services.lifeAreas.update(ctx, created.id, { name: 'x' })).toThrow(NotFoundError);
  });

  it('reordenar grava uma única entrada e o desfazer volta a ordem anterior', () => {
    const before = services.lifeAreas.list(ctx).items;
    const reversed = [...before].reverse().map((area) => area.id);
    const result = services.lifeAreas.reorder(ctx, { ids: reversed });
    expect(result.items.map((area) => area.id)).toEqual(reversed);

    const entries = activity().filter((entry) => entry.entityType === 'life_area_order');
    expect(entries).toHaveLength(1);
    const ordered = entries[0];
    if (ordered === undefined) {
      throw new Error('faltou entrada da reordenação');
    }
    expect(ordered).toMatchObject({ action: 'update', entityId: ctx.userId, undoable: true });

    services.activity.undo(ctx, ordered.id);
    expect(services.lifeAreas.list(ctx).items.map((area) => area.id)).toEqual(
      before.map((area) => area.id),
    );
  });

  it('ordem incompleta ou repetida não grava nada', () => {
    const ids = services.lifeAreas.list(ctx).items.map((area) => area.id);
    const count = activity().length;
    expect(() => services.lifeAreas.reorder(ctx, { ids: ids.slice(1) })).toThrow(ValidationError);
    expect(() => services.lifeAreas.reorder(ctx, { ids: [...ids, ids[0] ?? ''] })).toThrow(
      ValidationError,
    );
    expect(activity()).toHaveLength(count);
  });

  it('criar ou mover uma área depois impede desfazer a reordenação', () => {
    const before = services.lifeAreas.list(ctx).items;
    const reversed = [...before].reverse().map((area) => area.id);
    services.lifeAreas.reorder(ctx, { ids: reversed });
    const ordered = activity().find((entry) => entry.entityType === 'life_area_order');
    if (ordered === undefined) {
      throw new Error('faltou entrada da reordenação');
    }

    services.lifeAreas.create(ctx, { name: 'Nova' });
    expect(() => services.activity.undo(ctx, ordered.id)).toThrow(ConflictError);
    expect(
      services.lifeAreas
        .list(ctx)
        .items.map((area) => area.id)
        .slice(0, 1),
    ).toEqual([reversed[0]]);
  });
});

describe('vínculos', () => {
  it('cria, lista nos dois sentidos e exclui', () => {
    const tag = services.tags.create(ctx, { name: 'a' });
    const reminder = services.reminders.create(ctx, { title: 'r', dueAt: 1 });
    const link = services.links.create(ctx, {
      sourceType: 'reminder',
      sourceId: reminder.id,
      targetType: 'tag',
      targetId: tag.id,
      relation: 'about',
      meta: { note: 'importante' },
    });
    expect(link).toMatchObject({ relation: 'about', meta: { note: 'importante' } });
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'reminder', entityId: reminder.id }).items,
    ).toHaveLength(1);
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'tag', entityId: tag.id }).items,
    ).toMatchObject([{ id: link.id }]);
    services.links.delete(ctx, link.id);
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'tag', entityId: tag.id }).items,
    ).toEqual([]);
    expect(() => {
      services.links.delete(ctx, link.id);
    }).toThrow(NotFoundError);
  });

  it('recusa tipo desconhecido, destino inexistente, duplicata e vínculo consigo mesmo', () => {
    const a = services.tags.create(ctx, { name: 'a' });
    const b = services.tags.create(ctx, { name: 'b' });
    const base = {
      sourceType: 'tag',
      sourceId: a.id,
      targetType: 'tag',
      targetId: b.id,
      relation: 'related',
    };
    expect(() => services.links.create(ctx, { ...base, targetType: 'nave' })).toThrow(
      ValidationError,
    );
    expect(() => services.links.create(ctx, { ...base, sourceType: 'nave' })).toThrow(
      ValidationError,
    );
    expect(() => services.links.create(ctx, { ...base, targetType: 'link' })).toThrow(
      ValidationError,
    );
    expect(() => services.links.create(ctx, { ...base, targetId: newId() })).toThrow(NotFoundError);
    expect(() => services.links.create(ctx, { ...base, targetId: a.id })).toThrow(ValidationError);
    expect(() => services.links.list(ctx, { ...LIST, entityType: 'nave', entityId: a.id })).toThrow(
      ValidationError,
    );

    services.links.create(ctx, base);
    expect(() => services.links.create(ctx, base)).toThrow(ConflictError);
    expect(services.links.create(ctx, { ...base, relation: 'blocks' }).relation).toBe('blocks');

    services.tags.delete(ctx, b.id);
    expect(() => services.links.create(ctx, { ...base, relation: 'other' })).toThrow(NotFoundError);
  });

  it('vínculo pendente aparece como origem, some do destino e pode ser excluído', async () => {
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const pageId = newId();
    const titleMatchId = newId();
    const pendingId = newId();
    const stamp = (id: string) => ({ id, userId: ctx.userId, createdAt: now, updatedAt: now });
    try {
      for (const [id, title] of [
        [pageId, 'Ideias'],
        [titleMatchId, 'Nota futura'],
      ] as const) {
        handle.db
          .insert(pages)
          .values({ ...stamp(id), title, titleKey: tagNameKey(title) })
          .run();
      }
      handle.db
        .insert(links)
        .values({
          ...stamp(pendingId),
          sourceType: 'page',
          sourceId: pageId,
          targetType: 'page',
          targetId: null,
          targetTitleKey: linkTitleKey('Nota futura'),
          relation: 'mentions',
        })
        .run();
    } finally {
      handle.close();
    }
    expect(linkTitleKey('Nota Futura')).toBe('nota futura');

    expect(
      services.links.list(ctx, { ...LIST, entityType: 'page', entityId: pageId }).items,
    ).toMatchObject([{ id: pendingId, targetId: null, targetTitleKey: 'nota futura' }]);
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'page', entityId: titleMatchId }).items,
    ).toEqual([]);

    services.links.delete(ctx, pendingId);
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'page', entityId: pageId }).items,
    ).toEqual([]);
  });
});

describe('lembretes e notificações', () => {
  it('CRUD e filtros', () => {
    const tag = services.tags.create(ctx, { name: 'a' });
    const first = services.reminders.create(ctx, { title: 'Pagar conta', dueAt: 2000 });
    const second = services.reminders.create(ctx, {
      title: 'Ligar',
      dueAt: 1000,
      rrule: 'FREQ=DAILY',
      entityType: 'tag',
      entityId: tag.id,
    });
    expect(second).toMatchObject({ status: 'pending', rrule: 'FREQ=DAILY', entityType: 'tag' });
    expect(services.reminders.list(ctx, LIST).items.map((item) => item.id)).toEqual([
      second.id,
      first.id,
    ]);
    expect(
      services.reminders.list(ctx, { ...LIST, entityType: 'tag', entityId: tag.id }).items,
    ).toHaveLength(1);

    const done = services.reminders.update(ctx, first.id, { status: 'done', title: 'Pago' });
    expect(done).toMatchObject({ status: 'done', title: 'Pago', dueAt: 2000 });
    expect(services.reminders.list(ctx, { ...LIST, status: 'done' }).items).toHaveLength(1);
    expect(
      services.reminders
        .list(ctx, { ...LIST, status: 'pending,fired' })
        .items.map((item) => item.id),
    ).toEqual([second.id]);

    services.reminders.delete(ctx, first.id);
    expect(services.reminders.list(ctx, LIST).items).toHaveLength(1);
    expect(() =>
      services.reminders.create(ctx, {
        title: 'x',
        dueAt: 1,
        entityType: 'tag',
        entityId: newId(),
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.reminders.create(ctx, {
        title: 'x',
        dueAt: 1,
        entityType: 'nave',
        entityId: tag.id,
      }),
    ).toThrow(ValidationError);
  });

  it('pagina por vencimento e desempata pelo id, sem repetir nem perder', () => {
    const dueAt = env.clock.now() + 1000;
    const created = Array.from({ length: 5 }, (_, index) =>
      services.reminders.create(ctx, { title: `r${index}`, dueAt }),
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = services.reminders.list(
        ctx,
        cursor === undefined ? { limit: 2 } : { limit: 2, cursor },
      );
      seen.push(...page.items.map((item) => item.id));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(created.length);
    expect(new Set(seen).size).toBe(created.length);
    expect([...seen].sort()).toEqual(created.map((item) => item.id).sort());
  });

  it('fireDue dispara uma vez só e respeita o adiamento', () => {
    const now = env.clock.now();
    const due = services.reminders.create(ctx, { title: 'Vencido', dueAt: now - 1 });
    const future = services.reminders.create(ctx, { title: 'Futuro', dueAt: now + 60_000 });
    const snoozed = services.reminders.create(ctx, { title: 'Adiado', dueAt: now - 1 });
    services.reminders.update(ctx, snoozed.id, { snoozedUntil: now + 30_000 });
    const dismissed = services.reminders.create(ctx, { title: 'Dispensado', dueAt: now - 1 });
    services.reminders.update(ctx, dismissed.id, { status: 'dismissed' });

    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 0 });
    let page = services.notifications.list(ctx, { limit: 50, unreadOnly: false });
    expect(page.items).toMatchObject([{ title: 'Vencido', reminderId: due.id, readAt: null }]);
    expect(services.reminders.list(ctx, { ...LIST, status: 'fired' }).items).toMatchObject([
      { id: due.id },
    ]);

    env.clock.advance(30_000);
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    env.clock.advance(30_000);
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    page = services.notifications.list(ctx, { limit: 50, unreadOnly: false });
    expect(page.items.map((item) => item.title)).toEqual(['Futuro', 'Adiado', 'Vencido']);
    expect(future.status).toBe('pending');

    services.reminders.update(ctx, due.id, { snoozedUntil: env.clock.now() + 5_000 });
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 0 });
    env.clock.advance(5_000);
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
  });

  it('lembrete de bloco guarda blockId, filtra por ele e dispara com link para o bloco', async () => {
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const pageId = newId();
    try {
      handle.db
        .insert(pages)
        .values({
          id: pageId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          title: 'Reunião de segunda',
          titleKey: tagNameKey('Reunião de segunda'),
        })
        .run();
    } finally {
      handle.close();
    }

    const blockId = newId();
    const reminder = services.reminders.create(ctx, {
      title: 'Rever este bloco',
      dueAt: now - 1,
      entityType: 'page',
      entityId: pageId,
      blockId,
    });
    expect(reminder).toMatchObject({ blockId, entityType: 'page', entityId: pageId });
    expect(services.reminders.list(ctx, { ...LIST, blockId }).items.map((item) => item.id)).toEqual(
      [reminder.id],
    );
    expect(services.reminders.list(ctx, { ...LIST, blockId: newId() }).items).toEqual([]);

    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    const withBlock = services.notifications.list(ctx, { limit: 50, unreadOnly: false }).items;
    expect(withBlock).toMatchObject([
      { reminderId: reminder.id, link: `/anotacoes/${pageId}#b-${blockId}` },
    ]);

    const plain = services.reminders.create(ctx, { title: 'Sem bloco', dueAt: now - 1 });
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    const all = services.notifications.list(ctx, { limit: 50, unreadOnly: false }).items;
    expect(all.find((item) => item.reminderId === plain.id)?.link).toBe(`/?lembrete=${plain.id}`);

    expect(() => services.reminders.create(ctx, { title: 'x', dueAt: 1, blockId })).toThrow(
      ValidationError,
    );
    const tag = services.tags.create(ctx, { name: 'assunto' });
    expect(() =>
      services.reminders.create(ctx, {
        title: 'x',
        dueAt: 1,
        entityType: 'tag',
        entityId: tag.id,
        blockId,
      }),
    ).toThrow(ValidationError);
  });

  it('disparo do lembrete não é desfazível: a notificação já saiu', () => {
    const reminder = services.reminders.create(ctx, {
      title: 'Vencido',
      dueAt: env.clock.now() - 1,
    });
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });
    const fired = activity(reminder.id).find((entry) => entry.summary === 'Lembrete disparado');
    if (fired === undefined) {
      throw new Error('faltou entrada do disparo');
    }
    expect(fired).toMatchObject({ action: 'update', undoable: false });
    expect(() => services.activity.undo(ctx, fired.id)).toThrow(ValidationError);
    expect(services.notifications.list(ctx, { limit: 50, unreadOnly: false }).items).toMatchObject([
      { reminderId: reminder.id },
    ]);
  });

  it('notificações: lista com cursor, só não lidas e marcar como lida', () => {
    for (let index = 0; index < 3; index += 1) {
      services.reminders.create(ctx, { title: `n${index}`, dueAt: env.clock.now() - 1 });
      services.reminders.fireDue(ctx);
      env.clock.advance(10);
    }
    const first = services.notifications.list(ctx, { limit: 2, unreadOnly: false });
    expect(first.items.map((item) => item.title)).toEqual(['n2', 'n1']);
    const rest = services.notifications.list(ctx, {
      limit: 2,
      unreadOnly: false,
      cursor: first.nextCursor ?? '',
    });
    expect(rest.items.map((item) => item.title)).toEqual(['n0']);

    const target = first.items[0];
    if (target === undefined) {
      throw new Error('faltou notificação');
    }
    const read = services.notifications.markRead(ctx, target.id);
    expect(read.readAt).toBe(env.clock.now());
    env.clock.advance(1000);
    expect(services.notifications.markRead(ctx, target.id).readAt).toBe(read.readAt);
    expect(
      services.notifications.list(ctx, { limit: 50, unreadOnly: true }).items.map((n) => n.title),
    ).toEqual(['n1', 'n0']);
    expect(() => services.notifications.markRead(ctx, newId())).toThrow(NotFoundError);
  });
});

describe('preferências', () => {
  it('devolve os padrões e aplica alterações parciais', () => {
    expect(services.settings.get(ctx)).toMatchObject({
      theme: 'system',
      density: 'comfortable',
      locale: 'pt-BR',
      autoLockMinutes: 15,
      backup: { enabled: true, time: '03:00', keep: 14, dir: null },
      calendar: {
        weekStartsOn: 0,
        hiddenSources: [],
        defaultCalendarId: null,
        timeZone: null,
        habitsInGrid: false,
      },
      online: { enabled: true },
      dreams: { revisit: 'off' },
    });
    const patched = services.settings.patch(ctx, { theme: 'dark', backup: { keep: 3 } });
    expect(patched).toMatchObject({
      theme: 'dark',
      density: 'comfortable',
      backup: { enabled: true, time: '03:00', keep: 3, dir: null },
    });
    expect(services.settings.patch(ctx, { density: 'compact' })).toMatchObject({
      theme: 'dark',
      density: 'compact',
    });
    expect(services.settings.get(ctx).backup.keep).toBe(3);
    expect(() => services.settings.patch(ctx, { backup: { dir: 'relativa/pasta' } })).toThrow(
      ValidationError,
    );

    const entry = activity().find((item) => item.entityType === 'settings');
    expect(entry?.before).toMatchObject({ density: 'comfortable' });
    expect(entry?.after).toMatchObject({ density: 'compact' });
  });

  it('mudar a hora do backup reagenda a tarefa', () => {
    const backupJob = () =>
      env.vault.scheduler.list(ctx, LIST).items.find((job) => job.kind === 'backup.daily');
    const before = backupJob()?.runAt ?? 0;
    expect(before).toBeGreaterThan(env.clock.now());
    services.settings.patch(ctx, { backup: { time: '04:30' } });
    const after = backupJob()?.runAt ?? 0;
    expect(after).not.toBe(before);
    expect(after).toBeGreaterThan(env.clock.now());
    expect(after - env.clock.now()).toBeLessThanOrEqual(24 * 60 * 60_000);
    expect(new Date(after).toISOString().slice(11, 16)).toBe('07:30');
  });

  it('valor gravado inválido é ignorado e cai no padrão', async () => {
    const handle = await rawHandle(env.dataDir);
    try {
      const now = env.clock.now();
      handle.db
        .insert(settings)
        .values([
          { userId: ctx.userId, createdAt: now, updatedAt: now, key: 'theme', valueJson: 'roxo' },
          {
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            key: 'autoLockMinutes',
            valueJson: 5,
          },
        ])
        .run();
    } finally {
      handle.close();
    }
    expect(services.settings.get(ctx)).toMatchObject({ theme: 'system', autoLockMinutes: 5 });
  });
});

describe('busca', () => {
  it('indexa ao criar, acha sem acento, acompanha alteração e some ao excluir', () => {
    const reminder = services.reminders.create(ctx, {
      title: 'Renovação do seguro',
      dueAt: env.clock.now(),
    });
    const find = (q: string) => services.search.query(ctx, { q, limit: 10 }).items;

    expect(find('renovacao')).toMatchObject([
      { entityType: 'reminder', entityId: reminder.id, title: 'Renovação do seguro' },
    ]);
    expect(find('SEGURO')).toHaveLength(1);
    expect(find('segu')).toHaveLength(1);
    expect(find('inexistente')).toEqual([]);

    services.reminders.update(ctx, reminder.id, { title: 'Vistoria do carro' });
    expect(find('seguro')).toEqual([]);
    expect(find('vistoria')).toHaveLength(1);

    services.reminders.delete(ctx, reminder.id);
    expect(find('vistoria')).toEqual([]);

    const removed = activity(reminder.id)[0];
    services.activity.undo(ctx, removed?.id ?? '');
    expect(find('vistoria')).toHaveLength(1);
  });

  it('filtra por tipo, recusa tipo desconhecido e trata operadores como texto', () => {
    services.reminders.create(ctx, { title: 'Relatório anual', dueAt: 1 });
    const query = (input: { q: string; entityTypes?: string[] }) =>
      services.search.query(ctx, { limit: 10, ...input }).items;
    expect(query({ q: 'relatorio', entityTypes: ['reminder'] })).toHaveLength(1);
    expect(query({ q: 'relatorio', entityTypes: ['file'] })).toEqual([]);
    expect(() => query({ q: 'relatorio', entityTypes: ['nave'] })).toThrow(ValidationError);
    for (const hostile of [
      '"',
      'a OR b',
      'title:x',
      'NEAR(a b)',
      '* ) (',
      "'; DROP TABLE tags;--",
    ]) {
      expect(() => query({ q: hostile })).not.toThrow();
    }
    expect(services.tags.list(ctx).items).toEqual([]);
  });

  it('página entra no índice pelo título e pelo texto derivado do conteúdo', async () => {
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const pageId = newId();
    try {
      handle.db
        .insert(pages)
        .values({
          id: pageId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          title: 'Lista de compras',
          titleKey: tagNameKey('Lista de compras'),
        })
        .run();
      handle.db
        .insert(pageContents)
        .values({
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          pageId,
          contentJson: {},
          contentText: 'café e pão',
          contentBytes: 2,
          contentHash: 'c'.repeat(64),
        })
        .run();
    } finally {
      handle.close();
    }

    expect(services.search.reindex(ctx)).toEqual({ indexed: 1 });
    expect(services.search.query(ctx, { q: 'compras', limit: 5 }).items).toMatchObject([
      { entityType: 'page', entityId: pageId, title: 'Lista de compras' },
    ]);
    expect(services.search.query(ctx, { q: 'cafe', limit: 5 }).items).toHaveLength(1);
  });

  it('reindex reconstrói o índice', async () => {
    const reminder = services.reminders.create(ctx, { title: 'Dentista', dueAt: 1 });
    const handle = await rawHandle(env.dataDir);
    try {
      searchIndex.remove(handle, {
        userId: ctx.userId,
        entityType: 'reminder',
        entityId: reminder.id,
      });
    } finally {
      handle.close();
    }
    expect(services.search.query(ctx, { q: 'dentista', limit: 5 }).items).toEqual([]);
    expect(services.search.reindex(ctx)).toEqual({ indexed: 1 });
    expect(services.search.query(ctx, { q: 'dentista', limit: 5 }).items).toHaveLength(1);
  });

  it('o documento de busca lê page_contents também por user_id (SEG-1-08)', async () => {
    const page = services.pages.create(ctx, { title: 'Minha nota' });
    const otherUser = newId();
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    try {
      handle.db
        .insert(users)
        .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(pageContents)
        .values({
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          pageId: page.id,
          contentJson: {},
          contentText: 'CONTEUDO-ALHEIO-QUE-NAO-PODE-INDEXAR',
          contentBytes: 2,
          contentHash: 'd'.repeat(64),
        })
        .run();
    } finally {
      handle.close();
    }

    expect(services.search.reindex(ctx)).toEqual({ indexed: 1 });
    expect(services.search.query(ctx, { q: 'alheio', limit: 5 }).items).toEqual([]);
    expect(services.search.query(ctx, { q: 'minha', limit: 5 }).items).toMatchObject([
      { entityType: 'page', entityId: page.id },
    ]);
  });
});

describe('isolamento entre usuários', () => {
  const other = { tag: '', area: '', reminder: '', link: '', file: '', notification: '' };
  let otherUser = '';
  let otherActivity = '';
  let otherBackup = '';
  let handle: DatabaseHandle;

  beforeEach(async () => {
    handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    const base = (userId: string) => ({ userId, createdAt: now, updatedAt: now });
    otherUser = newId();
    handle.db
      .insert(users)
      .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    const stamp = base(otherUser);
    other.tag = newId();
    other.area = newId();
    other.reminder = newId();
    other.link = newId();
    other.file = newId();
    other.notification = newId();
    otherActivity = newId();
    otherBackup = newId();
    handle.db
      .insert(tags)
      .values({ ...stamp, id: other.tag, name: 'Segredo', nameKey: tagNameKey('Segredo') })
      .run();
    handle.db
      .insert(lifeAreas)
      .values({ ...stamp, id: other.area, name: 'Área alheia' })
      .run();
    handle.db
      .insert(reminders)
      .values({ ...stamp, id: other.reminder, title: 'Lembrete alheio', dueAt: now - 1 })
      .run();
    handle.db
      .insert(links)
      .values({
        ...stamp,
        id: other.link,
        sourceType: 'tag',
        sourceId: other.tag,
        targetType: 'reminder',
        targetId: other.reminder,
        relation: 'related',
      })
      .run();
    handle.db
      .insert(files)
      .values({
        ...stamp,
        id: other.file,
        storageKey: other.file,
        sha256: 'a'.repeat(64),
        mime: 'text/plain',
        size: 1,
        originalName: 'alheio.txt',
      })
      .run();
    handle.db
      .insert(notifications)
      .values({ ...stamp, id: other.notification, title: 'Aviso alheio' })
      .run();
    handle.db
      .insert(activityLog)
      .values({
        ...stamp,
        id: otherActivity,
        actorType: 'user',
        action: 'create',
        entityType: 'tag',
        entityId: other.tag,
        summary: 'Tag criada',
      })
      .run();
    handle.db
      .insert(backups)
      .values({
        ...stamp,
        id: otherBackup,
        path: env.dataDir,
        size: 1,
        sha256: 'b'.repeat(64),
        kind: 'auto',
      })
      .run();
    handle.db
      .insert(jobs)
      .values({ ...stamp, kind: 'alheio', runAt: now + 999_999 })
      .run();
    handle.db
      .insert(settings)
      .values({ ...stamp, key: 'theme', valueJson: 'dark' })
      .run();
    searchIndex.upsert(handle, {
      userId: otherUser,
      entityType: 'reminder',
      entityId: other.reminder,
      title: 'Lembrete alheio',
      body: '',
    });
  });

  afterEach(() => {
    handle.close();
  });

  it('nada do outro usuário aparece em listagens ou buscas', async () => {
    expect(services.tags.list(ctx).items).toEqual([]);
    expect(services.lifeAreas.list(ctx).items.map((area) => area.name)).not.toContain(
      'Área alheia',
    );
    expect(services.reminders.list(ctx, LIST).items).toEqual([]);
    expect(
      services.links.list(ctx, { ...LIST, entityType: 'tag', entityId: other.tag }).items,
    ).toEqual([]);
    expect(services.notifications.list(ctx, { limit: 50, unreadOnly: false }).items).toEqual([]);
    expect(activity().map((entry) => entry.id)).not.toContain(otherActivity);
    expect(activity(other.tag)).toEqual([]);
    expect(services.search.query(ctx, { q: 'alheio', limit: 10 }).items).toEqual([]);
    expect(services.backups.list(ctx, LIST).items).toEqual([]);
    expect(env.vault.scheduler.list(ctx, LIST).items.map((job) => job.kind)).not.toContain(
      'alheio',
    );
    expect(services.settings.get(ctx).theme).toBe('system');
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 0 });
    await expect(services.backups.prune(ctx, 0)).resolves.toEqual({ removed: 0 });
  });

  it('nada do outro usuário pode ser lido, alterado, excluído ou referenciado', async () => {
    const mine = services.tags.create(ctx, { name: 'minha' });
    const myReminder = services.reminders.create(ctx, { title: 'meu', dueAt: 1 });
    const before = JSON.stringify(
      ['tags', 'life_areas', 'reminders', 'links', 'files', 'notifications', 'backups'].map(
        (table) => dumpTable(handle, table).filter((row) => row.user_id === otherUser),
      ),
    );

    const denied: (() => unknown)[] = [
      () => services.tags.update(ctx, other.tag, { name: 'x' }),
      () => {
        services.tags.delete(ctx, other.tag);
      },
      () => services.lifeAreas.update(ctx, other.area, { name: 'x' }),
      () => {
        services.lifeAreas.delete(ctx, other.area);
      },
      () => services.reminders.update(ctx, other.reminder, { title: 'x' }),
      () => {
        services.reminders.delete(ctx, other.reminder);
      },
      () => {
        services.links.delete(ctx, other.link);
      },
      () => services.files.getMeta(ctx, other.file),
      () => {
        services.files.delete(ctx, other.file);
      },
      () => services.notifications.markRead(ctx, other.notification),
      () => services.activity.undo(ctx, otherActivity),
      () =>
        services.tags.setTaggings(ctx, {
          entityType: 'reminder',
          entityId: myReminder.id,
          tagIds: [other.tag],
        }),
      () =>
        services.tags.setTaggings(ctx, {
          entityType: 'reminder',
          entityId: other.reminder,
          tagIds: [mine.id],
        }),
      () => services.tags.listTaggings(ctx, { entityType: 'tag', entityId: other.tag }),
      () =>
        services.links.create(ctx, {
          sourceType: 'tag',
          sourceId: mine.id,
          targetType: 'reminder',
          targetId: other.reminder,
          relation: 'related',
        }),
      () =>
        services.reminders.create(ctx, {
          title: 'x',
          dueAt: 1,
          entityType: 'tag',
          entityId: other.tag,
        }),
    ];
    for (const attempt of denied) {
      expect(attempt).toThrow(NotFoundError);
    }
    await expect(services.files.getContent(ctx, other.file)).rejects.toBeInstanceOf(NotFoundError);
    await expect(services.backups.verify(ctx, otherBackup)).rejects.toBeInstanceOf(NotFoundError);

    expect(services.tags.create(ctx, { name: 'Segredo' }).name).toBe('Segredo');

    const after = JSON.stringify(
      ['tags', 'life_areas', 'reminders', 'links', 'files', 'notifications', 'backups'].map(
        (table) => dumpTable(handle, table).filter((row) => row.user_id === otherUser),
      ),
    );
    expect(after).toBe(before);
  });
});

describe('servi�os da fase 1 registrados em createServices', () => {
  it('exp�e p�ginas, modelos, v�nculos e banco de dados do bloco', () => {
    const fromBuiltin = services.pages.create(ctx, {
      title: 'Reuni�o de segunda',
      templateRef: 'b.meeting',
    });
    expect(services.pages.get(ctx, fromBuiltin.id).doc.type).toBe('doc');

    const templates = services.noteTemplates.list(ctx).items;
    expect(templates.filter((template) => template.builtin)).toHaveLength(8);
    expect(templates.map((template) => template.ref)).toContain('b.meeting');

    expect(services.pageLinks.backlinks(ctx, fromBuiltin.id, { limit: 10 }).items).toEqual([]);
    expect(() => services.noteDatabases.listFields(ctx, fromBuiltin.id, newId())).toThrow(
      NotFoundError,
    );
  });

  it('as tarefas de arquivos �rf�os e de purga da lixeira s�o registradas e agendadas', () => {
    const kinds = env.vault.scheduler.list(ctx, { limit: 100 }).items.map((job) => job.kind);
    expect(kinds).toContain(JOB_KINDS.filesOrphans);
    expect(kinds).toContain(JOB_KINDS.notesPurgeDeleted);

    const page = services.pages.create(ctx, { title: 'Sem lembrete' });
    services.pages.trash(ctx, page.id);
    expect(services.pages.listTrash(ctx, { limit: 10 }).items.map((item) => item.id)).toEqual([
      page.id,
    ]);
  });
});

describe('serviços da fase 4 registrados em createServices', () => {
  it('expõe hábitos e a fonte nova no feed da agenda (I1)', () => {
    const habit = services.habits.create(ctx, {
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      frequency: 'daily',
    });

    expect(services.habits.list(ctx).items.map((item) => item.id)).toEqual([habit.id]);
    expect(services.habits.today(ctx).items[0]).toMatchObject({ habitId: habit.id, target: 3 });
    expect(services.agenda.sources(ctx).items.map((source) => source.id)).toContain('habits');
  });

  it('expõe metas e a Roda da Vida, com o desfazer de estado ligado uma vez só', () => {
    const goal = services.goals.create(ctx, {
      title: 'Ler 600 páginas',
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
    });
    expect(services.goals.list(ctx, { archived: false }).items.map((item) => item.id)).toEqual([
      goal.id,
    ]);

    const areas = services.lifeAreas.list(ctx).items;
    const first = areas[0];
    const second = areas[1];
    if (first === undefined || second === undefined) {
      throw new Error('faltaram as áreas da vida padrão');
    }
    const month = formatDay(env.clock.now(), 'America/Sao_Paulo').slice(0, 7);
    const saved = services.lifeWheel.save(ctx, month, {
      scores: [
        { lifeAreaId: first.id, score: 8 },
        { lifeAreaId: second.id, score: 5, note: 'Semana cheia' },
      ],
    });
    expect(saved.scores.map((score) => [score.lifeAreaName, score.score])).toEqual([
      [first.name, 8],
      [second.name, 5],
    ]);
    expect(services.lifeWheel.get(ctx, month).scores).toHaveLength(2);
  });
});

describe('serviços da fase 5 registrados em createServices', () => {
  it('expõe contas, categorias e lançamentos com a semeadura padrão', () => {
    const categories = services.financeCategories.list(ctx).items;
    expect(
      categories.find((item) => item.name === 'Alimentação')?.children.map((child) => child.name),
    ).toEqual(['Mercado', 'Restaurante']);

    const account = services.financeAccounts.create(ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 200_000,
      openingDay: '2027-01-01',
      color: '#7f94a8',
    });
    const flat = categories.flatMap((item) => [item, ...item.children]);
    const expense = flat.find((item) => item.kind === 'expense' && item.name === 'Mercado');
    if (expense === undefined) {
      throw new Error('faltou a categoria Mercado');
    }
    const day = formatDay(env.clock.now(), 'America/Sao_Paulo');
    const transaction = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day,
      amountCents: 4_590,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Mercado da semana',
    });
    expect(services.financeAccounts.get(ctx, account.id).balanceCents).toBe(195_410);
    expect(services.financeTransactions.get(ctx, transaction.id)).toMatchObject({
      description: 'Mercado da semana',
      status: 'cleared',
    });
  });

  it('expõe recorrências, assinaturas, a fonte da agenda e o job de materialização (4.4 e 4.7)', () => {
    const account = services.financeAccounts.create(ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 100_000,
      openingDay: '2027-01-01',
      color: '#7f94a8',
    });
    const category = services.financeCategories
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'expense' && item.name === 'Assinaturas');
    if (category === undefined) {
      throw new Error('faltou a categoria Assinaturas');
    }
    const today = formatDay(env.clock.now(), 'America/Sao_Paulo');
    const subscription = services.financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 3_990,
      accountId: account.id,
      categoryId: category.id,
      description: 'Netflix',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=15',
      startDay: today,
      remindDaysBefore: 2,
      isSubscription: true,
    });

    expect(services.financeRecurrences.list(ctx).items.map((item) => item.id)).toEqual([
      subscription.id,
    ]);
    expect(services.financeRecurrences.subscriptions(ctx).items).toMatchObject([
      { recurrenceId: subscription.id, amountCents: 3_990, annualCents: 47_880 },
    ]);
    expect(services.agenda.sources(ctx).items.map((source) => source.id)).toContain('finance');
    expect(env.vault.scheduler.list(ctx, LIST).items.map((job) => job.kind)).toContain(
      JOB_KINDS.financeMaterialize,
    );

    expect(services.financeRecurrences.materializeDue(ctx)).toMatchObject({ created: 1 });
    expect(services.financeRecurrences.materializeDue(ctx)).toMatchObject({ created: 0 });
    expect(
      services.financeTransactions.list(ctx, { from: today, to: today, limit: 10 }).items,
    ).toMatchObject([{ description: 'Netflix', status: 'planned', recurrenceId: subscription.id }]);
  });
});

describe('serviços da fase 9 registrados em createServices', () => {
  async function setupWithImages() {
    const fake = createFakeImageSearchClient();
    const vault = createCupula({
      dataDir: tempDir(),
      now: env.clock.now,
      testKdf: TEST_KDF,
      external: { images: fake.client },
    });
    const grant = await vault.setup(PASSWORD);
    return { vault, fake, ctx: vault.ctx(grant, 'req-sonhos'), services: vault.services };
  }

  it('expõe sonhos e quadros com o principal idempotente', async () => {
    const setup = await setupWithImages();
    try {
      const dream = setup.services.dreams.create(setup.ctx, { title: 'Casa de pedra' });
      expect(
        setup.services.dreams.list(setup.ctx, { limit: 10 }).items.map((item) => item.id),
      ).toEqual([dream.id]);
      const board = setup.services.dreamBoards.ensureMain(setup.ctx);
      expect(board).toMatchObject({ name: 'Meu quadro', isMain: true });
      expect(setup.services.dreamBoards.ensureMain(setup.ctx).id).toBe(board.id);
    } finally {
      setup.vault.close();
    }
  });

  it('injeta o cliente de busca de imagens no serviço de imagens', async () => {
    const setup = await setupWithImages();
    try {
      const page = await setup.services.dreamImages.search(setup.ctx, 'farol', 1);
      expect(page.items.map((item) => item.license)).toEqual(['by', 'cc0', 'by-sa']);
      expect(setup.fake.searches).toEqual([{ term: 'farol', page: 1 }]);
    } finally {
      setup.vault.close();
    }
  });

  it('expõe as ligações do sonho com o alvo que já existe', async () => {
    const setup = await setupWithImages();
    try {
      const goal = setup.services.goals.create(setup.ctx, {
        title: 'Juntar a entrada',
        kind: 'boolean',
      });
      const dream = setup.services.dreams.create(setup.ctx, { title: 'Casa de pedra' });
      setup.services.dreamLinks.link(setup.ctx, dream.id, {
        targetType: 'goal',
        targetId: goal.id,
      });
      expect(setup.services.dreams.get(setup.ctx, dream.id).progress).toMatchObject([
        { targetType: 'goal', targetId: goal.id, label: 'meta 0%' },
      ]);
    } finally {
      setup.vault.close();
    }
  });

  it('expõe as menções de sonho da nota', async () => {
    const setup = await setupWithImages();
    try {
      const dream = setup.services.dreams.create(setup.ctx, { title: 'Casa de pedra' });
      const page = setup.services.pages.create(setup.ctx, { title: 'Planejando a casa' });
      const doc: EditorDoc = {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: newId() },
            content: [
              { type: 'text', text: 'quero ' },
              { type: 'dreamMention', attrs: { dreamId: dream.id, title: 'Casa de pedra' } },
            ],
          },
        ],
      };
      setup.services.pages.saveContent(setup.ctx, page.id, { baseRevision: 1, doc });
      expect(setup.services.dreamMentions.listPageDreams(setup.ctx, page.id)).toEqual([
        { id: dream.id, title: 'Casa de pedra' },
      ]);
    } finally {
      setup.vault.close();
    }
  });
});

describe('serviços da fase 10 registrados em createServices', () => {
  it('expõe a página-mãe e o diário de hoje', () => {
    const mother = services.specialPages.ensure(ctx, 'journal');
    expect(services.pages.get(ctx, mother.pageId).title).toBe('Diário');

    const today = formatDay(env.clock.now(), 'America/Sao_Paulo');
    const opened = services.journal.open(ctx, today);
    expect(services.journal.get(ctx, today).pageId).toBe(opened.pageId);
    expect(services.pages.get(ctx, opened.pageId).parentId).toBe(mother.pageId);
  });

  it('injeta o cliente de clima no serviço de clima', async () => {
    const fake = createFakeWeatherClient();
    const vault = createCupula({
      dataDir: tempDir(),
      now: env.clock.now,
      testKdf: TEST_KDF,
      external: { weather: fake.client },
    });
    const grant = await vault.setup(PASSWORD);
    const weatherCtx = vault.ctx(grant, 'req-clima');
    try {
      vault.services.settings.patch(weatherCtx, {
        weather: {
          city: {
            name: 'São Paulo',
            admin: 'São Paulo',
            country: 'Brasil',
            latitude: -23.5505,
            longitude: -46.6333,
            timeZone: 'America/Sao_Paulo',
          },
        },
      });
      const weather = await vault.services.weather.read(weatherCtx);
      expect(weather?.current.temperatureC).toBe(23.4);
      expect(fake.forecastCalls).toEqual([
        { latitude: -23.55, longitude: -46.63, timeZone: 'America/Sao_Paulo' },
      ]);
    } finally {
      vault.close();
    }
  });

  it('expõe as frases próprias e a frase do dia', () => {
    const own = services.quotes.create(ctx, { text: 'Devagar se vai longe', author: 'Ditado' });
    expect(services.quotes.list(ctx).items).toEqual([own]);
    expect(services.quotes.today(ctx)).not.toBeNull();
  });

  it('expõe a revisão pendente e o foco da semana', () => {
    expect(services.weeklyReviews.pending(ctx)).toEqual({ weekStart: '2027-01-04' });

    const task = services.tasks.create(ctx, { title: 'Escrever o capítulo' });
    expect(services.taskFocus.mark(ctx, task.id, '2027-01-11')).toMatchObject({
      id: task.id,
      weekStart: '2027-01-11',
    });
    expect(services.taskFocus.list(ctx, '2027-01-11').items.map((item) => item.id)).toEqual([
      task.id,
    ]);
  });

  it('expõe o Meu ano e o painel por área', () => {
    expect(services.yearSummary.read(ctx, 2027)).toMatchObject({
      year: 2027,
      from: '2027-01-01',
      to: '2027-01-15',
    });

    const area = services.lifeAreas.list(ctx).items[0];
    if (area === undefined) {
      throw new Error('faltaram as áreas da vida padrão');
    }
    expect(services.lifeAreaPanel.read(ctx, area.id).area).toMatchObject({ id: area.id });
  });

  it('expõe as leituras dos cartões da Início', () => {
    expect(services.home.finance(ctx)).toBeNull();
    expect(services.home.goals(ctx)).toEqual({ items: [] });
  });
});
