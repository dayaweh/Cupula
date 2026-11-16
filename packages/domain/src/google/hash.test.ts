import { describe, expect, it } from 'vitest';
import { syncHash } from './hash.ts';
import type { SyncHashProjection } from './hash.ts';

/**
 * Hash do conteúdo enviável (contrato da fase 3, 2.5, 2.7 e R4).
 */

function projection(overrides: Partial<SyncHashProjection> = {}): SyncHashProjection {
  return {
    summary: 'Reunião',
    description: 'pauta',
    location: 'Sala 1',
    start: {
      date: null,
      dateTime: '2026-11-16T09:00:00-03:00',
      timeZone: 'America/Sao_Paulo',
    },
    end: {
      date: null,
      dateTime: '2026-11-16T10:00:00-03:00',
      timeZone: 'America/Sao_Paulo',
    },
    status: 'confirmed',
    recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
    reminders: [10, 30],
    ...overrides,
  };
}

describe('syncHash (2.5 e 2.7)', () => {
  it('é sha256 hexadecimal e determinístico', () => {
    const hash = syncHash(projection());
    expect(hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(syncHash(projection())).toBe(hash);
  });

  it('não depende da ordem em que o objeto foi montado', () => {
    const first = syncHash(projection());
    const second = syncHash({
      reminders: [10, 30],
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
      status: 'confirmed',
      end: { timeZone: 'America/Sao_Paulo', dateTime: '2026-11-16T10:00:00-03:00', date: null },
      start: { date: null, timeZone: 'America/Sao_Paulo', dateTime: '2026-11-16T09:00:00-03:00' },
      location: 'Sala 1',
      description: 'pauta',
      summary: 'Reunião',
    });
    expect(second).toBe(first);
  });

  it('muda quando qualquer campo enviável muda', () => {
    const base = syncHash(projection());
    const variations: SyncHashProjection[] = [
      projection({ summary: 'Outro' }),
      projection({ description: null }),
      projection({ location: null }),
      projection({ status: 'tentative' }),
      projection({ recurrence: [] }),
      projection({ reminders: null }),
      projection({ reminders: [10] }),
      projection({
        start: { date: null, dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      }),
      projection({
        end: { date: null, dateTime: '2026-11-16T11:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      }),
      projection({ start: { date: '2026-11-16', dateTime: null, timeZone: null } }),
    ];
    for (const variation of variations) {
      expect(syncHash(variation)).not.toBe(base);
    }
  });

  it('reminders nulo e lista vazia não se confundem', () => {
    expect(syncHash(projection({ reminders: null }))).not.toBe(
      syncHash(projection({ reminders: [] })),
    );
  });

  it('descrição já achatada: diferença só de HTML não entra no hash', () => {
    // Quem chama passa a descrição achatada; o hash em si só vê texto.
    const flat = syncHash(projection({ description: 'Oi\nTudo bem?' }));
    expect(flat).toBe(syncHash(projection({ description: 'Oi\nTudo bem?' })));
    expect(flat).not.toBe(syncHash(projection({ description: '<p>Oi</p><p>Tudo bem?</p>' })));
  });
});
