import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  API,
  call,
  cleanup,
  PASSWORD,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from './test-helpers.ts';
import { FIXED_NOW } from '../../../test-support/clock.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

describe('settings', () => {
  it('lê os padrões e altera', async () => {
    const { app, cookie } = await signedIn();
    const initial = await readJson(await call(app, `${API}/settings`, { cookie }));
    expect(initial).toMatchObject({ theme: 'system', autoLockMinutes: 15 });

    const patched = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { theme: 'dark', backup: { keep: 7 } },
    });
    expect(patched.status).toBe(200);
    expect(await readJson(patched)).toMatchObject({ theme: 'dark', backup: { keep: 7 } });
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      theme: 'dark',
    });
  });

  it('valor fora da lista dá 400; sem sessão dá 401', async () => {
    const { app, cookie } = await signedIn();
    const invalid = await call(app, `${API}/settings`, {
      method: 'PATCH',
      cookie,
      json: { theme: 'neon' },
    });
    expect(invalid.status).toBe(400);
    expect((await call(app, `${API}/settings`)).status).toBe(401);
  });
});

describe('tags e taggings', () => {
  it('cria, lista, altera, marca uma entidade e exclui', async () => {
    const { app, cookie } = await signedIn();
    const created = await call(app, `${API}/tags`, {
      cookie,
      json: { name: 'Trabalho', color: '#336699' },
    });
    expect(created.status).toBe(201);
    const tagId = text((await readJson(created)).id);

    const renamed = await call(app, `${API}/tags/${tagId}`, {
      method: 'PATCH',
      cookie,
      json: { name: 'Projetos' },
    });
    expect(await readJson(renamed)).toMatchObject({ id: tagId, name: 'Projetos' });
    expect(await readItems(await call(app, `${API}/tags`, { cookie }))).toHaveLength(1);

    const [area] = await readItems(await call(app, `${API}/life-areas`, { cookie }));
    const areaId = text(area?.id);
    const query = `entityType=life_area&entityId=${areaId}`;
    const set = await call(app, `${API}/taggings`, {
      method: 'PUT',
      cookie,
      json: { entityType: 'life_area', entityId: areaId, tagIds: [tagId] },
    });
    expect(set.status).toBe(200);
    expect(await readJson(await call(app, `${API}/taggings?${query}`, { cookie }))).toEqual({
      entityType: 'life_area',
      entityId: areaId,
      tagIds: [tagId],
    });

    expect((await call(app, `${API}/tags/${tagId}`, { method: 'DELETE', cookie })).status).toBe(
      200,
    );
    expect(await readItems(await call(app, `${API}/tags`, { cookie }))).toHaveLength(0);
  });

  it('nome repetido dá 409; id inexistente dá 404; entidade desconhecida dá 400', async () => {
    const { app, cookie } = await signedIn();
    await call(app, `${API}/tags`, { cookie, json: { name: 'Casa' } });
    const clash = await call(app, `${API}/tags`, { cookie, json: { name: 'casa' } });
    expect(clash.status).toBe(409);
    expect((await readError(clash)).code).toBe('conflict');

    const missing = await call(app, `${API}/tags/${MISSING_ID}`, {
      method: 'PATCH',
      cookie,
      json: { name: 'x' },
    });
    expect(missing.status).toBe(404);

    const unknown = await call(app, `${API}/taggings`, {
      method: 'PUT',
      cookie,
      json: { entityType: 'nao_existe', entityId: MISSING_ID, tagIds: [] },
    });
    expect(unknown.status).toBe(400);
    expect((await call(app, `${API}/taggings`, { cookie })).status).toBe(400);
  });
});

describe('activity e undo', () => {
  it('lista com paginação por cursor e desfaz uma criação', async () => {
    const { app, cookie } = await signedIn();
    for (const name of ['um', 'dois', 'três']) {
      await call(app, `${API}/tags`, { cookie, json: { name } });
    }
    const first = await readJson(await call(app, `${API}/activity?limit=2`, { cookie }));
    expect(first.items).toHaveLength(2);
    const cursor = text(first.nextCursor);
    const second = await call(app, `${API}/activity?limit=2&cursor=${encodeURIComponent(cursor)}`, {
      cookie,
    });
    expect(second.status).toBe(200);

    const entries = await readItems(
      await call(app, `${API}/activity?entityType=tag&limit=1`, { cookie }),
    );
    const entry = entries[0];
    expect(entry).toMatchObject({ action: 'create', entityType: 'tag', undoable: true });
    const undone = await call(app, `${API}/activity/${text(entry?.id)}/undo`, {
      method: 'POST',
      cookie,
    });
    expect(undone.status).toBe(200);
    expect(await readJson(undone)).toMatchObject({ action: 'delete', undoOfId: entry?.id });
    expect(await readItems(await call(app, `${API}/tags`, { cookie }))).toHaveLength(2);

    const twice = await call(app, `${API}/activity/${text(entry?.id)}/undo`, {
      method: 'POST',
      cookie,
    });
    expect(twice.status).toBe(409);
  });

  it('desfazer entrada inexistente dá 404; a entrada de sessão não tem o token', async () => {
    const { app, cookie } = await signedIn();
    const missing = await call(app, `${API}/activity/${MISSING_ID}/undo`, {
      method: 'POST',
      cookie,
    });
    expect(missing.status).toBe(404);
    const raw = await (await call(app, `${API}/activity`, { cookie })).text();
    expect(raw).not.toContain(cookie.split('=')[1] ?? 'x');
  });
});

describe('life-areas', () => {
  it('lista as padrão, cria, altera e exclui', async () => {
    const { app, cookie } = await signedIn();
    expect(await readItems(await call(app, `${API}/life-areas`, { cookie }))).toHaveLength(6);
    const created = await call(app, `${API}/life-areas`, {
      cookie,
      json: { name: 'Estudos', icon: 'book' },
    });
    expect(created.status).toBe(201);
    const id = text((await readJson(created)).id);
    const updated = await call(app, `${API}/life-areas/${id}`, {
      method: 'PATCH',
      cookie,
      json: { color: '#112233' },
    });
    expect(await readJson(updated)).toMatchObject({ name: 'Estudos', color: '#112233' });
    expect((await call(app, `${API}/life-areas/${id}`, { method: 'DELETE', cookie })).status).toBe(
      200,
    );
    expect(await readItems(await call(app, `${API}/life-areas`, { cookie }))).toHaveLength(6);
  });

  it('reordena pela rota própria, numa única entrada de atividade', async () => {
    const { app, cookie } = await signedIn();
    const before = await readItems(await call(app, `${API}/life-areas`, { cookie }));
    const ids = before.map((area) => text(area.id));
    const reversed = [...ids].reverse();

    const ordered = await call(app, `${API}/life-areas/order`, {
      method: 'PUT',
      cookie,
      json: { ids: reversed },
    });
    expect(ordered.status).toBe(200);
    expect((await readItems(ordered)).map((area) => text(area.id))).toEqual(reversed);

    const incomplete = await call(app, `${API}/life-areas/order`, {
      method: 'PUT',
      cookie,
      json: { ids: reversed.slice(1) },
    });
    expect(incomplete.status).toBe(400);
    expect(
      (await readItems(await call(app, `${API}/life-areas`, { cookie }))).map((area) =>
        text(area.id),
      ),
    ).toEqual(reversed);

    const entries = await readItems(
      await call(app, `${API}/activity?entityType=life_area_order`, { cookie }),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ entityType: 'life_area_order', undoable: true });
  });

  it('nome vazio dá 400; alterar sem campos dá 400; id inexistente dá 404', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/life-areas`, { cookie, json: { name: '  ' } })).status).toBe(
      400,
    );
    const [area] = await readItems(await call(app, `${API}/life-areas`, { cookie }));
    const empty = await call(app, `${API}/life-areas/${text(area?.id)}`, {
      method: 'PATCH',
      cookie,
      json: {},
    });
    expect(empty.status).toBe(400);
    expect((await readError(empty)).details).toMatchObject({
      fields: [{ path: '', message: 'Informe ao menos um campo.' }],
    });
    expect(
      (await call(app, `${API}/life-areas/${MISSING_ID}`, { method: 'DELETE', cookie })).status,
    ).toBe(404);
  });
});

describe('links', () => {
  it('cria, lista pelos dois lados e exclui', async () => {
    const { app, cookie } = await signedIn();
    const areas = await readItems(await call(app, `${API}/life-areas`, { cookie }));
    const sourceId = text(areas[0]?.id);
    const targetId = text(areas[1]?.id);
    const created = await call(app, `${API}/links`, {
      cookie,
      json: {
        sourceType: 'life_area',
        sourceId,
        targetType: 'life_area',
        targetId,
        meta: { nota: 'teste' },
      },
    });
    expect(created.status).toBe(201);
    const link = await readJson(created);
    expect(link).toMatchObject({ relation: 'related', meta: { nota: 'teste' } });

    for (const entityId of [sourceId, targetId]) {
      const listed = await readItems(
        await call(app, `${API}/links?entityType=life_area&entityId=${entityId}`, { cookie }),
      );
      expect(listed).toHaveLength(1);
    }
    expect(
      (await call(app, `${API}/links/${text(link.id)}`, { method: 'DELETE', cookie })).status,
    ).toBe(200);
  });

  it('vínculo repetido dá 409; consigo mesmo dá 400; destino inexistente não é criado', async () => {
    const { app, cookie } = await signedIn();
    const areas = await readItems(await call(app, `${API}/life-areas`, { cookie }));
    const sourceId = text(areas[0]?.id);
    const body = {
      sourceType: 'life_area',
      sourceId,
      targetType: 'life_area',
      targetId: text(areas[1]?.id),
    };
    expect((await call(app, `${API}/links`, { cookie, json: body })).status).toBe(201);
    expect((await call(app, `${API}/links`, { cookie, json: body })).status).toBe(409);
    expect(
      (await call(app, `${API}/links`, { cookie, json: { ...body, targetId: sourceId } })).status,
    ).toBe(400);
    const ghost = await call(app, `${API}/links`, {
      cookie,
      json: { ...body, targetId: MISSING_ID },
    });
    expect([400, 404]).toContain(ghost.status);
    expect((await call(app, `${API}/links`, { cookie })).status).toBe(400);
  });
});

describe('reminders e notifications', () => {
  it('cria, lista, altera, dispara a notificação, marca como lida e exclui', async () => {
    const { app, cookie, vault } = await signedIn();
    const created = await call(app, `${API}/reminders`, {
      cookie,
      json: { title: 'Pagar o aluguel', dueAt: FIXED_NOW - 60_000 },
    });
    expect(created.status).toBe(201);
    const id = text((await readJson(created)).id);
    expect(
      await readItems(await call(app, `${API}/reminders?status=pending`, { cookie })),
    ).toHaveLength(1);

    const updated = await call(app, `${API}/reminders/${id}`, {
      method: 'PATCH',
      cookie,
      json: { title: 'Pagar o aluguel e o condomínio' },
    });
    expect(await readJson(updated)).toMatchObject({ title: 'Pagar o aluguel e o condomínio' });

    await vault.scheduler.tick();
    const notifications = await readItems(
      await call(app, `${API}/notifications?unreadOnly=true`, { cookie }),
    );
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ reminderId: id, readAt: null });

    const read = await call(app, `${API}/notifications/${text(notifications[0]?.id)}/read`, {
      method: 'POST',
      cookie,
    });
    expect(read.status).toBe(200);
    expect((await readJson(read)).readAt).toBeTypeOf('number');
    expect(
      await readItems(await call(app, `${API}/notifications?unreadOnly=true`, { cookie })),
    ).toHaveLength(0);

    expect((await call(app, `${API}/reminders/${id}`, { method: 'DELETE', cookie })).status).toBe(
      200,
    );
  });

  it('erros: lembrete sem título, status inválido, ids inexistentes', async () => {
    const { app, cookie } = await signedIn();
    expect(
      (await call(app, `${API}/reminders`, { cookie, json: { dueAt: FIXED_NOW } })).status,
    ).toBe(400);
    expect((await call(app, `${API}/reminders?status=talvez`, { cookie })).status).toBe(400);
    expect(
      (
        await call(app, `${API}/reminders/${MISSING_ID}`, {
          method: 'PATCH',
          cookie,
          json: { status: 'done' },
        })
      ).status,
    ).toBe(404);
    expect(
      (await call(app, `${API}/notifications/${MISSING_ID}/read`, { method: 'POST', cookie }))
        .status,
    ).toBe(404);
    expect((await call(app, `${API}/notifications?unreadOnly=talvez`, { cookie })).status).toBe(
      400,
    );
  });
});

describe('search', () => {
  it('acha um lembrete pelo título', async () => {
    const { app, cookie } = await signedIn();
    await call(app, `${API}/reminders`, {
      cookie,
      json: { title: 'Renovar o passaporte', dueAt: FIXED_NOW + 86_400_000 },
    });
    const hits = await readItems(
      await call(app, `${API}/search?q=passaporte&entityTypes=reminder,file`, { cookie }),
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ entityType: 'reminder', title: 'Renovar o passaporte' });
  });

  it('consulta vazia, longa demais ou com sintaxe do FTS não quebra', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/search?q=`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/search?q=${'a'.repeat(201)}`, { cookie })).status).toBe(400);
    expect((await call(app, `${API}/search?q=x&limit=999`, { cookie })).status).toBe(400);
    const hostile = encodeURIComponent('" OR title:* NEAR( AND --');
    const response = await call(app, `${API}/search?q=${hostile}`, { cookie });
    expect(response.status).toBe(200);
  });
});

describe('backups e export', () => {
  it('faz backup manual, lista e verifica', async () => {
    const { app, cookie, dataDir } = await signedIn();
    const created = await call(app, `${API}/backups`, { method: 'POST', cookie });
    expect(created.status).toBe(201);
    const backup = await readJson(created);
    expect(backup).toMatchObject({ kind: 'manual', verifiedAt: null });
    expect(text(backup.path).startsWith(path.join(dataDir, 'backups'))).toBe(true);

    expect(await readItems(await call(app, `${API}/backups`, { cookie }))).toHaveLength(1);
    const verified = await call(app, `${API}/backups/${text(backup.id)}/verify`, {
      method: 'POST',
      cookie,
    });
    expect(verified.status).toBe(200);
    expect(await readJson(verified)).toMatchObject({ ok: true, problems: [] });
  });

  it('o cliente não escolhe o tipo do backup; verificar id inexistente dá 404', async () => {
    const { app, cookie } = await signedIn();
    const forced = await call(app, `${API}/backups`, { cookie, json: { kind: 'auto' } });
    expect(forced.status).toBe(400);
    const withEmpty = await call(app, `${API}/backups`, { cookie, json: {} });
    expect(withEmpty.status).toBe(201);
    expect(
      (await call(app, `${API}/backups/${MISSING_ID}/verify`, { method: 'POST', cookie })).status,
    ).toBe(404);
  });

  it('exporta em claro para a pasta de dados', async () => {
    const { app, cookie, dataDir } = await signedIn();
    const response = await call(app, `${API}/export`, { cookie, json: { password: PASSWORD } });
    expect(response.status).toBe(201);
    const result = await readJson(response);
    expect(text(result.path).startsWith(path.join(dataDir, 'exports'))).toBe(true);
    expect(existsSync(path.join(text(result.path), 'data.json'))).toBe(true);
    expect(result.rows).toBeGreaterThan(0);
  });

  it('export com campo no corpo dá 400; sem sessão dá 401', async () => {
    const { app, cookie } = await signedIn();
    expect(
      (await call(app, `${API}/export`, { cookie, json: { password: PASSWORD, dir: 'C:/' } }))
        .status,
    ).toBe(400);
    expect((await call(app, `${API}/export`, { method: 'POST', cookie })).status).toBe(400);
    expect((await call(app, `${API}/export`, { method: 'POST' })).status).toBe(401);
  });
});

describe('system/jobs', () => {
  it('mostra as tarefas da fase 0', async () => {
    const { app, cookie } = await signedIn();
    const jobs = await readItems(await call(app, `${API}/system/jobs`, { cookie }));
    expect(jobs.map((job) => job.kind).sort()).toEqual([
      'agenda.prune',
      'agenda.reminder_horizon',
      'backup.daily',
      'files.orphans',
      'finance.materialize',
      'google.mirror_refresh',
      'google.outbox_prune',
      'google.sync_poll',
      'google.token_refresh',
      'mcp.expire_approvals',
      'mcp.purge',
      'notes.purge_deleted',
      'reminders.fire',
      'sessions.cleanup',
    ]);
  });

  it('sem sessão dá 401; com a sessão bloqueada dá 423', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/system/jobs`)).status).toBe(401);
    await call(app, `${API}/auth/lock`, { method: 'POST', cookie });
    expect((await call(app, `${API}/system/jobs`, { cookie })).status).toBe(423);
  });
});

const CONTRACT_ROUTES: readonly (readonly [string, string])[] = [
  ['get', '/status'],
  ['post', '/auth/setup'],
  ['post', '/auth/login'],
  ['post', '/auth/logout'],
  ['post', '/auth/lock'],
  ['post', '/auth/unlock'],
  ['post', '/auth/change-password'],
  ['get', '/auth/session'],
  ['get', '/settings'],
  ['get', '/ai/clients'],
  ['post', '/ai/clients'],
  ['patch', '/ai/clients/{id}'],
  ['post', '/ai/clients/{id}/revoke'],
  ['get', '/ai/approvals'],
  ['post', '/ai/approvals/{id}/approve'],
  ['post', '/ai/approvals/{id}/reject'],
  ['get', '/ai/activity'],
  ['get', '/ai/connection'],
  ['patch', '/settings'],
  ['get', '/activity'],
  ['post', '/activity/{id}/undo'],
  ['post', '/files'],
  ['get', '/files/{id}'],
  ['get', '/files/{id}/meta'],
  ['delete', '/files/{id}'],
  ['get', '/links'],
  ['post', '/links'],
  ['delete', '/links/{id}'],
  ['get', '/tags'],
  ['post', '/tags'],
  ['patch', '/tags/{id}'],
  ['delete', '/tags/{id}'],
  ['put', '/taggings'],
  ['get', '/taggings'],
  ['get', '/life-areas'],
  ['post', '/life-areas'],
  ['put', '/life-areas/order'],
  ['patch', '/life-areas/{id}'],
  ['delete', '/life-areas/{id}'],
  ['get', '/reminders'],
  ['post', '/reminders'],
  ['patch', '/reminders/{id}'],
  ['delete', '/reminders/{id}'],
  ['get', '/notifications'],
  ['post', '/notifications/{id}/read'],
  ['get', '/search'],
  ['get', '/search/recents'],
  ['post', '/search/recents'],
  ['delete', '/search/recents'],
  ['delete', '/search/recents/{id}'],
  ['get', '/backups'],
  ['post', '/backups'],
  ['post', '/backups/{id}/verify'],
  ['post', '/export'],
  ['get', '/system/jobs'],
  ['get', '/pages'],
  ['post', '/pages'],
  ['get', '/pages/favorites'],
  ['get', '/pages/recent'],
  ['get', '/pages/inbox'],
  ['get', '/pages/trash'],
  ['delete', '/pages/trash'],
  ['get', '/pages/graph'],
  ['get', '/pages/link-targets'],
  ['get', '/pages/{id}'],
  ['patch', '/pages/{id}'],
  ['delete', '/pages/{id}'],
  ['patch', '/pages/{id}/content'],
  ['put', '/pages/{id}/move'],
  ['post', '/pages/{id}/restore'],
  ['delete', '/pages/{id}/purge'],
  ['get', '/pages/{id}/attached'],
  ['get', '/pages/{id}/backlinks'],
  ['get', '/pages/{id}/export.md'],
  ['get', '/pages/{id}/versions'],
  ['post', '/pages/{id}/versions'],
  ['post', '/pages/{id}/versions/session-end'],
  ['get', '/pages/{id}/versions/{versionId}'],
  ['post', '/pages/{id}/versions/{versionId}/restore'],
  ['get', '/pages/{id}/databases/{blockId}/fields'],
  ['put', '/pages/{id}/databases/{blockId}/fields'],
  ['get', '/pages/{id}/databases/{blockId}/rows'],
  ['post', '/pages/{id}/databases/{blockId}/rows'],
  ['patch', '/pages/{id}/databases/{blockId}/rows/{rowId}'],
  ['delete', '/pages/{id}/databases/{blockId}/rows/{rowId}'],
  ['get', '/templates'],
  ['post', '/templates'],
  ['get', '/templates/{ref}'],
  ['patch', '/templates/{ref}'],
  ['delete', '/templates/{ref}'],
  ['get', '/tasks'],
  ['get', '/tasks/today'],
  ['get', '/tasks/focus'],
  ['put', '/tasks/{id}/focus'],
  ['delete', '/tasks/{id}/focus'],
  ['post', '/tasks'],
  ['post', '/tasks/from-checklist'],
  ['get', '/tasks/{id}'],
  ['patch', '/tasks/{id}'],
  ['delete', '/tasks/{id}'],
  ['post', '/tasks/{id}/complete'],
  ['post', '/tasks/{id}/reopen'],
  ['post', '/tasks/{id}/move'],
  ['put', '/tasks/{id}/page'],
  ['post', '/tasks/{id}/time-blocks'],
  ['get', '/routines'],
  ['post', '/routines'],
  ['get', '/routines/today'],
  ['get', '/routines/{id}'],
  ['patch', '/routines/{id}'],
  ['put', '/routines/{id}/steps'],
  ['post', '/routines/{id}/check'],
  ['delete', '/routines/{id}'],
  ['get', '/calendars'],
  ['post', '/calendars'],
  ['put', '/calendars/order'],
  ['patch', '/calendars/{id}'],
  ['delete', '/calendars/{id}'],
  ['get', '/events'],
  ['post', '/events'],
  ['get', '/events/{id}'],
  ['patch', '/events/{id}'],
  ['delete', '/events/{id}'],
  ['post', '/events/{id}/move'],
  ['post', '/events/{id}/duplicate'],
  ['put', '/events/{id}/reminders'],
  ['put', '/events/{id}/page'],
  ['get', '/agenda/feed'],
  ['get', '/agenda/sources'],
  ['get', '/integrations/google/callback'],
  ['get', '/integrations/google/status'],
  ['post', '/integrations/google/connect'],
  ['get', '/integrations/google/calendars'],
  ['put', '/integrations/google/calendars'],
  ['post', '/integrations/google/disconnect'],
  ['post', '/integrations/google/sync'],
  ['get', '/integrations/google/conflicts'],
  ['get', '/habits'],
  ['post', '/habits'],
  ['get', '/habits/today'],
  ['put', '/habits/order'],
  ['get', '/habits/{id}'],
  ['patch', '/habits/{id}'],
  ['delete', '/habits/{id}'],
  ['post', '/habits/{id}/archive'],
  ['post', '/habits/{id}/unarchive'],
  ['put', '/habits/{id}/logs/{day}'],
  ['post', '/habits/{id}/logs/{day}/increment'],
  ['delete', '/habits/{id}/logs/{day}'],
  ['get', '/habits/{id}/stats'],
  ['get', '/goals'],
  ['post', '/goals'],
  ['put', '/goals/order'],
  ['get', '/goals/{id}'],
  ['patch', '/goals/{id}'],
  ['delete', '/goals/{id}'],
  ['post', '/goals/{id}/archive'],
  ['post', '/goals/{id}/unarchive'],
  ['post', '/goals/{id}/complete'],
  ['post', '/goals/{id}/reopen'],
  ['get', '/goals/{id}/progress'],
  ['post', '/goals/{id}/checkins'],
  ['delete', '/goals/{id}/checkins/{checkinId}'],
  ['post', '/goals/{id}/milestones'],
  ['put', '/goals/{id}/milestones/order'],
  ['patch', '/goals/{id}/milestones/{milestoneId}'],
  ['delete', '/goals/{id}/milestones/{milestoneId}'],
  ['get', '/life-wheel'],
  ['put', '/life-wheel/{month}'],
  ['get', '/finance/accounts'],
  ['post', '/finance/accounts'],
  ['put', '/finance/accounts/order'],
  ['get', '/finance/accounts/{id}'],
  ['patch', '/finance/accounts/{id}'],
  ['delete', '/finance/accounts/{id}'],
  ['post', '/finance/accounts/{id}/archive'],
  ['post', '/finance/accounts/{id}/unarchive'],
  ['post', '/finance/accounts/{id}/adjust'],
  ['get', '/finance/categories'],
  ['post', '/finance/categories'],
  ['put', '/finance/categories/order'],
  ['patch', '/finance/categories/{id}'],
  ['delete', '/finance/categories/{id}'],
  ['get', '/finance/transactions'],
  ['post', '/finance/transactions'],
  ['get', '/finance/transactions/export.csv'],
  ['get', '/finance/transactions/{id}'],
  ['patch', '/finance/transactions/{id}'],
  ['delete', '/finance/transactions/{id}'],
  ['post', '/finance/transactions/{id}/clear'],
  ['get', '/finance/cards/{id}/statements'],
  ['get', '/finance/cards/{id}/statements/{month}'],
  ['post', '/finance/cards/{id}/statements/{month}/pay'],
  ['get', '/finance/recurrences'],
  ['post', '/finance/recurrences'],
  ['get', '/finance/recurrences/{id}'],
  ['patch', '/finance/recurrences/{id}'],
  ['delete', '/finance/recurrences/{id}'],
  ['post', '/finance/recurrences/{id}/pause'],
  ['post', '/finance/recurrences/{id}/resume'],
  ['post', '/finance/recurrences/{id}/skip'],
  ['get', '/finance/subscriptions'],
  ['get', '/finance/budgets/{month}'],
  ['put', '/finance/budgets/default/{categoryId}'],
  ['put', '/finance/budgets/{month}/{categoryId}'],
  ['get', '/finance/reports/categories'],
  ['get', '/finance/reports/income-expense'],
  ['get', '/finance/reports/net-worth'],
  ['get', '/finance/reports/month-projection'],
  ['get', '/finance/reports/top-expenses'],
  ['get', '/finance/reports/cash-flow'],
  ['get', '/finance/overview'],
  ['post', '/finance/imports/preview'],
  ['post', '/finance/imports/commit'],
  ['delete', '/finance/imports/{id}'],
  ['get', '/cupolas'],
  ['post', '/cupolas'],
  ['get', '/cupolas/{id}'],
  ['patch', '/cupolas/{id}'],
  ['delete', '/cupolas/{id}'],
  ['get', '/cupolas/{id}/members'],
  ['patch', '/cupolas/{id}/members/{memberId}'],
  ['delete', '/cupolas/{id}/members/{memberId}'],
  ['get', '/projects/statuses'],
  ['post', '/projects/statuses'],
  ['put', '/projects/statuses/order'],
  ['patch', '/projects/statuses/{id}'],
  ['delete', '/projects/statuses/{id}'],
  ['get', '/projects'],
  ['post', '/projects'],
  ['get', '/projects/overview'],
  ['get', '/projects/tasks'],
  ['get', '/projects/{id}'],
  ['patch', '/projects/{id}'],
  ['put', '/projects/{id}/area'],
  ['delete', '/projects/{id}'],
  ['get', '/projects/{id}/tasks'],
  ['get', '/projects/{id}/agenda'],
  ['post', '/projects/{id}/milestones'],
  ['patch', '/projects/{id}/milestones/{milestoneId}'],
  ['delete', '/projects/{id}/milestones/{milestoneId}'],
  ['get', '/people'],
  ['post', '/people'],
  ['get', '/people/overview'],
  ['get', '/people/to-contact'],
  ['get', '/people/birthdays'],
  ['get', '/people/mention-targets'],
  ['get', '/people/{id}'],
  ['patch', '/people/{id}'],
  ['delete', '/people/{id}'],
  ['get', '/people/{id}/impact'],
  ['get', '/people/{id}/trips'],
  ['get', '/people/{id}/tasks'],
  ['get', '/people/{id}/events'],
  ['get', '/people/{id}/notes'],
  ['get', '/people/{id}/interactions'],
  ['post', '/people/{id}/interactions'],
  ['patch', '/people/{id}/interactions/{interactionId}'],
  ['delete', '/people/{id}/interactions/{interactionId}'],
  ['post', '/people/{id}/contact'],
  ['post', '/people/{id}/snooze'],
  ['put', '/people/{id}/cadence'],
  ['put', '/people/{id}/note'],
  ['get', '/people/{id}/dates'],
  ['post', '/people/{id}/dates'],
  ['patch', '/people/{id}/dates/{dateId}'],
  ['delete', '/people/{id}/dates/{dateId}'],
  ['put', '/people/{id}/photo'],
  ['delete', '/people/{id}/photo'],
  ['post', '/people/imports/preview'],
  ['post', '/people/imports'],
  ['delete', '/people/imports/{id}'],
  ['get', '/people/export.vcf'],
  ['get', '/circles'],
  ['post', '/circles'],
  ['put', '/circles/order'],
  ['patch', '/circles/{id}'],
  ['delete', '/circles/{id}'],
  ['get', '/pages/{id}/mentions'],
  ['get', '/travel/trips'],
  ['post', '/travel/trips'],
  ['get', '/travel/trips/overview'],
  ['put', '/travel/trips/order'],
  ['get', '/travel/trips/{id}'],
  ['patch', '/travel/trips/{id}'],
  ['delete', '/travel/trips/{id}'],
  ['get', '/travel/trips/{id}/impact'],
  ['get', '/travel/trips/{id}/map'],
  ['put', '/travel/trips/{id}/cover'],
  ['put', '/travel/trips/{id}/area'],
  ['put', '/travel/trips/{id}/goal'],
  ['put', '/travel/trips/{id}/account'],
  ['get', '/travel/trips/{id}/itinerary'],
  ['post', '/travel/trips/{id}/itinerary'],
  ['patch', '/travel/trips/{id}/itinerary/{itemId}'],
  ['delete', '/travel/trips/{id}/itinerary/{itemId}'],
  ['post', '/travel/trips/{id}/itinerary/{itemId}/move'],
  ['post', '/travel/trips/{id}/itinerary/{itemId}/task'],
  ['get', '/travel/trips/{id}/companions'],
  ['post', '/travel/trips/{id}/companions'],
  ['delete', '/travel/trips/{id}/companions/{personId}'],
  ['get', '/travel/checklist-templates'],
  ['post', '/travel/checklist-templates'],
  ['patch', '/travel/checklist-templates/{id}'],
  ['delete', '/travel/checklist-templates/{id}'],
  ['get', '/travel/trips/{id}/checklists'],
  ['post', '/travel/trips/{id}/checklists'],
  ['post', '/travel/trips/{id}/checklists/apply'],
  ['patch', '/travel/trips/{id}/checklists/{checklistId}'],
  ['delete', '/travel/trips/{id}/checklists/{checklistId}'],
  ['post', '/travel/trips/{id}/checklists/{checklistId}/items'],
  ['patch', '/travel/trips/{id}/checklists/{checklistId}/items/{itemId}'],
  ['delete', '/travel/trips/{id}/checklists/{checklistId}/items/{itemId}'],
  ['post', '/travel/trips/{id}/checklists/{checklistId}/items/{itemId}/task'],
  ['get', '/travel/trips/{id}/reservations'],
  ['post', '/travel/trips/{id}/reservations'],
  ['get', '/travel/trips/{id}/reservations/{reservationId}'],
  ['patch', '/travel/trips/{id}/reservations/{reservationId}'],
  ['delete', '/travel/trips/{id}/reservations/{reservationId}'],
  ['put', '/travel/trips/{id}/reservations/{reservationId}/paid'],
  ['post', '/travel/trips/{id}/reservations/{reservationId}/files'],
  ['delete', '/travel/trips/{id}/reservations/{reservationId}/files/{fileId}'],
  ['get', '/travel/rates'],
  ['post', '/travel/rates/refresh'],
  ['get', '/travel/trips/{id}/budget'],
  ['put', '/travel/trips/{id}/budget'],
  ['get', '/travel/trips/{id}/expenses'],
  ['post', '/travel/trips/{id}/expenses'],
  ['patch', '/travel/trips/{id}/expenses/{expenseId}'],
  ['delete', '/travel/trips/{id}/expenses/{expenseId}'],
  ['put', '/travel/trips/{id}/expenses/{expenseId}/rate'],
  ['post', '/travel/trips/{id}/expenses/{expenseId}/transaction'],
  ['get', '/travel/trips/{id}/photos'],
  ['post', '/travel/trips/{id}/photos'],
  ['put', '/travel/trips/{id}/photos/order'],
  ['patch', '/travel/trips/{id}/photos/{photoId}'],
  ['delete', '/travel/trips/{id}/photos/{photoId}'],
  ['get', '/travel/places'],
  ['get', '/travel/places/timeline'],
  ['get', '/travel/places/search'],
  ['post', '/travel/places'],
  ['patch', '/travel/places/{id}'],
  ['delete', '/travel/places/{id}'],
  ['post', '/travel/places/{id}/visit'],
  ['post', '/travel/places/{id}/wish'],
  ['post', '/travel/places/{id}/trip'],
  ['get', '/travel/geocode'],
  ['get', '/travel/world'],
  ['get', '/map/style.json'],
  ['get', '/map/tiles/{z}/{x}/{y}'],
  ['get', '/map/fonts/{fontstack}/{range}'],
  ['get', '/map/sprite/{name}'],
  ['get', '/dreams'],
  ['post', '/dreams'],
  ['get', '/dreams/today'],
  ['get', '/dreams/realized'],
  ['put', '/dreams/order'],
  ['post', '/dreams/visit'],
  ['get', '/dreams/{id}'],
  ['patch', '/dreams/{id}'],
  ['delete', '/dreams/{id}'],
  ['get', '/dreams/{id}/impact'],
  ['put', '/dreams/{id}/image'],
  ['post', '/dreams/{id}/realize'],
  ['post', '/dreams/{id}/unrealize'],
  ['post', '/dreams/{id}/copy'],
  ['get', '/dreams/{id}/links'],
  ['post', '/dreams/{id}/transform'],
  ['post', '/dreams/{id}/links'],
  ['delete', '/dreams/{id}/links/{linkId}'],
  ['post', '/dreams/{id}/links/{linkId}/dismiss'],
  ['get', '/dreams/boards'],
  ['post', '/dreams/boards'],
  ['put', '/dreams/boards/order'],
  ['get', '/dreams/boards/{id}'],
  ['patch', '/dreams/boards/{id}'],
  ['delete', '/dreams/boards/{id}'],
  ['put', '/dreams/boards/{id}/main'],
  ['put', '/dreams/boards/{id}/background'],
  ['put', '/dreams/boards/{id}/layout'],
  ['post', '/dreams/boards/{id}/items'],
  ['patch', '/dreams/boards/{id}/items/{itemId}'],
  ['delete', '/dreams/boards/{id}/items/{itemId}'],
  ['post', '/dreams/boards/{id}/items/{itemId}/mosaic-move'],
  ['get', '/dreams/boards/{boardId}/travel-candidates'],
  ['post', '/dreams/boards/{boardId}/from-travel'],
  ['post', '/dreams/images'],
  ['get', '/dreams/images/app-photos'],
  ['get', '/dreams/openverse'],
  ['get', '/dreams/openverse/{imageId}/thumb'],
  ['get', '/dreams/openverse/{imageId}/image'],
  ['get', '/journal'],
  ['get', '/journal/{day}'],
  ['post', '/journal/{day}/open'],
  ['put', '/journal/{day}'],
  ['get', '/journal/{day}/summary'],
  ['get', '/reviews/pending'],
  ['get', '/reviews'],
  ['get', '/reviews/{weekStart}'],
  ['get', '/reviews/{weekStart}/summary'],
  ['post', '/reviews/{weekStart}/complete'],
  ['post', '/reviews/{weekStart}/skip'],
  ['get', '/year/{year}'],
  ['get', '/life-areas/{id}/panel'],
  ['get', '/home/finance'],
  ['get', '/home/goals'],
  ['get', '/quotes'],
  ['post', '/quotes'],
  ['put', '/quotes/order'],
  ['get', '/quotes/today'],
  ['patch', '/quotes/{id}'],
  ['delete', '/quotes/{id}'],
  ['get', '/weather/places'],
  ['get', '/weather'],
];

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

describe('OpenAPI', () => {
  it('exige sessão', async () => {
    const { app, cookie } = await signedIn();
    expect((await call(app, `${API}/openapi.json`)).status).toBe(401);
    expect((await call(app, `${API}/openapi.json`, { cookie })).status).toBe(200);
  });

  it('é um documento válido, com todas as rotas da tabela e os schemas dos contratos', async () => {
    const { app, cookie } = await signedIn();
    const response = await call(app, `${API}/openapi.json`, { cookie });
    expect(response.headers.get('content-type')).toContain('application/json');
    const document = await readJson(response);
    expect(document.openapi).toBe('3.0.3');
    expect(record(document.info)).toMatchObject({ title: 'Cúpula', version: '9.9.9' });

    const paths = record(document.paths);
    for (const [method, route] of CONTRACT_ROUTES) {
      const operation = record(record(paths[`${API}${route}`])[method]);
      expect(Object.keys(record(operation.responses)).length).toBeGreaterThan(1);
    }
    const documented = Object.entries(paths).flatMap(([route, operations]) =>
      Object.keys(record(operations)).map((method) => `${method} ${route}`),
    );
    expect(documented.sort()).toEqual(
      CONTRACT_ROUTES.map(([method, route]) => `${method} ${API}${route}`).sort(),
    );

    const tagBody = record(
      record(
        record(record(record(record(paths[`${API}/tags`]).post).requestBody).content)[
          'application/json'
        ],
      ).schema,
    );
    expect(tagBody).toMatchObject({
      type: 'object',
      required: ['name'],
      additionalProperties: false,
    });
    expect(record(record(tagBody.properties).name)).toMatchObject({
      type: 'string',
      maxLength: 64,
    });

    const search = record(record(paths[`${API}/search`]).get);
    const parameters = Array.isArray(search.parameters) ? search.parameters.map(record) : [];
    expect(parameters.map((parameter) => parameter.name).sort()).toEqual([
      'entityTypes',
      'from',
      'lifeAreaId',
      'limit',
      'q',
      'scope',
      'to',
    ]);
    expect(parameters.find((parameter) => parameter.name === 'q')).toMatchObject({
      in: 'query',
      required: true,
    });

    const fileParams = record(record(paths[`${API}/files/{id}`]).get).parameters;
    expect(Array.isArray(fileParams) ? fileParams.map(record) : []).toMatchObject([
      { name: 'id', in: 'path', required: true },
    ]);
  });

  it('toda rota documentada responde (nenhuma cai em 404)', async () => {
    const { app, cookie } = await signedIn();
    for (const [method, route] of CONTRACT_ROUTES) {
      const target = `${API}${route.replace(/\{[^}]+\}/gu, MISSING_ID)}`;
      const response =
        method === 'get'
          ? await call(app, target, { cookie })
          : await call(app, target, {
              method: method.toUpperCase(),
              cookie,
              body: 'x',
              headers: { 'Content-Type': 'application/xml' },
            });
      const raw = await response.text();
      expect([route, raw.includes('Rota não encontrada.')]).toEqual([route, false]);
      if (method !== 'get' && method !== 'delete') {
        expect([route, response.status]).toEqual([route, 415]);
      }
    }
  });
});
