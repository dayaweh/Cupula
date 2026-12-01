import { describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_ENTITY_TYPES,
  activityListQuerySchema,
  calendarSettingsSchema,
  changePasswordInputSchema,
  cursorQuerySchema,
  daySchema,
  DEFAULT_SETTINGS,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  errorEnvelopeSchema,
  idParamsSchema,
  idSchema,
  lifeAreaCreateInputSchema,
  LIMITS,
  linkCreateInputSchema,
  loginInputSchema,
  MAX_PASSWORD_INPUT_LENGTH,
  notificationListQuerySchema,
  reminderCreateInputSchema,
  reminderListQuerySchema,
  REMINDER_SOURCES,
  reminderSchema,
  reminderSourceSchema,
  reminderUpdateInputSchema,
  searchQuerySchema,
  setTaggingsInputSchema,
  settingsPatchSchema,
  settingsSchema,
  setupInputSchema,
  tagCreateInputSchema,
  tagUpdateInputSchema,
  timeOfDaySchema,
  timestampSchema,
  isActivityEntityType,
} from './index.ts';
import { FIXED_NOW } from '../../../test-support/clock.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

describe('ids', () => {
  it('aceita UUID em minúsculas', () => {
    expect(idSchema.safeParse(ID).success).toBe(true);
  });

  it.each([
    '',
    'abc',
    ID.toUpperCase(),
    `${ID} `,
    `../${ID}`,
    ID.replaceAll('-', ''),
    `${ID}\u0000`,
    123,
    null,
  ])('recusa id inválido: %j', (value) => {
    expect(idSchema.safeParse(value).success).toBe(false);
  });

  it('recusa parâmetro de rota com campo extra', () => {
    expect(idParamsSchema.safeParse({ id: ID }).success).toBe(true);
    expect(idParamsSchema.safeParse({ id: ID, other: 1 }).success).toBe(false);
  });
});

describe('objetos de entrada são estritos', () => {
  it.each([
    ['setup', setupInputSchema, { password: 'uma senha qualquer' }],
    ['login', loginInputSchema, { password: 'uma senha qualquer' }],
    ['troca de senha', changePasswordInputSchema, { currentPassword: 'a', newPassword: 'b' }],
    ['tag', tagCreateInputSchema, { name: 'Casa' }],
    ['tag (patch)', tagUpdateInputSchema, { name: 'Casa' }],
    ['taggings', setTaggingsInputSchema, { entityType: 'reminder', entityId: ID, tagIds: [] }],
    ['área', lifeAreaCreateInputSchema, { name: 'Saúde' }],
    ['lembrete', reminderCreateInputSchema, { title: 'Pagar conta', dueAt: 1 }],
    ['lembrete (patch)', reminderUpdateInputSchema, { status: 'done' }],
    [
      'vínculo',
      linkCreateInputSchema,
      { sourceType: 'tag', sourceId: ID, targetType: 'tag', targetId: OTHER_ID },
    ],
    ['settings (patch)', settingsPatchSchema, { theme: 'dark' }],
    ['busca', searchQuerySchema, { q: 'café' }],
    ['atividade', activityListQuerySchema, {}],
    ['paginação', cursorQuerySchema, {}],
    ['notificações', notificationListQuerySchema, {}],
  ] as const)('%s: aceita o válido e recusa campo extra', (_name, schema, valid) => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, isAdmin: true }).success).toBe(false);
  });

  it('recusa campo extra dentro de settings.backup', () => {
    expect(settingsPatchSchema.safeParse({ backup: { keep: 3 } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ backup: { keep: 3, path: 'x' } }).success).toBe(false);
  });
});

describe('limites de tamanho', () => {
  it('senha: só teto, sem política', () => {
    expect(loginInputSchema.safeParse({ password: 'a' }).success).toBe(true);
    expect(loginInputSchema.safeParse({ password: '' }).success).toBe(false);
    expect(
      loginInputSchema.safeParse({ password: 'a'.repeat(MAX_PASSWORD_INPUT_LENGTH) }).success,
    ).toBe(true);
    expect(
      loginInputSchema.safeParse({ password: 'a'.repeat(MAX_PASSWORD_INPUT_LENGTH + 1) }).success,
    ).toBe(false);
  });

  it('nome de tag: tira espaços, recusa vazio, longo e com controle', () => {
    expect(tagCreateInputSchema.parse({ name: '  Casa  ' }).name).toBe('Casa');
    expect(tagCreateInputSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(tagCreateInputSchema.safeParse({ name: 'a'.repeat(64) }).success).toBe(true);
    expect(tagCreateInputSchema.safeParse({ name: 'a'.repeat(65) }).success).toBe(false);
    expect(tagCreateInputSchema.safeParse({ name: 'a\u0000b' }).success).toBe(false);
    expect(tagCreateInputSchema.safeParse({ name: 'a\nb' }).success).toBe(false);
  });

  it('cor precisa ser #RRGGBB', () => {
    expect(tagCreateInputSchema.safeParse({ name: 'a', color: '#12abEF' }).success).toBe(true);
    expect(tagCreateInputSchema.safeParse({ name: 'a', color: 'red' }).success).toBe(false);
    expect(tagCreateInputSchema.safeParse({ name: 'a', color: 'url(javascript:1)' }).success).toBe(
      false,
    );
  });

  it('título de lembrete e nome de área têm teto', () => {
    expect(
      reminderCreateInputSchema.safeParse({ title: 'a'.repeat(LIMITS.title + 1), dueAt: 1 })
        .success,
    ).toBe(false);
    expect(lifeAreaCreateInputSchema.safeParse({ name: 'a'.repeat(LIMITS.name + 1) }).success).toBe(
      false,
    );
  });

  it('consulta de busca tem teto e limite de resultados', () => {
    expect(searchQuerySchema.safeParse({ q: 'a'.repeat(LIMITS.searchQuery) }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: 'a'.repeat(LIMITS.searchQuery + 1) }).success).toBe(
      false,
    );
    expect(searchQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: 'a', limit: 1000 }).success).toBe(false);
  });

  it('lista de tags por entidade tem teto', () => {
    const tagIds = Array.from({ length: LIMITS.tagIdsPerEntity + 1 }, () => ID);
    expect(
      setTaggingsInputSchema.safeParse({ entityType: 'reminder', entityId: ID, tagIds }).success,
    ).toBe(false);
  });

  it('metadados de vínculo têm teto', () => {
    const base = { sourceType: 'tag', sourceId: ID, targetType: 'tag', targetId: OTHER_ID };
    const meta = Object.fromEntries(
      Array.from({ length: 20 }, (_, index) => [`k${index}`, 'x'.repeat(400)]),
    );
    expect(linkCreateInputSchema.safeParse({ ...base, meta: { note: 'ok' } }).success).toBe(true);
    expect(linkCreateInputSchema.safeParse({ ...base, meta }).success).toBe(false);
  });
});

describe('query string', () => {
  it('converte limite em número e aplica o padrão', () => {
    expect(cursorQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(cursorQuerySchema.parse({ limit: '10' })).toEqual({ limit: 10 });
    expect(cursorQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(cursorQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(cursorQuerySchema.safeParse({ limit: 'abc' }).success).toBe(false);
  });

  it('busca aceita tipos separados por vírgula e valida cada um', () => {
    expect(searchQuerySchema.parse({ q: ' café ', entityTypes: 'reminder,file' })).toEqual({
      q: 'café',
      limit: 20,
      entityTypes: ['reminder', 'file'],
    });
    expect(searchQuerySchema.safeParse({ q: 'x', entityTypes: 'Reminder;drop' }).success).toBe(
      false,
    );
  });

  it('notificações: unreadOnly vem como texto', () => {
    expect(notificationListQuerySchema.parse({ unreadOnly: 'true' }).unreadOnly).toBe(true);
    expect(notificationListQuerySchema.parse({}).unreadOnly).toBe(false);
    expect(notificationListQuerySchema.safeParse({ unreadOnly: 'sim' }).success).toBe(false);
  });
});

describe('datas', () => {
  it('instante é inteiro em milissegundos', () => {
    expect(timestampSchema.safeParse(1_700_000_000_000).success).toBe(true);
    expect(timestampSchema.safeParse(1.5).success).toBe(false);
    expect(timestampSchema.safeParse(-1).success).toBe(false);
    expect(timestampSchema.safeParse('2026-01-01').success).toBe(false);
  });

  it('dia é AAAA-MM-DD e precisa existir', () => {
    expect(daySchema.safeParse('2026-02-28').success).toBe(true);
    expect(daySchema.safeParse('2026-02-30').success).toBe(false);
    expect(daySchema.safeParse('28/02/2026').success).toBe(false);
  });

  it('hora do dia é HH:MM', () => {
    expect(timeOfDaySchema.safeParse('03:00').success).toBe(true);
    expect(timeOfDaySchema.safeParse('24:00').success).toBe(false);
    expect(timeOfDaySchema.safeParse('3:00').success).toBe(false);
  });
});

describe('settings', () => {
  it('os padrões são válidos', () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });

  it('valida tema, densidade, idioma e limites', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'blue' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ density: 'tiny' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ locale: 'pt_br' }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ autoLockMinutes: 0 }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ autoLockMinutes: 100_000 }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ backup: { keep: 0 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ backup: { time: '25:00' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ backup: { dir: null, enabled: false } }).success).toBe(
      true,
    );
  });

  it('o bloco year começa sem títulos e a leitura antiga ganha o padrão', () => {
    expect(DEFAULT_SETTINGS.year).toEqual({ titles: {} });
    const parsed = settingsSchema.parse({ ...DEFAULT_SETTINGS, year: undefined });
    expect(parsed.year).toEqual({ titles: {} });
  });

  it('o título de um ano vai de 1 a 120 caracteres e o patch aceita apagar com null', () => {
    const patch = (titles: Record<string, string | null>) => ({ year: { titles } });
    expect(
      settingsPatchSchema.safeParse(patch({ '2026': 'Um ano de casa, mar e caderno.' })).success,
    ).toBe(true);
    expect(settingsPatchSchema.safeParse(patch({ '2026': 'a'.repeat(120) })).success).toBe(true);
    expect(settingsPatchSchema.safeParse(patch({ '2026': '' })).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch({ '2026': '   ' })).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch({ '2026': 'a'.repeat(121) })).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch({ '2026': null })).success).toBe(true);
  });

  it('as chaves de ano vão de 2000 até o ano corrente mais um, só dígitos', () => {
    const patch = (key: string) => ({ year: { titles: { [key]: 'Um ano' } } });
    const current = new Date(FIXED_NOW).getFullYear();
    expect(settingsPatchSchema.safeParse(patch('2000')).success).toBe(true);
    expect(settingsPatchSchema.safeParse(patch(String(current + 1))).success).toBe(true);
    expect(settingsPatchSchema.safeParse(patch('1999')).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch(String(current + 2))).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch('26')).success).toBe(false);
    expect(settingsPatchSchema.safeParse(patch('2026x')).success).toBe(false);
  });

  it('aceita no máximo 50 anos', () => {
    const titles = (count: number) =>
      Object.fromEntries(
        Array.from({ length: count }, (_, index) => [String(2000 + index), `Ano ${index}`]),
      );
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2060-06-01T12:00:00Z'));
    try {
      expect(settingsPatchSchema.safeParse({ year: { titles: titles(50) } }).success).toBe(true);
      expect(settingsPatchSchema.safeParse({ year: { titles: titles(51) } }).success).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a semana começa no domingo por padrão (decisão 11 do dono)', () => {
    expect(DEFAULT_SETTINGS.calendar.weekStartsOn).toBe(0);
    expect(DEFAULT_SETTINGS.calendar.hiddenSources).toEqual([]);
    expect(DEFAULT_SETTINGS.calendar.hiddenSources).not.toContain('finance');
    expect(DEFAULT_SETTINGS.calendar.defaultCalendarId).toBeNull();
    expect(DEFAULT_SETTINGS.calendar.timeZone).toBeNull();
    expect(DEFAULT_SETTINGS.calendar.habitsInGrid).toBe(false);
    expect(settingsSchema.parse(DEFAULT_SETTINGS).calendar).toHaveProperty('habitsInGrid', false);
  });

  it('completa `habitsInGrid` em bloco antigo e o mantém na leitura', () => {
    const parsed = calendarSettingsSchema.parse({
      weekStartsOn: 3,
      hiddenSources: ['routines'],
      defaultCalendarId: null,
      timeZone: null,
    });
    expect(parsed.habitsInGrid).toBe(false);
  });

  it('o bloco calendar aceita fuso editável e recusa valores fora do contrato', () => {
    expect(settingsPatchSchema.safeParse({ calendar: { weekStartsOn: 1 } }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ calendar: { timeZone: 'Europe/Lisbon' } }).success).toBe(
      true,
    );
    expect(settingsPatchSchema.safeParse({ calendar: { timeZone: null } }).success).toBe(true);
    expect(
      settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['events', 'tasks'] } }).success,
    ).toBe(true);
    expect(settingsPatchSchema.safeParse({ calendar: { weekStartsOn: 7 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ calendar: { weekStartsOn: 1.5 } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['habits'] } }).success).toBe(
      false,
    );
    expect(settingsPatchSchema.safeParse({ calendar: { habitsInGrid: true } }).success).toBe(true);
    expect(
      settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['habitos'] } }).success,
    ).toBe(false);
    expect(
      settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['tasks', 'tasks'] } }).success,
    ).toBe(false);
    expect(settingsPatchSchema.safeParse({ calendar: { timeZone: 'Foo/Bar' } }).success).toBe(
      false,
    );
    expect(settingsPatchSchema.safeParse({ calendar: { timeZone: '+05:00' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ calendar: { defaultCalendarId: 'x' } }).success).toBe(
      false,
    );
    expect(settingsPatchSchema.safeParse({ calendar: { extra: 1 } }).success).toBe(false);
  });
});

describe('lembretes', () => {
  it('a fonte do lembrete ganha project, no fim (fase 6, I5) e travel_reservation (fase 8)', () => {
    expect(REMINDER_SOURCES).toEqual([
      'standalone',
      'page',
      'event',
      'task',
      'routine',
      'habit',
      'finance',
      'project',
      'person_birthday',
      'person_date',
      'person_cadence',
      'travel_reservation',
      'dream_revisit',
      'dream_realized',
      'journal_daily',
      'weekly_review',
    ]);
    expect(reminderSourceSchema.safeParse('project').success).toBe(true);
    expect(reminderSourceSchema.safeParse('project_milestone').success).toBe(false);
    expect(reminderListQuerySchema.safeParse({ source: 'project' }).success).toBe(true);
    expect(reminderSourceSchema.safeParse('travel_reservation').success).toBe(true);
  });

  it('as fontes de Pessoas entram no sino (fase 7, 3.2)', () => {
    for (const source of ['person_birthday', 'person_date', 'person_cadence']) {
      expect(reminderSourceSchema.safeParse(source).success).toBe(true);
      expect(reminderListQuerySchema.safeParse({ source }).success).toBe(true);
    }
    expect(reminderSourceSchema.safeParse('person').success).toBe(false);
    expect(reminderSourceSchema.safeParse('person_interaction').success).toBe(false);
  });

  it('exige entityType e entityId juntos', () => {
    const base = { title: 'x', dueAt: 1 };
    expect(reminderCreateInputSchema.safeParse({ ...base, entityType: 'tag' }).success).toBe(false);
    expect(
      reminderCreateInputSchema.safeParse({ ...base, entityType: 'tag', entityId: ID }).success,
    ).toBe(true);
  });

  it('patch vazio é recusado', () => {
    expect(reminderUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(tagUpdateInputSchema.safeParse({}).success).toBe(false);
  });

  it('a lista aceita o filtro source das fases 2, 4 e 5', () => {
    expect(reminderListQuerySchema.safeParse({ source: 'event' }).success).toBe(true);
    expect(reminderListQuerySchema.parse({ source: 'standalone' }).source).toBe('standalone');
    expect(reminderListQuerySchema.safeParse({ source: 'habit' }).success).toBe(true);
    expect(reminderListQuerySchema.parse({ source: 'finance' }).source).toBe('finance');
    expect(reminderListQuerySchema.safeParse({ source: 'habits' }).success).toBe(false);
  });

  it('a regra de repetição passa pela lista fechada de 6.1', () => {
    const base = { title: 'x', dueAt: 1 };
    expect(
      reminderCreateInputSchema.safeParse({ ...base, rrule: 'FREQ=WEEKLY;BYDAY=MO' }).success,
    ).toBe(true);
    expect(reminderCreateInputSchema.safeParse({ ...base, rrule: 'FREQ=MINUTELY' }).success).toBe(
      false,
    );
    expect(
      reminderCreateInputSchema.safeParse({ ...base, rrule: 'RRULE:FREQ=DAILY' }).success,
    ).toBe(false);
    expect(
      reminderCreateInputSchema.safeParse({ ...base, rrule: 'FREQ=DAILY;COUNT=100000' }).success,
    ).toBe(false);
  });

  it('occurrenceAt é opcional para a resposta da fase 0 continuar válida', () => {
    const base = {
      id: ID,
      title: 'x',
      dueAt: 1,
      rrule: null,
      status: 'pending',
      snoozedUntil: null,
      entityType: null,
      entityId: null,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(reminderSchema.safeParse(base).success).toBe(true);
    expect(reminderSchema.safeParse({ ...base, occurrenceAt: null }).success).toBe(true);
    expect(reminderSchema.safeParse({ ...base, occurrenceAt: 1 }).success).toBe(true);
  });
});

describe('erros', () => {
  it('todo código tem status HTTP', () => {
    for (const code of ERROR_CODES) {
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
    }
  });

  it('o envelope só aceita códigos da lista', () => {
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: 'not_found', message: 'x' } }).success,
    ).toBe(true);
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: 'whatever', message: 'x' } }).success,
    ).toBe(false);
  });
});

describe('tetos da fase 6 e fonte escondível (5.7 e 3.2)', () => {
  it('LIMITS mantém os tetos de projeto e a agenda sobe para nove fontes, onze tipos e dez ícones', () => {
    expect(LIMITS).toMatchObject({
      cupolaName: 80,
      projectName: 120,
      projectDescription: 280,
      projectStatusName: 40,
      cupolas: 20,
      cupolaMembers: 20,
      projectStatuses: 50,
      projects: 200,
      projectsPerCupola: 100,
      projectMilestones: 50,
      projectTasks: 1_000,
      projectBlockMinutesMin: 5,
      projectBlockMinutesMax: 480,
      agendaSources: 9,
      agendaKinds: 11,
      agendaIcons: 10,
    });
  });

  it('a barra lateral aceita esconder Projetos e Pessoas, e continua recusando Hábitos', () => {
    expect(
      settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['projects'] } }).success,
    ).toBe(true);
    expect(
      settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['projects', 'finance'] } })
        .success,
    ).toBe(true);
    expect(settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['people'] } }).success).toBe(
      true,
    );
    expect(settingsPatchSchema.safeParse({ calendar: { hiddenSources: ['habits'] } }).success).toBe(
      false,
    );
  });
});

describe('atividade — tipos da fase 6 (3.4)', () => {
  const types = [
    'cupola',
    'cupola_member',
    'project',
    'project_status',
    'project_milestone',
    'project_member_area',
    'project_delete',
    'project_status_delete',
    'project_milestone_delete',
    'project_status_order',
    'project_note',
    'project_area',
    'cupola_delete',
    'cupola_member_remove',
  ];

  it('os tipos novos entram na lista e continuam sem repetição', () => {
    for (const type of types) {
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
      expect(isActivityEntityType(type)).toBe(true);
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
    expect(isActivityEntityType('projeto')).toBe(false);
  });
});

describe('atividade — tipos da fase 7 e tetos de Pessoas (5.7)', () => {
  it('os tipos próprios de Pessoas eram os do contrato, sem repetição', () => {
    const types = [
      'person_delete',
      'person_circles',
      'person_contact',
      'person_cadence',
      'person_interaction_delete',
      'person_date_delete',
      'person_photo',
      'circle_delete',
      'person_import',
      'person_import_undo',
      'person_import_batch',
    ];
    for (const type of types) {
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
      expect(isActivityEntityType(type)).toBe(true);
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
    expect(isActivityEntityType('person')).toBe(false);
    expect(isActivityEntityType('circle')).toBe(false);
  });

  it('LIMITS ganha os tetos de Pessoas (5.7)', () => {
    expect(LIMITS).toMatchObject({
      peopleName: 120,
      peopleNickname: 60,
      peopleCompany: 120,
      peopleRole: 120,
      peopleMetWhere: 280,
      personCircleName: 40,
      personDateLabel: 60,
      personContactLabel: 40,
      personEmail: 254,
      personPhone: 40,
      personUrl: 2_048,
      personInteractionSummary: 280,
      people: 5_000,
      circles: 30,
      circlesPerPerson: 20,
      personEmails: 10,
      personPhones: 10,
      personLinks: 20,
      personDates: 50,
      personInteractions: 1_000,
      personMentionsPerPage: 500,
      taskPeople: 20,
      eventPeople: 50,
      peopleImportContacts: 2_000,
      peopleExportPeople: 1_000,
      peopleBirthYearMin: 1_800,
      peopleBirthYearMax: 2_100,
      personContactEveryDaysMin: 1,
      personContactEveryDaysMax: 3_650,
      personRemindDaysMax: 30,
      peoplePhotoSide: 512,
      peoplePhotoMinSide: 64,
    });
  });
});

describe('atividade — desfazer de meta e de lugar (revisão da fase 9)', () => {
  it('os tipos goal_delete e travel_place_delete entram na lista, sem repetição', () => {
    for (const type of ['goal_delete', 'travel_place_delete']) {
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
      expect(isActivityEntityType(type)).toBe(true);
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
    expect(isActivityEntityType('goal')).toBe(true);
  });
});
