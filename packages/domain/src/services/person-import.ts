import { createHash, randomBytes } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  LIMITS,
  PEOPLE_EXPORT_PEOPLE,
  PEOPLE_EXPORT_PHOTO_BYTES,
  PEOPLE_IMPORT_MAX_BYTES,
  PEOPLE_IMPORT_PREVIEW_TTL_MS,
  PEOPLE_IMPORT_PREVIEWS_PER_SESSION,
  PEOPLE_IMPORT_PREVIEWS_TOTAL,
} from '@cupula/contracts';
import type {
  PeopleExportQuery,
  PeopleImportBatch,
  PeopleImportCommitInput,
  PeopleImportPreview,
  PeopleImportPreviewRow,
} from '@cupula/contracts';
import { decryptBlob, encryptBlob } from '@cupula/crypto';
import {
  circles,
  eventPeople,
  files,
  lifeAreas,
  links,
  newId,
  people,
  personCircles,
  personDates,
  personEmails,
  personImportBatches,
  personInteractions,
  personLinks,
  personNameKey,
  personPhones,
  scoped,
  softDelete,
  taggings,
  tags,
  taskPeople,
} from '@cupula/db';
import type { CupulaDatabase, PersonImportBatch as PersonImportBatchRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { PERSON_IMPORT_UNDO_TYPE, personImportBatchSnapshot } from '../entities.ts';
import {
  ConflictError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { decodeTextFile, ImportFileError } from '../finance/import/decode.ts';
import { classifyDuplicate, emailKey, nameKey, phoneDigits } from '../people/duplicates.ts';
import type { DuplicateCard, DuplicatePerson, DuplicateSource } from '../people/duplicates.ts';
import { parseVCard, VCardFileError } from '../people/vcard/parse.ts';
import type { VCardCard } from '../people/vcard/parse.ts';
import { writeVCard } from '../people/vcard/write.ts';
import type { VCardExportPerson } from '../people/vcard/write.ts';
import { toJsonObject } from '../registry.ts';

export const PERSON_IMPORT_PREVIEW_TTL_MS = PEOPLE_IMPORT_PREVIEW_TTL_MS;
export const PERSON_IMPORT_PREVIEWS_PER_SESSION = PEOPLE_IMPORT_PREVIEWS_PER_SESSION;
export const PERSON_IMPORT_PREVIEWS_TOTAL = PEOPLE_IMPORT_PREVIEWS_TOTAL;

const PREVIEW_EXPIRED_MESSAGE = 'A prévia da importação expirou. Envie o arquivo de novo.';
const PREVIEW_MISSING_MESSAGE = 'Prévia da importação não encontrada.';
const FILE_TOO_LARGE_MESSAGE = 'O arquivo passa do limite de 10 MiB.';
const BINARY_MESSAGE = 'O arquivo não é um vCard de texto.';
const MALFORMED_MESSAGE = 'O arquivo vCard está malformado.';
const VERSION_MESSAGE = 'O arquivo precisa ser um vCard 3.0 ou 4.0.';
const TOO_MANY_CARDS_MESSAGE = 'O arquivo tem cartões demais.';
const LINE_TOO_LONG_MESSAGE = 'O arquivo tem uma linha longa demais.';
const EMPTY_FILE_NAME = 'contatos.vcf';
const REPEATED_LINE_MESSAGE = 'A confirmação tem linhas repetidas.';
const NOTHING_TO_IMPORT_MESSAGE = 'Nenhum contato novo para importar.';
const TOO_MANY_PEOPLE_MESSAGE = `Você já tem ${String(LIMITS.people)} pessoas.`;
const CIRCLE_MESSAGE = 'Círculo não encontrado.';
const TAG_MESSAGE = 'Tag não encontrada.';
const AREA_MESSAGE = 'Área não encontrada.';
const TOO_MANY_EXPORT_MESSAGE = 'A exportação tem pessoas demais. Use um filtro.';
const TOO_MANY_PHOTOS_MESSAGE =
  'A exportação tem fotos demais. Use um filtro ou exporte sem fotos.';

export interface PersonImportCtx extends Ctx {
  readonly sessionId: string;
}

export interface PersonImportPreviewRequest {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export interface PersonImportService {
  preview(ctx: PersonImportCtx, input: PersonImportPreviewRequest): PeopleImportPreview;
  commit(ctx: PersonImportCtx, input: PeopleImportCommitInput): Promise<PeopleImportBatch>;
  undoBatch(ctx: Ctx, id: string): Promise<void>;
  exportVCard(
    ctx: Ctx,
    query: PeopleExportQuery,
  ): Promise<{ readonly fileName: string; readonly content: string }>;
}

interface PreviewEntry {
  readonly token: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly fileName: string;
  readonly bytes: Uint8Array;
  readonly expiresAt: number;
}

function safeVCardFileName(raw: string): string {
  const base = raw.split(/[\\/]/u).pop() ?? '';
  const cleaned = base
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned.length === 0 ? EMPTY_FILE_NAME : cleaned.slice(0, 255);
}

function translateFileError(error: unknown): never {
  if (error instanceof VCardFileError) {
    if (error.reason === 'unsupported_version') {
      throw new ValidationError(VERSION_MESSAGE);
    }
    if (error.reason === 'malformed') {
      throw new ValidationError(MALFORMED_MESSAGE);
    }
    if (error.reason === 'too_many_cards') {
      throw new ConflictError(TOO_MANY_CARDS_MESSAGE);
    }
    throw new ConflictError(LINE_TOO_LONG_MESSAGE);
  }
  if (error instanceof ImportFileError) {
    if (error.reason === 'too_large') {
      throw new PayloadTooLargeError(FILE_TOO_LARGE_MESSAGE);
    }
    throw new ValidationError(BINARY_MESSAGE);
  }
  throw error;
}

function decodeVCard(bytes: Uint8Array): string {
  try {
    return decodeTextFile(bytes, {
      maxBytes: PEOPLE_IMPORT_MAX_BYTES,
      tooLargeMessage: FILE_TOO_LARGE_MESSAGE,
      binaryMessage: BINARY_MESSAGE,
    });
  } catch (error) {
    translateFileError(error);
  }
}

function parseVCardFile(bytes: Uint8Array): readonly VCardCard[] {
  const text = decodeVCard(bytes);
  try {
    return parseVCard(text, {
      maxCards: LIMITS.peopleImportContacts,
      maxName: LIMITS.peopleName,
      maxEmail: LIMITS.personEmail,
      maxPhone: LIMITS.personPhone,
      maxUrl: LIMITS.personUrl,
      maxNickname: LIMITS.peopleNickname,
      maxCompany: LIMITS.peopleCompany,
      maxRole: LIMITS.peopleRole,
    }).cards;
  } catch (error) {
    translateFileError(error);
  }
}

function loadExistingPeople(db: CupulaDatabase, userId: string): readonly DuplicatePerson[] {
  const rows = db
    .select({ id: people.id, name: people.name })
    .from(people)
    .where(scoped(people, userId))
    .orderBy(asc(people.createdAt), asc(people.id))
    .all();
  const emails = db
    .select({ personId: personEmails.personId, address: personEmails.address })
    .from(personEmails)
    .where(scoped(personEmails, userId))
    .orderBy(asc(personEmails.createdAt), asc(personEmails.id))
    .all();
  const phones = db
    .select({ personId: personPhones.personId, number: personPhones.number })
    .from(personPhones)
    .where(scoped(personPhones, userId))
    .orderBy(asc(personPhones.createdAt), asc(personPhones.id))
    .all();
  const byId = new Map<string, { id: string; name: string; emails: string[]; phones: string[] }>();
  for (const row of rows) {
    byId.set(row.id, { id: row.id, name: row.name, emails: [], phones: [] });
  }
  for (const row of emails) {
    byId.get(row.personId)?.emails.push(row.address);
  }
  for (const row of phones) {
    byId.get(row.personId)?.phones.push(row.number);
  }
  return Array.from(byId.values());
}

function duplicateOf(source: DuplicateSource | null) {
  if (source === null) {
    return null;
  }
  return source.kind === 'person'
    ? { personId: source.personId, name: source.name }
    : { line: source.line };
}

function previewName(card: VCardCard): string | null {
  if (card.name.length === 0) {
    return null;
  }
  return card.name.length > LIMITS.peopleName ? card.name.slice(0, LIMITS.peopleName) : card.name;
}

interface PreviewRowsInput {
  readonly cards: readonly VCardCard[];
  readonly existing: readonly DuplicatePerson[];
}

interface DuplicateKeys {
  readonly email: Map<string, number[]>;
  readonly phone: Map<string, number[]>;
  readonly name: Map<string, number[]>;
}

interface KeyedEntry {
  readonly name: string;
  readonly emails: readonly string[];
  readonly phones: readonly string[];
}

const MIN_PHONE_DIGITS = 8;
const MAX_PHONE_DIGITS = 20;

function emptyKeys(): DuplicateKeys {
  return { email: new Map(), phone: new Map(), name: new Map() };
}

function addKey(map: Map<string, number[]>, key: string, index: number): void {
  if (key.length === 0) {
    return;
  }
  const list = map.get(key);
  if (list === undefined) {
    map.set(key, [index]);
    return;
  }
  list.push(index);
}

function addEntryKeys(keys: DuplicateKeys, entry: KeyedEntry, index: number): void {
  for (const address of entry.emails) {
    addKey(keys.email, emailKey(address), index);
  }
  for (const number of entry.phones) {
    const digits = phoneDigits(number);
    if (digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS) {
      addKey(keys.phone, digits, index);
    }
  }
  addKey(keys.name, nameKey(entry.name), index);
}

function buildKeys(entries: readonly KeyedEntry[]): DuplicateKeys {
  const keys = emptyKeys();
  entries.forEach((entry, index) => {
    addEntryKeys(keys, entry, index);
  });
  return keys;
}

function relatedOf(keys: DuplicateKeys, candidate: KeyedEntry): Set<number> {
  const related = new Set<number>();
  for (const address of candidate.emails) {
    for (const index of keys.email.get(emailKey(address)) ?? []) {
      related.add(index);
    }
  }
  for (const number of candidate.phones) {
    const digits = phoneDigits(number);
    if (digits.length >= MIN_PHONE_DIGITS && digits.length <= MAX_PHONE_DIGITS) {
      for (const index of keys.phone.get(digits) ?? []) {
        related.add(index);
      }
    }
  }
  for (const index of keys.name.get(nameKey(candidate.name)) ?? []) {
    related.add(index);
  }
  return related;
}

function matchingEntries<T>(
  keys: DuplicateKeys,
  candidate: KeyedEntry,
  entries: readonly T[],
): T[] {
  return Array.from(relatedOf(keys, candidate))
    .sort((left, right) => left - right)
    .map((index) => entries[index])
    .filter((entry): entry is T => entry !== undefined);
}

function previewRowsOf({ cards, existing }: PreviewRowsInput): PeopleImportPreviewRow[] {
  const rows: PeopleImportPreviewRow[] = [];
  const seen: DuplicateCard[] = [];
  const existingKeys = buildKeys(existing);
  const seenKeys = emptyKeys();
  for (const card of cards) {
    const candidate = {
      line: card.line,
      name: card.name,
      emails: card.emails.map((email) => email.address),
      phones: card.phones.map((phone) => phone.number),
    };
    const duplicate = classifyDuplicate(
      candidate,
      matchingEntries(existingKeys, candidate, existing),
      matchingEntries(seenKeys, candidate, seen),
    );
    const error = card.error;
    rows.push({
      line: card.line,
      name: previewName(card),
      nickname: card.nickname,
      company: card.company,
      emails: candidate.emails,
      phones: candidate.phones,
      birthday:
        card.birthday === null
          ? null
          : {
              month: card.birthday.month,
              day: card.birthday.day,
              year: card.birthday.year ?? null,
            },
      duplicate: duplicate.kind,
      duplicateOf: duplicateOf(duplicate.source),
      photo: card.photoState,
      photoReason: card.photoReason,
      error,
      include: duplicate.kind === 'none' && error === null,
    });
    if (error === null && card.name.length > 0) {
      addEntryKeys(seenKeys, candidate, seen.length);
      seen.push(candidate);
    }
  }
  return rows;
}

function toBatch(row: PersonImportBatchRow): PeopleImportBatch {
  return {
    id: row.id,
    fileName: row.fileName,
    contactCount: row.contactCount,
    importedCount: row.importedCount,
    duplicateCount: row.duplicateCount,
    skippedCount: row.skippedCount,
    createdAt: row.createdAt,
  };
}

function photoFileName(mime: string): string {
  if (mime === 'image/jpeg') {
    return 'foto.jpg';
  }
  return mime === 'image/webp' ? 'foto.webp' : 'foto.png';
}

export function createPersonImportService(core: Core): PersonImportService {
  const { db } = core;
  const previews = new Map<string, PreviewEntry>();
  function prune(now: number): void {
    for (const [token, entry] of previews) {
      if (entry.expiresAt <= now) {
        previews.delete(token);
      }
    }
  }

  function trimSession(userId: string, sessionId: string): void {
    const mine: string[] = [];
    for (const [token, entry] of previews) {
      if (entry.userId === userId && entry.sessionId === sessionId) {
        mine.push(token);
      }
    }
    while (mine.length >= PERSON_IMPORT_PREVIEWS_PER_SESSION) {
      const oldest = mine.shift();
      if (oldest === undefined) {
        break;
      }
      previews.delete(oldest);
    }
  }

  function entryFor(ctx: PersonImportCtx, token: string, now: number): PreviewEntry {
    const entry = previews.get(token);
    if (entry === undefined) {
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    if (entry.userId !== ctx.userId || entry.sessionId !== ctx.sessionId) {
      throw new NotFoundError(PREVIEW_MISSING_MESSAGE);
    }
    if (entry.expiresAt <= now) {
      previews.delete(token);
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    return entry;
  }

  return {
    preview(ctx, input) {
      const now = ctx.now();
      prune(now);
      if (input.bytes.byteLength > PEOPLE_IMPORT_MAX_BYTES) {
        throw new PayloadTooLargeError(FILE_TOO_LARGE_MESSAGE);
      }
      const cards = parseVCardFile(input.bytes);
      const existing = loadExistingPeople(db, ctx.userId);
      const rows = previewRowsOf({ cards, existing });
      const token = randomBytes(32).toString('base64url');
      trimSession(ctx.userId, ctx.sessionId);
      previews.set(token, {
        token,
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        fileName: safeVCardFileName(input.fileName),
        bytes: Uint8Array.from(input.bytes),
        expiresAt: now + PERSON_IMPORT_PREVIEW_TTL_MS,
      });
      while (previews.size > PERSON_IMPORT_PREVIEWS_TOTAL) {
        const oldest = previews.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        previews.delete(oldest);
      }

      return {
        previewToken: token,
        fileName: safeVCardFileName(input.fileName),
        totalCards: rows.length,
        duplicateCount: rows.filter((row) => row.duplicate !== 'none').length,
        errorCount: rows.filter((row) => row.error !== null).length,
        ignoredPhotoCount: rows.filter((row) => row.photo === 'ignored').length,
        rows,
      };
    },

    async commit(ctx, input) {
      const now = ctx.now();
      const entry = entryFor(ctx, input.previewToken, now);
      const cards = parseVCardFile(entry.bytes);
      const existing = loadExistingPeople(db, ctx.userId);
      const rows = previewRowsOf({ cards, existing });
      const rowByLine = new Map(rows.map((row) => [row.line, row]));
      const cardByLine = new Map(cards.map((card) => [card.line, card]));
      if (new Set(input.rows.map((row) => row.line)).size !== input.rows.length) {
        throw new ValidationError(REPEATED_LINE_MESSAGE);
      }

      const chosen: VCardCard[] = [];
      for (const choice of input.rows) {
        const row = rowByLine.get(choice.line);
        const card = cardByLine.get(choice.line);
        if (row === undefined || card === undefined) {
          throw new ValidationError(`A linha ${String(choice.line)} não faz parte desta prévia.`);
        }
        if (!choice.include) {
          continue;
        }
        if (row.error !== null) {
          throw new ValidationError(
            `O cartão da linha ${String(choice.line)} não pode ser importado.`,
          );
        }
        chosen.push(card);
      }

      if (chosen.length === 0) {
        throw new ValidationError(NOTHING_TO_IMPORT_MESSAGE);
      }
      if (existing.length + chosen.length > LIMITS.people) {
        throw new ConflictError(TOO_MANY_PEOPLE_MESSAGE);
      }

      const stored: { readonly id: string; readonly card: VCardCard }[] = [];
      try {
        for (const card of chosen) {
          if (card.photo === null) {
            continue;
          }
          const fileId = newId();
          const plain = Buffer.from(card.photo.bytes);
          await core.fileStore.put(fileId, encryptBlob(core.filesKey, plain, fileId));
          stored.push({ id: fileId, card });
        }

        const batchId = newId();
        const duplicateCount = rows.filter((row) => row.duplicate !== 'none').length;
        const photoByLine = new Map(stored.map((item) => [item.card.line, item.id]));
        const batch = core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'person_import',
            entityId: batchId,
            summary: 'Contatos importados',
            undoable: false,
            snapshot: () => null,
          },
          () =>
            core.transaction(() => {
              db.insert(personImportBatches)
                .values({
                  id: batchId,
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  fileName: entry.fileName,
                  contactCount: rows.length,
                  importedCount: chosen.length,
                  duplicateCount,
                  skippedCount: rows.length - chosen.length,
                })
                .run();

              for (const card of chosen) {
                const personId = newId();
                const photoFileId = photoByLine.get(card.line) ?? null;
                if (photoFileId !== null && card.photo !== null) {
                  const plain = Buffer.from(card.photo.bytes);
                  db.insert(files)
                    .values({
                      id: photoFileId,
                      userId: ctx.userId,
                      createdAt: now,
                      updatedAt: now,
                      storageKey: photoFileId,
                      sha256: createHash('sha256').update(plain).digest('hex'),
                      mime: card.photo.mime,
                      size: plain.length,
                      originalName: photoFileName(card.photo.mime),
                      extractedText: null,
                      width: card.photo.width,
                      height: card.photo.height,
                    })
                    .run();
                }

                db.insert(people)
                  .values({
                    id: personId,
                    userId: ctx.userId,
                    createdAt: now,
                    updatedAt: now,
                    name: card.name,
                    nameKey: personNameKey(card.name),
                    nickname: card.nickname,
                    photoFileId,
                    company: card.company,
                    role: card.role,
                    metWhere: null,
                    pageId: null,
                    lifeAreaId: null,
                    birthMonth: card.birthday?.month ?? null,
                    birthDay: card.birthday?.day ?? null,
                    birthYear: card.birthday?.year ?? null,
                    remindDaysBefore: 3,
                    contactEveryDays: null,
                    cadenceStartedDay: null,
                    contactSnoozedUntil: null,
                    importBatchId: batchId,
                    revision: 1,
                  })
                  .run();

                for (const email of card.emails) {
                  db.insert(personEmails)
                    .values({
                      id: newId(),
                      userId: ctx.userId,
                      createdAt: now,
                      updatedAt: now,
                      personId,
                      label: email.label,
                      address: email.address,
                      addressKey: emailKey(email.address),
                      revision: 1,
                    })
                    .run();
                }
                for (const phone of card.phones) {
                  db.insert(personPhones)
                    .values({
                      id: newId(),
                      userId: ctx.userId,
                      createdAt: now,
                      updatedAt: now,
                      personId,
                      label: phone.label,
                      number: phone.number,
                      numberKey: phoneDigits(phone.number),
                      revision: 1,
                    })
                    .run();
                }
                for (const link of card.links) {
                  db.insert(personLinks)
                    .values({
                      id: newId(),
                      userId: ctx.userId,
                      createdAt: now,
                      updatedAt: now,
                      personId,
                      label: link.label,
                      url: link.url,
                      revision: 1,
                    })
                    .run();
                }
                if (card.anniversary !== null) {
                  db.insert(personDates)
                    .values({
                      id: newId(),
                      userId: ctx.userId,
                      createdAt: now,
                      updatedAt: now,
                      personId,
                      label: card.anniversary.label,
                      month: card.anniversary.month,
                      day: card.anniversary.day,
                      year: card.anniversary.year,
                      yearly: true,
                      revision: 1,
                    })
                    .run();
                }

                const created = db.select().from(people).where(eq(people.id, personId)).get();
                if (created === undefined) {
                  throw new Error('A pessoa importada não foi gravada.');
                }
                core.syncSearch(ctx.userId, 'person', personId, toJsonObject(created));
              }

              const row = db
                .select()
                .from(personImportBatches)
                .where(eq(personImportBatches.id, batchId))
                .get();
              if (row === undefined) {
                throw new Error('O lote da importação não foi gravado.');
              }
              return toBatch(row);
            }),
        );
        previews.delete(input.previewToken);
        return batch;
      } catch (error) {
        for (const item of stored) {
          await core.fileStore.delete(item.id).catch(() => undefined);
        }
        throw error;
      }
    },

    undoBatch(ctx, id) {
      const batch = db
        .select({ id: personImportBatches.id })
        .from(personImportBatches)
        .where(and(scoped(personImportBatches, ctx.userId), eq(personImportBatches.id, id)))
        .get();
      if (batch === undefined) {
        throw new NotFoundError('Importação não encontrada.');
      }
      const imported = db
        .select({ id: people.id, photoFileId: people.photoFileId })
        .from(people)
        .where(and(scoped(people, ctx.userId), eq(people.importBatchId, id)))
        .all();
      const personIds = imported.map((row) => row.id);
      const photoIds = imported
        .map((row) => row.photoFileId)
        .filter((value): value is string => value !== null);

      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PERSON_IMPORT_UNDO_TYPE,
          entityId: id,
          summary: 'Importação desfeita',
          snapshot: () => personImportBatchSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          if (personIds.length > 0) {
            for (const table of [personEmails, personPhones, personLinks, personDates]) {
              db.update(table)
                .set(softDelete(now))
                .where(and(scoped(table, ctx.userId), inArray(table.personId, personIds)))
                .run();
            }
            for (const table of [personInteractions, personCircles, eventPeople, taskPeople]) {
              db.update(table)
                .set(softDelete(now))
                .where(and(scoped(table, ctx.userId), inArray(table.personId, personIds)))
                .run();
            }
            db.update(taggings)
              .set(softDelete(now))
              .where(
                and(
                  scoped(taggings, ctx.userId),
                  eq(taggings.entityType, 'person'),
                  inArray(taggings.entityId, personIds),
                ),
              )
              .run();
            db.update(links)
              .set(softDelete(now))
              .where(
                and(
                  scoped(links, ctx.userId),
                  eq(links.targetType, 'person'),
                  eq(links.relation, 'mentions'),
                  inArray(links.targetId, personIds),
                ),
              )
              .run();
            db.update(people)
              .set({ pageId: null, photoFileId: null, ...softDelete(now) })
              .where(and(scoped(people, ctx.userId), inArray(people.id, personIds)))
              .run();
          }
          if (photoIds.length > 0) {
            db.update(files)
              .set(softDelete(now))
              .where(and(scoped(files, ctx.userId), inArray(files.id, photoIds)))
              .run();
          }
          db.update(personImportBatches)
            .set(softDelete(now))
            .where(and(scoped(personImportBatches, ctx.userId), eq(personImportBatches.id, id)))
            .run();
          for (const personId of personIds) {
            core.syncSearch(ctx.userId, 'person', personId, null);
          }
        },
      );
      return Promise.resolve();
    },

    async exportVCard(ctx, query) {
      if (query.circleId !== undefined) {
        const circle = db
          .select({ id: circles.id })
          .from(circles)
          .where(and(scoped(circles, ctx.userId), eq(circles.id, query.circleId)))
          .get();
        if (circle === undefined) {
          throw new NotFoundError(CIRCLE_MESSAGE);
        }
      }
      if (query.tagId !== undefined) {
        const tag = db
          .select({ id: tags.id })
          .from(tags)
          .where(and(scoped(tags, ctx.userId), eq(tags.id, query.tagId)))
          .get();
        if (tag === undefined) {
          throw new NotFoundError(TAG_MESSAGE);
        }
      }
      if (query.areaId !== undefined) {
        const area = db
          .select({ id: lifeAreas.id })
          .from(lifeAreas)
          .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, query.areaId)))
          .get();
        if (area === undefined) {
          throw new NotFoundError(AREA_MESSAGE);
        }
      }

      let selected = db
        .select()
        .from(people)
        .where(scoped(people, ctx.userId))
        .orderBy(asc(people.name), asc(people.id))
        .all();

      if (query.circleId !== undefined) {
        const members = new Set(
          db
            .select({ personId: personCircles.personId })
            .from(personCircles)
            .where(
              and(scoped(personCircles, ctx.userId), eq(personCircles.circleId, query.circleId)),
            )
            .all()
            .map((row) => row.personId),
        );
        selected = selected.filter((row) => members.has(row.id));
      }
      if (query.tagId !== undefined) {
        const tagged = new Set(
          db
            .select({ entityId: taggings.entityId })
            .from(taggings)
            .where(
              and(
                scoped(taggings, ctx.userId),
                eq(taggings.entityType, 'person'),
                eq(taggings.tagId, query.tagId),
              ),
            )
            .all()
            .map((row) => row.entityId),
        );
        selected = selected.filter((row) => tagged.has(row.id));
      }
      if (query.areaId !== undefined) {
        selected = selected.filter((row) => row.lifeAreaId === query.areaId);
      }

      if (selected.length > PEOPLE_EXPORT_PEOPLE) {
        throw new ConflictError(TOO_MANY_EXPORT_MESSAGE);
      }
      if (selected.length === 0) {
        return { fileName: 'pessoas.vcf', content: '' };
      }

      const personIds = selected.map((row) => row.id);
      const emails = db
        .select()
        .from(personEmails)
        .where(and(scoped(personEmails, ctx.userId), inArray(personEmails.personId, personIds)))
        .orderBy(asc(personEmails.createdAt), asc(personEmails.id))
        .all();
      const phones = db
        .select()
        .from(personPhones)
        .where(and(scoped(personPhones, ctx.userId), inArray(personPhones.personId, personIds)))
        .orderBy(asc(personPhones.createdAt), asc(personPhones.id))
        .all();
      const links = db
        .select()
        .from(personLinks)
        .where(and(scoped(personLinks, ctx.userId), inArray(personLinks.personId, personIds)))
        .orderBy(asc(personLinks.createdAt), asc(personLinks.id))
        .all();

      const emailsByPerson = new Map<string, { label: string; address: string }[]>();
      for (const row of emails) {
        const list = emailsByPerson.get(row.personId) ?? [];
        list.push({ label: row.label, address: row.address });
        emailsByPerson.set(row.personId, list);
      }
      const phonesByPerson = new Map<string, { label: string; number: string }[]>();
      for (const row of phones) {
        const list = phonesByPerson.get(row.personId) ?? [];
        list.push({ label: row.label, number: row.number });
        phonesByPerson.set(row.personId, list);
      }
      const linksByPerson = new Map<string, { label: string; url: string }[]>();
      for (const row of links) {
        const list = linksByPerson.get(row.personId) ?? [];
        list.push({ label: row.label, url: row.url });
        linksByPerson.set(row.personId, list);
      }

      const photoByPerson = new Map<string, { bytes: Uint8Array; mime: string }>();
      if (query.photos) {
        const photoIds = selected
          .map((row) => row.photoFileId)
          .filter((value): value is string => value !== null);
        if (photoIds.length > 0) {
          const photoRows = db
            .select()
            .from(files)
            .where(and(scoped(files, ctx.userId), inArray(files.id, photoIds)))
            .all();
          const total = photoRows.reduce((sum, row) => sum + row.size, 0);
          if (total > PEOPLE_EXPORT_PHOTO_BYTES) {
            throw new ConflictError(TOO_MANY_PHOTOS_MESSAGE);
          }
          const byId = new Map(photoRows.map((row) => [row.id, row]));
          for (const person of selected) {
            if (person.photoFileId === null) {
              continue;
            }
            const file = byId.get(person.photoFileId);
            if (file === undefined) {
              continue;
            }
            const blob = await core.fileStore.get(file.storageKey);
            const bytes = decryptBlob(core.filesKey, blob, file.id);
            photoByPerson.set(person.id, { bytes, mime: file.mime });
          }
        }
      }

      const peopleToExport: VCardExportPerson[] = selected.map((row) => ({
        name: row.name,
        nickname: row.nickname,
        emails: emailsByPerson.get(row.id) ?? [],
        phones: phonesByPerson.get(row.id) ?? [],
        links: linksByPerson.get(row.id) ?? [],
        company: row.company,
        role: row.role,
        metWhere: row.metWhere,
        birthday:
          row.birthMonth === null || row.birthDay === null
            ? null
            : { month: row.birthMonth, day: row.birthDay, year: row.birthYear },
        photo: photoByPerson.get(row.id) ?? null,
      }));

      return {
        fileName: 'pessoas.vcf',
        content: writeVCard(peopleToExport, {
          photos: query.photos,
          maxPeople: PEOPLE_EXPORT_PEOPLE,
          maxTotalPhotoBytes: PEOPLE_EXPORT_PHOTO_BYTES,
        }),
      };
    },
  };
}
