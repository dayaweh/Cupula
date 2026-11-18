import { FINANCE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { ValidationError } from '../../errors.ts';

/**
 * Decodificação do arquivo de extrato (contrato da fase 5, seções 2.9, 4.1 e 6.3).
 *
 * Módulo **puro**: recebe bytes e devolve texto. Não lê arquivo, não grava, não usa relógio
 * e não toca a rede — quem chama já tem os bytes na memória.
 *
 * Regras escritas:
 *
 * - o teto de 5 MB (`FINANCE_IMPORT_MAX_BYTES`) é conferido **antes** de decodificar, então
 *   um arquivo grande demais é recusado sem pagar o custo da conversão (6.3);
 * - byte nulo é sinal de conteúdo binário e recusa o arquivo inteiro, antes de qualquer
 *   decodificação;
 * - UTF-8 é tentado primeiro, com ou sem BOM. Extrato de banco brasileiro costuma vir em
 *   Windows-1252 e, nesse caso, a conversão é feita pela tabela de 0x80 a 0x9F desta
 *   unidade (sem `TextDecoder` alternativo e sem dependência): nenhum byte é adivinhado;
 * - o BOM UTF-8 é descartado (não faz parte do texto do extrato).
 */

/** Motivo fechado da recusa do arquivo inteiro; a tela traduz o código (6.3). */
export type ImportFileErrorReason = 'too_large' | 'binary' | 'too_many_rows';

/**
 * Erro de arquivo (não de linha). A mensagem é genérica de propósito: nunca ecoa nome de
 * arquivo, conteúdo ou dado do extrato (6.3).
 */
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
  '€', // 0x80
  null, // 0x81
  '‚', // 0x82
  'ƒ', // 0x83
  '„', // 0x84
  '…', // 0x85
  '†', // 0x86
  '‡', // 0x87
  'ˆ', // 0x88
  '‰', // 0x89
  'Š', // 0x8a
  '‹', // 0x8b
  'Œ', // 0x8c
  null, // 0x8d
  'Ž', // 0x8e
  null, // 0x8f
  null, // 0x90
  '‘', // 0x91
  '’', // 0x92
  '“', // 0x93
  '”', // 0x94
  '•', // 0x95
  '–', // 0x96
  '—', // 0x97
  '˜', // 0x98
  '™', // 0x99
  'š', // 0x9a
  '›', // 0x9b
  'œ', // 0x9c
  null, // 0x9d
  'ž', // 0x9e
  'Ÿ', // 0x9f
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

/**
 * Bytes do arquivo para texto: teto de 5 MB, recusa de binário e UTF-8 com queda para
 * Windows-1252 (2.9 e 6.3).
 */
export function decodeImportText(bytes: Uint8Array): string {
  if (bytes.byteLength > FINANCE_IMPORT_MAX_BYTES) {
    throw new ImportFileError('too_large', 'O arquivo é grande demais para importar.');
  }
  if (hasNullByte(bytes)) {
    throw new ImportFileError('binary', 'O arquivo não é um extrato de texto.');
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
