const BANDEIRA =
  /(\u{1F3F4}\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})/u;

const CONTROLE_OU_FORMATO = /[\p{Cc}\p{Cf}]/u;

const SEMPRE_LIBERADOS = new Set(['\n', '\r', '\t']);

const ANTES_DO_ZWJ = /[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}]/u;

const PICTOGRAMA = /\p{Extended_Pictographic}/u;

const LETRA = /[\p{L}\p{M}]/u;

function permitido(chars: readonly string[], index: number): boolean {
  const char = chars[index] ?? '';
  if (SEMPRE_LIBERADOS.has(char)) {
    return true;
  }
  const antes = chars[index - 1] ?? '';
  const depois = chars[index + 1] ?? '';
  if (char === '\u200D') {
    return ANTES_DO_ZWJ.test(antes) && PICTOGRAMA.test(depois);
  }
  if (char === '\u200C' || char === '\u00AD') {
    return LETRA.test(antes) && LETRA.test(depois);
  }
  return false;
}

function temOculto(text: string): boolean {
  const chars = Array.from(text);
  return chars.some((char, index) => CONTROLE_OU_FORMATO.test(char) && !permitido(chars, index));
}

function limpo(text: string): string {
  const normalizado = text.replace(/\r\n?/gu, '\n').replace(/\t/gu, ' ');
  const chars = Array.from(normalizado);
  return chars
    .filter((char, index) => !CONTROLE_OU_FORMATO.test(char) || permitido(chars, index))
    .join('');
}

export function hasHiddenChars(value: string): boolean {
  return value.split(BANDEIRA).some((part, index) => index % 2 === 0 && temOculto(part));
}

export function visibleText(value: string): string {
  return value
    .split(BANDEIRA)
    .map((part, index) => (index % 2 === 1 ? part : limpo(part)))
    .join('');
}
