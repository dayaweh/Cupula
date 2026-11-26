import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import { canvasAnnouncement } from './canvas-announce.ts';
import {
  canEditRole,
  pinchTransform,
  readOnlyMode,
  touchCenter,
  touchDistance,
  wheelZoom,
} from './canvas-mode.ts';

describe('celular na área livre', () => {
  it('é só leitura em 360 px e com ponteiro grosso', () => {
    expect(readOnlyMode({ narrow: true, coarsePointer: false, canEdit: true })).toBe(true);
    expect(readOnlyMode({ narrow: false, coarsePointer: true, canEdit: true })).toBe(true);
  });

  it('edita no computador quando o papel permite', () => {
    expect(readOnlyMode({ narrow: false, coarsePointer: false, canEdit: true })).toBe(false);
    expect(readOnlyMode({ narrow: false, coarsePointer: false, canEdit: false })).toBe(true);
  });

  it('diz que a edição é no computador', () => {
    expect(t('dreamCanvas.readOnly')).toBe('Edite a área livre no computador.');
  });

  it('o leitor de cúpula também fica só na leitura', () => {
    expect(canEditRole('viewer')).toBe(false);
    expect(canEditRole('editor')).toBe(true);
    expect(canEditRole('owner')).toBe(true);
    expect(canEditRole(null)).toBe(true);
  });
});

describe('zoom com Ctrl e roda', () => {
  it('aproxima rodando para cima e afasta rodando para baixo', () => {
    expect(wheelZoom(1, -100)).toBe(1.5);
    expect(wheelZoom(1, 100)).toBe(0.75);
    expect(wheelZoom(0.25, 100)).toBe(0.25);
    expect(wheelZoom(4, -100)).toBe(4);
  });
});

describe('gesto de dois dedos', () => {
  it('mede a distância e o meio entre os dedos', () => {
    expect(touchDistance({ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 100 })).toBe(100);
    expect(touchDistance({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 })).toBe(50);
    expect(touchCenter({ clientX: 100, clientY: 100 }, { clientX: 200, clientY: 200 })).toEqual({
      x: 150,
      y: 150,
    });
  });

  it('anda com os dois dedos sem mudar o zoom', () => {
    const start = {
      zoom: 1,
      pan: { x: 0, y: 0 },
      center: { x: 150, y: 100 },
      distance: 100,
    };
    expect(pinchTransform(start, { x: 200, y: 100 }, 100)).toEqual({
      zoom: 1,
      pan: { x: 50, y: 0 },
    });
  });

  it('aproxima mantendo o ponto do meio parado', () => {
    const start = {
      zoom: 1,
      pan: { x: 50, y: 0 },
      center: { x: 150, y: 100 },
      distance: 100,
    };
    expect(pinchTransform(start, { x: 150, y: 100 }, 200)).toEqual({
      zoom: 2,
      pan: { x: -50, y: -100 },
    });
  });

  it('prende a pinça entre 25% e 400%', () => {
    const start = {
      zoom: 1,
      pan: { x: 0, y: 0 },
      center: { x: 0, y: 0 },
      distance: 100,
    };
    expect(pinchTransform(start, { x: 0, y: 0 }, 10).zoom).toBe(0.25);
    expect(pinchTransform(start, { x: 0, y: 0 }, 1_000).zoom).toBe(4);
  });
});

describe('anúncios para leitor de tela', () => {
  it('anuncia mover, girar, redimensionar, apagar, desfazer e refazer', () => {
    expect(canvasAnnouncement({ type: 'move' }, t)).toBe('Cartão movido');
    expect(canvasAnnouncement({ type: 'rotate', degrees: 8 }, t)).toBe('Girado 8°');
    expect(canvasAnnouncement({ type: 'resize' }, t)).toBe('Tamanho alterado');
    expect(canvasAnnouncement({ type: 'delete' }, t)).toBe('Item apagado');
    expect(canvasAnnouncement({ type: 'undo' }, t)).toBe('Desfeito');
    expect(canvasAnnouncement({ type: 'redo' }, t)).toBe('Refeito');
  });

  it('não anuncia o que não mudou', () => {
    expect(canvasAnnouncement(null, t)).toBeNull();
    expect(canvasAnnouncement({ type: 'deselect' }, t)).toBe('Seleção limpa');
  });
});
