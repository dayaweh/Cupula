/**
 * Isolamento bidi para texto do usuário fora do HTML comum (SVG e <option>).
 *
 * Em HTML usamos `<bdi>` ou `dir="auto"`. Em SVG e em `<option>` não há como aninhar um
 * elemento, então o texto vai cercado por FSI/PDI (U+2068/U+2069): uma marca de direção
 * U+202E no título não rearruma o rótulo estático em volta, nem no desenho do grafo nem na
 * lista de blocos do lembrete (SEG-1-04).
 */

const FIRST_STRONG_ISOLATE = '\u2068';
const POP_DIRECTIONAL_ISOLATE = '\u2069';

export function isolateDirection(value: string): string {
  return `${FIRST_STRONG_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`;
}
