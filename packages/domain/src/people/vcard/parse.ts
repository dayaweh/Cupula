import {
  isRealDayInYear,
  isRealMonthDay,
  LIMITS,
  PEOPLE_IMPORT_CARDS,
  PEOPLE_IMPORT_MAX_LINE_LENGTH,
  PEOPLE_IMPORT_PROPERTIES_PER_CARD,
  PERSON_PHOTO_MAX_BYTES,
} from '@cupula/contracts';
import { phoneDigits } from '@cupula/db';
import { ValidationError } from '../../errors.ts';
import { hasActiveMarkup, imageDimensions, rasterMimeFromMagic } from '../../services/file-type.ts';
import type { PersonBirthday } from '../dates.ts';

export type VCardFileErrorReason =
  'unsupported_version' | 'malformed' | 'too_many_cards' | 'line_too_long';

export class VCardFileError extends ValidationError {
  readonly reason: VCardFileErrorReason;

  constructor(reason: VCardFileErrorReason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export type VCardRowError =
  | 'no_name'
  | 'invalid_name'
  | 'too_many_properties'
  | 'invalid_photo'
  | 'duplicate_property'
  | 'invalid_value';

export type VCardPhotoState = 'none' | 'kept' | 'ignored';
export type VCardPhotoReason = 'not_image' | 'not_square' | 'too_large';

export interface VCardLimits {
  readonly maxCards?: number;
  readonly maxProperties?: number;
  readonly maxLineLength?: number;
  readonly maxPhotoBytes?: number;
  readonly maxPhotoSide?: number;
  readonly maxName?: number;
  readonly maxEmail?: number;
  readonly maxPhone?: number;
  readonly maxUrl?: number;
  readonly maxNickname?: number;
  readonly maxCompany?: number;
  readonly maxRole?: number;
}

export interface VCardEmail {
  readonly label: string;
  readonly address: string;
}

export interface VCardPhone {
  readonly label: string;
  readonly number: string;
}

export interface VCardLink {
  readonly label: string;
  readonly url: string;
}

export interface VCardAnniversary {
  readonly label: string;
  readonly month: number;
  readonly day: number;
  readonly year: number | null;
}

export interface VCardPhoto {
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

export interface VCardCard {
  readonly line: number;
  readonly name: string;
  readonly nickname: string | null;
  readonly company: string | null;
  readonly role: string | null;
  readonly emails: readonly VCardEmail[];
  readonly phones: readonly VCardPhone[];
  readonly links: readonly VCardLink[];
  readonly birthday: PersonBirthday | null;
  readonly anniversary: VCardAnniversary | null;
  readonly photo: VCardPhoto | null;
  readonly photoState: VCardPhotoState;
  readonly photoReason: VCardPhotoReason | null;
  readonly error: VCardRowError | null;
}

export interface VCardParseError {
  readonly line: number;
  readonly error: VCardRowError;
}

export interface VCardParseResult {
  readonly cards: readonly VCardCard[];
  readonly errors: readonly VCardParseError[];
}

export const VCARD_LIMITS: Required<VCardLimits> = {
  maxCards: PEOPLE_IMPORT_CARDS,
  maxProperties: PEOPLE_IMPORT_PROPERTIES_PER_CARD,
  maxLineLength: PEOPLE_IMPORT_MAX_LINE_LENGTH,
  maxPhotoBytes: PERSON_PHOTO_MAX_BYTES,
  maxPhotoSide: LIMITS.peoplePhotoSide,
  maxName: LIMITS.peopleName,
  maxEmail: LIMITS.personEmail,
  maxPhone: LIMITS.personPhone,
  maxUrl: LIMITS.personUrl,
  maxNickname: LIMITS.peopleNickname,
  maxCompany: LIMITS.peopleCompany,
  maxRole: LIMITS.peopleRole,
};

const EMAIL_MAX_EMAILS = LIMITS.personEmails;
const EMAIL_MAX_PHONES = LIMITS.personPhones;
const EMAIL_MAX_LINKS = LIMITS.personLinks;
const MAX_TYPE_VALUES = 10;
const MAX_TYPE_LENGTH = 40;

const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const CONTROL_TEST = /[\u0000-\u0008\u000A-\u001F\u007F]/;
const EMAIL_PATTERN = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const PROPERTY_NAME = /^[A-Za-z0-9-]+$/;
const PHOTO_PROPERTY_START = /^(?:[A-Za-z0-9-]+\.)?PHOTO[;:]/i;
const SINGULAR = new Map([
  ['FN', 'FN'],
  ['N', 'N'],
  ['NICKNAME', 'NICKNAME'],
  ['BDAY', 'BDAY'],
  ['ANNIVERSARY', 'ANNIVERSARY'],
  ['X-ANNIVERSARY', 'ANNIVERSARY'],
  ['ORG', 'ORG'],
  ['TITLE', 'TITLE'],
  ['PHOTO', 'PHOTO'],
]);

interface PhysicalLine {
  readonly text: string;
  readonly line: number;
  readonly photo: boolean;
}

interface RawProperty {
  readonly name: string;
  readonly params: ReadonlyMap<string, string>;
  readonly value: string;
}

interface DecodedValue {
  readonly text: string;
  readonly raw: string;
  readonly invalid: boolean;
}

function limitsOf(limits: VCardLimits): Required<VCardLimits> {
  return { ...VCARD_LIMITS, ...limits };
}

function splitLines(text: string, maxLineLength: number): PhysicalLine[] {
  const raw = text.split(/\r\n|\n|\r/);
  const lines: PhysicalLine[] = [];
  raw.forEach((value, index) => {
    const previous = lines[lines.length - 1];
    if ((value.startsWith(' ') || value.startsWith('\t')) && previous !== undefined) {
      const merged = previous.text + value.slice(1);
      if (!previous.photo && merged.length > maxLineLength) {
        throw new VCardFileError('line_too_long', 'O arquivo tem uma linha longa demais.');
      }
      lines[lines.length - 1] = {
        text: merged,
        line: previous.line,
        photo: previous.photo,
      };
      return;
    }
    const photo = PHOTO_PROPERTY_START.test(value);
    if (!photo && value.length > maxLineLength) {
      throw new VCardFileError('line_too_long', 'O arquivo tem uma linha longa demais.');
    }
    lines.push({ text: value, line: index + 1, photo });
  });
  return lines;
}

function splitUnquoted(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === '\\' && index + 1 < text.length) {
      current += char + text.charAt(index + 1);
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      current += char;
      continue;
    }
    if (char === separator && !quoted) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function findUnquoted(text: string, target: string): number {
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === '\\' && index + 1 < text.length) {
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === target && !quoted) {
      return index;
    }
  }
  return -1;
}

function parseProperty(text: string): RawProperty | null {
  const colon = findUnquoted(text, ':');
  if (colon < 0) {
    return null;
  }
  const segments = splitUnquoted(text.slice(0, colon), ';');
  const head = segments[0] ?? '';
  const dot = head.lastIndexOf('.');
  const name = head.slice(dot + 1).toUpperCase();
  if (!PROPERTY_NAME.test(name)) {
    return null;
  }
  const params = new Map<string, string>();
  for (const segment of segments.slice(1)) {
    const equals = segment.indexOf('=');
    if (equals <= 0) {
      continue;
    }
    const key = segment.slice(0, equals).trim().toUpperCase();
    const value = segment.slice(equals + 1).trim();
    params.set(key, value);
  }
  return { name, params, value: text.slice(colon + 1) };
}

function hexValue(text: string): number | null {
  if (!/^[0-9A-Fa-f]{2}$/.test(text)) {
    return null;
  }
  return Number.parseInt(text, 16);
}

const WINDOWS_1252: readonly (string | null)[] = [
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

function decodeBytes(bytes: readonly number[], charset: string): string {
  if (charset === 'iso-8859-1' || charset === 'windows-1252') {
    let text = '';
    for (const byte of bytes) {
      if (charset === 'windows-1252' && byte >= 0x80 && byte <= 0x9f) {
        text += WINDOWS_1252[byte - 0x80] ?? String.fromCharCode(byte);
      } else {
        text += String.fromCharCode(byte);
      }
    }
    return text;
  }
  return new TextDecoder('utf-8').decode(Uint8Array.from(bytes));
}

function decodeQuotedPrintable(text: string, charset: string): string {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === '=') {
      const hex = hexValue(text.slice(index + 1, index + 3));
      if (hex !== null) {
        bytes.push(hex);
        index += 2;
        continue;
      }
    }
    for (const byte of encoder.encode(char)) {
      bytes.push(byte);
    }
  }
  return decodeBytes(bytes, charset);
}

function unescapeValue(text: string): string {
  let result = '';
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char !== '\\') {
      result += char;
      continue;
    }
    const next = text.charAt(index + 1);
    if (next === '\\' || next === ',' || next === ';') {
      result += next;
      index += 1;
      continue;
    }
    if (next === 'n' || next === 'N') {
      result += '\n';
      index += 1;
      continue;
    }
    result += char;
  }
  return result;
}

function decodeValue(property: RawProperty): DecodedValue | null {
  const encoding = (paramValue(property, 'ENCODING') ?? '').toUpperCase();
  if (encoding === 'B' || encoding === 'BASE64') {
    return null;
  }
  const charset = (paramValue(property, 'CHARSET') ?? 'utf-8').toLowerCase();
  const raw =
    encoding === 'QUOTED-PRINTABLE'
      ? decodeQuotedPrintable(property.value, charset)
      : property.value;
  const invalid = CONTROL_TEST.test(raw);
  const cleaned = raw.replace(CONTROL_CHARS, '').replace(BIDI_MARKS, '');
  return { text: unescapeValue(cleaned), raw: cleaned, invalid };
}

function singleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

const DATA_URI = /^data:([^;,]+)((?:;[^,]*)*),(.*)$/is;
const BASE64_PAYLOAD = /^[A-Za-z0-9+/]*={0,2}$/;
const IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function decodeBase64(payload: string): Buffer | null {
  const compact = payload.replace(/\s+/g, '');
  if (compact.length === 0 || compact.length % 4 === 1 || !BASE64_PAYLOAD.test(compact)) {
    return null;
  }
  return Buffer.from(compact, 'base64');
}

const BASE64_OVERHEAD = 4 / 3;
const PHOTO_ENCODED_SLACK = 1024 * 1024;

function maxEncodedPhotoLength(maxPhotoBytes: number): number {
  return Math.ceil(maxPhotoBytes * BASE64_OVERHEAD) + PHOTO_ENCODED_SLACK;
}

function applyPhoto(state: CardState, property: RawProperty, limits: Required<VCardLimits>): void {
  const value = property.value.trim();
  let payload: string | null = null;

  if (/^data:/i.test(value)) {
    const match = DATA_URI.exec(value);
    if (match === null) {
      state.photoState = 'ignored';
      state.photoReason = 'not_image';
      state.errors.add('invalid_photo');
      return;
    }
    const mediaType = (match[1] ?? '').toLowerCase();
    const params = match[2] ?? '';
    payload = match[3] ?? '';
    if (!IMAGE_MEDIA_TYPES.has(mediaType) || !/;base64(?:;|$)/i.test(params)) {
      state.photoState = 'ignored';
      state.photoReason = 'not_image';
      state.errors.add('invalid_photo');
      return;
    }
  } else {
    const encoding = (paramValue(property, 'ENCODING') ?? '').toUpperCase();
    if (encoding !== 'B' && encoding !== 'BASE64') {
      state.photoState = 'ignored';
      state.photoReason = 'not_image';
      return;
    }
    payload = value;
  }

  if (payload.length > maxEncodedPhotoLength(limits.maxPhotoBytes)) {
    state.photoState = 'ignored';
    state.photoReason = 'too_large';
    return;
  }

  const bytes = decodeBase64(payload);
  if (bytes === null) {
    state.photoState = 'ignored';
    state.photoReason = 'not_image';
    state.errors.add('invalid_photo');
    return;
  }
  if (bytes.length > limits.maxPhotoBytes) {
    state.photoState = 'ignored';
    state.photoReason = 'too_large';
    return;
  }
  if (hasActiveMarkup(bytes)) {
    state.photoState = 'ignored';
    state.photoReason = 'not_image';
    return;
  }

  const mime = rasterMimeFromMagic(bytes);
  const dimensions = mime === null ? null : imageDimensions(mime, bytes);
  if (mime === null || dimensions === null) {
    state.photoState = 'ignored';
    state.photoReason = 'not_image';
    return;
  }
  if (dimensions.width !== dimensions.height) {
    state.photoState = 'ignored';
    state.photoReason = 'not_square';
    return;
  }
  if (dimensions.width > limits.maxPhotoSide) {
    state.photoState = 'ignored';
    state.photoReason = 'too_large';
    return;
  }

  state.photo = {
    bytes: Uint8Array.from(bytes),
    mime,
    width: dimensions.width,
    height: dimensions.height,
  };
  state.photoState = 'kept';
  state.photoReason = null;
}

function unquote(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function paramValue(property: RawProperty, key: string): string | undefined {
  const raw = property.params.get(key);
  return raw === undefined ? undefined : unquote(raw);
}

function typeLabel(property: RawProperty, fallback: string): string {
  const raw = property.params.get('TYPE');
  if (raw === undefined) {
    return fallback;
  }
  const values = splitUnquoted(raw, ',');
  if (values.length > MAX_TYPE_VALUES) {
    return fallback;
  }
  for (const value of values) {
    const label = unquote(value).replace(CONTROL_CHARS, '').replace(BIDI_MARKS, '');
    if (label.length > 0 && label.length <= MAX_TYPE_LENGTH) {
      return label;
    }
  }
  return fallback;
}

function parseEmail(
  property: RawProperty,
  decoded: DecodedValue,
  limits: Required<VCardLimits>,
): VCardEmail | null {
  const address = decoded.text.trim();
  if (address.length > limits.maxEmail || !EMAIL_PATTERN.test(address)) {
    return null;
  }
  return { label: typeLabel(property, 'Pessoal'), address };
}

function parsePhone(
  property: RawProperty,
  decoded: DecodedValue,
  limits: Required<VCardLimits>,
): VCardPhone | null {
  const trimmed = decoded.text.trim().replace(/^tel:/i, '').trim();
  const digits = phoneDigits(trimmed);
  if (trimmed.length === 0 || trimmed.length > limits.maxPhone) {
    return null;
  }
  if (digits.length < LIMITS.personPhoneDigitsMin || digits.length > LIMITS.personPhoneDigitsMax) {
    return null;
  }
  return { label: typeLabel(property, 'Pessoal'), number: trimmed };
}

function parseLink(
  property: RawProperty,
  decoded: DecodedValue,
  limits: Required<VCardLimits>,
): VCardLink | null {
  const url = decoded.text.trim();
  if (url.length > limits.maxUrl) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return null;
  }
  if (decoded.text !== url) {
    return null;
  }
  return {
    label: typeLabel(property, parsed.hostname),
    url,
  };
}

function validDate(month: number, day: number, year: number | null): boolean {
  if (!isRealMonthDay(month, day)) {
    return false;
  }
  if (year === null) {
    return true;
  }
  if (year < LIMITS.peopleBirthYearMin || year > LIMITS.peopleBirthYearMax) {
    return false;
  }
  return isRealDayInYear(year, month, day);
}

function parseDateValue(text: string): PersonBirthday | null {
  const trimmed = text.trim();
  const full = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(trimmed);
  if (full !== null) {
    return birthdayOf(Number(full[1]), Number(full[2]), Number(full[3]));
  }
  const compact = /^(\d{4})(\d{2})(\d{2})(?:T.*)?$/.exec(trimmed);
  if (compact !== null) {
    return birthdayOf(Number(compact[1]), Number(compact[2]), Number(compact[3]));
  }
  const noYear = /^--(\d{2})-?(\d{2})(?:T.*)?$/.exec(trimmed);
  if (noYear !== null) {
    const month = Number(noYear[1]);
    const day = Number(noYear[2]);
    return validDate(month, day, null) ? { month, day, year: null } : null;
  }
  return null;
}

function birthdayOf(year: number, month: number, day: number): PersonBirthday | null {
  return validDate(month, day, year) ? { month, day, year } : null;
}

const ERROR_ORDER: readonly VCardRowError[] = [
  'no_name',
  'invalid_name',
  'too_many_properties',
  'duplicate_property',
  'invalid_value',
  'invalid_photo',
];

interface CardState {
  readonly line: number;
  version: string | null;
  fn: string | null;
  n: string | null;
  nickname: string | null;
  company: string | null;
  role: string | null;
  emails: VCardEmail[];
  phones: VCardPhone[];
  links: VCardLink[];
  birthday: PersonBirthday | null;
  anniversary: VCardAnniversary | null;
  photo: VCardPhoto | null;
  photoState: VCardPhotoState;
  photoReason: VCardPhotoReason | null;
  propertyCount: number;
  singulars: Set<string>;
  errors: Set<VCardRowError>;
}

function emptyCard(line: number): CardState {
  return {
    line,
    version: null,
    fn: null,
    n: null,
    nickname: null,
    company: null,
    role: null,
    emails: [],
    phones: [],
    links: [],
    birthday: null,
    anniversary: null,
    photo: null,
    photoState: 'none',
    photoReason: null,
    propertyCount: 0,
    singulars: new Set(),
    errors: new Set(),
  };
}

function nameFromComponents(decoded: DecodedValue): string {
  const components = splitUnquoted(decoded.raw, ';').map(unescapeValue);
  const family = singleLine(components[0] ?? '');
  const given = singleLine(components[1] ?? '');
  return singleLine([given, family].filter((part) => part.length > 0).join(' '));
}

function applyProperty(
  state: CardState,
  property: RawProperty,
  limits: Required<VCardLimits>,
): void {
  state.propertyCount += 1;
  if (state.propertyCount > limits.maxProperties) {
    state.errors.add('too_many_properties');
    return;
  }

  if (property.name === 'VERSION') {
    state.version = property.value.trim();
    return;
  }

  const singular = SINGULAR.get(property.name);
  if (singular !== undefined) {
    if (state.singulars.has(singular)) {
      state.errors.add('duplicate_property');
    }
    state.singulars.add(singular);
  }

  if (property.name === 'PHOTO') {
    applyPhoto(state, property, limits);
    return;
  }

  const decoded = decodeValue(property);
  if (decoded === null) {
    return;
  }
  if (decoded.invalid) {
    state.errors.add('invalid_value');
  }

  switch (property.name) {
    case 'FN':
      state.fn = singleLine(decoded.text);
      break;
    case 'N':
      state.n = nameFromComponents(decoded);
      break;
    case 'NICKNAME': {
      const first = splitUnquoted(decoded.raw, ',').map(unescapeValue)[0] ?? '';
      const nickname = singleLine(first);
      state.nickname = nickname.length > 0 ? nickname.slice(0, limits.maxNickname) : null;
      break;
    }
    case 'ORG': {
      const company = singleLine(unescapeValue(splitUnquoted(decoded.raw, ';')[0] ?? ''));
      state.company = company.length > 0 ? company.slice(0, limits.maxCompany) : null;
      break;
    }
    case 'TITLE': {
      const role = singleLine(decoded.text);
      state.role = role.length > 0 ? role.slice(0, limits.maxRole) : null;
      break;
    }
    case 'EMAIL': {
      const email = parseEmail(property, decoded, limits);
      if (email !== null && state.emails.length < EMAIL_MAX_EMAILS) {
        state.emails.push(email);
      }
      break;
    }
    case 'TEL': {
      const phone = parsePhone(property, decoded, limits);
      if (phone !== null && state.phones.length < EMAIL_MAX_PHONES) {
        state.phones.push(phone);
      }
      break;
    }
    case 'URL': {
      const link = parseLink(property, decoded, limits);
      if (link !== null && state.links.length < EMAIL_MAX_LINKS) {
        state.links.push(link);
      }
      break;
    }
    case 'BDAY':
      state.birthday = parseDateValue(decoded.text);
      break;
    case 'ANNIVERSARY':
    case 'X-ANNIVERSARY': {
      const date = parseDateValue(decoded.text);
      state.anniversary =
        date === null
          ? null
          : { label: 'Aniversário', month: date.month, day: date.day, year: date.year ?? null };
      break;
    }
    default:
      break;
  }
}

function finishCard(state: CardState, limits: Required<VCardLimits>): VCardCard {
  const name = singleLine(state.fn ?? state.n ?? '');
  if (name.length === 0) {
    state.errors.add('no_name');
  } else if (name.length > limits.maxName) {
    state.errors.add('invalid_name');
  }
  const error = ERROR_ORDER.find((candidate) => state.errors.has(candidate)) ?? null;
  return {
    line: state.line,
    name,
    nickname: state.nickname,
    company: state.company,
    role: state.role,
    emails: state.emails,
    phones: state.phones,
    links: state.links,
    birthday: state.birthday,
    anniversary: state.anniversary,
    photo: state.photo,
    photoState: state.photoState,
    photoReason: state.photoReason,
    error,
  };
}

function assertVersion(version: string | null): void {
  if (version !== '3.0' && version !== '4.0') {
    throw new VCardFileError('unsupported_version', 'O arquivo não é um vCard 3.0 ou 4.0.');
  }
}

export function parseVCard(text: string, limits: VCardLimits = {}): VCardParseResult {
  const resolved = limitsOf(limits);
  const lines = splitLines(text, resolved.maxLineLength);
  const cards: VCardCard[] = [];
  let state: CardState | null = null;

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const upper = trimmed.toUpperCase();
    if (upper === 'BEGIN:VCARD') {
      if (state !== null) {
        throw new VCardFileError('malformed', 'O arquivo tem um cartão sem fim.');
      }
      state = emptyCard(line.line);
      continue;
    }
    if (upper === 'END:VCARD') {
      if (state === null) {
        throw new VCardFileError('malformed', 'O arquivo tem um fim de cartão sem começo.');
      }
      assertVersion(state.version);
      cards.push(finishCard(state, resolved));
      if (cards.length > resolved.maxCards) {
        throw new VCardFileError('too_many_cards', 'O arquivo tem cartões demais.');
      }
      state = null;
      continue;
    }
    if (state === null) {
      throw new VCardFileError('malformed', 'O arquivo tem texto fora de um cartão.');
    }
    const property = parseProperty(line.text);
    if (property !== null) {
      applyProperty(state, property, resolved);
    }
  }

  if (state !== null) {
    throw new VCardFileError('malformed', 'O arquivo tem um cartão sem fim.');
  }

  return {
    cards,
    errors: cards
      .filter((item) => item.error !== null)
      .map((item) => ({ line: item.line, error: item.error as VCardRowError })),
  };
}
