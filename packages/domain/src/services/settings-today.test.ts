import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_CARD_IDS } from '@cupula/contracts';
import type { HomeSettings, WeatherPlace } from '@cupula/contracts';
import { newId, settings as settingsTable, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';

const SAO_PAULO: WeatherPlace = {
  name: 'São Paulo',
  admin: 'São Paulo',
  country: 'Brasil',
  latitude: -23.5505,
  longitude: -46.6333,
  timeZone: 'America/Sao_Paulo',
};

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let settings: SettingsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-ajustes-hoje')),
    filesKey: Buffer.alloc(32, 151),
    dbKey: Buffer.alloc(32, 152),
    logger: silentLogger,
    now: env.clock.now,
  });
  settings = createSettingsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function storeKey(key: string, value: unknown): void {
  const now = env.clock.now();
  handle.db
    .insert(settingsTable)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      key,
      valueJson: value as never,
    })
    .run();
}

describe('ajustes da fase 10: os cinco blocos novos (3.2)', () => {
  it('trazem os padrões da 2.1, 2.3, 2.6, 2.12 e 2.13', () => {
    const value = settings.get(ctx);
    expect(value.home.cards).toEqual(HOME_CARD_IDS.map((id) => ({ id, visible: true })));
    expect(value.journal).toEqual({ reminder: { enabled: false, time: '21:00' } });
    expect(value.review).toEqual({
      reminder: { enabled: true, weekday: 0, time: '18:00' },
      questions: [
        { id: 'good', text: 'O que foi bom?' },
        { id: 'blocked', text: 'O que travou?' },
        { id: 'learning', text: 'Aprendizado' },
        { id: 'highlight', text: 'Destaque da semana' },
      ],
    });
    expect(value.quotes).toEqual({ builtIn: true });
    expect(value.weather).toEqual({ city: null });
  });

  it('um banco antigo sem os blocos novos continua lendo os padrões', () => {
    storeKey('theme', 'dark');
    const value = settings.get(ctx);
    expect(value.theme).toBe('dark');
    expect(value.home.cards).toHaveLength(HOME_CARD_IDS.length);
    expect(value.journal.reminder.enabled).toBe(false);
    expect(value.review.reminder.enabled).toBe(true);
    expect(value.quotes.builtIn).toBe(true);
    expect(value.weather.city).toBeNull();
  });
});

describe('frases de abertura do "Meu ano" (11.29, item 3)', () => {
  it('começa sem títulos', () => {
    expect(settings.get(ctx).year).toEqual({ titles: {} });
  });

  it('um banco antigo sem o bloco year lê o padrão', () => {
    storeKey('theme', 'dark');
    expect(settings.get(ctx).year).toEqual({ titles: {} });
  });

  it('grava a frase de um ano e lê de volta', () => {
    settings.patch(ctx, { year: { titles: { '2026': 'Um ano de casa, mar e caderno.' } } });
    expect(settings.get(ctx).year).toEqual({
      titles: { '2026': 'Um ano de casa, mar e caderno.' },
    });
  });

  it('o patch troca só os anos enviados', () => {
    settings.patch(ctx, { year: { titles: { '2025': 'Ano de mudança.' } } });
    settings.patch(ctx, { year: { titles: { '2026': 'Ano de casa.' } } });
    expect(settings.get(ctx).year).toEqual({
      titles: { '2025': 'Ano de mudança.', '2026': 'Ano de casa.' },
    });
  });

  it('enviar null apaga só aquele ano', () => {
    settings.patch(ctx, {
      year: { titles: { '2025': 'Ano de mudança.', '2026': 'Ano de casa.' } },
    });
    settings.patch(ctx, { year: { titles: { '2026': null } } });
    expect(settings.get(ctx).year).toEqual({ titles: { '2025': 'Ano de mudança.' } });
  });

  it('recusa frase vazia ou com mais de 120 caracteres e não mexe no que estava', () => {
    settings.patch(ctx, { year: { titles: { '2026': 'Ano de casa.' } } });
    for (const text of ['', '   ', 'a'.repeat(121)]) {
      expect(() => settings.patch(ctx, { year: { titles: { '2026': text } } })).toThrow(
        ValidationError,
      );
    }
    expect(settings.get(ctx).year).toEqual({ titles: { '2026': 'Ano de casa.' } });
  });

  it('recusa mais de 50 anos e não grava nada', () => {
    const titles = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, index) => [String(2000 + index), `Ano ${index}`]),
      );
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2060-06-01T12:00:00Z'));
    try {
      expect(() => settings.patch(ctx, { year: { titles: titles(51) } })).toThrow(ValidationError);
      expect(settings.get(ctx).year).toEqual({ titles: {} });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('ajustes da Início: ordem e visibilidade (2.1)', () => {
  it('grava a ordem, a visibilidade e normaliza id desconhecido, repetido e faltante', () => {
    const patched = settings.patch(ctx, {
      home: {
        cards: [
          { id: 'weather', visible: false },
          { id: 'ghost', visible: true },
          { id: 'tasks', visible: false },
          { id: 'tasks', visible: true },
        ],
      } as unknown as HomeSettings,
    });
    expect(patched.home.cards.slice(0, 3)).toEqual([
      { id: 'weather', visible: false },
      { id: 'tasks', visible: false },
      { id: 'capture', visible: true },
    ]);
    expect(patched.home.cards.map((card) => card.id)).toEqual([
      'weather',
      'tasks',
      ...HOME_CARD_IDS.filter((id) => id !== 'weather' && id !== 'tasks'),
    ]);
    expect(settings.get(ctx).home).toEqual(patched.home);
    const stored = handle.db
      .select({ value: settingsTable.valueJson })
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'home')))
      .get();
    expect(stored?.value).toEqual(patched.home);
  });

  it('a leitura tolera o que ficou gravado fora da tabela fechada', () => {
    storeKey('home', {
      cards: [
        { id: 'ghost', visible: false },
        { id: 'tasks', visible: false },
        { id: 'tasks', visible: true },
      ],
    });
    const value = settings.get(ctx);
    expect(value.home.cards.map((card) => card.id)).toEqual([
      'tasks',
      ...HOME_CARD_IDS.filter((id) => id !== 'tasks'),
    ]);
    expect(value.home.cards[0]).toEqual({ id: 'tasks', visible: false });
  });
});

describe('ajustes do diário e da revisão: lembretes e perguntas (2.6 e 2.12)', () => {
  it('liga e desliga o lembrete do diário e muda a hora', () => {
    settings.patch(ctx, { journal: { reminder: { enabled: true, time: '22:30' } } });
    expect(settings.get(ctx).journal).toEqual({ reminder: { enabled: true, time: '22:30' } });
    settings.patch(ctx, { journal: { reminder: { enabled: false, time: '20:15' } } });
    expect(settings.get(ctx).journal).toEqual({ reminder: { enabled: false, time: '20:15' } });
  });

  it('muda o dia, a hora e o interruptor do lembrete da revisão sem tocar nas perguntas', () => {
    settings.patch(ctx, {
      review: { reminder: { enabled: false, weekday: 3, time: '09:00' } },
    });
    expect(settings.get(ctx).review.reminder).toEqual({
      enabled: false,
      weekday: 3,
      time: '09:00',
    });
    expect(settings.get(ctx).review.questions).toHaveLength(4);
  });

  it('renomeia a pergunta "Destaque da semana" e mantém a lista', () => {
    settings.patch(ctx, {
      review: {
        questions: [
          { id: 'good', text: 'O que foi bom?' },
          { id: 'highlight', text: 'Melhor momento da semana' },
        ],
      },
    });
    expect(settings.get(ctx).review.questions).toEqual([
      { id: 'good', text: 'O que foi bom?' },
      { id: 'highlight', text: 'Melhor momento da semana' },
    ]);
  });

  it('recusa apagar a pergunta highlight e deixa os ajustes como estavam', () => {
    expect(() =>
      settings.patch(ctx, {
        review: {
          questions: [
            { id: 'good', text: 'O que foi bom?' },
            { id: 'blocked', text: 'O que travou?' },
          ],
        },
      }),
    ).toThrow(ValidationError);
    expect(settings.get(ctx).review.questions.map((question) => question.id)).toContain(
      'highlight',
    );
  });

  it('recusa mais de 8 perguntas', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      id: `q${String(index)}`,
      text: 'Pergunta',
    }));
    many.push({ id: 'highlight', text: 'Destaque da semana' });
    expect(() => settings.patch(ctx, { review: { questions: many } })).toThrow(ValidationError);
    expect(settings.get(ctx).review.questions).toHaveLength(4);
  });

  it('recusa lista vazia de perguntas', () => {
    expect(() => settings.patch(ctx, { review: { questions: [] } })).toThrow(ValidationError);
    expect(settings.get(ctx).review.questions).toHaveLength(4);
  });

  it('recusa pergunta repetida, vazia ou com mais de 120 caracteres', () => {
    for (const questions of [
      [
        { id: 'good', text: 'Uma' },
        { id: 'good', text: 'Outra' },
        { id: 'highlight', text: 'Destaque da semana' },
      ],
      [
        { id: 'good', text: '   ' },
        { id: 'highlight', text: 'Destaque da semana' },
      ],
      [
        { id: 'good', text: 'a'.repeat(121) },
        { id: 'highlight', text: 'Destaque da semana' },
      ],
    ]) {
      expect(() => settings.patch(ctx, { review: { questions } })).toThrow(ValidationError);
    }
    expect(settings.get(ctx).review.questions).toHaveLength(4);
  });
});

describe('ajustes das frases e do clima (2.13 e 2.14)', () => {
  it('desliga e religa as frases embutidas', () => {
    settings.patch(ctx, { quotes: { builtIn: false } });
    expect(settings.get(ctx).quotes).toEqual({ builtIn: false });
    settings.patch(ctx, { quotes: { builtIn: true } });
    expect(settings.get(ctx).quotes).toEqual({ builtIn: true });
  });

  it('grava a cidade do clima e limpa para nula', () => {
    settings.patch(ctx, { weather: { city: SAO_PAULO } });
    expect(settings.get(ctx).weather).toEqual({ city: SAO_PAULO });
    settings.patch(ctx, { weather: { city: null } });
    expect(settings.get(ctx).weather).toEqual({ city: null });
  });

  it('mexer num bloco novo não muda os outros', () => {
    settings.patch(ctx, { quotes: { builtIn: false }, weather: { city: SAO_PAULO } });
    settings.patch(ctx, { theme: 'dark' });
    const value = settings.get(ctx);
    expect(value.theme).toBe('dark');
    expect(value.quotes).toEqual({ builtIn: false });
    expect(value.weather).toEqual({ city: SAO_PAULO });
    expect(value.journal.reminder).toEqual({ enabled: false, time: '21:00' });
    expect(value.review.questions).toHaveLength(4);
  });

  it('cada usuário tem os próprios cinco blocos', () => {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id, displayName: 'Outra', createdAt: now, updatedAt: now })
      .run();
    const other = userCtx(id, 'req-outra-pessoa', env.clock.now);
    settings.patch(ctx, { quotes: { builtIn: false }, weather: { city: SAO_PAULO } });
    expect(settings.get(other).quotes).toEqual({ builtIn: true });
    expect(settings.get(other).weather).toEqual({ city: null });
    const stored = handle.db
      .select({ value: settingsTable.valueJson })
      .from(settingsTable)
      .where(and(eq(settingsTable.userId, ctx.userId), eq(settingsTable.key, 'weather')))
      .get();
    expect(stored?.value).toEqual({ city: SAO_PAULO });
  });
});
