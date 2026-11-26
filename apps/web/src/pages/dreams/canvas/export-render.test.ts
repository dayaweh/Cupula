import type { DreamCredit, Dream, DreamBoardDetail, DreamBoardItem } from '@cupula/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  boardCredits,
  boardExportConfig,
  exportCredits,
  exportFileName,
  itemsInRect,
  moveCrop,
  requestStageBlob,
  resizeCrop,
  wallpaperConfig,
  wallpaperCrop,
  wallpaperSize,
} from './export-render.ts';

const UNIT = { x: 0, y: 0, width: 1_000, height: 1_000 };

function credit(creator: string | null, license: DreamCredit['license'], version: string | null) {
  return {
    creator,
    creatorUrl: null,
    license,
    licenseVersion: version,
    licenseUrl: null,
    landingUrl: null,
    sourceId: 'source-1',
  } satisfies DreamCredit;
}

describe('exportar o quadro inteiro', () => {
  it('envolve os itens com 64 px de margem e pixelRatio 3', () => {
    const config = boardExportConfig({ x: 0, y: 0, width: 1_308, height: 768 });
    expect(config).not.toBeNull();
    if (config === null) throw new Error('sem configuração');
    expect(config.rect).toEqual({ x: -64, y: -64, width: 1_436, height: 896 });
    expect(config.pixelRatio).toBe(3);
    expect(config.width).toBe(4_308);
    expect(config.height).toBe(2_688);
    expect(config.capped).toBe(false);
  });

  it('cai a razão até caber no teto de 8 000 px', () => {
    const config = boardExportConfig({ x: 0, y: 0, width: 3_000, height: 1_000 });
    expect(config).not.toBeNull();
    if (config === null) throw new Error('sem configuração');
    expect(config.rect).toEqual({ x: -64, y: -64, width: 3_128, height: 1_128 });
    expect(config.width).toBe(8_000);
    expect(config.height).toBe(2_885);
    expect(config.pixelRatio).toBeLessThan(3);
    expect(config.capped).toBe(true);
  });

  it('não cria arquivo para quadro sem itens', () => {
    expect(boardExportConfig(null)).toBeNull();
  });
});

describe('papel de parede', () => {
  it('usa os dois tamanhos do contrato', () => {
    expect(wallpaperSize('16:9')).toEqual({ width: 3_840, height: 2_160 });
    expect(wallpaperSize('9:16')).toEqual({ width: 2_160, height: 3_840 });
  });

  it('centraliza o recorte com a proporção travada', () => {
    expect(wallpaperCrop('9:16', UNIT)).toEqual({
      x: 218.75,
      y: 0,
      width: 562.5,
      height: 1_000,
    });
    expect(wallpaperCrop('16:9', UNIT)).toEqual({
      x: 0,
      y: 218.75,
      width: 1_000,
      height: 562.5,
    });
  });

  it('sai com 3 840 × 2 160 e 2 160 × 3 840', () => {
    const landscape = wallpaperConfig({ x: 100, y: 50, width: 800, height: 450 }, '16:9');
    expect(landscape.pixelRatio).toBe(4.8);
    expect(landscape.width).toBe(3_840);
    expect(landscape.height).toBe(2_160);
    const portrait = wallpaperConfig(wallpaperCrop('9:16', UNIT), '9:16');
    expect(portrait.width).toBe(2_160);
    expect(portrait.height).toBe(3_840);
  });

  it('arrasta o recorte sem sair do quadro', () => {
    const crop = { x: 100, y: 100, width: 400, height: 400 };
    expect(moveCrop(crop, 50, -200, UNIT)).toEqual({ ...crop, x: 150, y: 0 });
    expect(moveCrop(crop, -500, 2_000, UNIT)).toEqual({ ...crop, x: 0, y: 600 });
  });

  it('redimensiona travado na proporção e preso ao quadro', () => {
    const crop = { x: 300, y: 300, width: 400, height: 400 };
    expect(resizeCrop(crop, 1.5, UNIT)).toEqual({
      x: 200,
      y: 200,
      width: 600,
      height: 600,
    });
    expect(resizeCrop(crop, 10, UNIT)).toEqual({ x: 0, y: 0, width: 1_000, height: 1_000 });
  });
});

describe('rodapé de crédito da exportação', () => {
  const cc0 = credit('Ana Lima', 'cc0', null);
  const by = credit('Tomás Reis', 'by', '4.0');
  const sa = credit('Bia Nunes', 'by-sa', '4.0');
  const extra = credit('Caio Sá', 'by', '4.0');

  it('corta em três créditos e guarda a lista completa no txt', () => {
    const result = exportCredits([
      { credit: cc0 },
      { credit: by },
      { credit: sa },
      { credit: extra },
      { credit: null },
    ]);
    expect(result.text).toBe(
      'Imagens: Ana Lima (CC0), Tomás Reis (CC BY 4.0), Bia Nunes (CC BY-SA 4.0) +1',
    );
    expect(result.file).toBe(
      [
        'Imagens do Quadro dos Sonhos',
        '',
        'Ana Lima (CC0)',
        'Tomás Reis (CC BY 4.0)',
        'Bia Nunes (CC BY-SA 4.0)',
        'Caio Sá (CC BY 4.0)',
        '',
      ].join('\n'),
    );
  });

  it('não cria txt quando cabem três', () => {
    const result = exportCredits([{ credit: by }, { credit: sa }, { credit: cc0 }]);
    expect(result.file).toBeNull();
    expect(result.text).toBe(
      'Imagens: Tomás Reis (CC BY 4.0), Bia Nunes (CC BY-SA 4.0), Ana Lima (CC0)',
    );
  });

  it('junta créditos iguais e ignora CC0 sem autor', () => {
    const result = exportCredits([
      { credit: by },
      { credit: by },
      { credit: credit(null, 'cc0', null) },
      { credit: null },
    ]);
    expect(result.text).toBe('Imagens: Tomás Reis (CC BY 4.0)');
    expect(result.file).toBeNull();
  });

  it('sem crédito, sem rodapé', () => {
    expect(exportCredits([{ credit: null }, { credit: null }])).toEqual({
      text: null,
      file: null,
    });
  });
});

function boardItem(
  id: string,
  geometry: { x: number; y: number; width: number; height: number; rotation?: number },
  extra: { kind: 'image'; credit: DreamCredit | null } | { kind: 'dream'; dreamId: string },
): DreamBoardItem {
  const base = {
    id,
    x: geometry.x,
    y: geometry.y,
    width: geometry.width,
    height: geometry.height,
    rotation: geometry.rotation ?? 0,
    z: 1,
    mosaicPosition: 0,
    revision: 1,
  };
  return extra.kind === 'image'
    ? {
        ...base,
        kind: 'image',
        image: { fileId: 'f', thumbFileId: 't', source: 'openverse' },
        credit: extra.credit,
      }
    : { ...base, kind: 'dream', dreamId: extra.dreamId };
}

function boardWith(
  items: DreamBoardItem[],
  dreams: Dream[],
): Pick<DreamBoardDetail, 'items' | 'dreams'> {
  return { items, dreams };
}

function simpleDream(id: string, credit: DreamCredit | null): Dream {
  return {
    id,
    title: id,
    phrase: null,
    cupolaId: null,
    myRole: null,
    status: 'dreaming',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit,
    lifeAreaId: null,
    tagIds: [],
    page: null,
    boardIds: ['board-1'],
    progress: [],
    realizedSuggestion: null,
    realized: null,
    position: 0,
    revision: 1,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

describe('recorte da exportação e rodapé de crédito', () => {
  const CROP = { x: 0, y: 0, width: 100, height: 100 };

  it('pula o item que ficou inteiro fora do recorte', () => {
    const inside = boardItem(
      'a',
      { x: 10, y: 10, width: 40, height: 40 },
      { kind: 'image', credit: null },
    );
    const outside = boardItem(
      'b',
      { x: 200, y: 10, width: 40, height: 40 },
      { kind: 'image', credit: null },
    );
    expect(itemsInRect([inside, outside], CROP).map((item) => item.id)).toEqual(['a']);
  });

  it('conta o item que só cruza o recorte', () => {
    const crossing = boardItem(
      'a',
      { x: 80, y: 10, width: 40, height: 40 },
      { kind: 'image', credit: null },
    );
    expect(itemsInRect([crossing], CROP).map((item) => item.id)).toEqual(['a']);
  });

  it('usa a caixa envolvente girada para decidir a interseção', () => {
    const rotated = boardItem(
      'a',
      { x: 95, y: 0, width: 40, height: 20, rotation: 90 },
      { kind: 'image', credit: null },
    );
    expect(itemsInRect([rotated], CROP)).toEqual([]);
    expect(itemsInRect([{ ...rotated, rotation: 0 }], CROP).map((item) => item.id)).toEqual(['a']);
  });

  it('lista só o crédito da imagem que cruza o recorte', () => {
    const visible = credit('Ana Lima', 'by', '4.0');
    const hidden = credit('Tomás Reis', 'by', '4.0');
    const board = boardWith(
      [
        boardItem('a', { x: 10, y: 10, width: 40, height: 40 }, { kind: 'image', credit: visible }),
        boardItem('b', { x: 500, y: 10, width: 40, height: 40 }, { kind: 'image', credit: hidden }),
      ],
      [],
    );
    expect(boardCredits(board, CROP).text).toBe('Imagens: Ana Lima (CC BY 4.0)');
  });

  it('lista só o crédito do sonho cujo cartão cruza o recorte', () => {
    const near = simpleDream('near', credit('Bia Nunes', 'by-sa', '4.0'));
    const far = simpleDream('far', credit('Caio Sá', 'by', '4.0'));
    const board = boardWith(
      [
        boardItem('a', { x: 10, y: 10, width: 40, height: 40 }, { kind: 'dream', dreamId: 'near' }),
        boardItem('b', { x: 500, y: 10, width: 40, height: 40 }, { kind: 'dream', dreamId: 'far' }),
      ],
      [near, far],
    );
    expect(boardCredits(board, CROP).text).toBe('Imagens: Bia Nunes (CC BY-SA 4.0)');
  });
});

describe('arquivo PNG', () => {
  it('nomeia com o quadro normalizado e o dia', () => {
    expect(exportFileName('Casa de pedra — 2027!', '2027-03-15')).toBe(
      'quadro-casa-de-pedra-2027-2027-03-15.png',
    );
    expect(exportFileName('  ', '2027-03-15')).toBe('quadro-2027-03-15.png');
  });

  it('pede o PNG ao palco com a área calculada, no molde do Konva 10', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const toBlob = vi.fn((config: { callback: (value: Blob | null) => void }): Promise<Blob> => {
      config.callback(blob);
      return Promise.resolve(blob);
    });
    const result = await requestStageBlob(
      { toBlob },
      { x: -64, y: -64, width: 1_436, height: 896, pixelRatio: 3 },
    );
    expect(result).toBe(blob);
    const config = toBlob.mock.calls[0]?.[0];
    expect(config).toMatchObject({
      x: -64,
      y: -64,
      width: 1_436,
      height: 896,
      pixelRatio: 3,
      mimeType: 'image/png',
    });
    expect(typeof config?.callback).toBe('function');
  });

  it('aceita a promessa do palco sem callback', async () => {
    const blob = new Blob(['png'], { type: 'image/png' });
    const toBlob = vi.fn(() => Promise.resolve(blob));
    await expect(
      requestStageBlob({ toBlob }, { x: 0, y: 0, width: 10, height: 10, pixelRatio: 1 }),
    ).resolves.toBe(blob);
  });

  it('recusa quando o palco não produz o blob', async () => {
    await expect(
      requestStageBlob(
        {
          toBlob: (config) => {
            config.callback(null);
            return Promise.resolve(new Blob());
          },
        },
        {
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          pixelRatio: 1,
        },
      ),
    ).rejects.toThrow();
  });
});
