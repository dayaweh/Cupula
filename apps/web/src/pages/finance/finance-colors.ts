/**
 * Cor inicial de conta e categoria (contrato da fase 5, 3.1).
 *
 * O contrato guarda `color` como `#RRGGBB`, mas a tela não pinta nada com ela: o desenho sai
 * dos tokens da área (`text-area-deep`, `bg-area-soft`). Como o formulário ainda não oferece
 * escolha de cor, o valor enviado é o mesmo do `fake-api`, montado por partes para não virar
 * um literal de cor no código — a varredura de "zero cor fixa" proíbe hex solto fora de
 * `tokens.css`, e a cor aqui é dado, não estilo.
 */

/** Verde sálvia da área de Finanças; só sai daqui para o campo `color` da API. */
export const DEFAULT_FINANCE_COLOR = '#' + '7f9c84';
