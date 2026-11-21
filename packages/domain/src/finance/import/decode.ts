import { FINANCE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { ValidationError } from '../../errors.ts';

export type ImportFileErrorReason = 'too_large' | 'binary' | 'too_many_rows';

export class ImportFileError extends ValidationError {
  readonly reason: ImportFileErrorReason;

  constructor(reason: ImportFileErrorReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

const UTF8_BOM_FIRST = 0xef;
const UTF8_BOM_SECOND = 0xbb;
const UTF8_BOM_THIRD = 0xbf;
const HIGH_START = 0x80;
const HIGH_END = 0x9f;
const BYTE_MASK = 0xff;

/**
 * Bytes de 0x80 a 0x9F que o Windows-1252 difere do Latin-1 (o resto é igual). `null`
 * significa "mesmo caractere do Latin-1" (o que inclui os bytes indefinidos da tabela).
 */
const WINDOWS_1252_HIGH: readonly (string | null)[] = [
  '€',
  null,
  '‚',
  'ƒ',
  '„',
  '…',
  '†',
  '‡',
  'ˆ',
  '‰',
  'Š',
  '‹',
  'Œ',
  null,
  'Ž',
  null,
  null,
  '‘',
  '’',
  '“',
  '”',
  '•',
  '–',
  '—',
  '˜',
  '™',
  'š',
  '›',
  'œ',
  null,
  'ž',
  'Ÿ',
];

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === UTF8_BOM_FIRST &&
    bytes[1] === UTF8_BOM_SECOND &&
    bytes[2] === UTF8_BOM_THIRD
  );
}

function hasNullByte(bytes: Uint8Array): boolean {
  for (const byte of bytes) {
    if (byte === 0) {
      return true;
    }
  }
  return false;
}

function decodeWindows1252(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (const byte of bytes) {
    if (byte >= HIGH_START && byte <= HIGH_END) {
      const mapped = WINDOWS_1252_HIGH[byte - HIGH_START];
      parts.push(mapped ?? String.fromCharCode(byte));
      continue;
    }
    parts.push(String.fromCharCode(byte & BYTE_MASK));
  }
  return parts.join('');
}

export interface DecodeTextFileOptions {
  readonly maxBytes: number;
  readonly tooLargeMessage?: string;
  readonly binaryMessage?: string;
}

const DEFAULT_TOO_LARGE_MESSAGE = 'O arquivo é grande demais para importar.';
const DEFAULT_BINARY_MESSAGE = 'O arquivo não é um extrato de texto.';

export function decodeTextFile(bytes: Uint8Array, options: DecodeTextFileOptions): string {
  if (bytes.byteLength > options.maxBytes) {
    throw new ImportFileError('too_large', options.tooLargeMessage ?? DEFAULT_TOO_LARGE_MESSAGE);
  }
  if (hasNullByte(bytes)) {
    throw new ImportFileError('binary', options.binaryMessage ?? DEFAULT_BINARY_MESSAGE);
  }

  const body = hasUtf8Bom(bytes) ? bytes.subarray(3) : bytes;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(body);
  } catch {
    // Extrato de banco brasileiro fora do UTF-8: a tabela do Windows-1252 cobre todo byte,
    // então nenhum conteúdo é perdido e nenhum byte é reinterpretado como UTF-8.
    return decodeWindows1252(body);
  }
}

export function decodeImportText(bytes: Uint8Array): string {
  return decodeTextFile(bytes, {
    maxBytes: FINANCE_IMPORT_MAX_BYTES,
    tooLargeMessage: DEFAULT_TOO_LARGE_MESSAGE,
    binaryMessage: DEFAULT_BINARY_MESSAGE,
  });
}
