import { PEOPLE_EXPORT_PEOPLE, PEOPLE_EXPORT_PHOTO_BYTES } from '@cupula/contracts';
import { ConflictError } from '../../errors.ts';
import type { PersonBirthday } from '../dates.ts';

export interface VCardExportEmail {
  readonly label: string;
  readonly address: string;
}

export interface VCardExportPhone {
  readonly label: string;
  readonly number: string;
}

export interface VCardExportLink {
  readonly label: string;
  readonly url: string;
}

export interface VCardExportPhoto {
  readonly bytes: Uint8Array;
  readonly mime: string;
}

export interface VCardExportPerson {
  readonly name: string;
  readonly nickname?: string | null;
  readonly emails?: readonly VCardExportEmail[];
  readonly phones?: readonly VCardExportPhone[];
  readonly links?: readonly VCardExportLink[];
  readonly company?: string | null;
  readonly role?: string | null;
  readonly metWhere?: string | null;
  readonly birthday?: PersonBirthday | null;
  readonly photo?: VCardExportPhoto | null;
}

export interface VCardWriteOptions {
  readonly photos?: boolean;
  readonly maxPeople?: number;
  readonly maxTotalPhotoBytes?: number;
}

const MAX_PEOPLE = PEOPLE_EXPORT_PEOPLE;
const MAX_TOTAL_PHOTO_BYTES = PEOPLE_EXPORT_PHOTO_BYTES;
const MAX_LINE_OCTETS = 75;
const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const SAFE_PARAM = /^[A-Za-z0-9 _.-]+$/;

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(BIDI_MARKS, '')
    .replace(CONTROL_CHARS, '');
}

function paramText(value: string): string {
  const clean = value
    .replace(BIDI_MARKS, '')
    .replace(CONTROL_CHARS, '')
    .replace(/["\\]/g, '')
    .trim();
  if (clean.length === 0) {
    return '';
  }
  return SAFE_PARAM.test(clean) ? clean : `"${clean}"`;
}

function property(name: string, params: readonly string[], value: string): string {
  const suffix = params.filter((item) => item.length > 0).map((item) => `;${item}`);
  return `${name}${suffix.join('')}:${escapeText(value)}`;
}

function typedProperty(name: string, propertyName: string, value: string, label: string): string {
  const param = paramText(label);
  return property(name, param.length > 0 ? [`${propertyName}=${param}`] : [], value);
}

function birthdayText(birthday: PersonBirthday): string {
  if (birthday.year === null) {
    return `--${padded(birthday.month)}-${padded(birthday.day)}`;
  }
  return `${String(birthday.year).padStart(4, '0')}-${padded(birthday.month)}-${padded(birthday.day)}`;
}

function fold(line: string): string {
  const chunks: string[] = [];
  let current = '';
  let octets = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char, 'utf8');
    if (octets + size > MAX_LINE_OCTETS) {
      chunks.push(current);
      current = ' ';
      octets = 1;
    }
    current += char;
    octets += size;
  }
  chunks.push(current);
  return chunks.join('\r\n');
}

function cardLines(person: VCardExportPerson, photos: boolean): string[] {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    property('FN', [], person.name),
    `N:;${escapeText(person.name)};;;`,
  ];

  if (person.nickname !== null && person.nickname !== undefined && person.nickname.length > 0) {
    lines.push(property('NICKNAME', [], person.nickname));
  }
  if (person.birthday !== null && person.birthday !== undefined) {
    lines.push(property('BDAY', [], birthdayText(person.birthday)));
  }
  for (const email of person.emails ?? []) {
    lines.push(typedProperty('EMAIL', 'TYPE', email.address, email.label));
  }
  for (const phone of person.phones ?? []) {
    lines.push(typedProperty('TEL', 'TYPE', phone.number, phone.label));
  }
  if (person.company !== null && person.company !== undefined && person.company.length > 0) {
    lines.push(property('ORG', [], person.company));
  }
  if (person.role !== null && person.role !== undefined && person.role.length > 0) {
    lines.push(property('TITLE', [], person.role));
  }
  for (const link of person.links ?? []) {
    lines.push(typedProperty('URL', 'TYPE', link.url, link.label));
  }
  if (person.metWhere !== null && person.metWhere !== undefined && person.metWhere.length > 0) {
    lines.push(property('NOTE', [], person.metWhere));
  }
  if (photos && person.photo !== null && person.photo !== undefined) {
    const encoded = Buffer.from(person.photo.bytes).toString('base64');
    lines.push(`PHOTO;ENCODING=b:${encoded}`);
  }
  lines.push('END:VCARD');
  return lines;
}

export function writeVCard(
  people: readonly VCardExportPerson[],
  options: VCardWriteOptions = {},
): string {
  const maxPeople = options.maxPeople ?? MAX_PEOPLE;
  const maxTotalPhotoBytes = options.maxTotalPhotoBytes ?? MAX_TOTAL_PHOTO_BYTES;
  const photos = options.photos ?? true;

  if (people.length > maxPeople) {
    throw new ConflictError('A exportação tem pessoas demais. Use um filtro.');
  }
  if (photos) {
    let total = 0;
    for (const person of people) {
      total += person.photo?.bytes.byteLength ?? 0;
    }
    if (total > maxTotalPhotoBytes) {
      throw new ConflictError('A exportação tem fotos demais. Use um filtro ou exporte sem fotos.');
    }
  }

  if (people.length === 0) {
    return '';
  }

  const lines: string[] = [];
  for (const person of people) {
    for (const line of cardLines(person, photos)) {
      lines.push(fold(line));
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}
