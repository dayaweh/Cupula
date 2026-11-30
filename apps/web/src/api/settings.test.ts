import type { HomeCardId } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getSettings, patchSettings } from './resources.ts';

const CITY = {
  name: 'Lisboa',
  admin: null,
  country: 'Portugal',
  latitude: 38.72,
  longitude: -9.14,
  timeZone: 'Europe/Lisbon',
} as const;

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente dos Ajustes: blocos novos', () => {
  it('a leitura antiga ganha os cinco blocos com os padrões do contrato', async () => {
    setup();

    const settings = await getSettings();

    expect(settings.home.cards).toHaveLength(15);
    expect(settings.home.cards[0]).toEqual({ id: 'capture', visible: true });
    expect(settings.home.cards.at(-1)).toEqual({ id: 'reminders', visible: true });
    expect(settings.journal).toEqual({ reminder: { enabled: false, time: '21:00' } });
    expect(settings.review.reminder).toEqual({ enabled: true, weekday: 0, time: '18:00' });
    expect(settings.review.questions.map((item) => item.id)).toEqual([
      'good',
      'blocked',
      'learning',
      'highlight',
    ]);
    expect(settings.quotes).toEqual({ builtIn: true });
    expect(settings.weather).toEqual({ city: null });
  });

  it('grava diário, revisão, frases e clima', async () => {
    setup();

    const settings = await patchSettings({
      journal: { reminder: { enabled: true, time: '20:30' } },
      review: {
        reminder: { enabled: false, weekday: 3, time: '19:00' },
        questions: [
          { id: 'good', text: 'O que foi bom?' },
          { id: 'highlight', text: 'Destaque' },
        ],
      },
      quotes: { builtIn: false },
      weather: { city: CITY },
    });

    expect(settings.journal.reminder).toEqual({ enabled: true, time: '20:30' });
    expect(settings.review.reminder).toEqual({ enabled: false, weekday: 3, time: '19:00' });
    expect(settings.review.questions).toHaveLength(2);
    expect(settings.quotes.builtIn).toBe(false);
    expect(settings.weather.city).toEqual(CITY);
  });

  it('tolera a Início guardada: id desconhecido sai, repetido fica o primeiro e o que falta entra visível no fim', async () => {
    setup();

    const settings = await patchSettings({
      home: {
        cards: [
          { id: 'tasks', visible: false },
          { id: 'inventado' as HomeCardId, visible: true },
          { id: 'tasks', visible: true },
          { id: 'journal', visible: false },
        ],
      },
    });

    expect(settings.home.cards.slice(0, 2)).toEqual([
      { id: 'tasks', visible: false },
      { id: 'journal', visible: false },
    ]);
    expect(settings.home.cards.map((item) => item.id)).not.toContain('inventado');
    expect(settings.home.cards).toHaveLength(15);
    expect(settings.home.cards.at(-1)).toEqual({ id: 'reminders', visible: true });
  });

  it('um bloco parcial preserva o resto (lembrete da revisão mantém as perguntas)', async () => {
    setup();

    const settings = await patchSettings({
      review: { reminder: { enabled: false, weekday: 1, time: '08:00' } },
    });

    expect(settings.review.reminder.weekday).toBe(1);
    expect(settings.review.questions).toHaveLength(4);
  });

  it('perguntas sem "Destaque da semana" são recusadas antes da chamada', () => {
    const api = setup();

    expect(() =>
      patchSettings({
        review: { questions: [{ id: 'good', text: 'O que foi bom?' }] },
      }),
    ).toThrow();
    expect(api.callsTo('PATCH', '/settings')).toHaveLength(0);
  });
});
