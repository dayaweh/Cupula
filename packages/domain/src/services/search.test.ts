import { afterEach, describe, expect, it } from 'vitest';
import { zonedDateTimeToInstant, formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { cleanup, openVault, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';

/**
 * Busca global com o dia da ocorrência (contrato 2.14 e QA-2-12/QA-2-18).
 *
 * O índice FTS guarda id e tipo; o dia da próxima ocorrência é calculado na leitura, com a
 * mesma expansão da agenda (exceções incluídas). Sem ele a paleta abria a rotina e o evento
 * no dia de hoje, mesmo quando a ocorrência encontrada era de outro dia.
 */

const TZ = 'America/Sao_Paulo';
const TODAY = formatDay(START, TZ);

function at(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TZ);
}

function dayOf(env: OpenVault, ctx: Ctx, term: string): string | null {
  const hit = env.vault.services.search.query(ctx, { q: term, limit: 10 }).items[0];
  if (hit === undefined) throw new Error(`Busca sem resultado para ${term}`);
  return hit.day;
}

let env: OpenVault | undefined;

afterEach(() => {
  cleanup();
  env = undefined;
});

describe('busca: próximo dia da ocorrência', () => {
  it('evento único mostra o dia do próprio evento', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Consulta com dentista',
      allDay: false,
      startAt: at('2027-01-20', '09:00'),
      endAt: at('2027-01-20', '10:00'),
      timeZone: TZ,
    });

    expect(dayOf(env, ctx, 'dentista')).toBe('2027-01-20');
  });

  it('evento que já passou e não repete não inventa dia', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião encerrada',
      allDay: false,
      startAt: at('2027-01-10', '09:00'),
      endAt: at('2027-01-10', '10:00'),
      timeZone: TZ,
    });

    expect(dayOf(env, ctx, 'encerrada')).toBeNull();
  });

  it('série semanal mostra a próxima ocorrência, não o início da série', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Aula de violão',
      allDay: false,
      startAt: at('2026-12-07', '19:00'),
      endAt: at('2026-12-07', '20:00'),
      timeZone: TZ,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });

    // Hoje (15/01/2027) a próxima segunda é 18/01, não 07/12 do início da série.
    expect(TODAY).toBe('2027-01-15');
    expect(dayOf(env, ctx, 'violão')).toBe('2027-01-18');
  });

  it('ocorrência movida pela exceção leva o dia novo', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const calendarId = env.vault.services.calendars.ensureDefault(ctx).id;
    const event = env.vault.services.events.create(ctx, {
      calendarId,
      title: 'Reunião de planejamento',
      allDay: false,
      startAt: at('2027-01-18', '09:00'),
      endAt: at('2027-01-18', '10:00'),
      timeZone: TZ,
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
    });
    env.vault.services.events.move(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence: at('2027-01-18', '09:00'),
      start: at('2027-01-19', '11:00'),
      end: at('2027-01-19', '12:00'),
    });

    expect(dayOf(env, ctx, 'planejamento')).toBe('2027-01-19');
  });

  it('rotina mostra o próximo dia em que ela acontece, e some quando inativa', async () => {
    env = await openVault();
    const ctx = env.ctx;
    const routine = env.vault.services.routines.create(ctx, {
      title: 'Rotina da manhã',
      startTime: '07:00',
      daysOfWeek: [1],
    });

    expect(dayOf(env, ctx, 'manhã')).toBe('2027-01-18');

    env.vault.services.routines.update(ctx, routine.id, {
      baseRevision: routine.revision,
      isActive: false,
    });
    expect(dayOf(env, ctx, 'manhã')).toBeNull();
  });

  it('tarefa não tem dia de ocorrência e não ganha data inventada', async () => {
    env = await openVault();
    const ctx = env.ctx;
    env.vault.services.tasks.create(ctx, {
      title: 'Pagar a conta de luz',
      dueDate: '2027-01-20',
    });

    expect(dayOf(env, ctx, 'luz')).toBeNull();
  });
});
