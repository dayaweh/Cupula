import { afterEach, describe, expect, it } from 'vitest';
import { zonedDateTimeToInstant } from '../calendar-time.ts';
import { cleanup, openVault } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
/**
 * Desfazer de um arrasto de ocorrência (QA-2-15).
 *
 * O gesto grava uma exceção `override`. Desfazer com uma **segunda escrita** deixava a
 * exceção no banco com os mesmos campos da série: a ocorrência ficava presa naquele horário
 * e "Todos" não a movia mais. O histórico agora guarda o retrato da ocorrência e o desfazer
 * devolve o estado exato — inclusive removendo a exceção criada.
 */

const TZ = 'America/Sao_Paulo';

function at(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TZ);
}

function feedStarts(env: OpenVault, from: number, to: number): number[] {
  return env.vault.services.agenda
    .feed(env.ctx, { from, to, limit: 50 })
    .items.filter((item) => item.kind === 'event')
    .map((item) => item.start);
}

afterEach(() => {
  cleanup();
});

async function series() {
  const opened = await openVault();
  const calendarId = opened.vault.services.calendars.ensureDefault(opened.ctx).id;
  const event = opened.vault.services.events.create(opened.ctx, {
    calendarId,
    title: 'Reunião semanal',
    allDay: false,
    startAt: at('2027-01-18', '10:00'),
    endAt: at('2027-01-18', '11:00'),
    timeZone: TZ,
    rrule: 'FREQ=WEEKLY;BYDAY=MO',
  });
  return { opened, calendarId, event };
}

describe('desfazer o arrasto de uma ocorrência', () => {
  it('remove a exceção criada e devolve a série ao estado anterior', async () => {
    const { opened, event } = await series();
    const ctx = opened.ctx;
    const occurrence = at('2027-01-18', '10:00');

    const moved = opened.vault.services.events.move(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      start: at('2027-01-18', '12:00'),
      end: at('2027-01-18', '13:00'),
    });
    expect(moved.activityId).toBeTruthy();
    expect(
      opened.vault.services.events.get(ctx, event.id, {
        from: at('2027-01-18', '00:00'),
        to: at('2027-01-19', '00:00'),
      }).exceptions,
    ).toHaveLength(1);

    opened.vault.services.activity.undo(ctx, moved.activityId ?? '');

    const afterUndo = opened.vault.services.events.get(ctx, event.id, {
      from: at('2027-01-18', '00:00'),
      to: at('2027-01-19', '00:00'),
    });
    // Nenhum `override` sobra: a ocorrência voltou a ser a da série, e a revisão também.
    expect(afterUndo.exceptions).toEqual([]);
    expect(afterUndo.revision).toBe(1);
    expect(feedStarts(opened, at('2027-01-18', '00:00'), at('2027-01-19', '00:00'))).toEqual([
      occurrence,
    ]);

    // O caso que travava: "Todos" agora move a ocorrência junto com o resto da série.
    opened.vault.services.events.update(ctx, event.id, {
      baseRevision: afterUndo.revision,
      scope: 'all',
      startAt: at('2027-01-18', '11:00'),
      endAt: at('2027-01-18', '12:00'),
    });
    expect(feedStarts(opened, at('2027-01-18', '00:00'), at('2027-01-19', '00:00'))).toEqual([
      at('2027-01-18', '11:00'),
    ]);
  });

  it('devolve a exceção anterior quando a ocorrência já tinha uma', async () => {
    const { opened, event } = await series();
    const ctx = opened.ctx;
    const occurrence = at('2027-01-18', '10:00');

    // "Só este" muda o título; depois o arrasto muda o horário.
    const renamed = opened.vault.services.events.update(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      title: 'Reunião só desta semana',
    });
    const moved = opened.vault.services.events.move(ctx, event.id, {
      baseRevision: renamed.revision,
      scope: 'this',
      occurrence,
      start: at('2027-01-18', '12:00'),
      end: at('2027-01-18', '13:00'),
    });

    opened.vault.services.activity.undo(ctx, moved.activityId ?? '');

    const afterUndo = opened.vault.services.events.get(ctx, event.id, {
      from: at('2027-01-18', '00:00'),
      to: at('2027-01-19', '00:00'),
    });
    expect(afterUndo.exceptions).toHaveLength(1);
    expect(afterUndo.exceptions[0]?.title).toBe('Reunião só desta semana');
    // O horário da exceção voltou a herdar a série (era nulo antes do arrasto).
    expect(afterUndo.exceptions[0]?.startAt).toBeNull();
    expect(afterUndo.exceptions[0]?.endAt).toBeNull();
  });

  it('o desfazer de uma ocorrência não aceita uma edição posterior (409)', async () => {
    const { opened, event } = await series();
    const ctx = opened.ctx;
    const occurrence = at('2027-01-18', '10:00');

    const moved = opened.vault.services.events.move(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      start: at('2027-01-18', '12:00'),
      end: at('2027-01-18', '13:00'),
    });
    opened.vault.services.events.update(ctx, event.id, {
      baseRevision: moved.revision,
      scope: 'this',
      occurrence,
      startAt: at('2027-01-18', '15:00'),
      endAt: at('2027-01-18', '16:00'),
    });

    expect(() => opened.vault.services.activity.undo(ctx, moved.activityId ?? '')).toThrow(
      /alterado depois/,
    );
  });

  it('a ocorrência desfeita não conta como exceção viva no teto da série', async () => {
    const { opened, event } = await series();
    const ctx = opened.ctx;
    const occurrence = at('2027-01-18', '10:00');
    const moved = opened.vault.services.events.move(ctx, event.id, {
      baseRevision: 1,
      scope: 'this',
      occurrence,
      start: at('2027-01-18', '12:00'),
      end: at('2027-01-18', '13:00'),
    });
    opened.vault.services.activity.undo(ctx, moved.activityId ?? '');

    // A próxima ocorrência continua sendo a da regra, sete dias depois.
    const nextWeek = feedStarts(opened, at('2027-01-25', '00:00'), at('2027-01-26', '00:00'));
    expect(nextWeek).toEqual([at('2027-01-25', '10:00')]);
  });
});
