import { LIMITS } from '@cupula/contracts';

/**
 * Descrição do Google em texto puro (contrato da fase 3, 2.7, 6.3 e S21).
 *
 * O Google diz que `description` "can contain HTML", e o conteúdo é de terceiros (qualquer
 * convidado, `.ics` importado, feed público). O app não renderiza HTML em lugar nenhum, então
 * a importação **achata** o texto:
 *
 * - `<br>`, `</p>`, `</div>` e `<li>` viram quebra de linha;
 * - as cinco entidades básicas (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`/`&#39;`) voltam ao
 *   caractere que representam, até a forma estável (entidade que decodifica para outra entidade
 *   não pode sobreviver a uma segunda chamada);
 * - o resto das tags sai (inclusive `<script>` e `<img onerror>` — o texto dentro de `script`
 *   fica, como texto);
 * - caracteres de controle saem, menos quebra de linha e tabulação;
 * - o texto é truncado em `max` caracteres, sem partir par substituto.
 *
 * `flattenHtml` é **idempotente**: `flattenHtml(flattenHtml(x, n), n) === flattenHtml(x, n)`.
 * Quem grava uma descrição importada pode passar o texto de novo sem medo.
 */

const MAX_ENTITIES_PASSES = 8;
const MAX_TAG_PASSES = 8;
/**
 * Teto de entrada antes do achatamento (SEG-3-01). O corpo da resposta tem teto de 1 MiB, mas o
 * texto final é truncado em `LIMITS.eventDescription` de qualquer forma: achatar mais que isso
 * só gasta tempo. 64 KiB é folgado para qualquer descrição útil e mantém o custo linear.
 */
const MAX_HTML_INPUT = 64 * 1_024;

const LINE_BREAK_TAG = /<br\b[^>]*>|<\/p\s*>|<\/div\s*>|<li\b[^>]*>/giu;
/**
 * Tag só quando há fechamento. `/<[^>]*>/` (sem `<` no meio) é **linear**: um `<` sem `>` não
 * retrocede até o fim da string, que era o custo quadrático do SEG-3-01.
 */
const ANY_TAG = /<[^<>]*>/gu;
const CONTROL = /\p{Cc}/gu;
const EXCESS_NEWLINES = /\n{3,}/gu;

const ENTITIES: readonly { readonly pattern: RegExp; readonly value: string }[] = [
  { pattern: /&lt;/gu, value: '<' },
  { pattern: /&gt;/gu, value: '>' },
  { pattern: /&quot;/gu, value: '"' },
  { pattern: /&apos;/gu, value: "'" },
  { pattern: /&#39;/gu, value: "'" },
  { pattern: /&#x27;/giu, value: "'" },
  // `&amp;` por último para `&amp;lt;` virar `&lt;` (e não `<`) na mesma passada.
  { pattern: /&amp;/gu, value: '&' },
];

function decodeEntitiesOnce(text: string): string {
  let output = text;
  for (const { pattern, value } of ENTITIES) {
    output = output.replace(pattern, value);
  }
  return output;
}

function stripTags(text: string): string {
  let output = text;
  for (let pass = 0; pass < MAX_TAG_PASSES; pass += 1) {
    const next = output.replace(ANY_TAG, '');
    if (next === output) {
      return output;
    }
    output = next;
  }
  return output;
}

/** Corta em `max` pontos de código, sem partir par substituto. */
export function truncateText(
  text: string,
  max: number,
): { readonly text: string; readonly truncated: boolean } {
  if (text.length <= max) {
    return { text, truncated: false };
  }
  const points = Array.from(text);
  if (points.length <= max) {
    return { text, truncated: false };
  }
  return { text: points.slice(0, max).join(''), truncated: true };
}

const MAX_PASSES = MAX_TAG_PASSES + MAX_ENTITIES_PASSES;
const ENTITY_PREFIX_LEFT = /&(?=(?:amp|lt|gt|quot|apos|#39|#x27);)/giu;

function flattenOnce(output: string): string {
  return decodeEntitiesOnce(stripTags(output.replace(LINE_BREAK_TAG, '\n')));
}

/**
 * `flattenHtml(text, max)`: HTML de fora vira texto puro, sem tags e com teto.
 *
 * `max` padrão é o teto da descrição da fase 2 (`LIMITS.eventDescription`).
 */
export function flattenHtml(text: string, max: number = LIMITS.eventDescription): string {
  const limit = Number.isFinite(max) && max >= 0 ? Math.floor(max) : LIMITS.eventDescription;
  // Entrada hostil não paga o custo de ser achatada até o fim (SEG-3-01): o resultado seria
  // truncado de qualquer jeito. O corte não parte par substituto.
  let input = text;
  if (input.length > MAX_HTML_INPUT) {
    input = input.slice(0, MAX_HTML_INPUT);
    const last = input.charCodeAt(input.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      input = input.slice(0, -1);
    }
  }
  // Quebras de linha do Google (`\r\n`, `\r`) e as tags de bloco viram `\n` de verdade.
  let output = input.replace(/\r\n?/gu, '\n');
  // Repete até a forma estável: decodificar entidade pode revelar uma tag (`&lt;b&gt;`), e a
  // tag revelada precisa sair também — sem isso a segunda chamada mudaria o resultado.
  const passes = Math.max(MAX_PASSES, Math.min(32, Math.floor(input.length / 4) + 1));
  for (let pass = 0; pass < passes; pass += 1) {
    const before = output;
    output = flattenOnce(output);
    if (output === before) {
      break;
    }
  }
  // Rede de segurança da idempotência: se o teto de passadas deixou uma entidade aninhada
  // (`&amp;amp;…` fundo demais), tira o `&` que a iniciaria. Sem ele, a próxima chamada não
  // reconhece mais entidade nenhuma e o resultado fica estável.
  output = output.replace(ENTITY_PREFIX_LEFT, '');
  output = output.replace(CONTROL, (character) => {
    return character === '\n' || character === '\t' ? character : '';
  });
  output = output.replace(EXCESS_NEWLINES, '\n\n').trim();
  return truncateText(output, limit).text;
}
