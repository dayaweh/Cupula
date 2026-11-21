import { describe, expect, it } from 'vitest';
import type { ContactEvent } from './contact.ts';
import { derivedMeetings, lastContactDay, mergeInteractions } from './contact.ts';

interface TestInteraction {
  readonly id: string;
  readonly occurredOn: string;
  readonly derived: boolean;
}

function event(patch: Partial<ContactEvent> = {}): ContactEvent {
  return {
    id: 'event-1',
    title: 'Almoço com Helena',
    startAt: Date.UTC(2026, 10, 10, 15),
    origin: 'local',
    rrule: null,
    status: 'confirmed',
    deletedAt: null,
    ...patch,
  };
}

function manual(patch: Partial<TestInteraction> = {}): TestInteraction {
  return {
    id: 'int-1',
    occurredOn: '2026-11-01',
    derived: false,
    ...patch,
  };
}

describe('contato: lastContactDay', () => {
  it('pega a data mais recente entre interações e encontros', () => {
    expect(lastContactDay(['2026-10-01', '2026-11-02'], ['2026-11-05'], '2026-11-21')).toBe(
      '2026-11-05',
    );
  });

  it('nunca conta o futuro', () => {
    expect(lastContactDay(['2026-11-01'], ['2026-12-01'], '2026-11-21')).toBe('2026-11-01');
  });

  it('sem nenhum dos dois, nunca houve contato', () => {
    expect(lastContactDay([], [], '2026-11-21')).toBeNull();
  });

  it('o contato de hoje vale', () => {
    expect(lastContactDay(['2026-11-21'], [], '2026-11-21')).toBe('2026-11-21');
  });
});

describe('contato: derivedMeetings', () => {
  const now = Date.UTC(2026, 10, 21, 12);

  it('evento local passado vira encontro no dia local do início', () => {
    expect(derivedMeetings([event()], 'America/Sao_Paulo', now)).toEqual([
      {
        id: 'event-1',
        eventId: 'event-1',
        kind: 'meeting',
        occurredOn: '2026-11-10',
        summary: 'Almoço com Helena',
        derived: true,
      },
    ]);
  });

  it('encontro às 01:30 UTC em São Paulo cai no dia anterior', () => {
    const early = event({ startAt: Date.UTC(2026, 10, 11, 1, 30) });
    expect(derivedMeetings([early], 'America/Sao_Paulo', now)[0]?.occurredOn).toBe('2026-11-10');
  });

  it('ignora evento futuro, do Google, recorrente, cancelado e excluído', () => {
    const events: readonly ContactEvent[] = [
      event({ id: 'future', startAt: Date.UTC(2026, 11, 1, 12) }),
      event({ id: 'google', origin: 'google' }),
      event({ id: 'recurring', rrule: 'FREQ=WEEKLY' }),
      event({ id: 'cancelled', status: 'cancelled' }),
      event({ id: 'deleted', deletedAt: Date.UTC(2026, 10, 20) }),
    ];
    expect(derivedMeetings(events, 'UTC', now)).toEqual([]);
  });

  it('o evento de hoje mais cedo conta; o de hoje mais tarde ainda não', () => {
    const early = event({ id: 'early', startAt: Date.UTC(2026, 10, 21, 9) });
    const late = event({ id: 'late', startAt: Date.UTC(2026, 10, 21, 18) });
    expect(derivedMeetings([early, late], 'UTC', now).map((item) => item.id)).toEqual(['early']);
  });
});

describe('contato: mergeInteractions', () => {
  it('ordena da mais recente para a mais antiga', () => {
    const merged = mergeInteractions(
      [
        manual({ id: 'a', occurredOn: '2026-10-01' }),
        manual({ id: 'b', occurredOn: '2026-11-01' }),
      ],
      [manual({ id: 'c', occurredOn: '2026-10-15', derived: true })],
    );
    expect(merged.map((item) => item.id)).toEqual(['b', 'c', 'a']);
  });

  it('não duplica o mesmo id', () => {
    const merged = mergeInteractions([manual({ id: 'a' })], [manual({ id: 'a', derived: true })]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.derived).toBe(false);
  });

  it('desempata pelo id, sem depender da ordem de entrada', () => {
    const merged = mergeInteractions([manual({ id: 'a' })], [manual({ id: 'b', derived: true })]);
    expect(merged.map((item) => item.id)).toEqual(['b', 'a']);
  });
});
