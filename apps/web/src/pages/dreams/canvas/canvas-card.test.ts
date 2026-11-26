import type { Dream, DreamBoardItem, DreamProgress } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { dreamCardContent, textItemFontSize, textItemFontStyle } from './canvas-card.ts';

function makeDream(overrides: Partial<Dream> = {}): Dream {
  return {
    id: 'dream-1',
    title: 'Casa de pedra com vista para o mar',
    phrase: 'Acordar com o mar ao fundo.',
    cupolaId: null,
    myRole: null,
    status: 'on_the_way',
    horizon: { kind: 'year', year: 2027, day: null },
    image: null,
    credit: null,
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
    ...overrides,
  };
}

function goalProgress(percent: number): DreamProgress {
  return {
    linkId: 'link-1',
    targetType: 'goal',
    targetId: 'goal-1',
    title: 'Juntar a entrada',
    label: `meta ${String(percent)}%`,
    percent,
    fulfilled: false,
  };
}

function textItem(overrides: Partial<Extract<DreamBoardItem, { kind: 'text' }>> = {}) {
  return {
    id: 'item-1',
    kind: 'text' as const,
    x: 96,
    y: 46,
    width: 340,
    height: 120,
    rotation: -2,
    z: 2,
    mosaicPosition: 0,
    revision: 1,
    text: '2027 é o ano da casa',
    textStyle: 'title' as const,
    ...overrides,
  };
}

describe('cartão de sonho na área livre', () => {
  it('mostra título, selo "a caminho" e a linha de progresso', () => {
    const content = dreamCardContent(makeDream({ progress: [goalProgress(40)] }), t);
    expect(content.title).toBe('Casa de pedra com vista para o mar');
    expect(content.status).toBe('a caminho');
    expect(content.progress).toBe('meta 40%');
    expect(content.progressRatio).toBe(0.4);
  });

  it('não mostra selo nem progresso no sonho sonhando', () => {
    const content = dreamCardContent(makeDream({ status: 'dreaming' }), t);
    expect(content.status).toBeNull();
    expect(content.progress).toBeNull();
    expect(content.progressRatio).toBeNull();
  });

  it('arredonda o progresso que vem quebrado', () => {
    const content = dreamCardContent(makeDream({ progress: [goalProgress(33.6)] }), t);
    expect(content.progressRatio).toBe(0.34);
  });

  it('mostra o selo da sugestão de realizado no cartão', () => {
    const content = dreamCardContent(
      makeDream({
        realizedSuggestion: { targetType: 'goal', targetId: 'goal-1', title: 'Juntar a entrada' },
      }),
      t,
    );
    expect(content.suggestion).toBe('Marcar como realizado?');
  });

  it('sem sugestão, o cartão não mostra o selo', () => {
    expect(dreamCardContent(makeDream(), t).suggestion).toBeNull();
  });

  it('usa a serifa grande no título e a cursiva na frase', () => {
    expect(textItemFontSize(textItem().textStyle, 340)).toBe(38);
    expect(textItemFontStyle('title')).toBe('normal');
    expect(textItemFontSize(textItem({ textStyle: 'phrase' }).textStyle, 250)).toBe(21);
    expect(textItemFontStyle('phrase')).toBe('italic');
  });

  it('encolhe a frase-título no item estreito do celular', () => {
    expect(textItemFontSize(textItem().textStyle, 162)).toBe(18);
    expect(textItemFontSize(textItem({ textStyle: 'phrase' }).textStyle, 162)).toBe(14);
  });
});
