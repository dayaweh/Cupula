import { createHash } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  LIMITS,
  PERSON_DETAIL_RECENT,
  PERSON_INTERACTION_KINDS,
  PERSON_OVERVIEW_ITEMS,
  PERSON_PHOTO_MAX_BYTES,
  PERSON_SNOOZE_DAYS,
  agendaRangeBounds,
  agendaRangeErrorMessage,
  isSafePersonUrl,
} from '@cupula/contracts';
import type {
  CircleRef,
  EventSummary,
  PeopleList,
  PeopleListQuery,
  PeopleOverview,
  PersonBirthday,
  PersonBirthdayMonth,
  PersonCadenceState,
  PersonCreateInput,
  PersonDate,
  PersonDateInput,
  PersonDateList,
  PersonDeleteResult,
  PersonDetail,
  PersonImpact,
  PersonInteraction,
  PersonInteractionCreateInput,
  PersonInteractionList,
  PersonMentionTarget,
  PersonNoteItem,
  PersonNotesList,
  PersonSort,
  PersonSummary,
  PersonTaskItem,
  PersonTaskPage,
  PersonTasksQuery,
  PersonUpdateInput,
} from '@cupula/contracts';
import { encryptBlob } from '@cupula/crypto';
import {
  circles,
  emailKey,
  eventPeople,
  events,
  files,
  lifeAreas,
  links,
  newId,
  pages,
  people,
  personCircles,
  personDates,
  personEmails,
  personInteractions,
  personLinks,
  personNameKey,
  personPhones,
  phoneDigits,
  projects,
  reminders,
  scoped,
  softDelete,
  taggings,
  tags,
  taskPeople,
  tasks,
  touch,
} from '@cupula/db';
import type {
  CalendarEvent as EventRow,
  CupulaDatabase,
  JsonObject,
  Page as PageRow,
  Person as PersonRow,
  PersonDate as PersonDateRow,
  PersonInteraction as PersonInteractionRow,
  Task as TaskRow,
} from '@cupula/db';
import { addDays, formatDay } from '../calendar-time.ts';
import { afterCursor, encodeCursor } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, PayloadTooLargeError, ValidationError } from '../errors.ts';
import {
  PERSON_DELETE_TYPE,
  PERSON_PHOTO_TYPE,
  personDeleteUndo,
  personPhotoUndo,
} from '../entities.ts';
import { cadenceState } from '../people/cadence.ts';
import { derivedMeetings, lastContactDay, mergeInteractions } from '../people/contact.ts';
import type { ContactEvent, DerivedMeeting } from '../people/contact.ts';
import { ageOn, nextBirthday } from '../people/dates.ts';
import { nextBirthdays, toContactOrder } from '../people/overview.ts';
import type { OverviewPerson } from '../people/overview.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { replacePersonCircles } from './circles.ts';
import { detectMime, imageDimensions, sanitizeFileName } from './file-type.ts';
import { toEventSummary } from './events-occurrences.ts';
import { userTimeZone } from './settings.ts';
import { toTaskSummary } from './tasks.ts';

export const MISSING_PERSON_MESSAGE = 'Pessoa não encontrada.';
export const PERSON_INTERACTION_DELETE_TYPE = 'person_interaction_delete';
export const PERSON_DATE_DELETE_TYPE = 'person_date_delete';
export const CONTACTED_SUMMARY = 'Falei com ela';

const CONFLICT_MESSAGE = 'A pessoa mudou em outra aba. Recarregue antes de salvar.';
const PEOPLE_LIMIT_MESSAGE = `O limite de ${String(LIMITS.people)} pessoas foi atingido.`;
const NAME_MESSAGE = 'Nome da pessoa inválido.';
const NICKNAME_MESSAGE = 'Apelido inválido.';
const COMPANY_MESSAGE = 'Empresa inválida.';
const ROLE_MESSAGE = 'Cargo inválido.';
const MET_WHERE_MESSAGE = 'Como nos conhecemos inválido.';
const BIRTHDAY_MESSAGE = 'Aniversário inválido.';
const DATE_MESSAGE = 'Data inválida.';
const EMAIL_MESSAGE = 'E-mail inválido.';
const PHONE_MESSAGE = 'Telefone inválido.';
const LINK_MESSAGE = 'Link inválido.';
const PAGE_MESSAGE = 'Página não encontrada.';
const PAGE_TRASHED_MESSAGE = 'A nota está na lixeira.';
const PAGE_CUPOLA_MESSAGE = 'A nota pertence a uma cúpula.';
const PAGE_LINKED_MESSAGE = 'Esta nota já está ligada a outra pessoa.';
const PAGE_PROJECT_MESSAGE = 'Esta nota é a nota de um projeto.';
const AREA_MESSAGE = 'Área da vida não encontrada.';
const CIRCLE_MESSAGE = 'Círculo não encontrado.';
const TAG_MESSAGE = 'Tag não encontrada.';
const PHOTO_MESSAGE = 'A foto precisa ser PNG, JPG ou WEBP.';
const PHOTO_SQUARE_MESSAGE = 'A foto precisa ser quadrada.';
const PHOTO_SIDE_MESSAGE = `A foto precisa ter no máximo ${String(LIMITS.peoplePhotoSide)} pixels de lado.`;
const PHOTO_MIN_MESSAGE = `A foto precisa ter ao menos ${String(LIMITS.peoplePhotoMinSide)} pixels de lado.`;
const PHOTO_READ_MESSAGE = 'Não foi possível ler a foto.';
const PHOTO_EMPTY_MESSAGE = 'A foto está vazia.';
const PHOTO_TOO_LARGE_MESSAGE = 'A foto passa do limite de 5 MiB.';
const MISSING_PHOTO_MESSAGE = 'Foto não encontrada.';
const INTERACTION_MESSAGE = 'Interação não encontrada.';
const MISSING_DATE_MESSAGE = 'Data não encontrada.';
const INTERACTION_SUMMARY_MESSAGE = 'Nota da interação inválida.';
const INTERACTION_DATE_MESSAGE = 'Data da interação inválida.';
const INTERACTION_KIND_MESSAGE = 'Tipo de interação inválido.';
const FUTURE_MESSAGE = 'A data da interação não pode ser futura.';
const CURSOR_MESSAGE = 'Cursor de paginação inválido.';
const NO_FIELDS_MESSAGE = 'Informe ao menos um campo.';
const MONTH_MESSAGE = 'Mês inválido.';
const CADENCE_MESSAGE = 'Cadência inválida.';

const CONTROL_CHARS = /\p{Cc}/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^[+()\-.\s\d]+$/;
const MONTH_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;
const DERIVED_MEETING_LIMIT = 1_000;
const LAST_CONTACT_WIDE = 1_000;
const DUE_NULL_KEY = '9999-12-31';

type PersonReminderItem = 'person_birthday' | 'person_date' | 'person_cadence';

interface BirthdayValue {
  readonly month: number;
  readonly day: number;
  readonly year: number | null;
}

export interface PeopleService {
  list(ctx: Ctx, query: PeopleListQuery): PeopleList;
  get(ctx: Ctx, id: string): PersonDetail;
  create(ctx: Ctx, input: PersonCreateInput): PersonDetail;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<PersonUpdateInput, 'baseRevision'>,
  ): PersonDetail;
  remove(ctx: Ctx, id: string): PersonDeleteResult;
  overview(ctx: Ctx): PeopleOverview;
  toContact(ctx: Ctx): PeopleList;
  birthdays(ctx: Ctx, month: number): PersonBirthdayMonth;
  mentionTargets(ctx: Ctx, term: string, limit: number): PersonMentionTarget[];
  notes(ctx: Ctx, id: string, query: { cursor?: string; limit: number }): PersonNotesList;
  setPhoto(
    ctx: Ctx,
    id: string,
    bytes: Uint8Array,
    fileName: string,
    baseRevision: number,
  ): Promise<PersonDetail>;
  removePhoto(ctx: Ctx, id: string, baseRevision: number): PersonDetail;
  linkNote(ctx: Ctx, id: string, pageId: string | null, baseRevision: number): PersonDetail;
  setCadence(ctx: Ctx, id: string, everyDays: number | null, baseRevision: number): PersonDetail;
  snooze(ctx: Ctx, id: string, days: 1 | 3 | 7): PersonDetail;
  markContacted(ctx: Ctx, id: string): PersonDetail;
  interactions(
    ctx: Ctx,
    id: string,
    query: { cursor?: string; limit: number },
  ): PersonInteractionList;
  addInteraction(ctx: Ctx, id: string, input: PersonInteractionCreateInput): PersonInteraction;
  updateInteraction(
    ctx: Ctx,
    id: string,
    interactionId: string,
    baseRevision: number,
    patch: {
      readonly kind?: PersonInteractionCreateInput['kind'];
      readonly occurredOn?: string;
      readonly summary?: string;
    },
  ): PersonInteraction;
  removeInteraction(ctx: Ctx, id: string, interactionId: string): void;
  dates(ctx: Ctx, id: string): PersonDateList;
  addDate(ctx: Ctx, id: string, input: PersonDateInput): PersonDate;
  updateDate(
    ctx: Ctx,
    id: string,
    dateId: string,
    baseRevision: number,
    patch: {
      readonly label?: string;
      readonly month?: number;
      readonly day?: number;
      readonly year?: number | null;
      readonly yearly?: boolean;
    },
  ): PersonDate;
  removeDate(ctx: Ctx, id: string, dateId: string): void;
  tasks(ctx: Ctx, id: string, query: PersonTasksQuery): PersonTaskPage;
  events(
    ctx: Ctx,
    id: string,
    range: { readonly from: number; readonly to: number },
  ): { items: EventSummary[] };
  impact(ctx: Ctx, id: string): PersonImpact;
}

function fold(value: string): string {
  return personNameKey(value);
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function isRealMonthDay(month: number, day: number): boolean {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    return false;
  }
  const limit = MONTH_DAYS[month] ?? 0;
  return Number.isInteger(day) && day >= 1 && day <= limit;
}

function isRealDayInYear(year: number, month: number, day: number): boolean {
  if (!isRealMonthDay(month, day)) {
    return false;
  }
  return month !== 2 || day !== 29 || isLeapYear(year);
}

function assertYear(year: number | null): void {
  if (year === null) {
    return;
  }
  if (
    !Number.isInteger(year) ||
    year < LIMITS.peopleBirthYearMin ||
    year > LIMITS.peopleBirthYearMax
  ) {
    throw new ValidationError(BIRTHDAY_MESSAGE);
  }
}

function assertRemindDays(value: number): void {
  if (!Number.isInteger(value) || value < 0 || value > LIMITS.personRemindDaysMax) {
    throw new ValidationError('Aviso de aniversário inválido.');
  }
}

function assertEveryDays(value: number | null): void {
  if (
    value !== null &&
    (!Number.isInteger(value) ||
      value < LIMITS.personContactEveryDaysMin ||
      value > LIMITS.personContactEveryDaysMax)
  ) {
    throw new ValidationError(CADENCE_MESSAGE);
  }
}

function assertBirthday(value: PersonBirthday): BirthdayValue {
  if (!isRealMonthDay(value.month, value.day)) {
    throw new ValidationError(BIRTHDAY_MESSAGE);
  }
  const year = value.year ?? null;
  assertYear(year);
  return { month: value.month, day: value.day, year };
}

function assertDateInput(input: PersonDateInput): PersonDateInput {
  const label = input.label.trim();
  if (label.length === 0 || label.length > LIMITS.personDateLabel || CONTROL_CHARS.test(label)) {
    throw new ValidationError(DATE_MESSAGE);
  }
  if (!isRealMonthDay(input.month, input.day)) {
    throw new ValidationError(DATE_MESSAGE);
  }
  const year = input.year ?? null;
  assertYear(year);
  if (!input.yearly && (year === null || !isRealDayInYear(year, input.month, input.day))) {
    throw new ValidationError(DATE_MESSAGE);
  }
  return { label, month: input.month, day: input.day, year, yearly: input.yearly };
}

function optionalText(
  value: string | null | undefined,
  max: number,
  message: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length > max || CONTROL_CHARS.test(trimmed)) {
    throw new ValidationError(message);
  }
  return trimmed === '' ? null : trimmed;
}

function assertName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > LIMITS.peopleName || CONTROL_CHARS.test(trimmed)) {
    throw new ValidationError(NAME_MESSAGE);
  }
  return trimmed;
}

interface EmailInput {
  readonly label: string;
  readonly address: string;
}

function assertEmail(input: EmailInput): { label: string; address: string; addressKey: string } {
  const label = input.label.trim();
  const address = input.address.trim();
  if (
    label.length === 0 ||
    label.length > LIMITS.personContactLabel ||
    CONTROL_CHARS.test(label) ||
    address.length === 0 ||
    address.length > LIMITS.personEmail ||
    CONTROL_CHARS.test(address) ||
    !EMAIL_PATTERN.test(address)
  ) {
    throw new ValidationError(EMAIL_MESSAGE);
  }
  return { label, address, addressKey: emailKey(address) };
}

interface PhoneInput {
  readonly label: string;
  readonly number: string;
}

function assertPhone(input: PhoneInput): { label: string; number: string; numberKey: string } {
  const label = input.label.trim();
  const number = input.number.trim();
  const numberKey = phoneDigits(number);
  if (
    label.length === 0 ||
    label.length > LIMITS.personContactLabel ||
    CONTROL_CHARS.test(label) ||
    number.length === 0 ||
    number.length > LIMITS.personPhone ||
    !PHONE_PATTERN.test(number) ||
    numberKey.length < 8 ||
    numberKey.length > 20
  ) {
    throw new ValidationError(PHONE_MESSAGE);
  }
  return { label, number, numberKey };
}

interface LinkInput {
  readonly label: string;
  readonly url: string;
}

function assertLink(input: LinkInput): { label: string; url: string } {
  const label = input.label.trim();
  const url = input.url.trim();
  if (
    label.length === 0 ||
    label.length > LIMITS.personContactLabel ||
    CONTROL_CHARS.test(label) ||
    !isSafePersonUrl(url)
  ) {
    throw new ValidationError(LINK_MESSAGE);
  }
  return { label, url };
}

function encodeKeyCursor(key: string, id: string): string {
  return Buffer.from(JSON.stringify({ k: key, i: id }), 'utf8').toString('base64url');
}

function decodeKeyCursor(cursor: string): { key: string; id: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationError(CURSOR_MESSAGE);
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    typeof Reflect.get(parsed, 'k') !== 'string' ||
    typeof Reflect.get(parsed, 'i') !== 'string'
  ) {
    throw new ValidationError(CURSOR_MESSAGE);
  }
  return { key: String(Reflect.get(parsed, 'k')), id: String(Reflect.get(parsed, 'i')) };
}

function isAfterDescKey(
  cursor: { readonly key: string; readonly id: string },
  item: { readonly key: string; readonly id: string },
): boolean {
  if (item.key !== cursor.key) {
    return item.key < cursor.key;
  }
  return item.id < cursor.id;
}

type SummaryPersonRow = Pick<
  PersonRow,
  | 'id'
  | 'name'
  | 'nameKey'
  | 'nickname'
  | 'photoFileId'
  | 'company'
  | 'role'
  | 'lifeAreaId'
  | 'birthMonth'
  | 'birthDay'
  | 'birthYear'
  | 'contactEveryDays'
  | 'cadenceStartedDay'
  | 'contactSnoozedUntil'
  | 'revision'
>;

const SUMMARY_COLUMNS = {
  id: people.id,
  name: people.name,
  nameKey: people.nameKey,
  nickname: people.nickname,
  photoFileId: people.photoFileId,
  company: people.company,
  role: people.role,
  lifeAreaId: people.lifeAreaId,
  birthMonth: people.birthMonth,
  birthDay: people.birthDay,
  birthYear: people.birthYear,
  contactEveryDays: people.contactEveryDays,
  cadenceStartedDay: people.cadenceStartedDay,
  contactSnoozedUntil: people.contactSnoozedUntil,
  revision: people.revision,
} as const;

function birthdayOf(row: SummaryPersonRow): BirthdayValue | null {
  if (row.birthMonth === null || row.birthDay === null) {
    return null;
  }
  return { month: row.birthMonth, day: row.birthDay, year: row.birthYear };
}

function birthdayDayInYear(birth: BirthdayValue, year: number): string {
  return nextBirthday(birth, `${String(year).padStart(4, '0')}-01-01`);
}

function toManualInteraction(row: PersonInteractionRow): PersonInteraction {
  return {
    id: row.id,
    personId: row.personId,
    kind: row.kind,
    occurredOn: row.occurredOn,
    summary: row.summary,
    derived: false,
    revision: row.revision,
  };
}

interface PreparedPhoto {
  readonly bytes: Buffer;
  readonly mime: string;
  readonly width: number;
  readonly height: number;
}

async function preparePhoto(input: Uint8Array): Promise<PreparedPhoto> {
  if (input.byteLength > PERSON_PHOTO_MAX_BYTES) {
    throw new PayloadTooLargeError(PHOTO_TOO_LARGE_MESSAGE);
  }
  if (input.byteLength === 0) {
    throw new ValidationError(PHOTO_EMPTY_MESSAGE);
  }
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength);
  const mime = await detectMime(bytes);
  if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/webp') {
    throw new ValidationError(PHOTO_MESSAGE);
  }
  const dimensions = imageDimensions(mime, bytes);
  if (dimensions === null) {
    throw new ValidationError(PHOTO_READ_MESSAGE);
  }
  if (dimensions.width !== dimensions.height) {
    throw new ValidationError(PHOTO_SQUARE_MESSAGE);
  }
  if (dimensions.width < LIMITS.peoplePhotoMinSide) {
    throw new ValidationError(PHOTO_MIN_MESSAGE);
  }
  if (dimensions.width > LIMITS.peoplePhotoSide) {
    throw new ValidationError(PHOTO_SIDE_MESSAGE);
  }
  return { bytes, mime, width: dimensions.width, height: dimensions.height };
}

function interactionDeleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  interactionId: string,
): JsonObject | null {
  const row = db
    .select()
    .from(personInteractions)
    .where(and(eq(personInteractions.userId, userId), eq(personInteractions.id, interactionId)))
    .get();
  return row === undefined ? null : toJsonObject(row);
}

export const personInteractionDeleteUndo: UndoHandler = {
  type: PERSON_INTERACTION_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return interactionDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, _snapshot, now) {
    db.update(personInteractions)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(personInteractions.userId, userId), eq(personInteractions.id, entityId)))
      .run();
  },
};

function dateDeleteSnapshot(db: CupulaDatabase, userId: string, dateId: string): JsonObject | null {
  const row = db
    .select()
    .from(personDates)
    .where(and(eq(personDates.userId, userId), eq(personDates.id, dateId)))
    .get();
  return row === undefined ? null : toJsonObject(row);
}

export const personDateDeleteUndo: UndoHandler = {
  type: PERSON_DATE_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return dateDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, _snapshot, now) {
    db.update(personDates)
      .set({ deletedAt: null, updatedAt: now })
      .where(and(eq(personDates.userId, userId), eq(personDates.id, entityId)))
      .run();
  },
};

interface SummaryExtras {
  readonly circles: Map<string, CircleRef[]>;
  readonly tagIds: Map<string, string[]>;
  readonly lastContact: Map<string, string | null>;
}

function compareKeys(sort: PersonSort, left: string, right: string): number {
  if (left === right) {
    return 0;
  }
  if (sort === 'lastContact') {
    return left < right ? 1 : -1;
  }
  return left < right ? -1 : 1;
}

interface ListedKey {
  readonly key: string;
  readonly id: string;
}

function compareListed(sort: PersonSort, left: ListedKey, right: ListedKey): number {
  const byKey = compareKeys(sort, left.key, right.key);
  if (byKey !== 0) {
    return byKey;
  }
  if (left.id === right.id) {
    return 0;
  }
  return left.id < right.id ? -1 : 1;
}

export function createPeopleService(core: Core): PeopleService {
  const { db, registry } = core;
  if (registry.findUndoHandler(PERSON_INTERACTION_DELETE_TYPE) === undefined) {
    registry.registerUndoHandler(personInteractionDeleteUndo);
  }
  if (registry.findUndoHandler(PERSON_DATE_DELETE_TYPE) === undefined) {
    registry.registerUndoHandler(personDateDeleteUndo);
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function findPerson(ctx: Ctx, id: string): PersonRow {
    const row = db
      .select()
      .from(people)
      .where(and(scoped(people, ctx.userId), eq(people.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_PERSON_MESSAGE);
    }
    return row;
  }

  function livePersonRows(ctx: Ctx): SummaryPersonRow[] {
    return db
      .select(SUMMARY_COLUMNS)
      .from(people)
      .where(scoped(people, ctx.userId))
      .orderBy(asc(people.nameKey), asc(people.id))
      .all();
  }

  function loadCircles(ctx: Ctx, personIds: readonly string[]): Map<string, CircleRef[]> {
    const result = new Map<string, CircleRef[]>();
    if (personIds.length === 0) {
      return result;
    }
    const rows = db
      .select({
        personId: personCircles.personId,
        id: circles.id,
        name: circles.name,
        palette: circles.palette,
      })
      .from(personCircles)
      .innerJoin(
        circles,
        and(
          eq(circles.id, personCircles.circleId),
          isNull(circles.deletedAt),
          eq(circles.userId, ctx.userId),
        ),
      )
      .where(and(scoped(personCircles, ctx.userId), inArray(personCircles.personId, personIds)))
      .orderBy(asc(circles.position), asc(circles.id))
      .all();
    for (const row of rows) {
      const list = result.get(row.personId) ?? [];
      list.push({ id: row.id, name: row.name, palette: row.palette });
      result.set(row.personId, list);
    }
    return result;
  }

  function loadTagIds(ctx: Ctx, personIds: readonly string[]): Map<string, string[]> {
    const result = new Map<string, string[]>();
    if (personIds.length === 0) {
      return result;
    }
    const rows = db
      .select({ personId: taggings.entityId, tagId: taggings.tagId })
      .from(taggings)
      .innerJoin(tags, and(eq(tags.id, taggings.tagId), isNull(tags.deletedAt)))
      .where(
        and(
          scoped(taggings, ctx.userId),
          eq(taggings.entityType, 'person'),
          inArray(taggings.entityId, personIds),
        ),
      )
      .orderBy(asc(taggings.tagId))
      .all();
    for (const row of rows) {
      const list = result.get(row.personId) ?? [];
      list.push(row.tagId);
      result.set(row.personId, list);
    }
    return result;
  }

  function loadLastContact(ctx: Ctx, personIds: readonly string[]): Map<string, string | null> {
    const result = new Map<string, string | null>();
    if (personIds.length === 0) {
      return result;
    }
    const now = ctx.now();
    const timeZone = userTimeZone(db, ctx.userId);
    const today = formatDay(now, timeZone);
    const wide = personIds.length > LAST_CONTACT_WIDE;
    const interactionScope = wide
      ? scoped(personInteractions, ctx.userId)
      : and(
          scoped(personInteractions, ctx.userId),
          inArray(personInteractions.personId, personIds),
        );
    const interactions = db
      .select({
        personId: personInteractions.personId,
        day: sql<string>`max(${personInteractions.occurredOn})`,
      })
      .from(personInteractions)
      .where(interactionScope)
      .groupBy(personInteractions.personId)
      .all();
    const eventScope = wide
      ? scoped(eventPeople, ctx.userId)
      : and(scoped(eventPeople, ctx.userId), inArray(eventPeople.personId, personIds));
    const eventDays = db
      .select({ personId: eventPeople.personId, startedAt: sql<number>`max(${events.startAt})` })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(
        and(
          eventScope,
          eq(events.origin, 'local'),
          isNull(events.rrule),
          ne(events.status, 'cancelled'),
          lte(events.startAt, now),
        ),
      )
      .groupBy(eventPeople.personId)
      .all();
    const manual = new Map(interactions.map((row) => [row.personId, row.day]));
    const derived = new Map(
      eventDays.map((row) => [row.personId, formatDay(row.startedAt, timeZone)]),
    );
    for (const personId of personIds) {
      const manualDay = manual.get(personId);
      const derivedDay = derived.get(personId);
      result.set(
        personId,
        lastContactDay(
          manualDay === undefined ? [] : [manualDay],
          derivedDay === undefined ? [] : [derivedDay],
          today,
        ),
      );
    }
    return result;
  }

  function extrasFor(ctx: Ctx, personIds: readonly string[]): SummaryExtras {
    return {
      circles: loadCircles(ctx, personIds),
      tagIds: loadTagIds(ctx, personIds),
      lastContact: loadLastContact(ctx, personIds),
    };
  }

  function toSummary(row: SummaryPersonRow, extras: SummaryExtras, today: string): PersonSummary {
    const birthday = birthdayOf(row);
    const lastContact = extras.lastContact.get(row.id) ?? null;
    const cadence = cadenceState(
      {
        everyDays: row.contactEveryDays,
        lastContactDay: lastContact,
        startedDay: row.cadenceStartedDay,
        snoozedUntil: row.contactSnoozedUntil,
      },
      today,
    );
    const next = birthday === null ? null : nextBirthday(birthday, today);
    return {
      id: row.id,
      name: row.name,
      nickname: row.nickname,
      photoFileId: row.photoFileId,
      company: row.company,
      role: row.role,
      circles: extras.circles.get(row.id) ?? [],
      tagIds: extras.tagIds.get(row.id) ?? [],
      lifeAreaId: row.lifeAreaId,
      birthday,
      nextBirthday:
        next === null || birthday === null
          ? null
          : { day: next.slice(5), age: ageOn(birthday, next) },
      lastContactDay: lastContact,
      contactEveryDays: row.contactEveryDays,
      nextDueDay: cadence.nextDueDay,
      isDue: cadence.isDue,
      revision: row.revision,
    };
  }

  function emailsOf(dbUserId: string, personId: string): PersonDetail['emails'] {
    return db
      .select({ id: personEmails.id, label: personEmails.label, address: personEmails.address })
      .from(personEmails)
      .where(and(scoped(personEmails, dbUserId), eq(personEmails.personId, personId)))
      .orderBy(asc(personEmails.createdAt), asc(personEmails.id))
      .all();
  }

  function phonesOf(dbUserId: string, personId: string): PersonDetail['phones'] {
    return db
      .select({ id: personPhones.id, label: personPhones.label, number: personPhones.number })
      .from(personPhones)
      .where(and(scoped(personPhones, dbUserId), eq(personPhones.personId, personId)))
      .orderBy(asc(personPhones.createdAt), asc(personPhones.id))
      .all();
  }

  function linksOf(dbUserId: string, personId: string): PersonDetail['links'] {
    return db
      .select({ id: personLinks.id, label: personLinks.label, url: personLinks.url })
      .from(personLinks)
      .where(and(scoped(personLinks, dbUserId), eq(personLinks.personId, personId)))
      .orderBy(asc(personLinks.createdAt), asc(personLinks.id))
      .all();
  }

  function dateRows(dbUserId: string, personId: string): PersonDateRow[] {
    return db
      .select()
      .from(personDates)
      .where(and(scoped(personDates, dbUserId), eq(personDates.personId, personId)))
      .orderBy(asc(personDates.month), asc(personDates.day), asc(personDates.createdAt))
      .all();
  }

  function toPersonDate(row: PersonDateRow): PersonDate {
    return {
      id: row.id,
      personId: row.personId,
      label: row.label,
      month: row.month,
      day: row.day,
      year: row.year,
      yearly: row.yearly,
      revision: row.revision,
    };
  }

  function countOf(ctx: Ctx, table: typeof personInteractions, personId: string): number {
    const row = db
      .select({ total: sql<number>`count(*)` })
      .from(table)
      .where(and(scoped(table, ctx.userId), eq(table.personId, personId)))
      .get();
    return row?.total ?? 0;
  }

  function countersOf(ctx: Ctx, personId: string): PersonDetail['counters'] {
    const mentions = db
      .select({ total: sql<number>`count(*)` })
      .from(links)
      .innerJoin(
        pages,
        and(eq(pages.id, links.sourceId), eq(pages.userId, ctx.userId), isNull(pages.cupolaId)),
      )
      .where(
        and(
          scoped(links, ctx.userId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'person'),
          eq(links.targetId, personId),
          eq(links.relation, 'mentions'),
        ),
      )
      .get();
    const notes = db
      .select({ total: sql<number>`count(distinct ${links.sourceId})` })
      .from(links)
      .innerJoin(
        pages,
        and(
          eq(pages.id, links.sourceId),
          eq(pages.userId, ctx.userId),
          isNull(pages.cupolaId),
          isNull(pages.deletedAt),
        ),
      )
      .where(
        and(
          scoped(links, ctx.userId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'person'),
          eq(links.targetId, personId),
          eq(links.relation, 'mentions'),
        ),
      )
      .get();
    const eventCount = db
      .select({ total: sql<number>`count(*)` })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(and(scoped(eventPeople, ctx.userId), eq(eventPeople.personId, personId)))
      .get();
    const taskCount = db
      .select({ total: sql<number>`count(*)` })
      .from(taskPeople)
      .innerJoin(tasks, and(eq(tasks.id, taskPeople.taskId), isNull(tasks.deletedAt)))
      .where(and(scoped(taskPeople, ctx.userId), eq(taskPeople.personId, personId)))
      .get();
    return {
      interactions: countOf(ctx, personInteractions, personId),
      mentions: mentions?.total ?? 0,
      notes: notes?.total ?? 0,
      events: eventCount?.total ?? 0,
      tasks: taskCount?.total ?? 0,
    };
  }

  function recentTasksOf(ctx: Ctx, personId: string): TaskRow[] {
    return db
      .select({ task: tasks })
      .from(taskPeople)
      .innerJoin(tasks, and(eq(tasks.id, taskPeople.taskId), isNull(tasks.deletedAt)))
      .where(
        and(
          scoped(taskPeople, ctx.userId),
          eq(taskPeople.personId, personId),
          eq(tasks.status, 'open'),
        ),
      )
      .orderBy(asc(sql`coalesce(${tasks.dueDate}, '9999-12-31')`), desc(tasks.createdAt))
      .limit(PERSON_DETAIL_RECENT)
      .all()
      .map((row) => row.task);
  }

  function recentEventsOf(ctx: Ctx, personId: string): EventRow[] {
    const upcoming = db
      .select({ event: events })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(
        and(
          scoped(eventPeople, ctx.userId),
          eq(eventPeople.personId, personId),
          sql`${events.endAt} >= ${ctx.now()}`,
        ),
      )
      .orderBy(asc(events.startAt), asc(events.id))
      .limit(PERSON_DETAIL_RECENT)
      .all()
      .map((row) => row.event);
    if (upcoming.length > 0) {
      return upcoming;
    }
    return db
      .select({ event: events })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(and(scoped(eventPeople, ctx.userId), eq(eventPeople.personId, personId)))
      .orderBy(desc(events.startAt), desc(events.id))
      .limit(PERSON_DETAIL_RECENT)
      .all()
      .map((row) => row.event);
  }

  function detailOf(ctx: Ctx, row: PersonRow): PersonDetail {
    const extras = extrasFor(ctx, [row.id]);
    const today = todayOf(ctx);
    const page =
      row.pageId === null
        ? undefined
        : db
            .select({ id: pages.id, title: pages.title, deletedAt: pages.deletedAt })
            .from(pages)
            .where(eq(pages.id, row.pageId))
            .get();
    const cadence: PersonCadenceState = {
      startedDay: row.cadenceStartedDay,
      snoozedUntil: row.contactSnoozedUntil,
    };
    return {
      ...toSummary(row, extras, today),
      metWhere: row.metWhere,
      emails: emailsOf(ctx.userId, row.id),
      phones: phonesOf(ctx.userId, row.id),
      links: linksOf(ctx.userId, row.id),
      page: page ?? null,
      dates: dateRows(ctx.userId, row.id).map(toPersonDate),
      cadence,
      remindDaysBefore: row.remindDaysBefore,
      counters: countersOf(ctx, row.id),
      importBatchId: row.importBatchId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      recentTasks: recentTasksOf(ctx, row.id).map(toTaskSummary),
      recentEvents: recentEventsOf(ctx, row.id).map(toEventSummary),
    };
  }

  function assertPageLinkable(ctx: Ctx, pageId: string, personId: string | null): PageRow {
    const page = db
      .select()
      .from(pages)
      .where(and(eq(pages.id, pageId), eq(pages.userId, ctx.userId)))
      .get();
    if (page === undefined) {
      throw new NotFoundError(PAGE_MESSAGE);
    }
    if (page.deletedAt !== null) {
      throw new ConflictError(PAGE_TRASHED_MESSAGE);
    }
    if (page.cupolaId !== null) {
      throw new ConflictError(PAGE_CUPOLA_MESSAGE);
    }
    const owner = db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.pageId, pageId), isNull(people.deletedAt)))
      .get();
    if (owner !== undefined && owner.id !== personId) {
      throw new ConflictError(PAGE_LINKED_MESSAGE);
    }
    const project = db
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.pageId, pageId), isNull(projects.deletedAt)))
      .get();
    if (project !== undefined) {
      throw new ConflictError(PAGE_PROJECT_MESSAGE);
    }
    return page;
  }

  function assertArea(ctx: Ctx, areaId: string): void {
    const row = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, areaId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(AREA_MESSAGE);
    }
  }

  function assertTags(ctx: Ctx, tagIds: readonly string[]): void {
    if (tagIds.length === 0) {
      return;
    }
    const wanted = [...new Set(tagIds)];
    const found = db
      .select({ id: tags.id })
      .from(tags)
      .where(and(scoped(tags, ctx.userId), inArray(tags.id, wanted)))
      .all();
    if (found.length !== wanted.length) {
      throw new NotFoundError(TAG_MESSAGE);
    }
  }

  function assertCircles(ctx: Ctx, circleIds: readonly string[]): void {
    if (circleIds.length === 0) {
      return;
    }
    const wanted = [...new Set(circleIds)];
    const found = db
      .select({ id: circles.id })
      .from(circles)
      .where(and(scoped(circles, ctx.userId), inArray(circles.id, wanted)))
      .all();
    if (found.length !== wanted.length) {
      throw new NotFoundError(CIRCLE_MESSAGE);
    }
  }

  function writeEmails(
    ctx: Ctx,
    personId: string,
    emails: readonly EmailInput[],
    now: number,
  ): void {
    db.update(personEmails)
      .set(softDelete(now))
      .where(and(scoped(personEmails, ctx.userId), eq(personEmails.personId, personId)))
      .run();
    for (const input of emails) {
      const email = assertEmail(input);
      db.insert(personEmails)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          personId,
          label: email.label,
          address: email.address,
          addressKey: email.addressKey,
          revision: 1,
        })
        .run();
    }
  }

  function writePhones(
    ctx: Ctx,
    personId: string,
    phones: readonly PhoneInput[],
    now: number,
  ): void {
    db.update(personPhones)
      .set(softDelete(now))
      .where(and(scoped(personPhones, ctx.userId), eq(personPhones.personId, personId)))
      .run();
    for (const input of phones) {
      const phone = assertPhone(input);
      db.insert(personPhones)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          personId,
          label: phone.label,
          number: phone.number,
          numberKey: phone.numberKey,
          revision: 1,
        })
        .run();
    }
  }

  function writeLinks(
    ctx: Ctx,
    personId: string,
    personLinkInputs: readonly LinkInput[],
    now: number,
  ): void {
    db.update(personLinks)
      .set(softDelete(now))
      .where(and(scoped(personLinks, ctx.userId), eq(personLinks.personId, personId)))
      .run();
    for (const input of personLinkInputs) {
      const link = assertLink(input);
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
  }

  function insertDate(ctx: Ctx, personId: string, input: PersonDateInput, now: number): string {
    const date = assertDateInput(input);
    const id = newId();
    db.insert(personDates)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        personId,
        label: date.label,
        month: date.month,
        day: date.day,
        year: date.year ?? null,
        yearly: date.yearly,
        revision: 1,
      })
      .run();
    return id;
  }

  function clearPending(
    userId: string,
    entityType: PersonReminderItem,
    entityId: string,
    now: number,
  ): void {
    db.update(reminders)
      .set(softDelete(now))
      .where(
        and(
          eq(reminders.userId, userId),
          eq(reminders.entityType, entityType),
          eq(reminders.entityId, entityId),
          eq(reminders.status, 'pending'),
          isNull(reminders.deletedAt),
        ),
      )
      .run();
  }

  function writeDates(
    ctx: Ctx,
    personId: string,
    dates: readonly PersonDateInput[],
    now: number,
  ): void {
    for (const row of dateRows(ctx.userId, personId)) {
      db.update(personDates)
        .set(softDelete(now))
        .where(and(scoped(personDates, ctx.userId), eq(personDates.id, row.id)))
        .run();
      clearPending(ctx.userId, 'person_date', row.id, now);
    }
    for (const input of dates) {
      insertDate(ctx, personId, input, now);
    }
  }

  function writeTags(ctx: Ctx, personId: string, tagIds: readonly string[], now: number): void {
    assertTags(ctx, tagIds);
    const wanted = [...new Set(tagIds)];
    db.update(taggings)
      .set(softDelete(now))
      .where(
        and(
          scoped(taggings, ctx.userId),
          eq(taggings.entityType, 'person'),
          eq(taggings.entityId, personId),
        ),
      )
      .run();
    for (const tagId of wanted) {
      db.insert(taggings)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          tagId,
          entityType: 'person',
          entityId: personId,
        })
        .run();
    }
  }

  function derivedMeetingsOf(ctx: Ctx, personId: string): DerivedMeeting[] {
    const now = ctx.now();
    const rows = db
      .select({
        id: events.id,
        title: events.title,
        startAt: events.startAt,
        origin: events.origin,
        rrule: events.rrule,
        status: events.status,
        deletedAt: events.deletedAt,
      })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(
        and(
          scoped(eventPeople, ctx.userId),
          eq(eventPeople.personId, personId),
          eq(events.origin, 'local'),
          isNull(events.rrule),
          ne(events.status, 'cancelled'),
          lte(events.startAt, now),
        ),
      )
      .orderBy(desc(events.startAt), desc(events.id))
      .limit(DERIVED_MEETING_LIMIT)
      .all();
    return derivedMeetings(
      rows.map((row): ContactEvent => ({
        id: row.id,
        title: row.title,
        startAt: row.startAt,
        origin: row.origin,
        rrule: null,
        status: row.status,
        deletedAt: null,
      })),
      userTimeZone(db, ctx.userId),
      now,
    );
  }

  function interactionRows(dbUserId: string, personId: string): PersonInteractionRow[] {
    return db
      .select()
      .from(personInteractions)
      .where(and(scoped(personInteractions, dbUserId), eq(personInteractions.personId, personId)))
      .orderBy(desc(personInteractions.occurredOn), desc(personInteractions.id))
      .limit(LIMITS.personInteractions)
      .all();
  }

  function mergedInteractions(ctx: Ctx, personId: string): PersonInteraction[] {
    return mergeInteractions(
      interactionRows(ctx.userId, personId).map(toManualInteraction),
      derivedMeetingsOf(ctx, personId),
    );
  }

  function findInteraction(
    ctx: Ctx,
    personId: string,
    interactionId: string,
  ): PersonInteractionRow {
    const row = db
      .select()
      .from(personInteractions)
      .where(
        and(
          scoped(personInteractions, ctx.userId),
          eq(personInteractions.personId, personId),
          eq(personInteractions.id, interactionId),
        ),
      )
      .get();
    if (row === undefined) {
      throw new NotFoundError(INTERACTION_MESSAGE);
    }
    return row;
  }

  function assertInteractionSummary(summary: string): string {
    const trimmed = summary.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > LIMITS.personInteractionSummary ||
      CONTROL_CHARS.test(trimmed)
    ) {
      throw new ValidationError(INTERACTION_SUMMARY_MESSAGE);
    }
    return trimmed;
  }

  function assertOccurredOn(value: string, today: string): string {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      Number.isNaN(parsed.getTime()) ||
      !parsed.toISOString().startsWith(value)
    ) {
      throw new ValidationError(INTERACTION_DATE_MESSAGE);
    }
    if (value > today) {
      throw new ValidationError(FUTURE_MESSAGE);
    }
    return value;
  }

  function assertInteractionKind(value: string): void {
    if (!(PERSON_INTERACTION_KINDS as readonly string[]).includes(value)) {
      throw new ValidationError(INTERACTION_KIND_MESSAGE);
    }
  }

  function assertListCaps(lists: {
    readonly emails?: readonly unknown[];
    readonly phones?: readonly unknown[];
    readonly links?: readonly unknown[];
    readonly dates?: readonly unknown[];
    readonly tagIds?: readonly unknown[];
  }): void {
    if ((lists.emails?.length ?? 0) > LIMITS.personEmails) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.personEmails)} e-mails.`);
    }
    if ((lists.phones?.length ?? 0) > LIMITS.personPhones) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.personPhones)} telefones.`);
    }
    if ((lists.links?.length ?? 0) > LIMITS.personLinks) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.personLinks)} redes.`);
    }
    if ((lists.dates?.length ?? 0) > LIMITS.personDates) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.personDates)} datas.`);
    }
    if ((lists.tagIds?.length ?? 0) > LIMITS.tagIdsPerEntity) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.tagIdsPerEntity)} tags.`);
    }
  }

  function assertInteractionCapacity(ctx: Ctx, personId: string): void {
    const row = db
      .select({ total: sql<number>`count(*)` })
      .from(personInteractions)
      .where(and(scoped(personInteractions, ctx.userId), eq(personInteractions.personId, personId)))
      .get();
    if ((row?.total ?? 0) >= LIMITS.personInteractions) {
      throw new ConflictError(
        `Uma pessoa tem no máximo ${String(LIMITS.personInteractions)} interações.`,
      );
    }
  }

  function assertDateCapacity(ctx: Ctx, personId: string): void {
    const row = db
      .select({ total: sql<number>`count(*)` })
      .from(personDates)
      .where(and(scoped(personDates, ctx.userId), eq(personDates.personId, personId)))
      .get();
    if ((row?.total ?? 0) >= LIMITS.personDates) {
      throw new ConflictError(`Uma pessoa tem no máximo ${String(LIMITS.personDates)} datas.`);
    }
  }

  function assertRevision(row: PersonRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function overviewSource(rows: readonly SummaryPersonRow[], summaries: readonly PersonSummary[]) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    return summaries.map((summary): OverviewPerson => {
      const row = byId.get(summary.id);
      return {
        id: summary.id,
        name: summary.name,
        photoFileId: summary.photoFileId,
        birthday:
          summary.birthday === null
            ? null
            : {
                month: summary.birthday.month,
                day: summary.birthday.day,
                year: summary.birthday.year ?? null,
              },
        contactEveryDays: summary.contactEveryDays,
        cadenceStartedDay: row?.cadenceStartedDay ?? null,
        contactSnoozedUntil: row?.contactSnoozedUntil ?? null,
        lastContactDay: summary.lastContactDay,
      };
    });
  }

  function relationshipFilters(ctx: Ctx, personId: string): SQL[] {
    return [scoped(taskPeople, ctx.userId), eq(taskPeople.personId, personId)];
  }

  function impactOf(ctx: Ctx, id: string): PersonImpact {
    const mentions = db
      .select({ total: sql<number>`count(*)` })
      .from(links)
      .innerJoin(
        pages,
        and(eq(pages.id, links.sourceId), eq(pages.userId, ctx.userId), isNull(pages.cupolaId)),
      )
      .where(
        and(
          scoped(links, ctx.userId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'person'),
          eq(links.targetId, id),
          eq(links.relation, 'mentions'),
        ),
      )
      .get();
    const notes = db
      .select({ total: sql<number>`count(distinct ${links.sourceId})` })
      .from(links)
      .innerJoin(
        pages,
        and(
          eq(pages.id, links.sourceId),
          eq(pages.userId, ctx.userId),
          isNull(pages.cupolaId),
          isNull(pages.deletedAt),
        ),
      )
      .where(
        and(
          scoped(links, ctx.userId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'person'),
          eq(links.targetId, id),
          eq(links.relation, 'mentions'),
        ),
      )
      .get();
    const eventCount = db
      .select({ total: sql<number>`count(*)` })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(and(scoped(eventPeople, ctx.userId), eq(eventPeople.personId, id)))
      .get();
    const taskCount = db
      .select({ total: sql<number>`count(*)` })
      .from(taskPeople)
      .innerJoin(tasks, and(eq(tasks.id, taskPeople.taskId), isNull(tasks.deletedAt)))
      .where(and(scoped(taskPeople, ctx.userId), eq(taskPeople.personId, id)))
      .get();
    return {
      mentions: mentions?.total ?? 0,
      notes: notes?.total ?? 0,
      events: eventCount?.total ?? 0,
      tasks: taskCount?.total ?? 0,
      interactions: countOf(ctx, personInteractions, id),
    };
  }

  function listTaskItems(ctx: Ctx, personId: string, query: PersonTasksQuery): PersonTaskPage {
    const conditions: (SQL | undefined)[] = [
      ...relationshipFilters(ctx, personId),
      isNull(tasks.deletedAt),
      afterCursor(tasks, query.cursor),
    ];
    if (query.status === 'open') {
      conditions.push(eq(tasks.status, 'open'));
    }
    const rows = db
      .select({ task: tasks })
      .from(taskPeople)
      .innerJoin(tasks, and(eq(tasks.id, taskPeople.taskId)))
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(query.limit + 1)
      .all()
      .map((row) => row.task);
    const page = rows.slice(0, query.limit);
    const parentIds = [
      ...new Set(page.map((task) => task.parentId).filter((id): id is string => id !== null)),
    ];
    const parents =
      parentIds.length === 0
        ? new Map<string, string>()
        : new Map(
            db
              .select({ id: tasks.id, title: tasks.title })
              .from(tasks)
              .where(and(scoped(tasks, ctx.userId), inArray(tasks.id, parentIds)))
              .all()
              .map((row) => [row.id, row.title]),
          );
    const items: PersonTaskItem[] = page.map((task) => ({
      ...toTaskSummary(task),
      parentTitle: task.parentId === null ? null : (parents.get(task.parentId) ?? null),
    }));
    const last = page.at(-1);
    return {
      items,
      nextCursor:
        rows.length > query.limit && last !== undefined
          ? encodeCursor({ createdAt: last.createdAt, id: last.id })
          : null,
    };
  }

  function listInteractions(
    ctx: Ctx,
    personId: string,
    query: { cursor?: string; limit: number },
  ): PersonInteractionList {
    const merged = mergedInteractions(ctx, personId);
    const position = query.cursor === undefined ? null : decodeKeyCursor(query.cursor);
    const after =
      position === null
        ? merged
        : merged.filter((item) =>
            isAfterDescKey(
              { key: position.key, id: position.id },
              {
                key: item.occurredOn,
                id: item.id,
              },
            ),
          );
    const page = after.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page,
      nextCursor:
        after.length > query.limit && last !== undefined
          ? encodeKeyCursor(last.occurredOn, last.id)
          : null,
    };
  }

  function notesOf(
    ctx: Ctx,
    personId: string,
    query: { cursor?: string; limit: number },
  ): PersonNotesList {
    const rows = db
      .select({
        linkId: links.id,
        pageId: pages.id,
        title: pages.title,
        icon: pages.icon,
        updatedAt: pages.updatedAt,
      })
      .from(links)
      .innerJoin(
        pages,
        and(
          eq(pages.id, links.sourceId),
          eq(pages.userId, ctx.userId),
          isNull(pages.cupolaId),
          isNull(pages.deletedAt),
        ),
      )
      .where(
        and(
          scoped(links, ctx.userId),
          eq(links.sourceType, 'page'),
          eq(links.targetType, 'person'),
          eq(links.targetId, personId),
          eq(links.relation, 'mentions'),
        ),
      )
      .orderBy(desc(pages.updatedAt), desc(links.id))
      .all();
    const items: PersonNoteItem[] = rows.map((row) => ({
      linkId: row.linkId,
      pageId: row.pageId,
      title: row.title,
      icon: row.icon,
      updatedAt: row.updatedAt,
    }));
    const position = query.cursor === undefined ? null : decodeKeyCursor(query.cursor);
    const after =
      position === null
        ? items
        : items.filter((item) =>
            isAfterDescKey(
              { key: position.key, id: position.id },
              {
                key: String(item.updatedAt),
                id: item.linkId,
              },
            ),
          );
    const page = after.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page,
      nextCursor:
        after.length > query.limit && last !== undefined
          ? encodeKeyCursor(String(last.updatedAt), last.linkId)
          : null,
    };
  }

  function dueKeyOf(
    row: SummaryPersonRow,
    lastContact: ReadonlyMap<string, string | null>,
    today: string,
  ): string {
    const cadence = cadenceState(
      {
        everyDays: row.contactEveryDays,
        lastContactDay: lastContact.get(row.id) ?? null,
        startedDay: row.cadenceStartedDay,
        snoozedUntil: row.contactSnoozedUntil,
      },
      today,
    );
    return cadence.nextDueDay ?? DUE_NULL_KEY;
  }

  return {
    list(ctx, query) {
      const today = todayOf(ctx);
      const rows = livePersonRows(ctx);
      const term = query.q === undefined || query.q.trim() === '' ? null : fold(query.q);
      const digits = query.q === undefined ? '' : phoneDigits(query.q);

      let candidates = rows.filter((row) => {
        if (query.areaId !== undefined && row.lifeAreaId !== query.areaId) {
          return false;
        }
        if (query.cadence === 'on' && row.contactEveryDays === null) {
          return false;
        }
        if (query.cadence === 'off' && row.contactEveryDays !== null) {
          return false;
        }
        return true;
      });

      let circlesByPerson: Map<string, CircleRef[]> | null = null;
      if (query.circleId !== undefined) {
        circlesByPerson = loadCircles(
          ctx,
          candidates.map((row) => row.id),
        );
        const wanted = query.circleId;
        candidates = candidates.filter((row) =>
          (circlesByPerson?.get(row.id) ?? []).some((circle) => circle.id === wanted),
        );
      }

      let tagsByPerson: Map<string, string[]> | null = null;
      if (query.tagId !== undefined) {
        tagsByPerson = loadTagIds(
          ctx,
          candidates.map((row) => row.id),
        );
        const wanted = query.tagId;
        candidates = candidates.filter((row) => (tagsByPerson?.get(row.id) ?? []).includes(wanted));
      }

      const emailHits = new Set<string>();
      const phoneHits = new Set<string>();
      if (term !== null && candidates.length > 0) {
        for (const row of db
          .select({ personId: personEmails.personId })
          .from(personEmails)
          .where(
            and(
              scoped(personEmails, ctx.userId),
              sql`instr(lower(${personEmails.address}), ${term}) > 0`,
            ),
          )
          .all()) {
          emailHits.add(row.personId);
        }
        for (const row of db
          .select({ personId: personPhones.personId })
          .from(personPhones)
          .where(
            and(
              scoped(personPhones, ctx.userId),
              or(
                sql`instr(lower(${personPhones.numberKey} || ' ' || ${personPhones.number}), ${term}) > 0`,
                digits.length === 0
                  ? undefined
                  : sql`instr(${personPhones.numberKey}, ${digits}) > 0`,
              ),
            ),
          )
          .all()) {
          phoneHits.add(row.personId);
        }
      }

      if (term !== null) {
        candidates = candidates.filter((row) => {
          if (row.nameKey.includes(term)) {
            return true;
          }
          for (const value of [row.nickname, row.company, row.role]) {
            if (value !== null && fold(value).includes(term)) {
              return true;
            }
          }
          return emailHits.has(row.id) || phoneHits.has(row.id);
        });
      }

      const cadenceIds = candidates
        .filter((row) => row.contactEveryDays !== null)
        .map((row) => row.id);
      const needsAllContacts = query.sort === 'lastContact';
      const needsCadenceContacts = query.sort === 'due' || query.cadence === 'due';
      let lastContact = new Map<string, string | null>();
      if (needsAllContacts) {
        lastContact = loadLastContact(
          ctx,
          candidates.map((row) => row.id),
        );
      } else if (needsCadenceContacts) {
        lastContact = loadLastContact(ctx, cadenceIds);
      }

      if (query.cadence === 'due') {
        candidates = candidates.filter(
          (row) =>
            cadenceState(
              {
                everyDays: row.contactEveryDays,
                lastContactDay: lastContact.get(row.id) ?? null,
                startedDay: row.cadenceStartedDay,
                snoozedUntil: row.contactSnoozedUntil,
              },
              today,
            ).isDue,
        );
      }

      const filtered = candidates.map((row) => ({
        row,
        key:
          query.sort === 'lastContact'
            ? (lastContact.get(row.id) ?? '')
            : query.sort === 'due'
              ? dueKeyOf(row, lastContact, today)
              : row.nameKey,
        id: row.id,
      }));
      filtered.sort((left, right) => compareListed(query.sort, left, right));
      const position = query.cursor === undefined ? null : decodeKeyCursor(query.cursor);
      const after =
        position === null
          ? filtered
          : filtered.filter((item) => compareListed(query.sort, position, item) < 0);
      const page = after.slice(0, query.limit);
      const last = page.at(-1);
      const pageIds = page.map((item) => item.id);
      if (circlesByPerson === null) {
        circlesByPerson = loadCircles(ctx, pageIds);
      }
      if (tagsByPerson === null) {
        tagsByPerson = loadTagIds(ctx, pageIds);
      }
      const missing = pageIds.filter((id) => !lastContact.has(id));
      if (missing.length > 0) {
        for (const [id, day] of loadLastContact(ctx, missing)) {
          lastContact.set(id, day);
        }
      }
      const extras: SummaryExtras = {
        circles: circlesByPerson,
        tagIds: tagsByPerson,
        lastContact,
      };
      return {
        items: page.map((item) => toSummary(item.row, extras, today)),
        nextCursor:
          after.length > query.limit && last !== undefined
            ? encodeKeyCursor(last.key, last.id)
            : null,
      };
    },

    get(ctx, id) {
      return detailOf(ctx, findPerson(ctx, id));
    },

    create(ctx, input) {
      const name = assertName(input.name);
      const nickname = optionalText(input.nickname, LIMITS.peopleNickname, NICKNAME_MESSAGE);
      const company = optionalText(input.company, LIMITS.peopleCompany, COMPANY_MESSAGE);
      const role = optionalText(input.role, LIMITS.peopleRole, ROLE_MESSAGE);
      const metWhere = optionalText(input.metWhere, LIMITS.peopleMetWhere, MET_WHERE_MESSAGE);
      const birthday =
        input.birthday === undefined || input.birthday === null
          ? null
          : assertBirthday(input.birthday);
      const dates = (input.dates ?? []).map(assertDateInput);
      const circleIds = [...new Set(input.circleIds ?? [])];
      const tagIds = [...new Set(input.tagIds ?? [])];
      const lifeAreaId = input.lifeAreaId ?? null;
      const pageId = input.pageId ?? null;
      assertListCaps({
        emails: input.emails ?? [],
        phones: input.phones ?? [],
        links: input.links ?? [],
        dates,
        tagIds,
      });
      assertRemindDays(input.remindDaysBefore ?? 3);
      assertEveryDays(input.contactEveryDays ?? null);
      if (lifeAreaId !== null) {
        assertArea(ctx, lifeAreaId);
      }
      assertCircles(ctx, circleIds);
      assertTags(ctx, tagIds);
      if (pageId !== null) {
        assertPageLinkable(ctx, pageId, null);
      }
      const id = newId();
      const now = ctx.now();
      const today = todayOf(ctx);
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'person', entityId: id, summary: 'Pessoa criada' },
        () => {
          assertBelowLimit(db, people, ctx.userId, LIMITS.people, PEOPLE_LIMIT_MESSAGE);
          db.insert(people)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name,
              nameKey: personNameKey(name),
              nickname,
              company,
              role,
              metWhere,
              pageId,
              lifeAreaId,
              birthMonth: birthday?.month ?? null,
              birthDay: birthday?.day ?? null,
              birthYear: birthday?.year ?? null,
              remindDaysBefore: input.remindDaysBefore ?? 3,
              contactEveryDays: input.contactEveryDays ?? null,
              cadenceStartedDay: (input.contactEveryDays ?? null) === null ? null : today,
              revision: 1,
            })
            .run();
          writeEmails(ctx, id, input.emails ?? [], now);
          writePhones(ctx, id, input.phones ?? [], now);
          writeLinks(ctx, id, input.links ?? [], now);
          writeDates(ctx, id, dates, now);
          writeTags(ctx, id, tagIds, now);
          replacePersonCircles(db, ctx.userId, id, circleIds, now);
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    update(ctx, id, baseRevision, patch) {
      const row = findPerson(ctx, id);
      if (Object.keys(patch).length === 0) {
        throw new ValidationError(NO_FIELDS_MESSAGE);
      }
      assertRevision(row, baseRevision);
      const name = patch.name === undefined ? row.name : assertName(patch.name);
      const nickname =
        patch.nickname === undefined
          ? row.nickname
          : optionalText(patch.nickname, LIMITS.peopleNickname, NICKNAME_MESSAGE);
      const company =
        patch.company === undefined
          ? row.company
          : optionalText(patch.company, LIMITS.peopleCompany, COMPANY_MESSAGE);
      const role =
        patch.role === undefined
          ? row.role
          : optionalText(patch.role, LIMITS.peopleRole, ROLE_MESSAGE);
      const metWhere =
        patch.metWhere === undefined
          ? row.metWhere
          : optionalText(patch.metWhere, LIMITS.peopleMetWhere, MET_WHERE_MESSAGE);
      const birthday =
        patch.birthday === undefined
          ? birthdayOf(row)
          : patch.birthday === null
            ? null
            : assertBirthday(patch.birthday);
      const dates = patch.dates === undefined ? null : patch.dates.map(assertDateInput);
      const circleIds = patch.circleIds === undefined ? null : [...new Set(patch.circleIds)];
      const tagIds = patch.tagIds === undefined ? null : [...new Set(patch.tagIds)];
      assertListCaps({
        ...(patch.emails === undefined ? {} : { emails: patch.emails }),
        ...(patch.phones === undefined ? {} : { phones: patch.phones }),
        ...(patch.links === undefined ? {} : { links: patch.links }),
        ...(dates === null ? {} : { dates }),
        ...(tagIds === null ? {} : { tagIds }),
      });
      if (patch.remindDaysBefore !== undefined) {
        assertRemindDays(patch.remindDaysBefore);
      }
      const lifeAreaId = patch.lifeAreaId === undefined ? row.lifeAreaId : patch.lifeAreaId;
      const pageId = patch.pageId === undefined ? row.pageId : patch.pageId;
      if (lifeAreaId !== null) {
        assertArea(ctx, lifeAreaId);
      }
      if (circleIds !== null) {
        assertCircles(ctx, circleIds);
      }
      if (tagIds !== null) {
        assertTags(ctx, tagIds);
      }
      if (pageId !== null && pageId !== row.pageId) {
        assertPageLinkable(ctx, pageId, id);
      }
      const contactEveryDays =
        patch.contactEveryDays === undefined ? row.contactEveryDays : patch.contactEveryDays;
      assertEveryDays(contactEveryDays);
      const today = todayOf(ctx);
      const cadenceStartedDay =
        contactEveryDays === null
          ? null
          : row.contactEveryDays === null || row.cadenceStartedDay === null
            ? today
            : row.cadenceStartedDay;
      const birthdayChanged =
        (birthday?.month ?? null) !== row.birthMonth ||
        (birthday?.day ?? null) !== row.birthDay ||
        (birthday?.year ?? null) !== row.birthYear;
      const remindChanged = patch.remindDaysBefore !== undefined;
      const cadenceChanged =
        row.contactEveryDays !== contactEveryDays || row.cadenceStartedDay !== cadenceStartedDay;
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'person', entityId: id, summary: 'Pessoa alterada' },
        () => {
          const now = ctx.now();
          if (birthdayChanged || remindChanged) {
            clearPending(ctx.userId, 'person_birthday', id, now);
          }
          if (cadenceChanged || remindChanged) {
            clearPending(ctx.userId, 'person_cadence', id, now);
          }
          db.update(people)
            .set({
              name,
              nameKey: personNameKey(name),
              nickname,
              company,
              role,
              metWhere,
              pageId,
              lifeAreaId,
              birthMonth: birthday?.month ?? null,
              birthDay: birthday?.day ?? null,
              birthYear: birthday?.year ?? null,
              remindDaysBefore: patch.remindDaysBefore ?? row.remindDaysBefore,
              contactEveryDays,
              cadenceStartedDay,
              contactSnoozedUntil: contactEveryDays === null ? null : row.contactSnoozedUntil,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          if (patch.emails !== undefined) {
            writeEmails(ctx, id, patch.emails, now);
          }
          if (patch.phones !== undefined) {
            writePhones(ctx, id, patch.phones, now);
          }
          if (patch.links !== undefined) {
            writeLinks(ctx, id, patch.links, now);
          }
          if (dates !== null) {
            writeDates(ctx, id, dates, now);
          }
          if (tagIds !== null) {
            writeTags(ctx, id, tagIds, now);
          }
          if (circleIds !== null) {
            replacePersonCircles(db, ctx.userId, id, circleIds, now);
          }
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    remove(ctx, id) {
      findPerson(ctx, id);
      const impact = impactOf(ctx, id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PERSON_DELETE_TYPE,
          entityId: id,
          summary: 'Pessoa excluída',
          snapshot: () => personDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_birthday', id, now);
          clearPending(ctx.userId, 'person_cadence', id, now);
          for (const date of dateRows(ctx.userId, id)) {
            clearPending(ctx.userId, 'person_date', date.id, now);
          }
          db.update(links)
            .set(softDelete(now))
            .where(
              and(
                scoped(links, ctx.userId),
                eq(links.targetType, 'person'),
                eq(links.targetId, id),
                eq(links.relation, 'mentions'),
              ),
            )
            .run();
          db.update(eventPeople)
            .set(softDelete(now))
            .where(and(scoped(eventPeople, ctx.userId), eq(eventPeople.personId, id)))
            .run();
          db.update(taskPeople)
            .set(softDelete(now))
            .where(and(scoped(taskPeople, ctx.userId), eq(taskPeople.personId, id)))
            .run();
          db.update(personInteractions)
            .set(softDelete(now))
            .where(and(scoped(personInteractions, ctx.userId), eq(personInteractions.personId, id)))
            .run();
          db.update(personEmails)
            .set(softDelete(now))
            .where(and(scoped(personEmails, ctx.userId), eq(personEmails.personId, id)))
            .run();
          db.update(personPhones)
            .set(softDelete(now))
            .where(and(scoped(personPhones, ctx.userId), eq(personPhones.personId, id)))
            .run();
          db.update(personLinks)
            .set(softDelete(now))
            .where(and(scoped(personLinks, ctx.userId), eq(personLinks.personId, id)))
            .run();
          db.update(personDates)
            .set(softDelete(now))
            .where(and(scoped(personDates, ctx.userId), eq(personDates.personId, id)))
            .run();
          db.update(personCircles)
            .set(softDelete(now))
            .where(and(scoped(personCircles, ctx.userId), eq(personCircles.personId, id)))
            .run();
          db.update(taggings)
            .set(softDelete(now))
            .where(
              and(
                scoped(taggings, ctx.userId),
                eq(taggings.entityType, 'person'),
                eq(taggings.entityId, id),
              ),
            )
            .run();
          const row = findPerson(ctx, id);
          if (row.photoFileId !== null) {
            db.update(files)
              .set(softDelete(now))
              .where(and(eq(files.userId, ctx.userId), eq(files.id, row.photoFileId)))
              .run();
          }
          db.update(people)
            .set({ pageId: null, photoFileId: null, ...softDelete(now) })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
        },
      );
      return { ok: true, impact };
    },

    impact(ctx, id) {
      findPerson(ctx, id);
      return impactOf(ctx, id);
    },

    overview(ctx) {
      const today = todayOf(ctx);
      const rows = livePersonRows(ctx);
      const extras = extrasFor(
        ctx,
        rows.map((row) => row.id),
      );
      const summaries = rows.map((row) => toSummary(row, extras, today));
      const source = overviewSource(rows, summaries);
      return {
        birthdays: nextBirthdays(source, today, 30),
        toContact: toContactOrder(source, today).slice(0, PERSON_OVERVIEW_ITEMS),
      };
    },

    toContact(ctx) {
      const today = todayOf(ctx);
      const rows = db
        .select(SUMMARY_COLUMNS)
        .from(people)
        .where(and(scoped(people, ctx.userId), isNotNull(people.contactEveryDays)))
        .all();
      const lastContact = loadLastContact(
        ctx,
        rows.map((row) => row.id),
      );
      const due = rows.filter(
        (row) =>
          cadenceState(
            {
              everyDays: row.contactEveryDays,
              lastContactDay: lastContact.get(row.id) ?? null,
              startedDay: row.cadenceStartedDay,
              snoozedUntil: row.contactSnoozedUntil,
            },
            today,
          ).isDue,
      );
      const dueIds = due.map((row) => row.id);
      const extras: SummaryExtras = {
        circles: loadCircles(ctx, dueIds),
        tagIds: loadTagIds(ctx, dueIds),
        lastContact,
      };
      const items = due
        .map((row) => toSummary(row, extras, today))
        .sort((left, right) => {
          const leftKey = left.nextDueDay ?? DUE_NULL_KEY;
          const rightKey = right.nextDueDay ?? DUE_NULL_KEY;
          if (leftKey !== rightKey) {
            return leftKey < rightKey ? -1 : 1;
          }
          return left.name.localeCompare(right.name, 'pt-BR');
        });
      return { items, nextCursor: null };
    },

    birthdays(ctx, month) {
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        throw new ValidationError(MONTH_MESSAGE);
      }
      const year = Number(todayOf(ctx).slice(0, 4));
      const items = db
        .select({
          id: people.id,
          name: people.name,
          photoFileId: people.photoFileId,
          month: people.birthMonth,
          day: people.birthDay,
          year: people.birthYear,
        })
        .from(people)
        .where(and(scoped(people, ctx.userId), eq(people.birthMonth, month)))
        .all()
        .map((row) => {
          if (row.month === null || row.day === null) {
            throw new ValidationError(BIRTHDAY_MESSAGE);
          }
          const birthday: BirthdayValue = { month: row.month, day: row.day, year: row.year };
          const occurrence = birthdayDayInYear(birthday, year);
          return {
            personId: row.id,
            name: row.name,
            photoFileId: row.photoFileId,
            day: occurrence.slice(5),
            age: ageOn(birthday, occurrence),
          };
        })
        .sort((left, right) => {
          if (left.day !== right.day) {
            return left.day < right.day ? -1 : 1;
          }
          return left.name.localeCompare(right.name, 'pt-BR');
        });
      return { month, items };
    },

    mentionTargets(ctx, term, limit) {
      const normalized = fold(term);
      if (normalized === '') {
        return [];
      }
      return livePersonRows(ctx)
        .filter((row) => {
          if (fold(row.name).includes(normalized)) {
            return true;
          }
          return row.nickname !== null && fold(row.nickname).includes(normalized);
        })
        .slice(0, limit)
        .map((row) => ({
          id: row.id,
          name: row.name,
          nickname: row.nickname,
          photoFileId: row.photoFileId,
        }));
    },

    notes(ctx, id, query) {
      findPerson(ctx, id);
      return notesOf(ctx, id, query);
    },

    async setPhoto(ctx, id, bytes, fileName, baseRevision) {
      const row = findPerson(ctx, id);
      assertRevision(row, baseRevision);
      const photo = await preparePhoto(bytes);
      const fileId = newId();
      const blob = encryptBlob(core.filesKey, photo.bytes, fileId);
      await core.fileStore.put(fileId, blob);
      try {
        return core.mutate(
          ctx,
          {
            action: 'update',
            entityType: PERSON_PHOTO_TYPE,
            entityId: id,
            summary: 'Foto da pessoa alterada',
            snapshot: () => personPhotoUndo.snapshot(db, ctx.userId, id),
          },
          () => {
            const now = ctx.now();
            db.insert(files)
              .values({
                id: fileId,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                storageKey: fileId,
                sha256: createHash('sha256').update(photo.bytes).digest('hex'),
                mime: photo.mime,
                size: photo.bytes.length,
                originalName: sanitizeFileName(fileName),
                width: photo.width,
                height: photo.height,
                extractedText: null,
              })
              .run();
            if (row.photoFileId !== null) {
              db.update(files)
                .set(softDelete(now))
                .where(and(eq(files.userId, ctx.userId), eq(files.id, row.photoFileId)))
                .run();
            }
            db.update(people)
              .set({ photoFileId: fileId, revision: row.revision + 1, ...touch(now) })
              .where(and(scoped(people, ctx.userId), eq(people.id, id)))
              .run();
            return detailOf(ctx, findPerson(ctx, id));
          },
        );
      } catch (error) {
        await core.fileStore.delete(fileId).catch(() => undefined);
        throw error;
      }
    },

    removePhoto(ctx, id, baseRevision) {
      const row = findPerson(ctx, id);
      assertRevision(row, baseRevision);
      if (row.photoFileId === null) {
        throw new NotFoundError(MISSING_PHOTO_MESSAGE);
      }
      const fileId = row.photoFileId;
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PERSON_PHOTO_TYPE,
          entityId: id,
          summary: 'Foto da pessoa removida',
          snapshot: () => personPhotoUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(files)
            .set(softDelete(now))
            .where(and(eq(files.userId, ctx.userId), eq(files.id, fileId)))
            .run();
          db.update(people)
            .set({ photoFileId: null, revision: row.revision + 1, ...touch(now) })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    linkNote(ctx, id, pageId, baseRevision) {
      const row = findPerson(ctx, id);
      assertRevision(row, baseRevision);
      if (pageId !== null) {
        assertPageLinkable(ctx, pageId, id);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person',
          entityId: id,
          summary: 'Nota da pessoa alterada',
        },
        () => {
          db.update(people)
            .set({ pageId, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    setCadence(ctx, id, everyDays, baseRevision) {
      const row = findPerson(ctx, id);
      assertRevision(row, baseRevision);
      assertEveryDays(everyDays);
      const today = todayOf(ctx);
      const startedDay =
        everyDays === null
          ? null
          : row.contactEveryDays === null || row.cadenceStartedDay === null
            ? today
            : row.cadenceStartedDay;
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person_cadence',
          entityId: id,
          summary: 'Cadência da pessoa alterada',
          undoable: false,
          snapshot: () => null,
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_cadence', id, now);
          db.update(people)
            .set({
              contactEveryDays: everyDays,
              cadenceStartedDay: startedDay,
              contactSnoozedUntil: everyDays === null ? null : row.contactSnoozedUntil,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    snooze(ctx, id, days) {
      if (!(PERSON_SNOOZE_DAYS as readonly number[]).includes(days)) {
        throw new ValidationError('Adiamento inválido.');
      }
      const row = findPerson(ctx, id);
      const today = todayOf(ctx);
      const lastContact = loadLastContact(ctx, [id]).get(id) ?? null;
      const anchor = lastContact ?? row.cadenceStartedDay;
      const base =
        row.contactEveryDays === null || anchor === null
          ? null
          : addDays(anchor, row.contactEveryDays);
      const target = addDays(today, days);
      const until = base !== null && base > target ? base : target;
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person_cadence',
          entityId: id,
          summary: 'Prazo de contato adiado',
          undoable: false,
          snapshot: () => null,
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_cadence', id, now);
          db.update(people)
            .set({ contactSnoozedUntil: until, ...touch(now) })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    markContacted(ctx, id) {
      findPerson(ctx, id);
      const today = todayOf(ctx);
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'person_contact',
          entityId: id,
          summary: 'Contato com a pessoa registrado',
          undoable: false,
          snapshot: () => null,
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_cadence', id, now);
          db.insert(personInteractions)
            .values({
              id: newId(),
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              personId: id,
              kind: 'other',
              occurredOn: today,
              summary: CONTACTED_SUMMARY,
              revision: 1,
            })
            .run();
          db.update(people)
            .set({ contactSnoozedUntil: null, ...touch(now) })
            .where(and(scoped(people, ctx.userId), eq(people.id, id)))
            .run();
          return detailOf(ctx, findPerson(ctx, id));
        },
      );
    },

    interactions(ctx, id, query) {
      findPerson(ctx, id);
      return listInteractions(ctx, id, query);
    },

    addInteraction(ctx, id, input) {
      findPerson(ctx, id);
      assertInteractionCapacity(ctx, id);
      assertInteractionKind(input.kind);
      const today = todayOf(ctx);
      const occurredOn = assertOccurredOn(input.occurredOn, today);
      const summary = assertInteractionSummary(input.summary);
      const interactionId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'person_interaction',
          entityId: interactionId,
          summary: 'Interação registrada',
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_cadence', id, now);
          db.insert(personInteractions)
            .values({
              id: interactionId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              personId: id,
              kind: input.kind,
              occurredOn,
              summary,
              revision: 1,
            })
            .run();
          return toManualInteraction(findInteraction(ctx, id, interactionId));
        },
      );
    },

    updateInteraction(ctx, id, interactionId, baseRevision, patch) {
      findPerson(ctx, id);
      const row = findInteraction(ctx, id, interactionId);
      if (Object.keys(patch).length === 0) {
        throw new ValidationError(NO_FIELDS_MESSAGE);
      }
      if (row.revision !== baseRevision) {
        throw new ConflictError('A interação mudou em outra aba. Recarregue antes de salvar.', {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      if (patch.kind !== undefined) {
        assertInteractionKind(patch.kind);
      }
      const today = todayOf(ctx);
      const occurredOn =
        patch.occurredOn === undefined ? row.occurredOn : assertOccurredOn(patch.occurredOn, today);
      const summary =
        patch.summary === undefined ? row.summary : assertInteractionSummary(patch.summary);
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person_interaction',
          entityId: interactionId,
          summary: 'Interação alterada',
        },
        () => {
          const now = ctx.now();
          if (patch.occurredOn !== undefined && patch.occurredOn !== row.occurredOn) {
            clearPending(ctx.userId, 'person_cadence', id, now);
          }
          db.update(personInteractions)
            .set({
              kind: patch.kind ?? row.kind,
              occurredOn,
              summary,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(
              and(scoped(personInteractions, ctx.userId), eq(personInteractions.id, interactionId)),
            )
            .run();
          return toManualInteraction(findInteraction(ctx, id, interactionId));
        },
      );
    },

    removeInteraction(ctx, id, interactionId) {
      findPerson(ctx, id);
      findInteraction(ctx, id, interactionId);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PERSON_INTERACTION_DELETE_TYPE,
          entityId: interactionId,
          summary: 'Interação excluída',
          snapshot: () => interactionDeleteSnapshot(db, ctx.userId, interactionId),
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_cadence', id, now);
          db.update(personInteractions)
            .set(softDelete(now))
            .where(
              and(scoped(personInteractions, ctx.userId), eq(personInteractions.id, interactionId)),
            )
            .run();
        },
      );
    },

    dates(ctx, id) {
      findPerson(ctx, id);
      return { items: dateRows(ctx.userId, id).map(toPersonDate) };
    },

    addDate(ctx, id, input) {
      findPerson(ctx, id);
      assertDateCapacity(ctx, id);
      const date = assertDateInput(input);
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'person_date',
          entityId: newId(),
          summary: 'Data da pessoa criada',
        },
        () => {
          const dateId = insertDate(ctx, id, date, ctx.now());
          const row = db
            .select()
            .from(personDates)
            .where(and(scoped(personDates, ctx.userId), eq(personDates.id, dateId)))
            .get();
          if (row === undefined) {
            throw new NotFoundError(MISSING_DATE_MESSAGE);
          }
          return toPersonDate(row);
        },
      );
    },

    updateDate(ctx, id, dateId, baseRevision, patch) {
      findPerson(ctx, id);
      const row = db
        .select()
        .from(personDates)
        .where(
          and(
            scoped(personDates, ctx.userId),
            eq(personDates.personId, id),
            eq(personDates.id, dateId),
          ),
        )
        .get();
      if (row === undefined) {
        throw new NotFoundError(MISSING_DATE_MESSAGE);
      }
      if (row.revision !== baseRevision) {
        throw new ConflictError('A data mudou em outra aba. Recarregue antes de salvar.', {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const merged = assertDateInput({
        label: patch.label ?? row.label,
        month: patch.month ?? row.month,
        day: patch.day ?? row.day,
        year: patch.year === undefined ? row.year : patch.year,
        yearly: patch.yearly ?? row.yearly,
      });
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person_date',
          entityId: dateId,
          summary: 'Data da pessoa alterada',
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_date', dateId, now);
          db.update(personDates)
            .set({
              label: merged.label,
              month: merged.month,
              day: merged.day,
              year: merged.year ?? null,
              yearly: merged.yearly,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(and(scoped(personDates, ctx.userId), eq(personDates.id, dateId)))
            .run();
          const updated = db
            .select()
            .from(personDates)
            .where(and(scoped(personDates, ctx.userId), eq(personDates.id, dateId)))
            .get();
          if (updated === undefined) {
            throw new NotFoundError(MISSING_DATE_MESSAGE);
          }
          return toPersonDate(updated);
        },
      );
    },

    removeDate(ctx, id, dateId) {
      findPerson(ctx, id);
      const existing = db
        .select()
        .from(personDates)
        .where(
          and(
            scoped(personDates, ctx.userId),
            eq(personDates.personId, id),
            eq(personDates.id, dateId),
          ),
        )
        .get();
      if (existing === undefined) {
        throw new NotFoundError(MISSING_DATE_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PERSON_DATE_DELETE_TYPE,
          entityId: dateId,
          summary: 'Data da pessoa excluída',
          snapshot: () => dateDeleteSnapshot(db, ctx.userId, dateId),
        },
        () => {
          const now = ctx.now();
          clearPending(ctx.userId, 'person_date', dateId, now);
          db.update(personDates)
            .set(softDelete(now))
            .where(
              and(
                scoped(personDates, ctx.userId),
                eq(personDates.personId, id),
                eq(personDates.id, dateId),
              ),
            )
            .run();
        },
      );
    },

    tasks(ctx, id, query) {
      findPerson(ctx, id);
      return listTaskItems(ctx, id, query);
    },

    events(ctx, id, range) {
      findPerson(ctx, id);
      const bounds = agendaRangeBounds(range.from, range.to);
      if (!bounds.ok) {
        throw new ValidationError(agendaRangeErrorMessage(bounds.reason));
      }
      const rows = db
        .select({ event: events })
        .from(eventPeople)
        .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
        .where(
          and(
            scoped(eventPeople, ctx.userId),
            eq(eventPeople.personId, id),
            sql`${events.startAt} < ${bounds.to}`,
            sql`${events.endAt} > ${bounds.from}`,
          ),
        )
        .orderBy(asc(events.startAt), asc(events.id))
        .all();
      return { items: rows.map((row) => toEventSummary(row.event)) };
    },
  };
}
