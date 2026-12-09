const SUBDIVISION_FLAG = /(\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F})/u;

const LIBERADOS = new Set(['\n', '\r', '\t', '\u200C', '\u200D', '\u00AD']);

const CONTROLE_OU_FORMATO = /[\p{Cc}\p{Cf}]/u;

const temOculto = (text: string): boolean =>
  Array.from(text).some((char) => CONTROLE_OU_FORMATO.test(char) && !LIBERADOS.has(char));

const limpo = (text: string): string =>
  text
    .replace(/\r\n?/gu, '\n')
    .replace(/\t/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, (char) => (LIBERADOS.has(char) ? char : ''));

export function hasHiddenChars(value: string): boolean {
  return value.split(SUBDIVISION_FLAG).some((part, index) => index % 2 === 0 && temOculto(part));
}

export function visibleText(value: string): string {
  return value
    .split(SUBDIVISION_FLAG)
    .map((part, index) => (index % 2 === 1 ? part : limpo(part)))
    .join('');
}
