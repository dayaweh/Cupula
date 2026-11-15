import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCalendarsService } from './calendars.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

/**
 * Nota ↔ item: painel `attached` (I5) e purga que desliga `page_id` sem apagar item
 * (S11), contrato da fase 2, seções 2.13, 4.7 e 6.6.
 */

const TZ = 'America/Sao_Paulo';
const MINUTE_MS = 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let tasks: TasksService;
let events: EventsService;
let routines: RoutinesService;
let reminders: RemindersService;
let calendarId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-pagina-itens-teste')),
    filesKey: Buffer.alloc(32, 9),
    dbKey: Buffer.alloc(32, 10),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  pages = createPagesService(core);
  tasks = createTasksService(core);
  events = createEventsService(core);
  routines = createRoutinesService(core);
  reminders = createRemindersService(core);
  calendarId = createCalendarsService(core).ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('itens da nota (I5 e S11)', () => {
  it('attached lista tarefas, eventos e lembretes da nota', () => {
    const now = env.clock.now();
    const page = pages.create(ctx, { title: 'Planejamento' });
    const task = tasks.create(ctx, { title: 'Ligar para o cartório', pageId: page.id });
    const startAt = zonedDateTimeToInstant('2026-11-20', '09:00', TZ);
    const event = events.create(ctx, {
      calendarId,
      title: 'Reunião do condomínio',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TZ,
      pageId: page.id,
    });
    routines.create(ctx, {
      title: 'Rotina da noite',
      startTime: '22:00',
      daysOfWeek: [1, 2, 3],
      pageId: page.id,
    });
    const reminder = reminders.create(ctx, {
      title: 'Rever o planejamento',
      dueAt: now + 60 * MINUTE_MS,
      entityType: 'page',
      entityId: page.id,
    });

    const attached = pages.attached(ctx, page.id);
    expect(attached.tasks.map((item) => item.id)).toEqual([task.id]);
    expect(attached.tasks[0]?.pageId).toBe(page.id);
    expect(attached.events.map((item) => item.id)).toEqual([event.id]);
    expect(attached.events[0]?.pageId).toBe(page.id);
    expect(attached.reminders.map((item) => item.id)).toEqual([reminder.id]);

    // Nota de outro usuário não existe para este dono.
    const other = pages.create(ctx, { title: 'Outra nota' });
    expect(pages.attached(ctx, other.id)).toEqual({ tasks: [], events: [], reminders: [] });
  });

  it('S11: purgar a nota desliga page_id e não apaga tarefa, evento nem rotina', async () => {
    const page = pages.create(ctx, { title: 'Nota que vai sair' });
    const task = tasks.create(ctx, { title: 'Tarefa viva', pageId: page.id });
    const startAt = zonedDateTimeToInstant('2026-11-21', '10:00', TZ);
    const event = events.create(ctx, {
      calendarId,
      title: 'Compromisso vivo',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TZ,
      pageId: page.id,
    });
    const routine = routines.create(ctx, {
      title: 'Rotina viva',
      startTime: '07:00',
      daysOfWeek: [1],
      pageId: page.id,
    });

    pages.trash(ctx, page.id);
    const result = await pages.purge(ctx, page.id);
    expect(result.pages).toBe(1);

    // Os itens continuam existindo, agora sem nota.
    expect(tasks.get(ctx, task.id)).toMatchObject({ id: task.id, pageId: null });
    expect(events.get(ctx, event.id)).toMatchObject({ id: event.id, pageId: null });
    expect(routines.get(ctx, routine.id)).toMatchObject({ id: routine.id, pageId: null });
    // A revisão sobe: a alteração é real e um cliente com a revisão antiga recebe 409.
    expect(tasks.get(ctx, task.id).revision).toBe(task.revision + 1);
    expect(events.get(ctx, event.id).revision).toBe(event.revision + 1);
    expect(routines.get(ctx, routine.id).revision).toBe(routine.revision + 1);
    expect(() => pages.attached(ctx, page.id)).toThrow();
  });
});
