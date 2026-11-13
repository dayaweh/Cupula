import { fileTypeFromBuffer } from 'file-type';
import {
  INLINE_SAFE_MIME_PREFIXES,
  INLINE_SAFE_MIME_TYPES,
  MAX_SAFE_NAME_LENGTH,
} from '@cupula/contracts';
import type { Disposition } from '@cupula/contracts';

const OCTET_STREAM = 'application/octet-stream';
const SNIFF_CHARS = 64 * 1024;
const MIME_PATTERN = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/;

/** Texto que um navegador poderia interpretar como documento ativo. */
function sniffMarkup(text: string): string | null {
  const head = text.slice(0, SNIFF_CHARS).toLowerCase();
  if (/<svg[\s>]/.test(head)) {
    return 'image/svg+xml';
  }
  if (
    /<(!doctype\s+html|html|head|body|script|iframe|object|embed|style|img|form|meta|link|base)[\s>/]/.test(
      head,
    )
  ) {
    return 'text/html';
  }
  if (head.trimStart().startsWith('<?xml')) {
    return 'application/xml';
  }
  return null;
}

function decodePlainText(bytes: Buffer): string | null {
  for (const byte of bytes) {
    // Tab, quebra de linha e retorno de carro são os únicos controles de um texto comum.
    if ((byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d) || byte === 0x7f) {
      return null;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/**
 * Tipo decidido só pelo conteúdo. Extensão e tipo declarado pelo cliente não entram aqui.
 * Sem assinatura conhecida: texto UTF-8 limpo vira `text/plain` (ou o tipo de marcação,
 * se parecer HTML, SVG ou XML); o resto é `application/octet-stream`.
 */
export async function detectMime(bytes: Buffer): Promise<string> {
  const detected = await fileTypeFromBuffer(bytes);
  if (detected !== undefined) {
    const mime = detected.mime.toLowerCase();
    return MIME_PATTERN.test(mime) ? mime : OCTET_STREAM;
  }
  const text = decodePlainText(bytes);
  if (text === null) {
    return OCTET_STREAM;
  }
  return sniffMarkup(text) ?? 'text/plain';
}

const INLINE_TYPES: ReadonlySet<string> = new Set(INLINE_SAFE_MIME_TYPES);

export function dispositionFor(mime: string): Disposition {
  const inline =
    INLINE_TYPES.has(mime) || INLINE_SAFE_MIME_PREFIXES.some((prefix) => mime.startsWith(prefix));
  return inline ? 'inline' : 'attachment';
}

const FALLBACK_NAME = 'arquivo';
const MAX_EXTENSION_LENGTH = 16;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * Nome seguro para `Content-Disposition` e para salvar em disco pelo navegador: sem
 * caminho, sem caracteres de controle ou de formatação, sem aspas e com tamanho limitado.
 */
export function sanitizeFileName(originalName: string): string {
  const base = originalName.split(/[/\\]/).at(-1) ?? '';
  let name = base
    .normalize('NFC')
    // Controles e marcas invisíveis (inclui as de direção do texto, usadas para disfarçar extensão).
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu, '')
    .replace(/["'`]/g, '')
    .replace(/[<>:|?*;%]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.]+|[\s.]+$/g, '');

  const chars = Array.from(name);
  if (chars.length > MAX_SAFE_NAME_LENGTH) {
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 ? Array.from(name.slice(dot)) : [];
    const keptExtension = extension.length <= MAX_EXTENSION_LENGTH ? extension : [];
    name =
      chars.slice(0, MAX_SAFE_NAME_LENGTH - keptExtension.length).join('') + keptExtension.join('');
    name = name.replace(/^[\s.]+|[\s.]+$/g, '');
  }
  if (name === '') {
    return FALLBACK_NAME;
  }
  return WINDOWS_RESERVED.test(name) ? `_${name}` : name;
}
