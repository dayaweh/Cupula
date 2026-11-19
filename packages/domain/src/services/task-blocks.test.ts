import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { calendarOutbox, calendars, newId, projectStatuses, projects } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { dayStartMs } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCalendarsService } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createServices } from './index.ts';
import type { Services } from './index.ts';
import { createSettingsService } from './settings.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

/**
 * Blocos de tempo da tarefa (contrato da fase 6, seções 2.7, 4.6 e 6.4).
 *
 * O bloco nasce como evento **local** ligado à tarefa, com a duração da janela e a ocorrência
 * dela no momento da criação. A prova de "zero Google" roda o motor de verdade contra o
 * servidor falso, como o I20 da fase 3: uma jornada de projeto, incluindo o bloco, não pode
 * gerar escrita nenhuma no Calendar.
 */

const TZ = 'America/Sao_Paulo';
const HOUR = 3_600_000;
const DAY = '2027-02-10';
const BLOCK_START = dayStartMs(DAY, TZ) + 14 * HOUR;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let tasks: TasksService;
let events: EventsService;
let calendarsService: CalendarsService;
let settings: ReturnType<typeof createSettingsService>;
let cupolas: CupolasService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-blocos-teste')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
    logger: silentLogger,
    now: env.clock.now,
  });
  tasks = createTasksService(core);
  events = createEventsService(core);
  calendarsService = createCalendarsService(core);
  settings = createSettingsService(core);
  cupolas = createCupolasService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

/** Calendário-espelho semeado direto: o serviço sempre cria local (`calendars.create`). */
function seedGoogleCalendar(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(calendars)
    .values({
      id,
      userId: ctx.userId,
      name: 'Conta do Google',
      palette: 'blue',
      position: 9,
      isVisible: true,
      origin: 'google',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedProject(): string {
  const cupolaId = cupolas.ensurePersonal(ctx).id;
  const status = handle.db
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(
      and(
        eq(projectStatuses.cupolaId, cupolaId),
        eq(projectStatuses.kind, 'not_started'),
        isNull(projectStatuses.deletedAt),
      ),
    )
    .get();
  if (status === undefined) {
    throw new Error('faltou o status padrão da cúpula');
  }
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projects)
    .values({
      id,
      userId: ctx.userId,
      cupolaId,
      statusId: status.id,
      name: 'Reforma',
      palette: 'blue',
      priority: 'none',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

describe('bloco de tempo: sempre local, janela e ocorrência (2.7)', () => {
  it('ignora o espelho do Google no padrão e grava a ocorrência da tarefa', () => {
    const mirror = seedGoogleCalendar();
    settings.patch(ctx, { calendar: { defaultCalendarId: mirror } });
    const task = tasks.create(ctx, { title: 'Lavar a parede', dueDate: DAY });

    const block = tasks.createTimeBlock(ctx, task.id, {
      startAt: BLOCK_START,
      endAt: BLOCK_START + 45 * 60_000,
    });

    expect(block).toMatchObject({
      title: 'Lavar a parede',
      allDay: false,
      startAt: BLOCK_START,
      endAt: BLOCK_START + 45 * 60_000,
      rrule: null,
      origin: 'local',
      reminderMinutes: null,
      taskId: task.id,
      taskOccurrenceAt: dayStartMs(DAY, TZ),
    });
    expect(block.calendarId).not.toBe(mirror);
    const chosen = calendarsService
      .list(ctx)
      .items.find((calendar) => calendar.id === block.calendarId);
    expect(chosen?.origin).toBe('local');
  });

  it('recusa duração fora de 5–480 minutos, dia atravessado e calendário do Google', () => {
    const mirror = seedGoogleCalendar();
    const task = tasks.create(ctx, { title: 'Pintar' });

    expect(() =>
      tasks.createTimeBlock(ctx, task.id, {
        startAt: BLOCK_START,
        endAt: BLOCK_START + 600 * 60_000,
        calendarId: mirror,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      tasks.createTimeBlock(ctx, task.id, {
        startAt: BLOCK_START,
        endAt: BLOCK_START + 10 * HOUR,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      tasks.createTimeBlock(ctx, task.id, {
        startAt: BLOCK_START,
        endAt: BLOCK_START + 60 * 60_000,
        calendarId: mirror,
      }),
    ).toThrow(ValidationError);
  });

  it('lista os blocos da tarefa na janela da Agenda (2.7)', () => {
    const task = tasks.create(ctx, { title: 'Lixar', dueDate: DAY });
    const inside = tasks.createTimeBlock(ctx, task.id, {
      startAt: BLOCK_START,
      endAt: BLOCK_START + 30 * 60_000,
    });
    tasks.createTimeBlock(ctx, task.id, {
      startAt: BLOCK_START + 3 * HOUR,
      endAt: BLOCK_START + 4 * HOUR,
    });

    const page = tasks.listTimeBlocks(ctx, task.id, {
      from: BLOCK_START - HOUR,
      to: BLOCK_START + HOUR,
    });
    expect(page.items.map((item) => item.id)).toEqual([inside.id]);
    expect(page.nextCursor).toBeNull();
  });

  it('apagar o bloco não mexe na tarefa (2.7)', () => {
    const task = tasks.create(ctx, { title: 'Trocar a tomada' });
    const block = tasks.createTimeBlock(ctx, task.id, {
      startAt: BLOCK_START,
      endAt: BLOCK_START + 30 * 60_000,
    });

    events.delete(ctx, block.id, { scope: 'all' });
    expect(() => events.get(ctx, block.id)).toThrow();
    expect(tasks.get(ctx, task.id).id).toBe(task.id);
  });
});

/* ------------------------------------------------------------------------------------------------
 * Zero Google (6.4 e I3): a jornada de projeto com bloco não gera escrita no Calendar
 * ---------------------------------------------------------------------------------------------- */

describe('bloco de tempo: zero Google (6.4)', () => {
  let fake: GoogleFakeServer;
  let services: Services;

  beforeEach(async () => {
    fake = await startGoogleFakeServer({ startAt: START });
    fake.addCalendar({ id: 'ana@example.com', summary: 'Ana', primary: true });
    handle.close();
    cleanup();
    env = await openVault();
    ctx = env.ctx;
    fake.setNow(env.clock.now());
    handle = await rawHandle(env.dataDir);
    core = new Core({
      handle,
      registry: createRegistry(),
      dataDir: env.dataDir,
      fileStore: new DiskFileStore(path.join(env.dataDir, 'files-blocos-google')),
      filesKey: Buffer.alloc(32, 73),
      dbKey: Buffer.alloc(32, 74),
      logger: silentLogger,
      now: env.clock.now,
    });
    services = createServices(core, {
      tokensKey: Buffer.alloc(32, 75),
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
      clientId: FAKE_GOOGLE_CLIENT_ID,
      clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (fixture do servidor falso)
      endpoints: fake.endpoints,
    });
    cupolas = createCupolasService(core);
  });

  afterEach(async () => {
    handle.close();
    cleanup();
    await fake.close();
  });

  async function connect(): Promise<void> {
    const started = services.googleAccounts.beginConnect(ctx);
    const authorization = await fetch(started.authorizationUrl, { redirect: 'manual' });
    const location = authorization.headers.get('location');
    if (location === null) {
      throw new Error('o servidor falso não devolveu o Location do callback.');
    }
    const target = new URL(location);
    const code = target.searchParams.get('code');
    const state = target.searchParams.get('state');
    if (code === null || state === null) {
      throw new Error('o servidor falso não devolveu code e state.');
    }
    await services.googleAccounts.completeConnect({ code, state });
    const list = await services.googleAccounts.listCalendars(ctx);
    services.googleAccounts.setSelection(ctx, {
      items: list.items.map((item) => ({
        googleCalendarId: item.googleCalendarId,
        isSelected: true,
      })),
    });
  }

  function pendingOutbox(): number {
    return core.db
      .select({ id: calendarOutbox.id })
      .from(calendarOutbox)
      .where(and(eq(calendarOutbox.userId, ctx.userId), isNull(calendarOutbox.doneAt)))
      .all().length;
  }

  it('criar projeto, tarefa e bloco e editar o bloco não envia nada ao Google', async () => {
    await connect();
    await services.googleSync.runOnce(ctx, { trigger: 'manual' });
    fake.clearRequests();

    const projectId = seedProject();
    const task = services.tasks.create(ctx, { title: 'Bloco local', projectId, dueDate: DAY });
    const block = services.tasks.createTimeBlock(ctx, task.id, {
      startAt: BLOCK_START,
      endAt: BLOCK_START + 60 * 60_000,
    });
    services.tasks.complete(ctx, task.id, { baseRevision: task.revision });
    services.events.update(ctx, block.id, {
      baseRevision: block.revision,
      title: 'Bloco local (editado)',
    });

    const result = await services.googleSync.runOnce(ctx, { trigger: 'manual' });
    expect(result.pushed).toBe(0);
    expect(pendingOutbox()).toBe(0);
    // Só leitura no Calendar: nenhum POST/PATCH/DELETE no caminho de eventos.
    const writes = fake.requests.filter(
      (request) => request.path.includes('/calendar/v3/') && request.method !== 'GET',
    );
    expect(writes).toEqual([]);
  });
});
