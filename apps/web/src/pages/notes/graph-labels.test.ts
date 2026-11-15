import { describe, expect, it } from 'vitest';

import { placeGraphLabels, type LabelNode, type LabelPlacement } from './graph-labels.ts';

/*
 * Rótulos do grafo (QA-1-16). A função é pura e não depende de layout do DOM; os testes travam
 * o que o desenho precisa: texto truncado, nenhum rótulo visível por cima de outro nó/rótulo e
 * resultado determinístico (a mesma consulta desenha o mesmo grafo).
 */

const OPCOES = { radius: 18, fontSize: 14, maxChars: 28 };

function node(id: string, title: string, x: number, y: number): LabelNode {
  return { id, title, x, y };
}

function boxOf(placement: LabelPlacement) {
  return {
    left: placement.x - placement.width / 2,
    right: placement.x + placement.width / 2,
    top: placement.y - OPCOES.fontSize * 0.8,
    bottom: placement.y + OPCOES.fontSize * 0.3,
  };
}

function intersects(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

describe('placeGraphLabels', () => {
  it('trunca o título com reticências no limite de caracteres', () => {
    const title = 'Uma nota com um título bem comprido demais para o desenho';
    const [placement] = placeGraphLabels([node('a', title, 100, 100)], {
      ...OPCOES,
      maxChars: 12,
    });

    expect(placement?.text).toHaveLength(12);
    expect(placement?.text.endsWith('…')).toBe(true);
    expect(title.startsWith(placement?.text.slice(0, -1) ?? '')).toBe(true);
  });

  it('não deixa rótulo visível em cima de outro nó nem de outro rótulo', () => {
    // Dois nós próximos na vertical e um terceiro logo abaixo: os rótulos precisam se afastar.
    const nodes = [
      node('a', 'Rotina da manhã', 100, 100),
      node('b', 'Projetos', 100, 138),
      node('c', 'Cúpula', 102, 176),
      node('d', 'Leituras', 260, 100),
    ];
    const placements = placeGraphLabels(nodes, OPCOES);
    const visibles = placements.filter((placement) => placement.visible);

    for (const placement of visibles) {
      const box = boxOf(placement);
      for (const other of nodes) {
        if (other.id === placement.id) continue;
        const circle = {
          left: other.x - OPCOES.radius,
          right: other.x + OPCOES.radius,
          top: other.y - OPCOES.radius,
          bottom: other.y + OPCOES.radius,
        };
        expect(intersects(box, circle), `${placement.id} sobre ${other.id}`).toBe(false);
      }
      for (const other of visibles) {
        if (other.id === placement.id) continue;
        expect(intersects(box, boxOf(other)), `${placement.id} sobre o rótulo de ${other.id}`).toBe(
          false,
        );
      }
    }
  });

  it('esconde o rótulo quando nem acima nem abaixo há espaço', () => {
    // Nós empilhados a cada 20 px, todos com rótulos largos: só os que couberem aparecem.
    const nodes = Array.from({ length: 8 }, (_, index) =>
      node(`n${String(index)}`, 'Título comprido do nó', 100, 100 + index * 20),
    );
    const placements = placeGraphLabels(nodes, OPCOES);

    expect(placements.some((placement) => !placement.visible)).toBe(true);
    expect(placements.some((placement) => placement.visible)).toBe(true);
  });

  it('a ordem de entrada não muda a posição escolhida (render determinístico)', () => {
    const nodes = [
      node('a', 'Alfa', 100, 100),
      node('b', 'Beta', 104, 130),
      node('c', 'Gama', 300, 120),
    ];
    const direto = placeGraphLabels(nodes, OPCOES);
    const invertido = placeGraphLabels([...nodes].reverse(), OPCOES);
    const porId = new Map(invertido.map((placement) => [placement.id, placement]));

    for (const placement of direto) {
      const outro = porId.get(placement.id);
      expect(outro?.y).toBe(placement.y);
      expect(outro?.visible).toBe(placement.visible);
      expect(outro?.text).toBe(placement.text);
    }
  });
});
