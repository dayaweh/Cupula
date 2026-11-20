import { LIMITS } from '@cupula/contracts';

const MAX_ENTITIES_PASSES = 8;
const MAX_TAG_PASSES = 8;
const MAX_HTML_INPUT = 64 * 1_024;

const LINE_BREAK_TAG = /<br\b[^>]*>|<\/p\s*>|<\/div\s*>|<li\b[^>]*>/giu;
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

export function flattenHtml(text: string, max: number = LIMITS.eventDescription): string {
  const limit = Number.isFinite(max) && max >= 0 ? Math.floor(max) : LIMITS.eventDescription;
  let input = text;
  if (input.length > MAX_HTML_INPUT) {
    input = input.slice(0, MAX_HTML_INPUT);
    const last = input.charCodeAt(input.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      input = input.slice(0, -1);
    }
  }
  let output = input.replace(/\r\n?/gu, '\n');
  const passes = Math.max(MAX_PASSES, Math.min(32, Math.floor(input.length / 4) + 1));
  for (let pass = 0; pass < passes; pass += 1) {
    const before = output;
    output = flattenOnce(output);
    if (output === before) {
      break;
    }
  }
  output = output.replace(ENTITY_PREFIX_LEFT, '');
  output = output.replace(CONTROL, (character) => {
    return character === '\n' || character === '\t' ? character : '';
  });
  output = output.replace(EXCESS_NEWLINES, '\n\n').trim();
  return truncateText(output, limit).text;
}
