import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { zonedDateTimeToInstant } from '@cupula/domain';
import type { Ctx } from '@cupula/domain';
import {
  API,
  PASSWORD,
  call,
  cleanup,
  createHarness,
  readError,
  readJson,
  signedIn,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';
const TIME_ZONE = 'America/Sao_Paulo';
const MINUTE_MS = 60_000;

interface Seeded extends Signed {
  readonly ctx: Ctx;
}

async function seeded(): Promise<Seeded> {
  const harness = await signedIn();
  const token = harness.cookie.slice(harness.cookie.indexOf('=') + 1);
  return {
    ...harness,
    ctx: harness.vault.ctx(harness.vault.authenticate(token), 'teste-itens-da-nota'),
  };
}

async function foreignPageId(): Promise<string> {
  const other = createHarness();
  const grant = await other.vault.setup(PASSWORD);
  const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
  const page = other.vault.services.pages.create(ctx, { title: 'Nota de outra pessoa' });
  other.vault.close();
  return page.id;
}

describe('GET /pages/:id/attached', () => {
  it('lista tarefas, eventos e lembretes presos à nota', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: 'Planejamento da semana' });
    const calendarId = vault.services.calendars.ensureDefault(ctx).id;

    const task = vault.services.tasks.create(ctx, {
      title: 'Ligar para o cartório',
      pageId: page.id,
    });
    const startAt = zonedDateTimeToInstant('2026-11-20', '09:00', TIME_ZONE);
    const event = vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião do condomínio',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TIME_ZONE,
      pageId: page.id,
    });
    const reminder = await call(app, `${API}/reminders`, {
      cookie,
      json: {
        title: 'Rever o planejamento',
        dueAt: FIXED_NOW + 60 * MINUTE_MS,
        entityType: 'page',
        entityId: page.id,
        blockId: randomUUID(),
      },
    });
    expect(reminder.status).toBe(201);
    const habit = vault.services.habits.create(ctx, {
      title: 'Beber água',
      kind: 'check',
      frequency: 'daily',
      pageId: page.id,
    });
    const goal = vault.services.goals.create(ctx, {
      title: 'Ler 600 páginas',
      kind: 'boolean',
      pageId: page.id,
    });

    const response = await call(app, `${API}/pages/${page.id}/attached`, { cookie });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    expect(body).toMatchObject({
      tasks: [{ id: task.id, title: 'Ligar para o cartório', pageId: page.id }],
      events: [{ id: event.id, title: 'Reunião do condomínio', pageId: page.id }],
      reminders: [{ title: 'Rever o planejamento', entityType: 'page', entityId: page.id }],
      habits: [{ id: habit.id, title: 'Beber água', pageId: page.id, archived: false }],
      goals: [{ id: goal.id, title: 'Ler 600 páginas', pageId: page.id, archived: false }],
    });
  });

  it('devolve no máximo 50 de cada lista', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: 'Nota cheia' });
    for (let index = 0; index < 51; index += 1) {
      vault.services.tasks.create(ctx, { title: `Tarefa ${index}`, pageId: page.id });
    }

    const body = await readJson(await call(app, `${API}/pages/${page.id}/attached`, { cookie }));
    expect(Array.isArray(body.tasks)).toBe(true);
    expect(body.tasks).toHaveLength(50);
    expect(body.events).toEqual([]);
    expect(body.reminders).toEqual([]);
    expect(body.habits).toEqual([]);
    expect(body.goals).toEqual([]);
  });

  it('dá 404 para nota de outro usuário, nota inexistente e nota na lixeira', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: 'Nota que vai para a lixeira' });

    const missing = await call(app, `${API}/pages/${MISSING_ID}/attached`, { cookie });
    expect(missing.status).toBe(404);
    expect((await readError(missing)).code).toBe('not_found');

    const foreign = await foreignPageId();
    expect((await call(app, `${API}/pages/${foreign}/attached`, { cookie })).status).toBe(404);

    vault.services.pages.trash(ctx, page.id);
    expect((await call(app, `${API}/pages/${page.id}/attached`, { cookie })).status).toBe(404);
  });

  it('não muda o caminho de `/pages/{id}`', async () => {
    const { app, cookie, ctx, vault } = await seeded();
    const page = vault.services.pages.create(ctx, { title: 'Nota comum' });
    const body = await readJson(await call(app, `${API}/pages/${page.id}`, { cookie }));
    expect(body).toMatchObject({ id: page.id, title: 'Nota comum' });
    const attached = await readJson(
      await call(app, `${API}/pages/${page.id}/attached`, { cookie }),
    );
    expect(attached).toEqual({
      tasks: [],
      events: [],
      reminders: [],
      habits: [],
      goals: [],
      financeAccounts: [],
      financeTransactions: [],
      financeRecurrences: [],
      project: null,
      person: null,
    });
  });
});
