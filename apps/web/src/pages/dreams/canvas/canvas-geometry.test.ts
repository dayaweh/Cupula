import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  centeredGeometry,
  clampGeometry,
  clampZoom,
  fitPan,
  fitZoom,
  moveGeometry,
  nodeGeometry,
  resizeGeometry,
  rotateGeometry,
  rotationSnaps,
  snapRotation,
  stagePanAfterDrag,
  toolbarPosition,
  transformGeometry,
  viewCenter,
  zoomIn,
  zoomOut,
} from './canvas-geometry.ts';
const base = { x: 100, y: 200, width: 200, height: 150, rotation: 0, z: 3 };

describe('arrastar, girar e redimensionar', () => {
  it('arrastar move o item e prende a posição nas faixas do contrato', () => {
    expect(moveGeometry(base, 20, -30)).toMatchObject({ x: 120, y: 170 });
    expect(moveGeometry({ ...base, x: 19_995 }, 20, 0).x).toBe(20_000);
    expect(moveGeometry({ ...base, y: -19_995 }, 0, -20).y).toBe(-20_000);
  });

  it('redimensionar por teclado muda 5% e respeita o mínimo e o máximo', () => {
    expect(resizeGeometry(base, 1.05)).toMatchObject({ width: 210, height: 158 });
    expect(resizeGeometry(base, 0.95)).toMatchObject({ width: 190, height: 143 });
    expect(resizeGeometry({ ...base, width: 40, height: 40 }, 0.95)).toMatchObject({
      width: 40,
      height: 40,
    });
    expect(resizeGeometry({ ...base, width: 4_000, height: 4_000 }, 1.05)).toMatchObject({
      width: 4_000,
      height: 4_000,
    });
  });

  it('gira 1° e 15° com Shift, dando a volta em 180', () => {
    expect(rotateGeometry(base, -1).rotation).toBe(-1);
    expect(rotateGeometry(base, -15).rotation).toBe(-15);
    expect(rotateGeometry({ ...base, rotation: 180 }, 1).rotation).toBe(-179);
    expect(rotateGeometry({ ...base, rotation: -180 }, -1).rotation).toBe(179);
  });

  it('encaixa a rotação a cada 15° segurando Shift no Transformer', () => {
    expect(snapRotation(52, false)).toBe(52);
    expect(snapRotation(52, true)).toBe(45);
    expect(snapRotation(-8, true)).toBe(-15);
    const snaps = rotationSnaps(true);
    expect(snaps).toHaveLength(24);
    expect(snaps).toContain(0);
    expect(snaps).toContain(15);
    expect(snaps).toContain(345);
    expect(rotationSnaps(false)).toHaveLength(0);
  });

  it('a transformação lê a escala do nó e prende a caixa', () => {
    const geometry = transformGeometry(base, {
      x: 120.4,
      y: 210.6,
      width: 10,
      height: 5_000,
      rotation: 181,
    });
    expect(geometry).toEqual({ x: 120, y: 211, width: 40, height: 4_000, rotation: 180, z: 3 });
  });

  it('lê a escala do nó das alças antes de zerar o redimensionamento', () => {
    const geometry = nodeGeometry(
      {
        x: () => 10,
        y: () => 20,
        width: () => 200,
        height: () => 150,
        rotation: () => 8,
        scaleX: () => 1.5,
        scaleY: () => 0.5,
      },
      4,
    );
    expect(geometry).toEqual({ x: 10, y: 20, width: 300, height: 75, rotation: 8, z: 4 });
  });

  it('arrastar um cartão não move a vista: só o palco arrastado vira panorâmica', () => {
    const stage = { x: () => 70, y: () => 40 };
    const card = { x: () => 590, y: () => 300 };
    expect(stagePanAfterDrag(card, stage)).toBeNull();
    expect(stagePanAfterDrag(stage, stage)).toEqual({ x: 70, y: 40 });
    expect(stagePanAfterDrag({ x: () => 12.4, y: () => -3.6 }, null)).toBeNull();
    const itself = { x: () => 12.4, y: () => -3.6 };
    expect(stagePanAfterDrag(itself, itself)).toEqual({ x: 12, y: -4 });
  });

  it('a geometria presa continua inteira e dentro das faixas', () => {
    expect(clampGeometry({ ...base, x: 1.6, y: 2.4, width: 39.6, rotation: -181 })).toEqual({
      x: 2,
      y: 2,
      width: 40,
      height: 150,
      rotation: -180,
      z: 3,
    });
  });
});

describe('zoom da área livre', () => {
  it('fica entre 25% e 400%', () => {
    expect(clampZoom(0.1)).toBe(0.25);
    expect(clampZoom(9)).toBe(4);
    expect(clampZoom(1)).toBe(1);
  });

  it('sobe e desce pelos passos de zoom', () => {
    expect(zoomIn(1)).toBe(1.5);
    expect(zoomIn(1.2)).toBe(1.5);
    expect(zoomOut(1)).toBe(0.75);
    expect(zoomOut(1.2)).toBe(1);
    expect(zoomIn(4)).toBe(4);
    expect(zoomOut(0.25)).toBe(0.25);
  });

  it('ajustar à tela cabe o desenho com respiro', () => {
    expect(fitZoom({ width: 1_000, height: 500 }, { width: 1_280, height: 700 }, 64)).toBe(1.14);
    expect(fitZoom({ width: 4_000, height: 3_000 }, { width: 1_280, height: 700 }, 64)).toBe(0.25);
  });

  it('centraliza o desenho ao ajustar à tela', () => {
    expect(
      fitPan({ x: 100, y: 100, width: 1_000, height: 500 }, { width: 1_280, height: 700 }, 1),
    ).toEqual({ x: 40, y: 0 });
  });
});

describe('posições em espaço de tela', () => {
  it('põe a mini-barra acima das alças, como no protótipo', () => {
    expect(toolbarPosition({ x: 118, y: 390 }, 1, { x: 0, y: 0 })).toEqual({ x: 118, y: 292 });
    expect(toolbarPosition({ x: 118, y: 390 }, 2, { x: 10, y: 20 })).toEqual({ x: 246, y: 702 });
  });

  it('mede a caixa dos itens girados', () => {
    expect(boundsOf([{ id: 'a', ...base, rotation: 90 }])).toEqual({
      x: 125,
      y: 175,
      width: 150,
      height: 200,
    });
    expect(boundsOf([])).toBeNull();
  });
});

describe('item novo no centro da vista', () => {
  it('acha o centro do mundo visível com pan e zoom', () => {
    expect(viewCenter({ width: 1_280, height: 700 }, { zoom: 1, pan: { x: 0, y: 0 } })).toEqual({
      x: 640,
      y: 350,
    });
    expect(viewCenter({ width: 1_280, height: 700 }, { zoom: 2, pan: { x: 100, y: -50 } })).toEqual(
      {
        x: 270,
        y: 200,
      },
    );
  });

  it('centraliza o item novo e mantém o tamanho do servidor', () => {
    expect(centeredGeometry({ width: 240, height: 180 }, { x: 640, y: 350 })).toEqual({
      x: 520,
      y: 260,
    });
    expect(centeredGeometry({ width: 265, height: 199 }, { x: 270, y: 200 })).toEqual({
      x: 138,
      y: 101,
    });
  });
});
