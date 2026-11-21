export type DuplicateKind = 'none' | 'email' | 'phone' | 'name';

export interface DuplicatePerson {
  readonly id: string;
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

export interface DuplicateCard {
  readonly line: number;
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

export type DuplicateSource =
  | { readonly kind: 'person'; readonly personId: string; readonly name: string }
  | { readonly kind: 'line'; readonly line: number; readonly name: string };

export interface DuplicateVerdict {
  readonly kind: DuplicateKind;
  readonly source: DuplicateSource | null;
}

const NON_DIGITS = /\D/g;
const MIN_PHONE_DIGITS = 8;
const MAX_PHONE_DIGITS = 20;

export function emailKey(address: string): string {
  return address.trim().normalize('NFC').toLowerCase();
}

export function phoneDigits(number: string): string {
  return number.replace(NON_DIGITS, '');
}

function phoneKey(number: string): string | null {
  const digits = phoneDigits(number);
  return digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS ? digits : null;
}

export function nameKey(name: string): string {
  return name
    .trim()
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

interface KeyIndex {
  readonly email: ReadonlyMap<string, DuplicateSource>;
  readonly phone: ReadonlyMap<string, DuplicateSource>;
  readonly name: ReadonlyMap<string, DuplicateSource>;
}

function emptyIndex(): {
  email: Map<string, DuplicateSource>;
  phone: Map<string, DuplicateSource>;
  name: Map<string, DuplicateSource>;
} {
  return { email: new Map(), phone: new Map(), name: new Map() };
}

function addKey(
  index: Map<string, DuplicateSource>,
  key: string | null,
  source: DuplicateSource,
): void {
  if (key !== null && key.length > 0 && !index.has(key)) {
    index.set(key, source);
  }
}

function personIndex(existing: readonly DuplicatePerson[]): KeyIndex {
  const index = emptyIndex();
  for (const person of existing) {
    const source: DuplicateSource = {
      kind: 'person',
      personId: person.id,
      name: person.name,
    };
    for (const address of person.emails) {
      addKey(index.email, emailKey(address), source);
    }
    for (const number of person.phones) {
      addKey(index.phone, phoneKey(number), source);
    }
    addKey(index.name, nameKey(person.name), source);
  }
  return index;
}

function cardIndex(seenInFile: readonly DuplicateCard[]): KeyIndex {
  const index = emptyIndex();
  for (const card of seenInFile) {
    const source: DuplicateSource = { kind: 'line', line: card.line, name: card.name };
    for (const address of card.emails) {
      addKey(index.email, emailKey(address), source);
    }
    for (const number of card.phones) {
      addKey(index.phone, phoneKey(number), source);
    }
    addKey(index.name, nameKey(card.name), source);
  }
  return index;
}

function findEmail(candidate: DuplicateCard, indexes: readonly KeyIndex[]): DuplicateSource | null {
  for (const address of candidate.emails) {
    const key = emailKey(address);
    if (key.length === 0) {
      continue;
    }
    for (const index of indexes) {
      const source = index.email.get(key);
      if (source !== undefined) {
        return source;
      }
    }
  }
  return null;
}

function findPhone(candidate: DuplicateCard, indexes: readonly KeyIndex[]): DuplicateSource | null {
  for (const number of candidate.phones) {
    const key = phoneKey(number);
    if (key === null) {
      continue;
    }
    for (const index of indexes) {
      const source = index.phone.get(key);
      if (source !== undefined) {
        return source;
      }
    }
  }
  return null;
}

function findName(candidate: DuplicateCard, indexes: readonly KeyIndex[]): DuplicateSource | null {
  const key = nameKey(candidate.name);
  if (key.length === 0) {
    return null;
  }
  for (const index of indexes) {
    const source = index.name.get(key);
    if (source !== undefined) {
      return source;
    }
  }
  return null;
}

export function classifyDuplicate(
  candidate: DuplicateCard,
  existing: readonly DuplicatePerson[],
  seenInFile: readonly DuplicateCard[],
): DuplicateVerdict {
  const indexes = [personIndex(existing), cardIndex(seenInFile)];

  const email = findEmail(candidate, indexes);
  if (email !== null) {
    return { kind: 'email', source: email };
  }

  const phone = findPhone(candidate, indexes);
  if (phone !== null) {
    return { kind: 'phone', source: phone };
  }

  const name = findName(candidate, indexes);
  if (name !== null) {
    return { kind: 'name', source: name };
  }

  return { kind: 'none', source: null };
}
