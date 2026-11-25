import { describe, expect, it } from 'vitest';
import type { LayoutItem } from './layout.ts';
import { boundsOf, centerOf, clampGeometry, diffLayout, mosaicMove, nextZ } from './layout.ts';

const IDS = ['a', 'b', 'c'];

describe('layout: clampGeometry', () => {
  it('prende a posição em −20 000 a 20 000', () => {
    expect(
      clampGeometry({ x: 25_000, y: -25_000, width: 300, height: 200, rotation: 0, z: 1 }),
    ).toEqual({ x: 20_000, y: -20_000, width: 300, height: 200, rotation: 0, z: 1 });
  });

  it('prende o tamanho em 40 a 4 000', () => {
    expect(clampGeometry({ x: 0, y: 0, width: 10, height: 5_000, rotation: 0, z: 0 })).toEqual({
      x: 0,
      y: 0,
      width: 40,
      height: 4_000,
      rotation: 0,
      z: 0,
    });
  });

  it('prende a rotação em −180 a 180', () => {
    expect(
      clampGeometry({ x: 0, y: 0, width: 300, height: 200, rotation: 270, z: 0 }).rotation,
    ).toBe(180);
    expect(
      clampGeometry({ x: 0, y: 0, width: 300, height: 200, rotation: -270, z: 0 }).rotation,
    ).toBe(-180);
  });

  it('arredonda para inteiro', () => {
    expect(
      clampGeometry({ x: 10.4, y: 10.6, width: 39.4, height: 40.5, rotation: 8.5, z: 2 }),
    ).toEqual({ x: 10, y: 11, width: 40, height: 41, rotation: 9, z: 2 });
  });

  it('mantém o que já está dentro da faixa', () => {
    const geometry = { x: -1_000, y: 2_000, width: 320, height: 240, rotation: -8, z: 3 };
    expect(clampGeometry(geometry)).toEqual(geometry);
  });
});

describe('layout: nextZ', () => {
  it('quadro vazio começa em zero', () => {
    expect(nextZ([])).toBe(0);
  });

  it('entra acima da maior camada', () => {
    expect(nextZ([{ z: 0 }, { z: 4 }, { z: 2 }])).toBe(5);
  });
});

describe('layout: centerOf', () => {
  it('devolve o centro da vista', () => {
    expect(centerOf({ x: 0, y: 0, width: 1_000, height: 600 })).toEqual({ x: 500, y: 300 });
  });

  it('acompanha a panorâmica', () => {
    expect(centerOf({ x: -100, y: 40, width: 1_000, height: 600 })).toEqual({ x: 400, y: 340 });
  });
});

describe('layout: boundsOf', () => {
  it('quadro vazio não tem caixa', () => {
    expect(boundsOf([])).toBeNull();
  });

  it('um item sem rotação usa o próprio retângulo', () => {
    expect(
      boundsOf([{ id: 'a', x: 100, y: 200, width: 300, height: 200, rotation: 0, z: 0 }]),
    ).toEqual({ x: 100, y: 200, width: 300, height: 200 });
  });

  it('envolve todos os itens', () => {
    expect(
      boundsOf([
        { id: 'a', x: 100, y: 200, width: 300, height: 200, rotation: 0, z: 0 },
        { id: 'b', x: 500, y: 100, width: 100, height: 100, rotation: 0, z: 1 },
      ]),
    ).toEqual({ x: 100, y: 100, width: 500, height: 300 });
  });

  it('girar 90° troca largura por altura', () => {
    expect(
      boundsOf([{ id: 'a', x: 100, y: 100, width: 200, height: 100, rotation: 90, z: 0 }]),
    ).toEqual({ x: 150, y: 50, width: 100, height: 200 });
  });

  it('girar 8° cresce a caixa em volta', () => {
    const bounds = boundsOf([{ id: 'a', x: 0, y: 0, width: 300, height: 200, rotation: 8, z: 0 }]);
    expect(bounds).not.toBeNull();
    if (bounds !== null) {
      expect(bounds.width).toBeCloseTo(324.9, 1);
      expect(bounds.height).toBeCloseTo(239.8, 1);
      expect(bounds.x).toBeCloseTo(-12.5, 1);
      expect(bounds.y).toBeCloseTo(-19.9, 1);
    }
  });
});

describe('layout: diffLayout', () => {
  const A: LayoutItem = { id: 'a', x: 0, y: 0, width: 300, height: 200, rotation: 0, z: 0 };
  const B: LayoutItem = { id: 'b', x: 400, y: 0, width: 300, height: 200, rotation: 0, z: 1 };
  const base = [A, B];

  it('sem mudança não há nada a gravar', () => {
    expect(diffLayout(base, [A, B])).toEqual([]);
  });

  it('devolve só o item movido', () => {
    const moved = { ...B, x: 480, y: 60 };
    expect(diffLayout(base, [A, moved])).toEqual([moved]);
  });

  it('camada conta como mudança', () => {
    const raised = { ...B, z: 3 };
    expect(diffLayout(base, [A, raised])).toEqual([raised]);
  });

  it('item novo entra e item que sumiu não vira remoção', () => {
    const added: LayoutItem = { id: 'c', x: 0, y: 0, width: 100, height: 100, rotation: 0, z: 9 };
    expect(diffLayout(base, [A, added])).toEqual([added]);
  });
});

describe('layout: mosaicMove', () => {
  it('move para cima', () => {
    expect(mosaicMove(IDS, 'b', 'up')).toEqual({
      previous: ['a', 'b', 'c'],
      order: ['b', 'a', 'c'],
    });
  });

  it('move para baixo', () => {
    expect(mosaicMove(IDS, 'b', 'down')).toEqual({
      previous: ['a', 'b', 'c'],
      order: ['a', 'c', 'b'],
    });
  });

  it('move para o topo', () => {
    expect(mosaicMove(IDS, 'c', 'top')).toEqual({
      previous: ['a', 'b', 'c'],
      order: ['c', 'a', 'b'],
    });
  });

  it('move para o fim', () => {
    expect(mosaicMove(IDS, 'a', 'end')).toEqual({
      previous: ['a', 'b', 'c'],
      order: ['b', 'c', 'a'],
    });
  });

  it('no limite a ordem não muda', () => {
    expect(mosaicMove(IDS, 'a', 'up')).toEqual({ previous: IDS, order: IDS });
    expect(mosaicMove(IDS, 'a', 'top')).toEqual({ previous: IDS, order: IDS });
    expect(mosaicMove(IDS, 'c', 'down')).toEqual({ previous: IDS, order: IDS });
    expect(mosaicMove(IDS, 'c', 'end')).toEqual({ previous: IDS, order: IDS });
  });

  it('item desconhecido não muda a ordem', () => {
    expect(mosaicMove(IDS, 'zzz', 'top')).toEqual({ previous: IDS, order: IDS });
  });
});
