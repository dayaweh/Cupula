import { existsSync } from 'node:fs';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jobs, sessions } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { ConflictError, UnauthorizedError } from './errors.ts';
import { STALE_JOB_MS } from './scheduler.ts';
import type { Scheduler } from './scheduler.ts';
import { cleanup, LIST, openVault, PASSWORD, rawHandle } from './test-helpers.ts';
import type { OpenVault } from './test-helpers.ts';
import { nextTimeOfDay } from './time.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

let env: OpenVault;
let scheduler: Scheduler;
let handle: DatabaseHandle;

beforeEach(async () => {
  env = await openVault();
  scheduler = env.vault.scheduler;
  handle = await rawHandle(env.dataDir);
  // As tarefas padrão ficam para longe: cada teste cuida só das suas.
  handle.db
    .update(jobs)
    .set({ runAt: env.clock.now() + 365 * 24 * HOUR })
    .run();
});

afterEach(() => {
  handle.close();
  cleanup();
});

function job(id: string) {
  const row = handle.db.select().from(jobs).where(eq(jobs.id, id)).get();
  if (row === undefined) {
    throw new Error('tarefa não encontrada');
  }
  return row;
}

describe('agendador', () => {
  it('executa as vencidas e não executa as futuras', async () => {
    const calls: string[] = [];
    scheduler.register('teste.avulsa', (run, ctx) => {
      calls.push(`${run.id}:${ctx.actor.type}:${ctx.userId === env.grant.userId}`);
      return undefined;
    });
    const due = scheduler.enqueue(env.grant.userId, 'teste.avulsa', env.clock.now() - 1, { n: 1 });
    const future = scheduler.enqueue(env.grant.userId, 'teste.avulsa', env.clock.now() + MINUTE);

    expect(await scheduler.tick()).toEqual({ ran: 1, failed: 0, recovered: 0 });
    expect(calls).toEqual([`${due}:system:true`]);
    expect(job(due)).toMatchObject({
      status: 'done',
      attempts: 1,
      lastError: null,
      lockedAt: null,
      finishedAt: env.clock.now(),
    });
    expect(job(future)).toMatchObject({ status: 'pending', attempts: 0, finishedAt: null });

    // Tarefa concluída não roda de novo.
    expect(await scheduler.tick()).toEqual({ ran: 0, failed: 0, recovered: 0 });
    env.clock.advance(MINUTE);
    expect((await scheduler.tick()).ran).toBe(1);
    expect(calls).toHaveLength(2);
  });

  it('tarefa recorrente volta para a fila com a próxima data', async () => {
    let runs = 0;
    scheduler.register('teste.recorrente', (_run, ctx) => {
      runs += 1;
      return { nextRunAt: ctx.now() + HOUR };
    });
    const id = scheduler.enqueue(env.grant.userId, 'teste.recorrente', env.clock.now());
    await scheduler.tick();
    expect(job(id)).toMatchObject({
      status: 'pending',
      runAt: env.clock.now() + HOUR,
      attempts: 0,
    });
    await scheduler.tick();
    expect(runs).toBe(1);
    env.clock.advance(HOUR);
    await scheduler.tick();
    expect(runs).toBe(2);
  });

  it('falha vira failed com erro saneado e reagenda com recuo', async () => {
    let attempts = 0;
    scheduler.register('teste.falha', () => {
      attempts += 1;
      if (attempts <= 2) {
        const error = new Error('senha=hunter2 em C:\\Users\\alguem\\segredo.txt');
        Object.assign(error, { code: 'EACCES' });
        throw error;
      }
      if (attempts === 3) {
        throw new ConflictError('Mensagem de domínio, segura para mostrar.');
      }
      return undefined;
    });
    const id = scheduler.enqueue(env.grant.userId, 'teste.falha', env.clock.now());

    expect(await scheduler.tick()).toEqual({ ran: 1, failed: 1, recovered: 0 });
    let row = job(id);
    expect(row).toMatchObject({
      status: 'failed',
      attempts: 1,
      lockedAt: null,
      runAt: env.clock.now() + MINUTE,
      lastError: 'Erro interno: Error (EACCES)',
    });
    expect(row.lastError).not.toContain('hunter2');
    expect(row.lastError).not.toContain('segredo');

    // Antes do prazo não tenta de novo.
    env.clock.advance(MINUTE - 1);
    expect((await scheduler.tick()).ran).toBe(0);
    env.clock.advance(1);
    expect((await scheduler.tick()).failed).toBe(1);
    row = job(id);
    expect(row).toMatchObject({
      status: 'failed',
      attempts: 2,
      runAt: env.clock.now() + 2 * MINUTE,
    });

    env.clock.advance(2 * MINUTE);
    await scheduler.tick();
    expect(job(id).lastError).toBe('conflict: Mensagem de domínio, segura para mostrar.');

    env.clock.advance(4 * MINUTE);
    expect(await scheduler.tick()).toEqual({ ran: 1, failed: 0, recovered: 0 });
    expect(job(id)).toMatchObject({ status: 'done', lastError: null, attempts: 4 });
  });

  it('tipo sem manipulador falha sem derrubar o laço', async () => {
    const calls: string[] = [];
    scheduler.register('teste.ok', (run) => {
      calls.push(run.id);
      return undefined;
    });
    const unknown = scheduler.enqueue(env.grant.userId, 'teste.desconhecido', env.clock.now() - 2);
    const ok = scheduler.enqueue(env.grant.userId, 'teste.ok', env.clock.now() - 1);
    expect(await scheduler.tick()).toEqual({ ran: 2, failed: 1, recovered: 0 });
    expect(job(unknown).status).toBe('failed');
    expect(calls).toEqual([ok]);
  });

  it('tarefa presa em running é recuperada depois do prazo', async () => {
    let runs = 0;
    scheduler.register('teste.presa', () => {
      runs += 1;
      return undefined;
    });
    const id = scheduler.enqueue(env.grant.userId, 'teste.presa', env.clock.now());
    // Simula um processo que caiu no meio da execução.
    handle.db
      .update(jobs)
      .set({ status: 'running', lockedAt: env.clock.now() })
      .where(eq(jobs.id, id))
      .run();

    env.clock.advance(STALE_JOB_MS);
    expect(await scheduler.tick()).toEqual({ ran: 0, failed: 0, recovered: 0 });
    expect(job(id).status).toBe('running');

    env.clock.advance(1);
    expect(await scheduler.tick()).toEqual({ ran: 1, failed: 0, recovered: 1 });
    expect(runs).toBe(1);
    expect(job(id)).toMatchObject({ status: 'done', lockedAt: null });
  });

  it('ticks sobrepostos não executam a mesma tarefa duas vezes', async () => {
    let runs = 0;
    // Portão em vez de espera: a segunda chamada só precisa acontecer com a primeira
    // suspensa no `await` (REV-0-35, teste sem depender de tempo).
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    scheduler.register('teste.lenta', async () => {
      runs += 1;
      await gate;
      return undefined;
    });
    scheduler.enqueue(env.grant.userId, 'teste.lenta', env.clock.now());
    const first = scheduler.tick();
    const second = scheduler.tick();
    release();
    const results = await Promise.all([first, second]);
    expect(results.map((result) => result.ran).sort()).toEqual([0, 1]);
    expect(runs).toBe(1);
  });

  it('start e stop controlam o laço', async () => {
    let runs = 0;
    scheduler.register('teste.laco', () => {
      runs += 1;
      return undefined;
    });
    scheduler.enqueue(env.grant.userId, 'teste.laco', env.clock.now());
    scheduler.start(5);
    expect(scheduler.running).toBe(true);
    await expect.poll(() => runs, { timeout: 2000 }).toBe(1);
    scheduler.stop();
    expect(scheduler.running).toBe(false);
    // Fechar o cofre também para o laço.
    scheduler.start(5);
    env.vault.close();
    expect(scheduler.running).toBe(false);
  });
});

describe('tarefas da fase 0', () => {
  it('ensureDefaultJobs cria cada tarefa uma vez só', () => {
    const kinds = () =>
      scheduler
        .list(env.ctx, LIST)
        .items.map((item) => item.kind)
        .sort();
    expect(kinds()).toEqual([
      'agenda.prune',
      'agenda.reminder_horizon',
      'backup.daily',
      'files.orphans',
      'finance.materialize',
      'google.mirror_refresh',
      'google.outbox_prune',
      'google.sync_poll',
      'google.token_refresh',
      'notes.purge_deleted',
      'reminders.fire',
      'sessions.cleanup',
    ]);
    scheduler.ensureJob(env.grant.userId, 'backup.daily', 0);
    scheduler.ensureJob(env.grant.userId, 'reminders.fire', 0);
    expect(kinds()).toHaveLength(12);
  });

  it('reminders.fire transforma vencidos em notificações e se reagenda', async () => {
    const { services } = env.vault;
    services.reminders.create(env.ctx, { title: 'Tomar remédio', dueAt: env.clock.now() - 1 });
    handle.db
      .update(jobs)
      .set({ runAt: env.clock.now() })
      .where(eq(jobs.kind, 'reminders.fire'))
      .run();

    expect(await scheduler.tick()).toEqual({ ran: 1, failed: 0, recovered: 0 });
    expect(
      services.notifications.list(env.ctx, { limit: 10, unreadOnly: true }).items,
    ).toMatchObject([{ title: 'Tomar remédio' }]);
    const fire = scheduler.list(env.ctx, LIST).items.find((item) => item.kind === 'reminders.fire');
    expect(fire).toMatchObject({ status: 'pending', runAt: env.clock.now() + MINUTE });
    // A ação fica no histórico como do sistema.
    const entry = services.activity.list(env.ctx, { limit: 1, entityType: 'reminder' }).items[0];
    expect(entry).toMatchObject({ actorType: 'system', summary: 'Lembrete disparado' });
  });

  it('backup.daily cria, verifica, faz o prune e marca a próxima hora configurada', async () => {
    const { services } = env.vault;
    services.settings.patch(env.ctx, { backup: { keep: 2, time: '03:00' } });
    const runBackup = async () => {
      handle.db
        .update(jobs)
        .set({ runAt: env.clock.now() })
        .where(eq(jobs.kind, 'backup.daily'))
        .run();
      return scheduler.tick();
    };

    for (let day = 0; day < 3; day += 1) {
      expect(await runBackup()).toEqual({ ran: 1, failed: 0, recovered: 0 });
      env.clock.advance(24 * HOUR);
    }
    const list = services.backups.list(env.ctx, LIST).items;
    expect(list).toHaveLength(2);
    expect(list.every((item) => item.kind === 'auto' && item.verifiedAt !== null)).toBe(true);
    expect(list.every((item) => existsSync(item.path))).toBe(true);

    const backupJob = scheduler
      .list(env.ctx, LIST)
      .items.find((item) => item.kind === 'backup.daily');
    expect(backupJob?.status).toBe('pending');
    // 03:00 em America/Sao_Paulo (UTC-3), no futuro e a menos de um dia.
    expect(new Date(backupJob?.runAt ?? 0).toISOString().slice(11, 19)).toBe('06:00:00');

    // Desligado: não cria backup, mas continua agendado.
    services.settings.patch(env.ctx, { backup: { enabled: false } });
    expect((await runBackup()).failed).toBe(0);
    expect(services.backups.list(env.ctx, LIST).items).toHaveLength(2);
  });

  it('sessions.cleanup encerra as expiradas e apaga as antigas', async () => {
    const expired = await env.vault.login(PASSWORD);
    const count = () => handle.db.select().from(sessions).all().length;
    expect(count()).toBe(2);
    const runCleanup = async () => {
      handle.db
        .update(jobs)
        .set({ runAt: env.clock.now() })
        .where(eq(jobs.kind, 'sessions.cleanup'))
        .run();
      return scheduler.tick();
    };

    env.clock.advance(8 * 24 * HOUR);
    const fresh = await env.vault.login(PASSWORD);
    await runCleanup();
    const rows = handle.db.select().from(sessions).all();
    expect(rows.filter((row) => row.deletedAt === null).map((row) => row.id)).toEqual([
      fresh.sessionId,
    ]);
    expect(() => env.vault.authenticate(expired.token)).toThrow(UnauthorizedError);
    expect(count()).toBe(3);

    env.clock.advance(31 * 24 * HOUR);
    await runCleanup();
    expect(count()).toBe(1);
  });
});

describe('nextTimeOfDay', () => {
  const at = (iso: string) => Date.parse(iso);

  it('calcula a próxima ocorrência no fuso do usuário', () => {
    const zone = 'America/Sao_Paulo';
    expect(nextTimeOfDay(at('2026-11-12T05:00:00Z'), '03:00', zone)).toBe(
      at('2026-11-12T06:00:00Z'),
    );
    expect(nextTimeOfDay(at('2026-11-12T06:00:00Z'), '03:00', zone)).toBe(
      at('2026-11-13T06:00:00Z'),
    );
    expect(nextTimeOfDay(at('2026-11-12T23:30:00Z'), '23:45', 'UTC')).toBe(
      at('2026-11-12T23:45:00Z'),
    );
    expect(nextTimeOfDay(at('2026-11-12T12:00:00Z'), '09:15', 'Asia/Tokyo')).toBe(
      at('2026-11-13T00:15:00Z'),
    );
  });

  it('fuso inválido cai para UTC e o resultado é sempre futuro', () => {
    const now = at('2026-11-12T12:00:00Z');
    expect(nextTimeOfDay(now, '13:00', 'Lugar/Inexistente')).toBe(at('2026-11-12T13:00:00Z'));
    // Virada do horário de verão em Nova York (1º/11/2026).
    const result = nextTimeOfDay(at('2026-10-31T10:00:00Z'), '03:00', 'America/New_York');
    expect(result).toBe(at('2026-11-01T08:00:00Z'));
  });

  it('horário que não existe no adiantamento vai para o fim do buraco', () => {
    // 8/3/2026: em Nova York o relógio salta de 02:00 para 03:00. 02:30 não existe;
    // o próximo instante válido é 03:00 EDT (07:00Z), não o dia seguinte.
    const result = nextTimeOfDay(at('2026-03-07T17:00:00Z'), '02:30', 'America/New_York');
    expect(result).toBe(at('2026-03-08T07:00:00Z'));
  });

  it('horário repetido no atraso usa a primeira ocorrência', () => {
    // 1/11/2026: 01:30 acontece duas vezes em Nova York; agenda a primeira (EDT).
    const result = nextTimeOfDay(at('2026-10-31T12:00:00Z'), '01:30', 'America/New_York');
    expect(result).toBe(at('2026-11-01T05:30:00Z'));
  });
});
