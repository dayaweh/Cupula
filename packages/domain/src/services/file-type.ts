import { imageSize } from 'image-size';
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

/**
 * Marcação ativa em um arquivo binário é sinal de poliglota (GIF+HTML, PDF+HTML e afins).
 * O contrato manda esses arquivos como `attachment`: um binário com HTML dentro pode ser
 * interpretado como documento ativo por um navegador menos estrito (seção 6.3 e S6).
 */
const ACTIVE_MARKUP =
  /<(?:!doctype\s+html|html|head|body|script|iframe|object|embed|style|img|form|meta|link|base|svg)[\s>/]/i;

/** Texto que o navegador pode exibir sem executar nada; esses tipos não são "binários". */
function isTextualMime(mime: string): boolean {
  return mime.startsWith('text/') || mime.endsWith('+xml') || mime === 'application/xml';
}

function hasActiveMarkup(bytes: Buffer): boolean {
  return ACTIVE_MARKUP.test(bytes.subarray(0, SNIFF_CHARS).toString('latin1'));
}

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
    if (!MIME_PATTERN.test(mime)) {
      return OCTET_STREAM;
    }
    // Poliglota: o cabeçalho diz uma coisa, mas o corpo carrega marcação ativa. Vai como
    // binário genérico (download), nunca `inline`.
    if (!isTextualMime(mime) && hasActiveMarkup(bytes)) {
      return OCTET_STREAM;
    }
    return mime;
  }
  const text = decodePlainText(bytes);
  if (text === null) {
    return OCTET_STREAM;
  }
  return sniffMarkup(text) ?? 'text/plain';
}

/** Tipos de imagem raster dos quais lemos dimensões (contrato, seção 2.10). */
const RASTER_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

/** Até 1 MiB de texto é lido para a busca; acima disso o arquivo é só nome (seção 2.10). */
export const MAX_TEXT_EXTRACTION_BYTES = 1024 * 1024;
/** Mesmo teto de `content_text` da página: o índice recebe os primeiros 100 000 caracteres. */
export const MAX_EXTRACTED_TEXT_CHARS = 100_000;

const TEXT_MIME_TYPES: ReadonlySet<string> = new Set(['text/plain', 'text/markdown', 'text/csv']);

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

/**
 * Lê só os cabeçalhos (`image-size`), nunca decodifica a imagem. SVG fica de fora de
 * propósito: é marcação, não raster, e o contrato proíbe tratá-lo como imagem (seção 6.3).
 */
export function imageDimensions(mime: string, bytes: Buffer): ImageDimensions | null {
  if (!RASTER_IMAGE_MIME_TYPES.has(mime)) {
    return null;
  }
  try {
    const size = imageSize(bytes);
    if (
      !Number.isSafeInteger(size.width) ||
      !Number.isSafeInteger(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    ) {
      return null;
    }
    return { width: size.width, height: size.height };
  } catch {
    // Cabeçalho ilegível: o arquivo continua válido como anexo, só sem dimensões.
    return null;
  }
}

/**
 * Texto que entra em `files.extracted_text` para a busca de anexos. Markdown e CSV não
 * têm assinatura própria: chegam do `detectMime` como `text/plain`, mas a lista os aceita
 * caso um importador futuro já traga o tipo decidido.
 */
export function extractIndexedText(mime: string, bytes: Buffer): string | null {
  if (!TEXT_MIME_TYPES.has(mime) || bytes.length > MAX_TEXT_EXTRACTION_BYTES) {
    return null;
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  return Array.from(text).slice(0, MAX_EXTRACTED_TEXT_CHARS).join('');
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
