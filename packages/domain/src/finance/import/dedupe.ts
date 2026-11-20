import type { FinanceDuplicateState, FinanceImportRowError } from '@cupula/contracts';

export interface DedupeCandidate {
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId?: string | null;
  readonly error?: FinanceImportRowError | null;
}

const LONG_DIGITS = /\d{6,}/g;
const SPACES = /\s+/g;
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const KEY_SEPARATOR = '\u0000';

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

export function markDuplicates(
  candidates: readonly DedupeCandidate[],
  existing: Iterable<DedupeCandidate> = [],
): FinanceDuplicateState[] {
  const externalIds = new Set<string>();
  const remaining = new Map<string, number>();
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
      remaining.set(key, (remaining.get(key) ?? 0) + 1);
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
    } else if (key !== null) {
      const left = remaining.get(key) ?? 0;
      if (left > 0) {
        state = 'probable';
        remaining.set(key, left - 1);
      } else if (probableKeys.has(key)) {
        state = 'probable';
      } else {
        probableKeys.add(key);
      }
    }
    states.push(state);

    if (externalId !== null) {
      externalIds.add(externalId);
    }
  }

  return states;
}
