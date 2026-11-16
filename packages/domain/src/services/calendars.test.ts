import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS } from '@cupula/contracts';
import { calendars, events, newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { CALENDAR_ORDER_TYPE, calendarOrderUndo, createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';

/**
 * `CalendarsService` (contrato da fase 2, tarefa B1 e seções 2.3, 2.8, 4.2 e 6.6): CRUD
 * com teto de 20, padrão único, exclusão só de calendário vazio, reordenação com desfazer
 * e isolamento por usuário.
 */

const LIST = { limit: 100 } as const;
const TIME_ZONE = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: CalendarsService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-calendarios-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  core.registry.registerUndoHandler(calendarOrderUndo);
  service = createCalendarsService(core);
  activity = createActivityService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function otherUserCtx(userId: string): Ctx {
  return {
    userId,
    actor: { type: 'user', id: userId },
    requestId: 'req-outro',
    now: env.clock.now,
  };
}

describe('calendários', () => {
  it('primeiro uso: o cofre nasce com "Pessoal" e a leitura não escreve (REV-2-02 e SEG-2-10)', () => {
    const items = service.list(ctx).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      name: 'Pessoal',
      palette: 'blue',
      position: 0,
      isVisible: true,
      isDefault: true,
      origin: 'local',
    });
    const created = activity
      .list(ctx, { ...LIST, entityType: 'calendar' })
      .items.filter((entry) => entry.action === 'create');
    expect(created.map((entry) => entry.entityId)).toEqual([items[0]?.id]);

    // Sem calendário, a leitura devolve lista vazia e **não** grava nada: garantir o padrão
    // é trabalho da abertura do cofre (SEG-2-10), não de um GET.
    handle.db
      .update(calendars)
      .set({ deletedAt: env.clock.now() })
      .where(eq(calendars.userId, ctx.userId))
      .run();
    const historyBefore = activity.list(ctx, { ...LIST, entityType: 'calendar' }).items.length;
    expect(service.list(ctx).items).toEqual([]);
    expect(activity.list(ctx, { ...LIST, entityType: 'calendar' }).items.length).toBe(
      historyBefore,
    );
  });

  it('cria "Pessoal" no primeiro uso e garante um padrão só', () => {
    const personal = service.ensureDefault(ctx);
    expect(personal).toMatchObject({
      name: 'Pessoal',
      palette: 'blue',
      position: 0,
      isVisible: true,
      isDefault: true,
      origin: 'local',
      googleCalendarId: null,
    });
    // Idempotente: o segundo uso devolve o mesmo calendário, sem criar outro.
    expect(service.ensureDefault(ctx).id).toBe(personal.id);
    expect(service.list(ctx).items).toHaveLength(1);

    const work = service.create(ctx, { name: 'Trabalho', palette: 'amber', isDefault: true });
    const items = service.list(ctx).items;
    expect(items.map((item) => [item.name, item.position, item.isDefault])).toEqual([
      ['Pessoal', 0, false],
      ['Trabalho', 1, true],
    ]);

    // Desmarcar o padrão não promove outro automaticamente.
    service.update(ctx, work.id, { isDefault: false });
    expect(service.list(ctx).items.every((item) => !item.isDefault)).toBe(true);

    const visible = service.update(ctx, work.id, { isVisible: false, name: 'Trabalho 2027' });
    expect(visible).toMatchObject({ name: 'Trabalho 2027', isVisible: false });

    // Nome vazio ou com caractere de controle é recusado mesmo vindo direto do serviço.
    expect(() => service.create(ctx, { name: '   ', palette: 'blue' })).toThrow(ValidationError);
    expect(() => service.update(ctx, work.id, { name: 'linha\nquebrada' })).toThrow(
      ValidationError,
    );
  });

  it('recusa o 21º calendário (teto de 20, seção 6.4)', () => {
    // O cofre já nasce com "Pessoal" (REV-2-02); cabem mais 19.
    for (let index = 0; index < LIMITS.calendars - 1; index += 1) {
      service.create(ctx, { name: `Agenda ${String(index)}`, palette: 'teal' });
    }
    expect(service.list(ctx).items).toHaveLength(LIMITS.calendars);
    expect(() => service.create(ctx, { name: 'Excedente', palette: 'red' })).toThrow(ConflictError);
  });

  it('só apaga calendário vazio e informa a contagem de eventos', () => {
    const calendar = service.ensureDefault(ctx);
    const now = env.clock.now();
    handle.db
      .insert(events)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        calendarId: calendar.id,
        title: 'Dentista',
        startAt: now,
        endAt: now + 60_000,
        timeZone: TIME_ZONE,
      })
      .run();

    expect(() => service.delete(ctx, calendar.id)).toThrow(ConflictError);
    expect(() => service.delete(ctx, calendar.id)).toThrow(/1 evento/);

    const empty = service.create(ctx, { name: 'Vazio', palette: 'green' });
    expect(service.delete(ctx, empty.id)).toEqual({ ok: true, events: 0 });
    expect(service.list(ctx).items.map((item) => item.id)).toEqual([calendar.id]);
    expect(() => service.delete(ctx, empty.id)).toThrow(NotFoundError);
  });

  it('reordena só com o conjunto completo, cada calendário uma vez, e desfaz', () => {
    // O "Pessoal" da abertura do cofre entra na ordem como qualquer outro (REV-2-02).
    const personal = service.ensureDefault(ctx);
    const first = service.create(ctx, { name: 'A', palette: 'blue' });
    const second = service.create(ctx, { name: 'B', palette: 'amber' });
    const third = service.create(ctx, { name: 'C', palette: 'green' });

    const reordered = service.reorder(ctx, {
      ids: [third.id, first.id, personal.id, second.id],
    });
    expect(reordered.items.map((item) => [item.id, item.position])).toEqual([
      [third.id, 0],
      [first.id, 1],
      [personal.id, 2],
      [second.id, 3],
    ]);

    // Conjunto diferente é `400`, não uma reordenação parcial.
    expect(() => service.reorder(ctx, { ids: [third.id, first.id] })).toThrow(ValidationError);
    expect(() => service.reorder(ctx, { ids: [third.id, first.id, first.id] })).toThrow(
      ValidationError,
    );
    expect(() => service.reorder(ctx, { ids: [third.id, first.id, newId()] })).toThrow(
      ValidationError,
    );

    const entry = activity.list(ctx, { ...LIST, entityType: CALENDAR_ORDER_TYPE }).items.at(0);
    expect(entry).toBeDefined();
    if (entry === undefined) {
      throw new Error('a reordenação deveria estar no histórico');
    }
    activity.undo(ctx, entry.id);
    expect(service.list(ctx).items.map((item) => item.id)).toEqual([
      personal.id,
      first.id,
      second.id,
      third.id,
    ]);
  });

  it('S6: calendário de outro usuário não aparece nem pode ser tocado', () => {
    const otherUserId = newId();
    const otherCalendarId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(calendars)
      .values({
        id: otherCalendarId,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        name: 'Alheio',
        palette: 'red',
        position: 0,
      })
      .run();

    const mine = service.ensureDefault(ctx);
    expect(service.list(ctx).items.map((item) => item.id)).toEqual([mine.id]);
    expect(() => service.update(ctx, otherCalendarId, { name: 'x' })).toThrow(NotFoundError);
    expect(() => service.delete(ctx, otherCalendarId)).toThrow(NotFoundError);
    expect(() => service.reorder(ctx, { ids: [otherCalendarId, mine.id] })).toThrow(
      ValidationError,
    );

    // O dono continua vendo o que é dele.
    expect(service.list(otherUserCtx(otherUserId)).items.map((item) => item.id)).toEqual([
      otherCalendarId,
    ]);
  });
});
