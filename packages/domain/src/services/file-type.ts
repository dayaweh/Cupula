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

/** Binário poliglota com HTML dentro pode ser interpretado como documento ativo pelo navegador. */
const ACTIVE_MARKUP =
  /<(?:!doctype\s+html|html|head|body|script|iframe|object|embed|style|img|form|meta|link|base|svg)[\s>/]/i;

function isTextualMime(mime: string): boolean {
  return mime.startsWith('text/') || mime.endsWith('+xml') || mime === 'application/xml';
}

export function hasActiveMarkup(bytes: Buffer): boolean {
  return ACTIVE_MARKUP.test(bytes.subarray(0, SNIFF_CHARS).toString('latin1'));
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function rasterMimeFromMagic(bytes: Buffer): string | null {
  if (
    bytes.length >= PNG_SIGNATURE.length &&
    bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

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

export async function detectMime(bytes: Buffer): Promise<string> {
  const detected = await fileTypeFromBuffer(bytes);
  if (detected !== undefined) {
    const mime = detected.mime.toLowerCase();
    if (!MIME_PATTERN.test(mime)) {
      return OCTET_STREAM;
    }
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

const RASTER_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

export const MAX_TEXT_EXTRACTION_BYTES = 1024 * 1024;
export const MAX_EXTRACTED_TEXT_CHARS = 100_000;

const TEXT_MIME_TYPES: ReadonlySet<string> = new Set(['text/plain']);

export interface ImageDimensions {
  readonly width: number;
  readonly height: number;
}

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
    return null;
  }
}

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
