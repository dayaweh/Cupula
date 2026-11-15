/**
 * Rótulos do grafo de links (QA-1-16).
 *
 * O desenho é decorativo: a lista abaixo do SVG é o caminho acessível. Mesmo assim, um rótulo
 * por cima de outro não se lê. Este módulo decide, de forma determinística, onde cada rótulo
 * cabe: abaixo do nó, acima dele ou escondido quando nenhuma das duas posições está livre. O
 * título inteiro continua disponível no `<title>` do nó e na lista.
 *
 * Tudo em coordenadas do `viewBox`; a medição é uma aproximação da fonte (sem `getBBox`, para
 * rodar igual no servidor de testes e no navegador e não depender de layout).
 */

/** Nó já posicionado pelo layout de força. */
export interface LabelNode {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
}

export interface LabelOptions {
  readonly radius: number;
  readonly fontSize: number;
  readonly maxChars: number;
}

export interface LabelPlacement {
  readonly id: string;
  /** Texto truncado com reticências quando passa de `maxChars`. */
  readonly text: string;
  readonly x: number;
  /** Linha de base do `<text>`. */
  readonly y: number;
  readonly visible: boolean;
  readonly width: number;
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Largura média de um caractere em relação ao tamanho da fonte (Figtree, aproximada). */
const CHAR_WIDTH = 0.58;
/** Distância entre a borda do nó e o rótulo. */
const GAP = 3;
/** Folga entre rótulos e entre rótulo e nó. */
const PADDING = 2;

function truncate(title: string, maxChars: number): string {
  const chars = Array.from(title);
  if (chars.length <= maxChars) return title;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

function boxesOverlap(a: Box, b: Box): boolean {
  return (
    a.left < b.right + PADDING &&
    a.right + PADDING > b.left &&
    a.top < b.bottom + PADDING &&
    a.bottom + PADDING > b.top
  );
}

function nodeBox(node: LabelNode, radius: number): Box {
  return {
    left: node.x - radius,
    top: node.y - radius,
    right: node.x + radius,
    bottom: node.y + radius,
  };
}

function labelBox(x: number, baseline: number, width: number, fontSize: number): Box {
  // A caixa cobre a ascendente e a descendente aproximadas da fonte.
  return {
    left: x - width / 2,
    top: baseline - fontSize * 0.8,
    right: x + width / 2,
    bottom: baseline + fontSize * 0.3,
  };
}

/**
 * Coloca os rótulos sem sobreposição.
 *
 * Ordem determinística (primeiro por `y`, depois por `x`, depois por `id`) para que dois nós na
 * mesma altura não troquem de posição entre renders. Cada rótulo tenta abaixo do nó, depois
 * acima; se as duas caixas colidirem com um nó ou com um rótulo já colocado, fica invisível.
 */
export function placeGraphLabels(
  nodes: readonly LabelNode[],
  options: LabelOptions,
): readonly LabelPlacement[] {
  const { radius, fontSize, maxChars } = options;
  const ordered = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id));
  const circles = nodes.map((node) => nodeBox(node, radius));
  const placed: Box[] = [];
  const result = new Map<string, LabelPlacement>();

  for (const node of ordered) {
    const text = truncate(node.title, maxChars);
    const width = Math.max(24, Array.from(text).length * fontSize * CHAR_WIDTH);
    const candidates = [
      node.y + radius + GAP + fontSize * 0.8,
      node.y - radius - GAP - fontSize * 0.3,
    ];
    const ownIndex = nodes.indexOf(node);

    let chosen: LabelPlacement | null = null;
    for (const baseline of candidates) {
      const box = labelBox(node.x, baseline, width, fontSize);
      const hitsCircle = circles.some(
        (circle, index) => index !== ownIndex && boxesOverlap(box, circle),
      );
      const hitsLabel = placed.some((box2) => boxesOverlap(box, box2));
      if (!hitsCircle && !hitsLabel) {
        placed.push(box);
        chosen = { id: node.id, text, x: node.x, y: baseline, visible: true, width };
        break;
      }
    }

    if (chosen === null) {
      chosen = {
        id: node.id,
        text,
        x: node.x,
        y: node.y + radius + GAP + fontSize * 0.8,
        visible: false,
        width,
      };
    }
    result.set(node.id, chosen);
  }

  // Devolve na ordem original para o render não depender da ordenação interna.
  return nodes.map(
    (node) =>
      result.get(node.id) ?? {
        id: node.id,
        text: truncate(node.title, maxChars),
        x: node.x,
        y: node.y,
        visible: false,
        width: 0,
      },
  );
}
