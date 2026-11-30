import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createAgendaService } from './agenda.ts';
import { createJournalService } from './journal.ts';
import type { JournalService } from './journal.ts';
import { createPagesService } from './pages.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { clearJournalDailyReminder } from './reminders.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createTasksService } from './tasks.ts';
import { createWeeklyReviewsService } from './weekly-reviews.ts';
import { createGoalsService } from './goals.ts';

const TZ = 'America/Sao_Paulo';
const JOURNAL_TITLE = 'Como foi o dia?';
const REVIEW_TITLE = 'Revisão da semana';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let reminders: RemindersService;
let settings: SettingsService;
let journal: JournalService;
let weekly: ReturnType<typeof createWeeklyReviewsService>;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-sino-hoje')),
    filesKey: Buffer.alloc(32, 31),
    dbKey: Buffer.alloc(32, 32),
    logger: silentLogger,
    now: env.clock.now,
  });
  handle.db.update(users).set({ timezone: TZ }).where(eq(users.id, ctx.userId)).run();
  reminders = createRemindersService(core);
  settings = createSettingsService(core);
  const pages = createPagesService(core);
  journal = createJournalService(core, { pages, agenda: createAgendaService(core) });
  weekly = createWeeklyReviewsService(core, { pages, goals: createGoalsService(core) });
  createTasksService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function at(day: string, time = '10:00'): void {
  const target = zonedDateTimeToInstant(day, time, TZ);
  env.clock.advance(target - env.clock.now());
}

function pendingOf(entityType: string) {
  return reminders
    .list(ctx, { limit: 100, status: 'pending' })
    .items.filter((item) => item.entityType === entityType);
}

describe('lembrete do diário (2.12)', () => {
  it('vem desligado por padrão', () => {
    at('2027-01-15', '10:00');

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('journal_daily')).toEqual([]);
  });

  it('ligado, cria uma ocorrência por dia no horário escolhido', () => {
    at('2027-01-15', '10:00');
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '21:00' } } });

    refreshReminderHorizon(core, ctx);

    const pending = pendingOf('journal_daily');
    expect(pending[0]).toMatchObject({
      entityType: 'journal_daily',
      entityId: '2027-01-15',
      title: JOURNAL_TITLE,
      dueAt: zonedDateTimeToInstant('2027-01-15', '21:00', TZ),
    });
    expect(pending.length).toBeGreaterThan(1);
    expect(pending.map((item) => item.entityId)).toContain('2027-01-16');
  });

  it('não cria para o dia que já tem humor', () => {
    at('2027-01-15', '10:00');
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '21:00' } } });
    journal.update(ctx, '2027-01-15', { mood: 4 });

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('journal_daily').map((item) => item.entityId)).not.toContain('2027-01-15');
  });

  it('não cria para o dia que já tem nota', () => {
    at('2027-01-15', '10:00');
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '21:00' } } });
    journal.open(ctx, '2027-01-15');

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('journal_daily').map((item) => item.entityId)).not.toContain('2027-01-15');
  });

  it('a limpeza tira a pendência do dia ao abrir o diário ou marcar humor', () => {
    at('2027-01-15', '10:00');
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '21:00' } } });
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('journal_daily').map((item) => item.entityId)).toContain('2027-01-15');

    clearJournalDailyReminder(core, ctx, '2027-01-15');

    expect(pendingOf('journal_daily').map((item) => item.entityId)).not.toContain('2027-01-15');
    expect(pendingOf('journal_daily').length).toBeGreaterThan(0);
  });
});

describe('lembrete da revisão (2.12)', () => {
  it('vem ligado por padrão, no domingo às 18h, com a semana corrente', () => {
    at('2027-01-15', '10:00');

    refreshReminderHorizon(core, ctx);

    const pending = pendingOf('weekly_review');
    expect(pending[0]).toMatchObject({
      entityType: 'weekly_review',
      entityId: '2027-01-11',
      title: REVIEW_TITLE,
      dueAt: zonedDateTimeToInstant('2027-01-17', '18:00', TZ),
    });
    expect(pending.map((item) => item.entityId)).toContain(addDays('2027-01-11', 7));
  });

  it('desligado, não cria nada', () => {
    at('2027-01-15', '10:00');
    settings.patch(ctx, {
      review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
    });

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('weekly_review')).toEqual([]);
  });

  it('semana já pulada não ganha lembrete', () => {
    at('2027-01-15', '10:00');
    weekly.skip(ctx, '2027-01-11');

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('weekly_review').map((item) => item.entityId)).not.toContain('2027-01-11');
    expect(pendingOf('weekly_review').map((item) => item.entityId)).toContain('2027-01-18');
  });

  it('concluir a revisão limpa a pendência', () => {
    at('2027-01-15', '10:00');
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('weekly_review').map((item) => item.entityId)).toContain('2027-01-11');

    weekly.complete(ctx, '2027-01-11', { answers: {}, keepFocus: [], newFocus: [] });

    expect(pendingOf('weekly_review').map((item) => item.entityId)).not.toContain('2027-01-11');
  });

  it('na segunda-feira aponta para a semana pendente que acabou, não para a que começa', () => {
    at('2027-01-18', '10:00');
    settings.patch(ctx, {
      review: { reminder: { enabled: true, weekday: 1, time: '18:00' } },
    });

    refreshReminderHorizon(core, ctx);

    const pending = pendingOf('weekly_review');
    const first = pending.find(
      (item) => item.dueAt === zonedDateTimeToInstant('2027-01-18', '18:00', TZ),
    );
    expect(first).toMatchObject({ entityId: '2027-01-11' });
  });

  it('depois do horário do domingo, aquele domingo não ganha lembrete', () => {
    at('2027-01-17', '19:00');

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('weekly_review').map((item) => item.entityId)).not.toContain('2027-01-11');
  });
});
