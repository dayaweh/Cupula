import type { FinanceDuplicateState, FinanceImportRowError } from '@cupula/contracts';

/**
 * Normalização de descrição e detecção de duplicados da importação (contrato da fase 5,
 * seções 2.9, 4.1 e 6.3).
 *
 * Módulo **puro**: recebe as linhas da prévia e as já existentes na conta. Nada de banco,
 * rede ou relógio.
 *
 * Regras escritas:
 *
 * - `certain`: mesmo `externalId` (`FITID` do OFX) na mesma conta. Quem chama passa só as
 *   linhas da conta escolhida;
 * - `probable`: mesmo dia, mesmo valor em centavos e mesma descrição normalizada. A
 *   normalização baixa a caixa, tira acento, colapsa espaços e remove sequências longas de
 *   dígitos (código de autenticação de PIX e de cartão). Duplicado provável vem desmarcado
 *   por padrão na prévia (2.9);
 * - `none`: sem correspondência, linha com erro ou linha sem os campos necessários;
 * - a versão em lote usa conjuntos e mapas (uma passada nas linhas existentes e uma nas
 *   novas), nunca comparação `O(n²)`, e marca duplicado **dentro do próprio arquivo**: a
 *   segunda ocorrência é duplicada, a primeira não.
 */

/** Linha comparável: o suficiente de `MappedCsvRow` e de `OfxRow`, estruturalmente. */
export interface DedupeCandidate {
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId?: string | null;
  readonly error?: FinanceImportRowError | null;
}

/** Sequência de dígitos longa o bastante para ser código de autenticação, não valor. */
const LONG_DIGITS = /\d{6,}/g;
const SPACES = /\s+/g;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const KEY_SEPARATOR = '\u0000';

/**
 * Descrição normalizada para comparar: minúsculas, sem acento, espaços colapsados e sem
 * códigos longos de autenticação. Dígitos curtos (`Loja 24`, `Posto 7`) ficam.
 */
export function normalizeDescription(text: string): string {
  return text
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(LONG_DIGITS, ' ')
    .replace(SPACES, ' ')
    .trim();
}

function cleanExternalId(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isUsable(candidate: DedupeCandidate): boolean {
  return candidate.error === undefined || candidate.error === null;
}

/**
 * Chave do duplicado provável, ou `null` quando a linha não tem dia, valor e descrição
 * normalizada não vazia.
 */
export function probableKey(candidate: DedupeCandidate): string | null {
  if (candidate.day === null || candidate.amountCents === null || candidate.description === null) {
    return null;
  }
  const description = normalizeDescription(candidate.description);
  if (description.length === 0) {
    return null;
  }
  return `${candidate.day}${KEY_SEPARATOR}${candidate.amountCents}${KEY_SEPARATOR}${description}`;
}

/**
 * Estado de uma linha contra as já existentes. Para muitas linhas, use `markDuplicates`.
 */
export function duplicateKind(
  candidate: DedupeCandidate,
  existing: Iterable<DedupeCandidate>,
): FinanceDuplicateState {
  if (!isUsable(candidate)) {
    return 'none';
  }
  const externalId = cleanExternalId(candidate.externalId);
  const key = probableKey(candidate);
  let probable = false;

  for (const other of existing) {
    if (!isUsable(other)) {
      continue;
    }
    if (externalId !== null && cleanExternalId(other.externalId) === externalId) {
      return 'certain';
    }
    if (key !== null && probableKey(other) === key) {
      probable = true;
    }
  }

  return probable ? 'probable' : 'none';
}

/**
 * Versão em lote, com conjuntos: uma passada nas existentes e uma nas novas. As linhas novas
 * entram nos conjuntos depois de avaliadas, então a repetição dentro do arquivo também é
 * detectada — e um `externalId` repetido vira `certain`.
 */
export function markDuplicates(
  candidates: readonly DedupeCandidate[],
  existing: Iterable<DedupeCandidate> = [],
): FinanceDuplicateState[] {
  const externalIds = new Set<string>();
  const probableKeys = new Set<string>();

  for (const other of existing) {
    if (!isUsable(other)) {
      continue;
    }
    const externalId = cleanExternalId(other.externalId);
    if (externalId !== null) {
      externalIds.add(externalId);
    }
    const key = probableKey(other);
    if (key !== null) {
      probableKeys.add(key);
    }
  }

  const states: FinanceDuplicateState[] = [];
  for (const candidate of candidates) {
    if (!isUsable(candidate)) {
      states.push('none');
      continue;
    }
    const externalId = cleanExternalId(candidate.externalId);
    const key = probableKey(candidate);

    let state: FinanceDuplicateState = 'none';
    if (externalId !== null && externalIds.has(externalId)) {
      state = 'certain';
    } else if (key !== null && probableKeys.has(key)) {
      state = 'probable';
    }
    states.push(state);

    if (externalId !== null) {
      externalIds.add(externalId);
    }
    if (key !== null) {
      probableKeys.add(key);
    }
  }

  return states;
}
