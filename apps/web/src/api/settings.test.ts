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

  it('a leitura traz as frases de abertura guardadas por ano', async () => {
    const api = setup();
    api.settings.year = { titles: { '2025': 'Ano de casa.' } };

    const settings = await getSettings();

    expect(settings.year).toEqual({ titles: { '2025': 'Ano de casa.' } });
  });

  it('grava a frase de um ano e a leitura seguinte a traz', async () => {
    setup();

    const patched = await patchSettings({
      year: { titles: { '2026': 'Um ano de casa, mar e caderno.' } },
    });

    expect(patched.year).toEqual({ titles: { '2026': 'Um ano de casa, mar e caderno.' } });
    await expect(getSettings()).resolves.toMatchObject({
      year: { titles: { '2026': 'Um ano de casa, mar e caderno.' } },
    });
  });

  it('o patch troca só os anos enviados', async () => {
    setup();
    await patchSettings({ year: { titles: { '2025': 'Ano de mudança.' } } });

    const settings = await patchSettings({ year: { titles: { '2026': 'Ano de casa.' } } });

    expect(settings.year).toEqual({
      titles: { '2025': 'Ano de mudança.', '2026': 'Ano de casa.' },
    });
  });

  it('enviar null apaga só aquele ano', async () => {
    setup();
    await patchSettings({
      year: { titles: { '2025': 'Ano de mudança.', '2026': 'Ano de casa.' } },
    });

    const settings = await patchSettings({ year: { titles: { '2026': null } } });

    expect(settings.year).toEqual({ titles: { '2025': 'Ano de mudança.' } });
  });

  it('ano fora da faixa é recusado antes da chamada', () => {
    const api = setup();

    expect(() => patchSettings({ year: { titles: { '1999': 'Ano antigo.' } } })).toThrow();
    expect(api.callsTo('PATCH', '/settings')).toHaveLength(0);
  });
});
