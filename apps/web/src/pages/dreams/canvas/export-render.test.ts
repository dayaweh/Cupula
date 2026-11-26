import type { DreamCredit } from '@cupula/contracts';
import { describe, expect, it, vi } from 'vitest';
import {
  boardExportConfig,
  exportCredits,
  exportFileName,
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
