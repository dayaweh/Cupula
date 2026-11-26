import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ENTITY_TYPES,
  DEFAULT_SETTINGS,
  DREAM_BOARD_BACKGROUNDS,
  DREAM_ITEM_KINDS,
  DREAM_LINK_TARGETS,
  DREAM_REVISIT,
  DREAM_STATUSES,
  dreamBoardCreateInputSchema,
  dreamBoardDeleteResultSchema,
  dreamBoardDetailSchema,
  dreamBoardItemCreateInputSchema,
  dreamBoardSchema,
  dreamCreateInputSchema,
  dreamFromTravelInputSchema,
  dreamImageSearchSchema,
  dreamLayoutInputSchema,
  dreamLinkInputSchema,
  dreamLinkSchema,
  dreamListQuerySchema,
  dreamMosaicMoveInputSchema,
  dreamOpenverseQuerySchema,
  dreamRealizedIssues,
  dreamRealizedTimelineSchema,
  dreamSchema,
  dreamTodaySchema,
  dreamTransformInputSchema,
  dreamTravelCandidatesSchema,
  dreamUpdateInputSchema,
  isActivityEntityType,
  LIMITS,
  PAGE_ATTACHED_LIMIT,
  pageAttachedSchema,
  REMINDER_SOURCES,
  reminderSourceSchema,
  settingsPatchSchema,
  settingsSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const dream = { title: 'Casa de pedra com vista para o mar' };

const openverseCredit = {
  creator: 'Fotógrafo',
  license: 'by',
  licenseVersion: '4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  landingUrl: 'https://example.org/foto',
  sourceId: ID,
};

describe('sonho — entrada (2.1, 9.2)', () => {
  it('aceita o título e recusa vazio ou acima de 120', () => {
    expect(dreamCreateInputSchema.safeParse(dream).success).toBe(true);
    expect(dreamCreateInputSchema.safeParse({ title: '' }).success).toBe(false);
    expect(dreamCreateInputSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(dreamCreateInputSchema.safeParse({ title: 'a'.repeat(120) }).success).toBe(true);
    expect(dreamCreateInputSchema.safeParse({ title: 'a'.repeat(121) }).success).toBe(false);
    expect(dreamCreateInputSchema.safeParse({ title: 'Duas\nlinhas' }).success).toBe(false);
  });

  it('aceita a frase até 280', () => {
    expect(dreamCreateInputSchema.safeParse({ ...dream, phrase: '' }).success).toBe(true);
    expect(dreamCreateInputSchema.safeParse({ ...dream, phrase: 'a'.repeat(280) }).success).toBe(
      true,
    );
    expect(dreamCreateInputSchema.safeParse({ ...dream, phrase: 'a'.repeat(281) }).success).toBe(
      false,
    );
  });

  it('os três status são lidos e só dois são graváveis', () => {
    expect(DREAM_STATUSES).toEqual(['dreaming', 'on_the_way', 'realized']);
    expect(
      dreamUpdateInputSchema.safeParse({ baseRevision: 1, status: 'on_the_way' }).success,
    ).toBe(true);
    expect(dreamUpdateInputSchema.safeParse({ baseRevision: 1, status: 'dreaming' }).success).toBe(
      true,
    );
    expect(dreamUpdateInputSchema.safeParse({ baseRevision: 1, status: 'realized' }).success).toBe(
      false,
    );
    expect(
      dreamUpdateInputSchema.safeParse({ baseRevision: 1, status: 'planejando' }).success,
    ).toBe(false);
  });

  it('horizonte de ano, algum dia e data, sem campo do outro tipo', () => {
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'year', year: 2027 } }).success,
    ).toBe(true);
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'someday' } }).success,
    ).toBe(true);
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'date', day: '2025-03-15' } })
        .success,
    ).toBe(true);

    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'someday', year: 2027 } })
        .success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'year', day: '2027-03-15' } })
        .success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'year', year: 1999 } }).success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'year', year: 2201 } }).success,
    ).toBe(false);
    expect(dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'year' } }).success).toBe(
      false,
    );
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'date', day: '2027-02-30' } })
        .success,
    ).toBe(false);
    expect(dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'date' } }).success).toBe(
      false,
    );
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, horizon: { kind: 'month', year: 2027 } })
        .success,
    ).toBe(false);
  });

  it('realizado exige o dia e recusa dia futuro', () => {
    expect(dreamRealizedIssues({ status: 'realized', realizedDay: null }, '2027-03-15')).toEqual([
      'Marcar como realizado exige o dia.',
    ]);
    expect(
      dreamRealizedIssues({ status: 'realized', realizedDay: '2027-03-16' }, '2027-03-15'),
    ).toEqual(['O dia do realizado não pode estar no futuro.']);
    expect(
      dreamRealizedIssues({ status: 'realized', realizedDay: '2027-03-15' }, '2027-03-15'),
    ).toEqual([]);
    expect(dreamRealizedIssues({ status: 'dreaming', realizedDay: null }, '2027-03-15')).toEqual(
      [],
    );
  });

  it('crédito só com Openverse e licença fechada', () => {
    const upload = { fileId: ID, thumbFileId: OTHER_ID };
    expect(
      dreamCreateInputSchema.safeParse({ ...dream, image: { ...upload, source: 'upload' } })
        .success,
    ).toBe(true);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: { ...upload, source: 'upload', credit: openverseCredit },
      }).success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: { ...upload, source: 'openverse', credit: openverseCredit },
      }).success,
    ).toBe(true);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: {
          ...upload,
          source: 'openverse',
          credit: { ...openverseCredit, license: 'by-nc' },
        },
      }).success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: {
          ...upload,
          source: 'openverse',
          credit: { ...openverseCredit, licenseUrl: 'http://example.org/licenca' },
        },
      }).success,
    ).toBe(false);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: { ...upload, source: 'openverse', credit: { license: 'cc0', sourceId: ID } },
      }).success,
    ).toBe(true);
    expect(
      dreamCreateInputSchema.safeParse({
        ...dream,
        image: {
          ...upload,
          source: 'openverse',
          credit: { license: 'cc0', creator: '', sourceId: ID },
        },
      }).success,
    ).toBe(true);
  });

  it('aceita a página ligada já na criação', () => {
    expect(dreamCreateInputSchema.safeParse({ ...dream, pageId: ID }).success).toBe(true);
    expect(dreamCreateInputSchema.safeParse({ ...dream, pageId: null }).success).toBe(true);
    expect(dreamCreateInputSchema.safeParse({ ...dream, pageId: 'x' }).success).toBe(false);
  });

  it('a saída do sonho leva os calculados e a página ligada', () => {
    const row = {
      id: ID,
      title: 'Casa de pedra',
      phrase: 'Acordar com o mar ao fundo.',
      cupolaId: null,
      myRole: null,
      status: 'on_the_way',
      horizon: { kind: 'year', year: 2027, day: null },
      image: { fileId: ID, thumbFileId: OTHER_ID, source: 'upload' },
      credit: null,
      lifeAreaId: OTHER_ID,
      tagIds: [ID],
      page: { id: OTHER_ID, title: 'A casa' },
      boardIds: [ID],
      progress: [
        {
          linkId: ID,
          targetType: 'goal',
          targetId: OTHER_ID,
          title: 'Juntar a entrada',
          label: 'meta 40%',
          percent: 40,
          fulfilled: false,
        },
      ],
      realizedSuggestion: { targetType: 'goal', targetId: OTHER_ID, title: 'Juntar a entrada' },
      realized: null,
      position: 0,
      revision: 1,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(dreamSchema.safeParse(row).success).toBe(true);
    expect(
      dreamSchema.safeParse({
        ...row,
        realized: { day: '2027-03-15', note: 'Foi lindo.', photo: null },
      }).success,
    ).toBe(true);
    expect(dreamSchema.safeParse({ ...row, myRole: 'viewer' }).success).toBe(true);
    expect(dreamSchema.safeParse({ ...row, myRole: 'dono' }).success).toBe(false);
  });
});

describe('quadro — entrada (2.2, 9.2)', () => {
  it('aceita o nome e recusa vazio ou acima de 80', () => {
    expect(dreamBoardCreateInputSchema.safeParse({ name: 'Meu quadro' }).success).toBe(true);
    expect(dreamBoardCreateInputSchema.safeParse({ name: '' }).success).toBe(false);
    expect(dreamBoardCreateInputSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(dreamBoardCreateInputSchema.safeParse({ name: 'a'.repeat(80) }).success).toBe(true);
    expect(dreamBoardCreateInputSchema.safeParse({ name: 'a'.repeat(81) }).success).toBe(false);
  });

  it('os quatro fundos prontos valem sem arquivo e a imagem exige o par', () => {
    expect(DREAM_BOARD_BACKGROUNDS).toEqual(['paper', 'lavender', 'night', 'mist', 'image']);
    for (const background of ['paper', 'lavender', 'night', 'mist'] as const) {
      expect(dreamBoardCreateInputSchema.safeParse({ name: 'Casa', background }).success).toBe(
        true,
      );
    }
    expect(
      dreamBoardCreateInputSchema.safeParse({ name: 'Casa', background: 'papel' }).success,
    ).toBe(false);
    expect(
      dreamBoardCreateInputSchema.safeParse({ name: 'Casa', background: 'image' }).success,
    ).toBe(false);
    expect(
      dreamBoardCreateInputSchema.safeParse({
        name: 'Casa',
        background: 'image',
        upload: { fileId: ID, thumbFileId: OTHER_ID },
      }).success,
    ).toBe(true);
    expect(
      dreamBoardCreateInputSchema.safeParse({
        name: 'Casa',
        upload: { fileId: ID, thumbFileId: OTHER_ID },
      }).success,
    ).toBe(false);
  });

  it('a exclusão do quadro diz qual virou principal', () => {
    expect(dreamBoardDeleteResultSchema.safeParse({ ok: true, mainBoardId: ID }).success).toBe(
      true,
    );
    expect(dreamBoardDeleteResultSchema.safeParse({ ok: true, mainBoardId: null }).success).toBe(
      true,
    );
    expect(dreamBoardDeleteResultSchema.safeParse({ ok: true }).success).toBe(false);
    expect(dreamBoardDeleteResultSchema.safeParse({ ok: true, mainBoardId: 'x' }).success).toBe(
      false,
    );
  });

  it('a saída do quadro leva o principal, o papel e as contagens', () => {
    const board = {
      id: ID,
      name: 'Meu quadro',
      cupolaId: null,
      myRole: null,
      isMain: true,
      background: 'paper',
      backgroundImage: null,
      layoutRevision: 1,
      position: 0,
      counts: { dreams: 2, items: 3 },
      revision: 1,
    };
    expect(dreamBoardSchema.safeParse(board).success).toBe(true);
    expect(
      dreamBoardSchema.safeParse({
        ...board,
        background: 'image',
        backgroundImage: { fileId: ID, thumbFileId: OTHER_ID },
      }).success,
    ).toBe(true);
    expect(dreamBoardSchema.safeParse({ ...board, background: 'image' }).success).toBe(false);
    expect(dreamBoardSchema.safeParse({ ...board, counts: { dreams: 2 } }).success).toBe(false);
  });
});

describe('item — entrada (2.2, 9.2)', () => {
  const geometry = { x: 100, y: 200, width: 300, height: 400, rotation: 8, z: 1 };

  it('recusa kind fora da lista', () => {
    expect(DREAM_ITEM_KINDS).toEqual(['dream', 'text', 'image']);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({ kind: 'dream', dreamId: ID, geometry }).success,
    ).toBe(true);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({ kind: 'sticker', dreamId: ID, geometry }).success,
    ).toBe(false);
  });

  it('recusa o campo de outro kind', () => {
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        kind: 'text',
        text: '2027 é o ano da casa',
        dreamId: ID,
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({ kind: 'dream', dreamId: ID, text: 'Frase' })
        .success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        kind: 'image',
        upload: { fileId: ID, thumbFileId: OTHER_ID },
        text: 'Frase',
      }).success,
    ).toBe(false);
  });

  it('recusa geometria fora da faixa e rotação 181', () => {
    const item = { kind: 'dream', dreamId: ID } as const;
    expect(dreamBoardItemCreateInputSchema.safeParse({ ...item, geometry }).success).toBe(true);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, x: 20_001 },
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, y: -20_001 },
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, width: 39 },
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, height: 4_001 },
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, rotation: 181 },
      }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        ...item,
        geometry: { ...geometry, rotation: -181 },
      }).success,
    ).toBe(false);
  });

  it('recusa frase acima de 280 e estilo fora da lista', () => {
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        kind: 'text',
        text: 'a'.repeat(280),
        textStyle: 'title',
      }).success,
    ).toBe(true);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({ kind: 'text', text: 'a'.repeat(281) }).success,
    ).toBe(false);
    expect(
      dreamBoardItemCreateInputSchema.safeParse({
        kind: 'text',
        text: '2027',
        textStyle: 'cursiva',
      }).success,
    ).toBe(false);
  });

  it('a saída do quadro leva os itens dos três tipos', () => {
    const base = {
      id: ID,
      x: 0,
      y: 0,
      width: 240,
      height: 320,
      rotation: 0,
      z: 0,
      mosaicPosition: 0,
      revision: 1,
    };
    const row = {
      id: ID,
      name: 'Meu quadro',
      cupolaId: null,
      myRole: null,
      isMain: true,
      background: 'paper',
      backgroundImage: null,
      layoutRevision: 1,
      position: 0,
      counts: { dreams: 1, items: 3 },
      revision: 1,
      items: [
        { ...base, kind: 'dream', dreamId: OTHER_ID },
        { ...base, kind: 'text', text: '2027 é o ano da casa', textStyle: 'phrase' },
        {
          ...base,
          kind: 'image',
          image: { fileId: ID, thumbFileId: OTHER_ID, source: 'app' },
          credit: null,
        },
      ],
      dreams: [],
    };
    expect(dreamBoardDetailSchema.safeParse(row).success).toBe(true);
    expect(
      dreamBoardDetailSchema.safeParse({
        ...row,
        items: [{ ...base, kind: 'dream', dreamId: OTHER_ID, text: 'Frase' }],
      }).success,
    ).toBe(false);
    expect(
      dreamBoardDetailSchema.safeParse({
        ...row,
        items: [{ ...base, kind: 'text', text: 'Frase' }],
      }).success,
    ).toBe(false);
  });
});

describe('layout e mosaico — entrada (2.3, 9.2)', () => {
  const item = { id: ID, x: 0, y: 0, width: 240, height: 320, rotation: 0, z: 0 };

  it('aceita o lote e recusa id repetido', () => {
    expect(dreamLayoutInputSchema.safeParse({ layoutRevision: 1, items: [item] }).success).toBe(
      true,
    );
    expect(
      dreamLayoutInputSchema.safeParse({
        layoutRevision: 1,
        items: [item, { ...item, x: 10 }],
      }).success,
    ).toBe(false);
    expect(
      dreamLayoutInputSchema.safeParse({
        layoutRevision: 1,
        items: [item, { ...item, id: OTHER_ID }],
      }).success,
    ).toBe(true);
  });

  it('recusa lote acima de 300 e revisão ausente', () => {
    const many = Array.from({ length: LIMITS.dreamLayoutBatch }, (_, index) => ({
      ...item,
      id: `01938f3e-7b2a-7c41-9d3e-${String(index).padStart(12, '0')}`,
    }));
    expect(dreamLayoutInputSchema.safeParse({ layoutRevision: 1, items: many }).success).toBe(true);
    expect(
      dreamLayoutInputSchema.safeParse({
        layoutRevision: 1,
        items: [...many, { ...item, id: OTHER_ID }],
      }).success,
    ).toBe(false);
    expect(dreamLayoutInputSchema.safeParse({ items: [item] }).success).toBe(false);
    expect(dreamLayoutInputSchema.safeParse({ layoutRevision: 1, items: [] }).success).toBe(false);
  });

  it('o mosaico move antes de um id ou para o fim', () => {
    expect(
      dreamMosaicMoveInputSchema.safeParse({ beforeId: null, layoutRevision: 1 }).success,
    ).toBe(true);
    expect(
      dreamMosaicMoveInputSchema.safeParse({ beforeId: OTHER_ID, layoutRevision: 1 }).success,
    ).toBe(true);
    expect(dreamMosaicMoveInputSchema.safeParse({ layoutRevision: 1 }).success).toBe(false);
  });
});

describe('ligação — entrada (2.6, 9.2)', () => {
  it('recusa alvo fora dos quatro', () => {
    expect(DREAM_LINK_TARGETS).toEqual(['goal', 'project', 'travel_trip', 'travel_place']);
    for (const targetType of DREAM_LINK_TARGETS) {
      expect(dreamLinkInputSchema.safeParse({ targetType, targetId: ID }).success).toBe(true);
    }
    expect(dreamLinkInputSchema.safeParse({ targetType: 'habit', targetId: ID }).success).toBe(
      false,
    );
    expect(dreamLinkInputSchema.safeParse({ targetType: 'goal' }).success).toBe(false);
  });

  it('transformar em leva os campos do alvo, sem campo extra', () => {
    expect(
      dreamTransformInputSchema.safeParse({
        target: 'goal',
        fields: { kind: 'numeric', targetValue: 50_000_00, unit: 'R$' },
      }).success,
    ).toBe(true);
    expect(
      dreamTransformInputSchema.safeParse({ target: 'goal', fields: { kind: 'numeric' } }).success,
    ).toBe(true);
    expect(dreamTransformInputSchema.safeParse({ target: 'goal', fields: {} }).success).toBe(false);
    expect(
      dreamTransformInputSchema.safeParse({
        target: 'goal',
        fields: { kind: 'numeric', targetValue: 1, extra: true },
      }).success,
    ).toBe(false);
    expect(dreamTransformInputSchema.safeParse({ target: 'project', fields: {} }).success).toBe(
      true,
    );
    expect(
      dreamTransformInputSchema.safeParse({
        target: 'travel_trip',
        fields: { startDay: '2027-03-03', endDay: '2027-03-09' },
      }).success,
    ).toBe(true);
    expect(
      dreamTransformInputSchema.safeParse({
        target: 'travel_trip',
        fields: { startDay: '2027-03-09', endDay: '2027-03-03' },
      }).success,
    ).toBe(false);
    expect(
      dreamTransformInputSchema.safeParse({
        target: 'travel_place',
        fields: { city: 'Sintra', country: 'Portugal' },
      }).success,
    ).toBe(true);
    expect(
      dreamTransformInputSchema.safeParse({ target: 'travel_place', fields: { city: 'Sintra' } })
        .success,
    ).toBe(false);
    expect(dreamTransformInputSchema.safeParse({ target: 'habit', fields: {} }).success).toBe(
      false,
    );
  });

  it('a saída da ligação leva o progresso e a dispensa', () => {
    const link = {
      id: ID,
      targetType: 'travel_trip',
      targetId: OTHER_ID,
      title: 'Lisboa e Porto 2027',
      label: 'viagem: planejando',
      percent: null,
      fulfilled: false,
      suggestionDismissedAt: null,
    };
    expect(dreamLinkSchema.safeParse(link).success).toBe(true);
    expect(dreamLinkSchema.safeParse({ ...link, fulfilled: true }).success).toBe(true);
    expect(dreamLinkSchema.safeParse({ ...link, suggestionDismissedAt: 1 }).success).toBe(true);
    expect(dreamLinkSchema.safeParse({ ...link, targetType: 'habit' }).success).toBe(false);
  });

  it('trazer de Viagens escolhe uma viagem ou um lugar', () => {
    expect(dreamFromTravelInputSchema.safeParse({ tripId: ID }).success).toBe(true);
    expect(dreamFromTravelInputSchema.safeParse({ placeId: ID }).success).toBe(true);
    expect(dreamFromTravelInputSchema.safeParse({ tripId: ID, placeId: OTHER_ID }).success).toBe(
      false,
    );
    expect(dreamFromTravelInputSchema.safeParse({}).success).toBe(false);

    const candidates = {
      trips: [
        {
          id: ID,
          name: 'Lisboa',
          status: 'dream',
          startDay: null,
          endDay: null,
          coverFileId: null,
        },
      ],
      places: [{ id: OTHER_ID, name: 'Sintra', city: 'Sintra', country: 'Portugal' }],
    };
    expect(dreamTravelCandidatesSchema.safeParse(candidates).success).toBe(true);
  });
});

describe('settings.dreams — revisitar (2.13, 9.2)', () => {
  it('aceita os três valores e recusa outro', () => {
    expect(DREAM_REVISIT).toEqual(['off', 'monthly', 'quarterly']);
    for (const revisit of DREAM_REVISIT) {
      expect(settingsPatchSchema.safeParse({ dreams: { revisit } }).success).toBe(true);
    }
    expect(settingsPatchSchema.safeParse({ dreams: { revisit: 'weekly' } }).success).toBe(false);
    expect(settingsPatchSchema.safeParse({ dreams: { revisit: 'off', extra: true } }).success).toBe(
      false,
    );
  });

  it('o padrão é desligado e o bloco antigo ganha o padrão na leitura', () => {
    expect(DEFAULT_SETTINGS.dreams.revisit).toBe('off');
    const legacy = {
      theme: DEFAULT_SETTINGS.theme,
      density: DEFAULT_SETTINGS.density,
      locale: DEFAULT_SETTINGS.locale,
      autoLockMinutes: DEFAULT_SETTINGS.autoLockMinutes,
      backup: DEFAULT_SETTINGS.backup,
      calendar: DEFAULT_SETTINGS.calendar,
      online: DEFAULT_SETTINGS.online,
    };
    const parsed = settingsSchema.parse(legacy);
    expect(parsed.dreams.revisit).toBe('off');
  });
});

describe('campo calculado na entrada é 400 (3.2, 9.2)', () => {
  const calculated = {
    progress: [],
    realizedSuggestion: null,
    boards: [],
    myRole: 'viewer',
    creditText: 'Foto: alguém',
    contrastAlpha: 0.5,
  };

  it('o sonho recusa os calculados', () => {
    for (const [field, value] of Object.entries(calculated)) {
      expect(dreamCreateInputSchema.safeParse({ ...dream, [field]: value }).success).toBe(false);
      expect(
        dreamUpdateInputSchema.safeParse({ baseRevision: 1, title: 'Casa', [field]: value })
          .success,
      ).toBe(false);
    }
  });

  it('o quadro, o item e o layout recusam os calculados', () => {
    expect(dreamBoardCreateInputSchema.safeParse({ name: 'Casa', myRole: 'owner' }).success).toBe(
      false,
    );
    expect(
      dreamBoardCreateInputSchema.safeParse({ name: 'Casa', counts: { dreams: 1, items: 1 } })
        .success,
    ).toBe(false);
    for (const [field, value] of Object.entries(calculated)) {
      expect(
        dreamBoardItemCreateInputSchema.safeParse({
          kind: 'dream',
          dreamId: ID,
          [field]: value,
        }).success,
      ).toBe(false);
    }
    expect(
      dreamLayoutInputSchema.safeParse({
        layoutRevision: 1,
        items: [{ id: ID, x: 0, y: 0, width: 240, height: 320, rotation: 0, z: 0, progress: [] }],
      }).success,
    ).toBe(false);
  });
});

describe('limites e registros (5.6, 3.4, 9.2)', () => {
  it('LIMITS tem os tetos do Quadro dos Sonhos', () => {
    expect(LIMITS).toMatchObject({
      dreamTitle: 120,
      dreamPhrase: 280,
      dreamRealizedNote: 1_000,
      dreamBoardName: 80,
      dreamItemText: 280,
      dreamCreditText: 200,
      dreamCreditUrl: 2_048,
      dreamSearchTerm: 120,
      dreams: 1_000,
      dreamBoards: 50,
      dreamBoardItems: 300,
      dreamTagsPerDream: 20,
      dreamLinksPerDream: 10,
      dreamLayoutBatch: 300,
      dreamSearchPage: 5,
      dreamSearchResults: 20,
      dreamImageMaxBytes: 15_728_640,
      dreamThumbMaxBytes: 1_048_576,
      dreamImageMaxSide: 2_560,
      dreamThumbSide: 480,
      dreamImageMaxPixels: 12_000_000,
      dreamCoord: 20_000,
      dreamSizeMin: 40,
      dreamSizeMax: 4_000,
      dreamExportMaxSide: 8_000,
      dreamOpenversePerSecond: 1,
      dreamOpenverseCacheHours: 24,
      dreamUndoSteps: 100,
    });
  });

  it('o sino ganha as duas fontes do sonho', () => {
    for (const source of ['dream_revisit', 'dream_realized']) {
      expect(REMINDER_SOURCES).toContain(source);
      expect(reminderSourceSchema.safeParse(source).success).toBe(true);
    }
  });

  it('os 16 tipos de atividade do sonho entram sem repetição', () => {
    const types = [
      'dream',
      'dream_edit',
      'dream_delete',
      'dream_realize',
      'dream_unrealize',
      'dream_transform',
      'dream_link',
      'dream_copy',
      'dream_board',
      'dream_board_edit',
      'dream_board_delete',
      'dream_board_main',
      'dream_board_item',
      'dream_board_item_delete',
      'dream_board_layout',
      'dream_board_mosaic',
    ];
    for (const type of types) {
      expect(ACTIVITY_ENTITY_TYPES).toContain(type);
      expect(isActivityEntityType(type)).toBe(true);
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
  });
});

describe('leituras — Início, realizados, busca e biblioteca (5.5)', () => {
  const row = {
    id: ID,
    title: 'Casa de pedra',
    phrase: null,
    cupolaId: null,
    myRole: null,
    status: 'dreaming',
    horizon: { kind: 'someday', year: null, day: null },
    image: null,
    credit: null,
    lifeAreaId: null,
    tagIds: [],
    page: null,
    boardIds: [],
    progress: [],
    realizedSuggestion: null,
    realized: null,
    position: 0,
    revision: 1,
    createdAt: 1,
    updatedAt: 1,
  };

  it('o sonho do dia pode ser nulo e traz o quadro', () => {
    expect(dreamTodaySchema.safeParse(null).success).toBe(true);
    expect(dreamTodaySchema.safeParse({ dream: row, boardId: ID }).success).toBe(true);
    expect(dreamTodaySchema.safeParse({ dream: row }).success).toBe(false);
  });

  it('o mural agrupa por ano e conta o total', () => {
    expect(
      dreamRealizedTimelineSchema.safeParse({
        total: 1,
        years: [{ year: 2027, dreams: [{ ...row, status: 'realized' }] }],
      }).success,
    ).toBe(true);
    expect(dreamRealizedTimelineSchema.safeParse({ total: 0, years: [] }).success).toBe(true);
    expect(dreamRealizedTimelineSchema.safeParse({ total: 0 }).success).toBe(false);
  });

  it('a busca do Openverse devolve autor, licença e página', () => {
    expect(
      dreamImageSearchSchema.safeParse({
        items: [
          {
            id: ID,
            title: 'Farol',
            creator: 'Fotógrafo',
            license: 'by',
            licenseVersion: '4.0',
            width: 1_200,
            height: 800,
          },
        ],
        page: 1,
        hasMore: true,
      }).success,
    ).toBe(true);
    expect(
      dreamImageSearchSchema.safeParse({
        items: [{ id: ID, title: 'Farol', creator: null, license: 'by-nc', width: 1, height: 1 }],
        page: 1,
        hasMore: false,
      }).success,
    ).toBe(false);
  });

  it('a busca online exige termo de 1 a 120 e página até 5', () => {
    expect(dreamOpenverseQuerySchema.parse({ q: 'lighthouse' })).toEqual({
      q: 'lighthouse',
      page: 1,
    });
    expect(dreamOpenverseQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(dreamOpenverseQuerySchema.safeParse({ q: 'a'.repeat(121) }).success).toBe(false);
    expect(dreamOpenverseQuerySchema.safeParse({ q: '<b>farol</b>' }).success).toBe(false);
    expect(dreamOpenverseQuerySchema.safeParse({ q: 'farol', page: 6 }).success).toBe(false);
  });

  it('a biblioteca filtra como a 2.5', () => {
    expect(dreamListQuerySchema.parse({})).toEqual({ sort: 'position', limit: 50 });
    expect(
      dreamListQuerySchema.safeParse({
        status: 'on_the_way',
        areaId: ID,
        tagId: OTHER_ID,
        horizon: 'year',
        boardId: ID,
        cupolaId: OTHER_ID,
        q: 'casa',
        sort: 'horizon',
        cursor: 'abc',
        limit: '10',
      }).success,
    ).toBe(true);
    expect(dreamListQuerySchema.safeParse({ status: 'planejando' }).success).toBe(false);
    expect(dreamListQuerySchema.safeParse({ sort: 'aleatorio' }).success).toBe(false);
    expect(dreamListQuerySchema.safeParse({ boardId: 'none', limit: '10' }).success).toBe(true);
    expect(dreamListQuerySchema.safeParse({ boardId: 'nenhum' }).success).toBe(false);
  });
});

describe('acréscimos nas outras áreas (5.6)', () => {
  it('o painel de conexões da nota ganha dreams, sem quebrar a resposta antiga', () => {
    const base = { tasks: [], events: [], reminders: [] };
    expect(pageAttachedSchema.safeParse(base).success).toBe(true);
    expect(
      pageAttachedSchema.safeParse({ ...base, dreams: [{ id: ID, title: 'Casa de pedra' }] })
        .success,
    ).toBe(true);
    expect(pageAttachedSchema.safeParse({ ...base, dreams: [{ id: ID }] }).success).toBe(false);
    expect(
      pageAttachedSchema.safeParse({
        ...base,
        dreams: Array.from({ length: PAGE_ATTACHED_LIMIT + 1 }, () => ({ id: ID, title: 'Casa' })),
      }).success,
    ).toBe(false);
  });
});
