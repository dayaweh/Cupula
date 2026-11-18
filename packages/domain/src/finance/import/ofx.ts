import type { FinanceImportRowError } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { parseDay } from '../../calendar-time.ts';
import { parseBrl } from '../money.ts';
import { CSV_MAX_DATA_ROWS } from './csv.ts';
import { ImportFileError } from './decode.ts';

/**
 * Leitor de extrato OFX 1.x (SGML) e 2.x (XML) (contrato da fase 5, seções 2.9, 4.1 e 6.3).
 *
 * Módulo **puro** e **fechado**: reconhece só `<STMTTRN>` e, dentro dele, `TRNTYPE`,
 * `DTPOSTED`, `TRNAMT`, `FITID`, `NAME` e `MEMO`. Cabeçalho, DTD, `<!DOCTYPE`, `<!ENTITY`,
 * instrução de processamento e comentário são descartados antes da leitura; nenhuma entidade
 * é expandida além das cinco do XML (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`) e nenhuma
 * é expandida mais de uma vez. Não há leitor de XML genérico, nem resolução de entidade
 * externa, nem acesso a arquivo ou rede (6.3).
 *
 * O leitor aceita as duas formas: SGML, com tags sem fechamento (o valor termina na próxima
 * tag), e XML, com `</TAG>`. Um `<STMTTRN>` sem `</STMTTRN>` é encerrado pelo próximo.
 *
 * `DTPOSTED` segue `AAAAMMDD[HHMMSS[.XXX]][TZ]`: só os oito dígitos do dia entram, com
 * validação de calendário. `TRNAMT` usa ponto decimal e aceita frações extras apenas quando
 * são zeros (`-45.9000`); fração significativa além de centavos é recusada em vez de
 * arredondada. O teto é o mesmo de linhas do CSV.
 */

/** Uma linha lida do OFX, no mesmo formato da prévia de importação (2.9). */
export interface OfxRow {
  /** Linha física em que o `<STMTTRN>` começa, a partir de 1. */
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId: string | null;
  readonly error: FinanceImportRowError | null;
}

const OFX_FIELDS: ReadonlySet<string> = new Set([
  'TRNTYPE',
  'DTPOSTED',
  'TRNAMT',
  'FITID',
  'NAME',
  'MEMO',
]);

const TAG_NAME = /^[A-Za-z][A-Za-z0-9._-]*$/;
/** Teto de texto guardado por campo; descrição e `FITID` são cortados bem antes. */
const FIELD_CHAR_LIMIT = 4_096;
const EXTERNAL_ID_MAX = 200;

/** Entidades permitidas, as cinco do XML. Qualquer outra fica literal, sem expansão. */
const XML_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

function tooManyRows(): ImportFileError {
  return new ImportFileError('too_many_rows', 'O extrato tem linhas demais para importar.');
}

function blankMarkup(value: string): string {
  return value.replace(/[^\r\n]/g, ' ');
}

/**
 * Descarta comentário, instrução de processamento e declaração (`<!DOCTYPE`, inclusive com
 * subconjunto interno, e `<!ENTITY`) trocando o trecho por espaços. As quebras de linha são
 * mantidas para a numeração física continuar correta. Nada dentro de declaração é lido como
 * transação.
 */
function sanitizeOfx(text: string): string {
  const parts: string[] = [];
  let index = 0;

  while (index < text.length) {
    const next = text.indexOf('<', index);
    if (next === -1) {
      parts.push(text.slice(index));
      break;
    }
    if (next > index) {
      parts.push(text.slice(index, next));
    }

    if (text.startsWith('<!--', next)) {
      const end = text.indexOf('-->', next + 4);
      const stop = end === -1 ? text.length : end + 3;
      parts.push(blankMarkup(text.slice(next, stop)));
      index = stop;
      continue;
    }

    if (text.startsWith('<?', next)) {
      const end = text.indexOf('?>', next + 2);
      const stop = end === -1 ? text.length : end + 2;
      parts.push(blankMarkup(text.slice(next, stop)));
      index = stop;
      continue;
    }

    if (text.startsWith('<!', next)) {
      // Declaração: o `>` só fecha fora do subconjunto interno `[ ... ]`.
      let cursor = next + 2;
      let depth = 0;
      while (cursor < text.length) {
        const char = text.charAt(cursor);
        if (char === '[') {
          depth += 1;
        } else if (char === ']') {
          depth = Math.max(0, depth - 1);
        } else if (char === '>' && depth === 0) {
          cursor += 1;
          break;
        }
        cursor += 1;
      }
      parts.push(blankMarkup(text.slice(next, cursor)));
      index = cursor;
      continue;
    }

    const close = text.indexOf('>', next + 1);
    if (close === -1) {
      parts.push(text.slice(next));
      break;
    }
    parts.push(text.slice(next, close + 1));
    index = close + 1;
  }

  return parts.join('');
}

interface OfxTag {
  readonly kind: 'tag';
  readonly name: string;
  readonly closing: boolean;
  readonly line: number;
}

interface OfxText {
  readonly kind: 'text';
  readonly value: string;
}

type OfxToken = OfxTag | OfxText;

function countNewlines(value: string): number {
  let count = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) === 10) {
      count += 1;
    }
  }
  return count;
}

/** Percorre tags e texto; `visit` devolve `false` para parar. */
function walkOfx(text: string, visit: (token: OfxToken) => boolean): void {
  let index = 0;
  let line = 1;

  while (index < text.length) {
    const next = text.indexOf('<', index);
    if (next === -1) {
      const tail = text.slice(index);
      if (tail.length > 0) {
        visit({ kind: 'text', value: tail });
      }
      return;
    }
    if (next > index) {
      const value = text.slice(index, next);
      if (!visit({ kind: 'text', value })) {
        return;
      }
      line += countNewlines(value);
      index = next;
    }

    const close = text.indexOf('>', index + 1);
    if (close === -1) {
      return;
    }
    const raw = text.slice(index + 1, close);
    const trimmed = raw.trim();
    const closing = trimmed.startsWith('/');
    const nameSource = closing ? trimmed.slice(1) : trimmed;
    const name = nameSource.split(/[\s/>]/, 1)[0] ?? '';

    if (name.length > 0 && TAG_NAME.test(name)) {
      if (!visit({ kind: 'tag', name: name.toUpperCase(), closing, line })) {
        return;
      }
    }
    line += countNewlines(raw);
    index = close + 1;
  }
}

/** Só as cinco entidades do XML, numa passada: `&amp;lt;` vira `&lt;`, nunca `<`. */
function decodeXmlEntities(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|apos);/g, (match: string, name: string) => {
    return XML_ENTITIES[name] ?? match;
  });
}

function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function cleanExternalId(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length === 0 ? null : trimmed.slice(0, EXTERNAL_ID_MAX);
}

function parseOfxDay(value: string): string | null {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value.trim());
  if (match === null) {
    return null;
  }
  const iso = `${match[1] ?? ''}-${match[2] ?? ''}-${match[3] ?? ''}`;
  try {
    parseDay(iso);
    return iso;
  } catch {
    return null;
  }
}

function parseOfxAmount(value: string): number | null {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (match === null) {
    return null;
  }
  const sign = match[1] ?? '';
  const integerPart = match[2] ?? '';
  let fraction = match[3] ?? '';
  if (fraction.length > 2) {
    if (!/^0+$/.test(fraction.slice(2))) {
      return null;
    }
    fraction = fraction.slice(0, 2);
  }
  fraction = fraction.padEnd(2, '0');
  try {
    return parseBrl(`${sign}${integerPart},${fraction}`);
  } catch {
    return null;
  }
}

function ofxDescription(values: ReadonlyMap<string, string>): string {
  const name = singleLine(values.get('NAME') ?? '');
  if (name.length > 0) {
    return name.slice(0, LIMITS.financeDescription);
  }
  return singleLine(values.get('MEMO') ?? '').slice(0, LIMITS.financeDescription);
}

function errorRow(line: number, externalId: string | null, error: FinanceImportRowError): OfxRow {
  return { line, day: null, description: null, amountCents: null, externalId, error };
}

function buildRow(values: ReadonlyMap<string, string>, line: number): OfxRow {
  const externalId = cleanExternalId(values.get('FITID'));
  const day = parseOfxDay(values.get('DTPOSTED') ?? '');
  if (day === null) {
    return errorRow(line, externalId, 'invalid_date');
  }
  const amountCents = parseOfxAmount(values.get('TRNAMT') ?? '');
  if (amountCents === null) {
    return errorRow(line, externalId, 'invalid_amount');
  }
  const description = ofxDescription(values);
  if (description.length === 0) {
    return errorRow(line, externalId, 'missing_description');
  }
  return { line, day, description, amountCents, externalId, error: null };
}

/**
 * Lê as transações do OFX. Recusa acima de 10 000 `STMTTRN` sem varrer o restante do texto
 * (2.9 e 6.4). `TRNTYPE` é reconhecido e guardado, mas o sinal vem sempre de `TRNAMT`.
 */
export function parseOfx(text: string): OfxRow[] {
  const rows: OfxRow[] = [];
  let current: Map<string, string> | null = null;
  let currentLine = 1;
  let field: string | null = null;

  const flush = (): void => {
    if (current !== null) {
      rows.push(buildRow(current, currentLine));
      current = null;
    }
    field = null;
  };

  walkOfx(sanitizeOfx(text), (token) => {
    if (token.kind === 'text') {
      if (current !== null && field !== null) {
        const existing = current.get(field) ?? '';
        if (existing.length < FIELD_CHAR_LIMIT) {
          current.set(field, existing + decodeXmlEntities(token.value));
        }
      }
      return true;
    }

    if (token.name === 'STMTTRN') {
      if (token.closing) {
        flush();
        return true;
      }
      // SGML pode omitir o fechamento: a próxima transação encerra a anterior.
      flush();
      if (rows.length >= CSV_MAX_DATA_ROWS) {
        throw tooManyRows();
      }
      current = new Map<string, string>();
      currentLine = token.line;
      field = null;
      return true;
    }

    if (current === null) {
      return true;
    }
    if (!token.closing && OFX_FIELDS.has(token.name)) {
      current.set(token.name, '');
      field = token.name;
    } else {
      field = null;
    }
    return true;
  });

  flush();
  return rows;
}
