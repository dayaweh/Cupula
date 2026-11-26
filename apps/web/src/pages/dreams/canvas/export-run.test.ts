import type { Dream, DreamBoardDetail, DreamCredit } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { creditsOf } from './export-run.ts';
import { footerFontSize } from './export-render.ts';

function credit(creator: string): DreamCredit {
  return {
    creator,
    creatorUrl: null,
    license: 'by',
    licenseVersion: '4.0',
    licenseUrl: null,
    landingUrl: null,
    sourceId: 'source-1',
  };
}

function dream(id: string, creditValue: DreamCredit | null): Dream {
  return {
    id,
    title: id,
    phrase: null,
    cupolaId: null,
    myRole: null,
    status: 'dreaming',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit: creditValue,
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

function board(): DreamBoardDetail {
  return {
    id: 'board-1',
    name: 'Meu quadro',
    cupolaId: null,
    myRole: null,
    isMain: true,
    background: 'paper',
    backgroundImage: null,
    layoutRevision: 1,
    position: 0,
    counts: { dreams: 2, items: 2 },
    revision: 1,
    items: [
      {
        id: 'item-a',
        kind: 'dream',
        dreamId: 'dream-a',
        x: 10,
        y: 10,
        width: 200,
        height: 200,
        rotation: 0,
        z: 1,
        mosaicPosition: 0,
        revision: 1,
      },
      {
        id: 'item-b',
        kind: 'dream',
        dreamId: 'dream-b',
        x: 900,
        y: 10,
        width: 200,
        height: 200,
        rotation: 0,
        z: 2,
        mosaicPosition: 1,
        revision: 1,
      },
    ],
    dreams: [dream('dream-a', credit('Ana Lima')), dream('dream-b', credit('Tomás Reis'))],
  };
}

describe('rodapé de crédito do PNG', () => {
  it('diminui a fonte do rodapé até o crédito inteiro caber no recorte', () => {
    const measure = (size: number) => size * 20;
    expect(footerFontSize(measure, 1_000)).toBe(16);
    expect(footerFontSize(measure, 200)).toBe(10);
    expect(footerFontSize(measure, 10)).toBe(9);
  });

  it('só lista o crédito do item que cruza o recorte exportado', () => {
    const credits = creditsOf(board(), { x: 0, y: 0, width: 300, height: 300 });
    expect(credits.text).toBe('Imagens: Ana Lima (CC BY 4.0)');
    expect(credits.file).toBeNull();
  });

  it('sem item que cruze o recorte, não há rodapé', () => {
    expect(creditsOf(board(), { x: 400, y: 0, width: 300, height: 300 })).toEqual({
      text: null,
      file: null,
    });
  });
});
