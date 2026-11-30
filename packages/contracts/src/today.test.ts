import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  errorCodeSchema,
  focusMarkInputSchema,
  focusSchema,
  homeFinanceSchema,
  homeGoalsSchema,
  HOME_CARD_IDS,
  homeSettingsSchema,
  isActivityEntityType,
  journalDaySchema,
  journalDaySummarySchema,
  journalDayUpdateInputSchema,
  lifeAreaPanelSchema,
  MOODS,
  quoteCreateInputSchema,
  quoteOrderInputSchema,
  quoteSchema,
  quoteUpdateInputSchema,
  reviewCompleteInputSchema,
  reviewSummarySchema,
  REMINDER_SOURCES,
  reminderSourceSchema,
  searchHitSchema,
  searchQuerySchema,
  searchRecentCreateInputSchema,
  searchRecentListSchema,
  searchRecentSchema,
  settingsPatchSchema,
  settingsSchema,
  LIMITS,
  weekStartSchema,
  weeklyReviewSchema,
  WEATHER_CONDITIONS,
  weatherPlaceSchema,
  weatherSchema,
  yearSummarySchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';

describe('Início — cartões (2.1, 9.2)', () => {
  it('tem os quinze identificadores na ordem padrão da seção 1', () => {
    expect(HOME_CARD_IDS).toEqual([
      'capture',
      'journal',
      'agenda',
      'tasks',
      'focus',
      'habits',
      'finance',
      'goals',
      'projects',
      'people',
      'trip',
      'dream',
      'weather',
      'quote',
      'reminders',
    ]);
  });

  it('sem cartões guardados devolve o padrão inteiro visível na ordem da seção 1', () => {
    expect(homeSettingsSchema.parse({ cards: [] })).toEqual({
      cards: HOME_CARD_IDS.map((id) => ({ id, visible: true })),
    });
  });

  it('descarta identificador desconhecido guardado', () => {
    const parsed = homeSettingsSchema.parse({
      cards: [
        { id: 'capture', visible: false },
        { id: 'hologram', visible: true },
      ],
    });
    expect(parsed.cards.map((card) => card.id)).not.toContain('hologram');
    expect(parsed.cards[0]).toEqual({ id: 'capture', visible: false });
    expect(parsed.cards).toHaveLength(HOME_CARD_IDS.length);
  });

  it('acrescenta no fim, visível, o cartão que falta', () => {
    const parsed = homeSettingsSchema.parse({
      cards: [
        { id: 'quote', visible: false },
        { id: 'capture', visible: true },
      ],
    });
    expect(parsed.cards).toEqual([
      { id: 'quote', visible: false },
      { id: 'capture', visible: true },
      { id: 'journal', visible: true },
      { id: 'agenda', visible: true },
      { id: 'tasks', visible: true },
      { id: 'focus', visible: true },
      { id: 'habits', visible: true },
      { id: 'finance', visible: true },
      { id: 'goals', visible: true },
      { id: 'projects', visible: true },
      { id: 'people', visible: true },
      { id: 'trip', visible: true },
      { id: 'dream', visible: true },
      { id: 'weather', visible: true },
      { id: 'reminders', visible: true },
    ]);
  });

  it('mantém só a primeira ocorrência do cartão repetido', () => {
    const parsed = homeSettingsSchema.parse({
      cards: [
        { id: 'tasks', visible: false },
        { id: 'tasks', visible: true },
      ],
    });
    expect(parsed.cards.filter((card) => card.id === 'tasks')).toEqual([
      { id: 'tasks', visible: false },
    ]);
    expect(parsed.cards).toHaveLength(HOME_CARD_IDS.length);
  });
});

describe('diário — dia e humor (2.3–2.5, 9.2)', () => {
  it('aceita dia AAAA-MM-DD existente e recusa formato ou dia inexistente', () => {
    const base = { day: '2026-11-30', pageId: null, mood: null, starred: false, highlight: null };
    expect(journalDaySchema.safeParse(base).success).toBe(true);
    expect(journalDaySchema.safeParse({ ...base, day: '2026-02-30' }).success).toBe(false);
    expect(journalDaySchema.safeParse({ ...base, day: '30/11/2026' }).success).toBe(false);
  });

  it('humor só de 1 a 5 inteiro ou nulo', () => {
    expect(MOODS).toEqual([1, 2, 3, 4, 5]);
    const base = { day: '2026-11-30', pageId: null, starred: false, highlight: null };
    for (const mood of [1, 2, 3, 4, 5, null]) {
      expect(journalDaySchema.safeParse({ ...base, mood }).success).toBe(true);
    }
    for (const mood of [0, 6, 2.5, '3', -1]) {
      expect(journalDaySchema.safeParse({ ...base, mood }).success).toBe(false);
    }
  });

  it('destaque do dia aceita até 280 caracteres', () => {
    const base = { day: '2026-11-30', pageId: null, mood: null, starred: false };
    expect(journalDaySchema.safeParse({ ...base, highlight: '' }).success).toBe(true);
    expect(journalDaySchema.safeParse({ ...base, highlight: 'a'.repeat(280) }).success).toBe(true);
    expect(journalDaySchema.safeParse({ ...base, highlight: 'a'.repeat(281) }).success).toBe(false);
    expect(journalDaySchema.safeParse({ ...base, highlight: null }).success).toBe(true);
  });

  it('a atualização do dia aceita humor, estrela e destaque juntos', () => {
    expect(
      journalDayUpdateInputSchema.safeParse({ mood: 4, starred: true, highlight: 'Um dia bom' })
        .success,
    ).toBe(true);
    expect(journalDayUpdateInputSchema.safeParse({ mood: null }).success).toBe(true);
    expect(journalDayUpdateInputSchema.safeParse({ starred: false }).success).toBe(true);
    expect(journalDayUpdateInputSchema.safeParse({ mood: 0 }).success).toBe(false);
    expect(journalDayUpdateInputSchema.safeParse({ mood: 6 }).success).toBe(false);
    expect(journalDayUpdateInputSchema.safeParse({ highlight: 'a'.repeat(281) }).success).toBe(
      false,
    );
    expect(journalDayUpdateInputSchema.safeParse({ mood: 3, extra: true }).success).toBe(false);
  });

  it('o resumo do dia traz agenda, tarefas, hábitos, finanças, viagens e sonhos', () => {
    const summary = {
      day: '2026-11-30',
      events: [],
      tasksDone: [{ id: ID, title: 'Pagar conta' }],
      habitsDone: [{ id: ID, title: 'Ler' }],
      finance: {
        totalCents: 12_345,
        topExpenses: [
          {
            transactionId: ID,
            day: '2026-11-30',
            description: 'Mercado',
            amountCents: 12_345,
            categoryId: null,
            accountId: ID,
          },
        ],
      },
      trips: [{ id: ID, name: 'Lisboa', kind: 'start' }],
      dreams: [{ id: ID, title: 'Casa de pedra' }],
    };
    expect(journalDaySummarySchema.safeParse(summary).success).toBe(true);
    expect(journalDaySummarySchema.safeParse({ ...summary, day: '2026-02-30' }).success).toBe(
      false,
    );
    expect(
      journalDaySummarySchema.safeParse({
        ...summary,
        finance: { totalCents: -1, topExpenses: [] },
      }).success,
    ).toBe(false);
    expect(
      journalDaySummarySchema.safeParse({
        ...summary,
        trips: [{ id: ID, name: 'Lisboa', kind: 'middle' }],
      }).success,
    ).toBe(false);
  });
});

describe('revisão semanal (2.6, 9.2)', () => {
  it('weekStart só aceita segunda-feira', () => {
    expect(weekStartSchema.safeParse('2026-11-30').success).toBe(true);
    expect(weekStartSchema.safeParse('2026-11-23').success).toBe(true);
    expect(weekStartSchema.safeParse('2026-11-29').success).toBe(false);
    expect(weekStartSchema.safeParse('2026-12-01').success).toBe(false);
    expect(weekStartSchema.safeParse('2026-11-30T00:00').success).toBe(false);
  });

  it('a revisão guarda status, respostas, destaque e a cópia do dia', () => {
    const review = {
      weekStart: '2026-11-23',
      status: 'done',
      pageId: ID,
      answers: { good: 'Foi bom', highlight: 'O melhor' },
      highlight: 'O melhor',
      completedAt: 1_800_000_000_000,
      revision: 1,
    };
    expect(weeklyReviewSchema.safeParse(review).success).toBe(true);
    expect(weeklyReviewSchema.safeParse({ ...review, status: 'pending' }).success).toBe(false);
    expect(weeklyReviewSchema.safeParse({ ...review, weekStart: '2026-11-29' }).success).toBe(
      false,
    );
    expect(
      weeklyReviewSchema.safeParse({
        ...review,
        answers: { good: 'a'.repeat(10_001) },
      }).success,
    ).toBe(false);
    expect(weeklyReviewSchema.safeParse({ ...review, highlight: 'a'.repeat(501) }).success).toBe(
      false,
    );
    expect(
      weeklyReviewSchema.safeParse({
        weekStart: '2026-11-23',
        status: 'skipped',
        pageId: null,
        answers: {},
        highlight: null,
        completedAt: null,
        revision: 1,
      }).success,
    ).toBe(true);
  });

  it('concluir a revisão recebe respostas e as escolhas de foco', () => {
    expect(reviewCompleteInputSchema.safeParse({ answers: {} }).success).toBe(true);
    expect(
      reviewCompleteInputSchema.safeParse({
        answers: { good: 'Foi bom' },
        keepFocus: [ID],
        newFocus: [ID],
      }).success,
    ).toBe(true);
    expect(
      reviewCompleteInputSchema.safeParse({ answers: { good: 'a'.repeat(10_001) } }).success,
    ).toBe(false);
    expect(
      reviewCompleteInputSchema.safeParse({ answers: {}, keepFocus: ['não-é-id'] }).success,
    ).toBe(false);
    expect(reviewCompleteInputSchema.safeParse({ answers: {}, extra: true }).success).toBe(false);
  });
});

describe('foco da semana (2.7, 9.2)', () => {
  const baseFocus = {
    id: ID,
    title: 'Revisar contrato',
    dueAt: null,
    dueDate: null,
    priority: 'none',
    status: 'open',
    completedAt: null,
    rrule: null,
    estimateMinutes: null,
    parentId: null,
    position: 0,
    pageId: null,
    lifeAreaId: null,
    projectId: null,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
    weekStart: '2026-11-30',
  };

  it('traz o papel do usuário no projeto, ou nulo na tarefa sem projeto', () => {
    expect(focusSchema.safeParse({ ...baseFocus, myRole: 'viewer' }).success).toBe(true);
    expect(focusSchema.safeParse({ ...baseFocus, myRole: 'editor' }).success).toBe(true);
    expect(focusSchema.safeParse({ ...baseFocus, myRole: 'owner' }).success).toBe(true);
    expect(focusSchema.safeParse({ ...baseFocus, myRole: null }).success).toBe(true);
    expect(focusSchema.safeParse({ ...baseFocus, myRole: 'reader' }).success).toBe(false);
    expect(focusSchema.safeParse(baseFocus).success).toBe(false);
  });

  it('liga uma tarefa a uma semana que começa na segunda', () => {
    const focus = { ...baseFocus, myRole: null };
    expect(focusSchema.safeParse(focus).success).toBe(true);
    expect(focusSchema.safeParse({ ...focus, weekStart: '2026-11-29' }).success).toBe(false);
    expect(focusSchema.safeParse({ ...focus, status: 'pending' }).success).toBe(false);
  });

  it('marcar o foco exige a segunda-feira da semana', () => {
    expect(focusMarkInputSchema.safeParse({ weekStart: '2026-11-30' }).success).toBe(true);
    expect(focusMarkInputSchema.safeParse({ weekStart: '2026-11-29' }).success).toBe(false);
    expect(focusMarkInputSchema.safeParse({ weekStart: '2026-11-30', extra: 1 }).success).toBe(
      false,
    );
  });
});

describe('resumo da revisão (2.6, 9.2)', () => {
  const summary = {
    weekStart: '2026-11-23',
    weekEnd: '2026-11-29',
    numbers: {
      tasksDone: 4,
      tasksOverdue: 1,
      habitMarks: 12,
      habitExpected: 14,
      events: 3,
      moodAverage: 3.5,
    },
    mood: [3, 4, null, 2, 5, 4, null],
    money: {
      weekSpentCents: 50_000,
      monthSpentCents: 210_000,
      monthBudgetCents: 300_000,
      topExpenses: [
        {
          transactionId: ID,
          day: '2026-11-25',
          description: 'Mercado',
          amountCents: 30_000,
          categoryId: null,
          accountId: ID,
        },
      ],
    },
    goals: [{ id: ID, title: 'Correr 100 km', percent: 40 }],
    dreams: [{ id: ID, title: 'Casa de pedra', status: 'on_the_way' }],
    trips: [{ id: ID, name: 'Lisboa', moment: 'started' }],
    focusLeft: [],
    previous: null,
  };

  it('traz os números, o humor de sete dias, o dinheiro e as listas do passo 3', () => {
    expect(reviewSummarySchema.safeParse(summary).success).toBe(true);
    expect(reviewSummarySchema.safeParse({ ...summary, mood: [1, 2, 3] }).success).toBe(false);
    expect(reviewSummarySchema.safeParse({ ...summary, mood: [0, 1, 2, 3, 4, 5, 5] }).success).toBe(
      false,
    );
    expect(
      reviewSummarySchema.safeParse({ ...summary, trips: [{ id: ID, name: 'X', moment: 'far' }] })
        .success,
    ).toBe(false);
  });

  it('sem dado na semana anterior a comparação é nula', () => {
    expect(reviewSummarySchema.safeParse({ ...summary, previous: null }).success).toBe(true);
  });

  it('traz os cinco números da semana anterior', () => {
    const previous = {
      tasksDone: 3,
      tasksOverdue: 2,
      habitMarks: 9,
      events: 1,
      weekSpentCents: 12_500,
    };
    const parsed = reviewSummarySchema.safeParse({ ...summary, previous });
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.previous).toEqual(previous);
  });

  it('recusa o resumo sem a comparação', () => {
    const withoutPrevious = Object.fromEntries(
      Object.entries(summary).filter(([key]) => key !== 'previous'),
    );
    expect(reviewSummarySchema.safeParse(withoutPrevious).success).toBe(false);
  });

  it('recusa número negativo na comparação', () => {
    const previous = {
      tasksDone: 3,
      tasksOverdue: 2,
      habitMarks: 9,
      events: 1,
      weekSpentCents: -1,
    };
    expect(reviewSummarySchema.safeParse({ ...summary, previous }).success).toBe(false);
  });
});

describe('Meu ano (2.8, 9.2)', () => {
  const yearSummary = {
    year: 2026,
    from: '2026-01-01',
    to: '2026-11-30',
    areas: [
      {
        lifeAreaId: ID,
        lifeAreaName: 'Saúde',
        tasksDone: 10,
        goalsDone: 2,
        habitDays: 120,
        dreamsRealized: 1,
        tripsDone: 1,
        projectsClosed: 3,
        wheelAverage: 7.5,
      },
    ],
    dreams: [{ id: ID, title: 'Casa de pedra', day: '2026-03-04', imageFileId: null }],
    trips: [
      { id: ID, name: 'Lisboa', startDay: '2026-04-01', endDay: '2026-04-10', coverFileId: null },
    ],
    goals: [{ id: ID, title: 'Correr 100 km', day: '2026-06-01' }],
    habitStreaks: [{ habitId: ID, title: 'Ler', days: 30 }],
    finance: {
      incomeCents: 500_000,
      expenseCents: 300_000,
      balanceCents: 200_000,
      topCategories: [{ categoryId: ID, name: 'Mercado', amountCents: 120_000 }],
    },
    mood: {
      monthly: [null, 3, 4, 3.5, 4, 5, 4, 3, 4, 4, 5, null],
      distribution: [
        { mood: 1, count: 0 },
        { mood: 2, count: 2 },
        { mood: 3, count: 10 },
        { mood: 4, count: 20 },
        { mood: 5, count: 5 },
      ],
    },
    notes: { written: 40, journalDays: 200, reviews: 45 },
    highlights: [{ day: '2026-03-04', text: 'Uma caminhada longa' }],
  };

  it('reúne áreas, listas e finanças do ano', () => {
    expect(yearSummarySchema.safeParse(yearSummary).success).toBe(true);
    expect(yearSummarySchema.safeParse({ ...yearSummary, year: 1999 }).success).toBe(false);
    expect(
      yearSummarySchema.safeParse({
        ...yearSummary,
        areas: [{ ...yearSummary.areas[0], tasksDone: -1 }],
      }).success,
    ).toBe(false);
    expect(
      yearSummarySchema.safeParse({
        ...yearSummary,
        habitStreaks: [
          { habitId: ID, title: 'A', days: 1 },
          { habitId: ID, title: 'B', days: 2 },
          { habitId: ID, title: 'C', days: 3 },
          { habitId: ID, title: 'D', days: 4 },
        ],
      }).success,
    ).toBe(false);
  });

  it('humor mensal tem doze pontos e a distribuição cobre a escala 1–5', () => {
    expect(
      yearSummarySchema.safeParse({
        ...yearSummary,
        mood: { ...yearSummary.mood, monthly: [1, 2, 3] },
      }).success,
    ).toBe(false);
    expect(
      yearSummarySchema.safeParse({
        ...yearSummary,
        mood: {
          ...yearSummary.mood,
          distribution: yearSummary.mood.distribution.slice(0, 4),
        },
      }).success,
    ).toBe(false);
  });
});

describe('painel por área (2.9, 9.2)', () => {
  const task = {
    id: ID,
    title: 'Tarefa da área',
    dueAt: null,
    dueDate: null,
    priority: 'none',
    status: 'open',
    completedAt: null,
    rrule: null,
    estimateMinutes: null,
    parentId: null,
    position: 0,
    pageId: null,
    lifeAreaId: ID,
    projectId: null,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
  };
  const panel = {
    area: {
      id: ID,
      name: 'Saúde',
      color: null,
      icon: null,
      position: 0,
      createdAt: 1,
      updatedAt: 1,
    },
    projects: [{ id: ID, name: 'Projeto', status: 'Em andamento', percent: 40 }],
    tasks: { items: [task], doneLast30: 3 },
    goals: [{ id: ID, title: 'Correr 100 km', percent: 40, status: 'on_track' }],
    habits: [{ id: ID, title: 'Ler', icon: null }],
    dreams: [{ id: ID, title: 'Casa de pedra', status: 'dreaming' }],
    trips: [{ id: ID, name: 'Lisboa', status: 'booked' }],
    people: [{ id: ID, name: 'Ana', nickname: null, photoFileId: null }],
    notes: [{ id: ID, title: 'Nota ligada', updatedAt: 1 }],
    wheel: [{ month: '2026-11', score: 7 }],
  };

  it('traz os itens da área, as notas ligadas e a roda de doze meses', () => {
    expect(lifeAreaPanelSchema.safeParse(panel).success).toBe(true);
    expect(
      lifeAreaPanelSchema.safeParse({ ...panel, area: { ...panel.area, id: 'x' } }).success,
    ).toBe(false);
    expect(
      lifeAreaPanelSchema.safeParse({ ...panel, tasks: { ...panel.tasks, doneLast30: -1 } })
        .success,
    ).toBe(false);
    expect(
      lifeAreaPanelSchema.safeParse({ ...panel, wheel: [{ month: '2026-13', score: 7 }] }).success,
    ).toBe(false);
  });

  it('limita as tarefas abertas a 20 e as notas a 20', () => {
    expect(
      lifeAreaPanelSchema.safeParse({
        ...panel,
        tasks: { items: Array.from({ length: 21 }, () => task), doneLast30: 0 },
      }).success,
    ).toBe(false);
    expect(
      lifeAreaPanelSchema.safeParse({
        ...panel,
        notes: Array.from({ length: 21 }, () => panel.notes[0]),
      }).success,
    ).toBe(false);
  });
});

describe('busca — filtros e recentes (2.10, 9.2)', () => {
  it('aceita área e intervalo de dias com from antes de to', () => {
    const base = { q: 'casa' };
    expect(searchQuerySchema.safeParse({ ...base, lifeAreaId: ID }).success).toBe(true);
    expect(
      searchQuerySchema.safeParse({ ...base, from: '2026-01-01', to: '2026-12-31' }).success,
    ).toBe(true);
    expect(
      searchQuerySchema.safeParse({ ...base, from: '2026-12-31', to: '2026-01-01' }).success,
    ).toBe(false);
    expect(searchQuerySchema.safeParse({ ...base, from: '2026-02-30' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ ...base, from: 'x' }).success).toBe(false);
  });

  it('escopo aceita all, personal ou o id da cúpula', () => {
    expect(searchQuerySchema.safeParse({ q: 'casa', scope: 'all' }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'casa', scope: 'personal' }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'casa', scope: ID }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'casa', scope: 'team' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: 'casa' }).success).toBe(true);
  });

  it('o resultado de página marca diário, revisão ou nada', () => {
    const hit = {
      entityType: 'page',
      entityId: ID,
      title: 'Diário: 30 de novembro de 2026',
      snippet: 'Hoje',
    };
    expect(searchHitSchema.parse(hit).special).toBeNull();
    expect(searchHitSchema.parse({ ...hit, special: 'journal' }).special).toBe('journal');
    expect(searchHitSchema.parse({ ...hit, special: 'review' }).special).toBe('review');
    expect(searchHitSchema.safeParse({ ...hit, special: 'note' }).success).toBe(false);
  });

  it('a busca recente guarda id, texto e quando foi usada', () => {
    const recent = { id: ID, query: 'casa', usedAt: 1 };
    expect(searchRecentSchema.safeParse(recent).success).toBe(true);
    expect(searchRecentSchema.safeParse({ ...recent, query: '' }).success).toBe(false);
    expect(searchRecentSchema.safeParse({ ...recent, usedAt: -1 }).success).toBe(false);
    expect(searchRecentCreateInputSchema.safeParse({ query: '  casa  ' }).success).toBe(true);
    expect(searchRecentCreateInputSchema.safeParse({ query: 'a'.repeat(201) }).success).toBe(false);
  });

  it('a lista de recentes tem no máximo 10', () => {
    const item = { id: ID, query: 'casa', usedAt: 1 };
    expect(searchRecentListSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(
      searchRecentListSchema.safeParse({ items: Array.from({ length: 11 }, () => item) }).success,
    ).toBe(false);
  });
});

describe('clima (2.13, 9.2)', () => {
  const city = {
    name: 'Lisboa',
    admin: 'Lisboa',
    country: 'Portugal',
    latitude: 38.72,
    longitude: -9.14,
    timeZone: 'Europe/Lisbon',
  };

  it('tem as nove condições fechadas da 2.13', () => {
    expect(WEATHER_CONDITIONS).toEqual([
      'clear',
      'partly_cloudy',
      'cloudy',
      'fog',
      'drizzle',
      'rain',
      'snow',
      'showers',
      'thunderstorm',
    ]);
  });

  it('a previsão traz agora, os dias, stale e fetchedAt', () => {
    const weather = {
      city,
      current: { temperatureC: 18.5, condition: 'clear' },
      days: [{ day: '2026-11-30', condition: 'rain', minC: 12, maxC: 18 }],
      stale: true,
      fetchedAt: 1,
    };
    expect(weatherSchema.parse(weather).stale).toBe(true);
    expect(weatherSchema.parse(weather).fetchedAt).toBe(1);
    expect(weatherSchema.safeParse({ ...weather, stale: 'não' }).success).toBe(false);
    expect(weatherSchema.safeParse({ ...weather, fetchedAt: undefined }).success).toBe(false);
    expect(
      weatherSchema.safeParse({
        ...weather,
        current: { temperatureC: 18.5, condition: 'hail' },
      }).success,
    ).toBe(false);
    expect(
      weatherSchema.safeParse({
        ...weather,
        days: Array.from({ length: 5 }, () => weather.days[0]),
      }).success,
    ).toBe(false);
  });

  it('o lugar do clima valida coordenadas e fuso', () => {
    expect(weatherPlaceSchema.safeParse(city).success).toBe(true);
    expect(weatherPlaceSchema.safeParse({ ...city, admin: null }).success).toBe(true);
    expect(weatherPlaceSchema.safeParse({ ...city, latitude: 91 }).success).toBe(false);
    expect(weatherPlaceSchema.safeParse({ ...city, longitude: -181 }).success).toBe(false);
    expect(weatherPlaceSchema.safeParse({ ...city, timeZone: 'Foo/Bar' }).success).toBe(false);
  });
});

describe('frases (2.14, 9.2)', () => {
  const quote = { id: ID, text: 'A vida é breve', author: 'Sêneca', position: 0 };

  it('a frase guarda texto, autor opcional e posição', () => {
    expect(quoteSchema.safeParse(quote).success).toBe(true);
    expect(quoteSchema.safeParse({ ...quote, author: null }).success).toBe(true);
    expect(quoteSchema.safeParse({ ...quote, text: 'a'.repeat(501) }).success).toBe(false);
    expect(quoteSchema.safeParse({ ...quote, author: 'a'.repeat(121) }).success).toBe(false);
    expect(quoteSchema.safeParse({ ...quote, position: -1 }).success).toBe(false);
  });

  it('a frase própria exige texto até 500 e autor até 120', () => {
    expect(quoteCreateInputSchema.safeParse({ text: 'A vida é breve' }).success).toBe(true);
    expect(
      quoteCreateInputSchema.safeParse({ text: 'A vida é breve', author: 'Sêneca' }).success,
    ).toBe(true);
    expect(quoteCreateInputSchema.safeParse({ text: '' }).success).toBe(false);
    expect(quoteCreateInputSchema.safeParse({ text: 'a'.repeat(501) }).success).toBe(false);
    expect(quoteCreateInputSchema.safeParse({ text: 'a', author: 'b'.repeat(121) }).success).toBe(
      false,
    );
    expect(quoteUpdateInputSchema.safeParse({ text: 'Nova' }).success).toBe(true);
    expect(quoteUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(
      quoteOrderInputSchema.safeParse({ ids: [ID, '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60'] })
        .success,
    ).toBe(true);
    expect(quoteOrderInputSchema.safeParse({ ids: [ID, ID] }).success).toBe(false);
  });
});

describe('Início — leituras dos cartões (2.2, 3.2, 5.3)', () => {
  const budgetItem = {
    categoryId: ID,
    categoryName: 'Mercado',
    budgetCents: 450_000,
    defaultCents: 450_000,
    monthCents: null,
    spentCents: 324_000,
    percent: 72,
    thresholdReached: null,
  };
  const bill = {
    day: '2026-11-30',
    description: 'Internet',
    amountCents: 12_000,
    accountId: ID,
    kind: 'expense',
  };
  const finance = {
    month: '2026-11',
    spentCents: 464_000,
    budgetCents: 850_000,
    categories: [budgetItem],
    upcoming: [bill],
  };
  const goal = {
    id: ID,
    title: 'Ler 600 páginas',
    description: null,
    lifeAreaId: null,
    kind: 'numeric',
    unit: 'páginas',
    startValue: 0,
    targetValue: 600,
    source: 'manual',
    habitId: null,
    habitMetric: null,
    financeMetric: null,
    financeAccountIds: [],
    projectId: null,
    projectRemoved: false,
    projectCancelled: false,
    startDay: '2026-01-01',
    dueDay: '2026-03-31',
    completedAt: null,
    archivedAt: null,
    pageId: null,
    position: 0,
    revision: 1,
    habitRemoved: false,
    financeAccountWarning: false,
    createdAt: 1,
    updatedAt: 1,
    progress: { currentValue: 120, percent: 20, status: 'on_track' },
  };

  it('as finanças do mês trazem gasto, orçamento, até 3 categorias e até 3 vencimentos', () => {
    expect(homeFinanceSchema.parse(finance)).toEqual(finance);
    expect(
      homeFinanceSchema.safeParse({
        ...finance,
        categories: Array.from({ length: 4 }, () => budgetItem),
      }).success,
    ).toBe(false);
    expect(
      homeFinanceSchema.safeParse({
        ...finance,
        upcoming: Array.from({ length: 4 }, () => bill),
      }).success,
    ).toBe(false);
  });

  it('as finanças do mês recusam mês e valores inválidos', () => {
    expect(homeFinanceSchema.safeParse({ ...finance, month: '2026-13' }).success).toBe(false);
    expect(homeFinanceSchema.safeParse({ ...finance, spentCents: -1 }).success).toBe(false);
    expect(homeFinanceSchema.safeParse({ ...finance, budgetCents: -1 }).success).toBe(false);
    expect(homeFinanceSchema.safeParse({ ...finance, upcoming: undefined }).success).toBe(false);
  });

  it('as metas do cartão usam a lista de metas com o teto', () => {
    expect(homeGoalsSchema.parse({ items: [goal] })).toMatchObject({ items: [{ id: ID }] });
    expect(homeGoalsSchema.safeParse({ items: [] }).success).toBe(true);
    expect(
      homeGoalsSchema.safeParse({ items: Array.from({ length: LIMITS.goals + 1 }, () => goal) })
        .success,
    ).toBe(false);
    expect(homeGoalsSchema.safeParse({}).success).toBe(false);
  });
});

describe('Ajustes da fase 10 (3.2, 9.2)', () => {
  it('o lembrete do diário começa desligado às 21:00', () => {
    expect(DEFAULT_SETTINGS.journal).toEqual({ reminder: { enabled: false, time: '21:00' } });
  });

  it('o lembrete da revisão começa ligado no domingo às 18:00', () => {
    expect(DEFAULT_SETTINGS.review.reminder).toEqual({
      enabled: true,
      weekday: 0,
      time: '18:00',
    });
  });

  it('as frases embutidas começam ligadas', () => {
    expect(DEFAULT_SETTINGS.quotes).toEqual({ builtIn: true });
  });

  it('o clima começa sem cidade', () => {
    expect(DEFAULT_SETTINGS.weather).toEqual({ city: null });
  });

  it('a Início padrão tem os quinze cartões visíveis na ordem da seção 1', () => {
    expect(DEFAULT_SETTINGS.home.cards).toEqual(HOME_CARD_IDS.map((id) => ({ id, visible: true })));
  });

  it('um settings antigo sem os blocos novos continua válido e recebe os padrões', () => {
    const legacy = {
      theme: DEFAULT_SETTINGS.theme,
      density: DEFAULT_SETTINGS.density,
      locale: DEFAULT_SETTINGS.locale,
      autoLockMinutes: DEFAULT_SETTINGS.autoLockMinutes,
      backup: DEFAULT_SETTINGS.backup,
      calendar: DEFAULT_SETTINGS.calendar,
      online: DEFAULT_SETTINGS.online,
      dreams: DEFAULT_SETTINGS.dreams,
    };
    const parsed = settingsSchema.parse(legacy);
    expect(parsed.home).toEqual(DEFAULT_SETTINGS.home);
    expect(parsed.journal).toEqual(DEFAULT_SETTINGS.journal);
    expect(parsed.review).toEqual(DEFAULT_SETTINGS.review);
    expect(parsed.quotes).toEqual(DEFAULT_SETTINGS.quotes);
    expect(parsed.weather).toEqual(DEFAULT_SETTINGS.weather);
  });

  it('as perguntas da revisão são quatro por padrão e a de destaque é obrigatória', () => {
    expect(DEFAULT_SETTINGS.review.questions).toHaveLength(4);
    expect(DEFAULT_SETTINGS.review.questions.map((question) => question.id)).toContain('highlight');
    expect(DEFAULT_SETTINGS.review.questions.map((question) => question.text)).toEqual([
      'O que foi bom?',
      'O que travou?',
      'Aprendizado',
      'Destaque da semana',
    ]);
  });

  it('as perguntas vão de 1 a 8, cada uma até 120, e sem a de destaque é recusado', () => {
    const question = (id: string, text = 'Pergunta') => ({ id, text });
    expect(
      settingsPatchSchema.safeParse({ review: { questions: [question('good', 'O que foi bom?')] } })
        .success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({
        review: { questions: [question('highlight', 'Destaque da semana')] },
      }).success,
    ).toBe(true);
    expect(
      settingsPatchSchema.safeParse({
        review: {
          questions: [
            question('one'),
            question('two'),
            question('three'),
            question('four'),
            question('five'),
            question('six'),
            question('seven'),
            question('highlight'),
          ],
        },
      }).success,
    ).toBe(true);
    expect(
      settingsPatchSchema.safeParse({
        review: {
          questions: [
            question('one'),
            question('two'),
            question('three'),
            question('four'),
            question('five'),
            question('six'),
            question('seven'),
            question('eight'),
            question('highlight'),
          ],
        },
      }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({
        review: { questions: [question('highlight', 'a'.repeat(121))] },
      }).success,
    ).toBe(false);
  });

  it('o patch aceita os cinco blocos novos', () => {
    expect(
      settingsPatchSchema.safeParse({
        home: { cards: [{ id: 'capture', visible: false }] },
        journal: { reminder: { enabled: true, time: '20:30' } },
        review: { reminder: { enabled: false, weekday: 3, time: '09:00' } },
        quotes: { builtIn: false },
        weather: {
          city: {
            name: 'Lisboa',
            admin: 'Lisboa',
            country: 'Portugal',
            latitude: 38.72,
            longitude: -9.14,
            timeZone: 'Europe/Lisbon',
          },
        },
      }).success,
    ).toBe(true);
    expect(settingsPatchSchema.safeParse({ journal: { extra: true } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ quotes: { builtIn: 'sim' } }).success).toBe(false);
  });
});

describe('sino, atividade, erros e tetos (2.12, 3.2, 5.6, 9.2)', () => {
  it('o sino ganha as fontes journal_daily e weekly_review', () => {
    expect(REMINDER_SOURCES).toContain('journal_daily');
    expect(REMINDER_SOURCES).toContain('weekly_review');
    expect(reminderSourceSchema.safeParse('journal_daily').success).toBe(true);
    expect(reminderSourceSchema.safeParse('weekly_review').success).toBe(true);
  });

  it('o histórico ganha as seis ações novas', () => {
    for (const entityType of [
      'journal_open',
      'journal_star',
      'review_complete',
      'review_skip',
      'task_focus',
      'task_unfocus',
    ]) {
      expect(isActivityEntityType(entityType)).toBe(true);
    }
  });

  it('os códigos de dia futuro, semana e foco respondem 400', () => {
    for (const code of [
      'journal_future_day',
      'review_invalid_week',
      'review_future_week',
      'focus_limit',
      'focus_task_closed',
    ]) {
      expect(ERROR_CODES).toContain(code);
      expect(errorCodeSchema.safeParse(code).success).toBe(true);
      expect(ERROR_HTTP_STATUS).toHaveProperty(code, 400);
    }
    expect(ERROR_HTTP_STATUS).toHaveProperty('special_page_personal', 400);
  });

  it('online_disabled responde 503 e external_unavailable responde 502', () => {
    expect(ERROR_CODES).toContain('online_disabled');
    expect(ERROR_CODES).toContain('external_unavailable');
    expect(ERROR_HTTP_STATUS).toHaveProperty('online_disabled', 503);
    expect(ERROR_HTTP_STATUS).toHaveProperty('external_unavailable', 502);
  });

  it.each([
    ['focusPerWeek', 50],
    ['quotes', 500],
    ['quoteText', 500],
    ['quoteAuthor', 120],
    ['journalHighlight', 280],
    ['reviewHighlight', 500],
    ['reviewQuestions', 8],
    ['reviewQuestion', 120],
    ['reviewAnswer', 10_000],
    ['searchRecents', 10],
  ])('o teto %s vale %i', (key, value) => {
    expect(LIMITS[key as keyof typeof LIMITS]).toBe(value);
  });
});
