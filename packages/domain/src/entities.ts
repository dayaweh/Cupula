import { and, asc, eq, getTableColumns, inArray, isNull, ne, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS, NOTE_LIMITS } from '@cupula/contracts';
import type { CupolaRole } from '@cupula/contracts';
import {
  attachments,
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendars,
  calendarSyncConflicts,
  circles,
  cupolaMembers,
  cupolas,
  dreamBoardItems,
  dreamBoards,
  dreamLinks,
  dreams,
  eventPeople,
  events,
  files,
  financeAccounts,
  financeBudgets,
  financeCategories,
  financeImportBatches,
  financeRecurrences,
  financeTransactions,
  goalCheckins,
  goalMilestones,
  goals,
  habitLogs,
  habits,
  journalDays,
  lifeAreas,
  lifeWheelScores,
  links,
  mcpApprovals,
  newId,
  noteDbRows,
  noteTemplates,
  notifications,
  pageContents,
  pageVersions,
  pages,
  people,
  personCircles,
  personDates,
  personEmails,
  personImportBatches,
  personInteractions,
  personLinks,
  personPhones,
  projectMemberAreas,
  projectMilestones,
  projects,
  projectStatuses,
  reminders,
  routineChecks,
  routines,
  routineSteps,
  softDelete,
  taggings,
  tags,
  taskFocus,
  taskPeople,
  tasks,
  travelBudgets,
  travelChecklistItems,
  travelChecklists,
  travelChecklistTemplateItems,
  travelChecklistTemplates,
  travelCompanions,
  travelExpenses,
  travelItineraryItems,
  travelPhotos,
  travelPlaces,
  travelRates,
  travelReservations,
  travelStops,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { addDays } from './calendar-time.ts';
import { ConflictError, ValidationError } from './errors.ts';
import { ROLE_RANK } from './projects/roles.ts';
import { closedAtFor, defaultStatusFor } from './projects/status.ts';
import { EntityRegistry, toJsonObject } from './registry.ts';
import type { EntityDefinition, EntityTable, SearchDoc, UndoHandler } from './registry.ts';
import { lifeAreaOrderUndo } from './services/life-areas.ts';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function pageSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const pageId = row.id;
  const userId = row.userId;
  if (typeof pageId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  const content = db
    .select({ body: pageContents.contentText })
    .from(pageContents)
    .where(
      and(
        eq(pageContents.userId, userId),
        eq(pageContents.pageId, pageId),
        isNull(pageContents.deletedAt),
      ),
    )
    .get();
  return {
    title: text(row.title),
    body: (content?.body ?? '').slice(0, NOTE_LIMITS.indexedTextLength),
  };
}

export const pageEntity: EntityDefinition = {
  type: 'page',
  table: pages,
  linkable: true,
  undoable: true,
  searchDoc: pageSearchDoc,
};

export const noteTemplateEntity: EntityDefinition = {
  type: 'note_template',
  table: noteTemplates,
  linkable: false,
  undoable: true,
  contentColumns: ['contentJson'],
};

export const pageVersionEntity: EntityDefinition = {
  type: 'page_version',
  table: pageVersions,
  linkable: false,
  undoable: false,
};

export const noteDbRowEntity: EntityDefinition = {
  type: 'note_db_row',
  table: noteDbRows,
  linkable: false,
  undoable: false,
};

function searchBody(parts: readonly string[]): string {
  return parts
    .filter((part) => part !== '')
    .join('\n')
    .slice(0, LIMITS.body);
}

function eventSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.location), text(row.description)]),
  };
}

function taskSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.notes)]),
  };
}

function routineSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const routineId = row.id;
  const userId = row.userId;
  if (typeof routineId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  const steps = db
    .select({ title: routineSteps.title })
    .from(routineSteps)
    .where(
      and(
        eq(routineSteps.userId, userId),
        eq(routineSteps.routineId, routineId),
        isNull(routineSteps.deletedAt),
      ),
    )
    .orderBy(asc(routineSteps.position), asc(routineSteps.id))
    .all();
  return {
    title: text(row.title),
    body: searchBody(steps.map((step) => text(step.title))),
  };
}

export const calendarEntity: EntityDefinition = {
  type: 'calendar',
  table: calendars,
  linkable: false,
  undoable: true,
};

export const eventEntity: EntityDefinition = {
  type: 'event',
  table: events,
  linkable: true,
  undoable: true,
  searchDoc: eventSearchDoc,
};

export const taskEntity: EntityDefinition = {
  type: 'task',
  table: tasks,
  linkable: true,
  undoable: true,
  searchDoc: taskSearchDoc,
};

export const routineEntity: EntityDefinition = {
  type: 'routine',
  table: routines,
  linkable: true,
  undoable: true,
  searchDoc: routineSearchDoc,
};

export const routineStepEntity: EntityDefinition = {
  type: 'routine_step',
  table: routineSteps,
  linkable: false,
  undoable: true,
};

export const routineCheckEntity: EntityDefinition = {
  type: 'routine_check',
  table: routineChecks,
  linkable: false,
  undoable: true,
};

export const calendarAccountEntity: EntityDefinition = {
  type: 'calendar_account',
  table: calendarAccounts,
  linkable: false,
  undoable: false,
};

export const calendarAccountCalendarEntity: EntityDefinition = {
  type: 'calendar_account_calendar',
  table: calendarAccountCalendars,
  linkable: false,
  undoable: false,
};

export const calendarConflictEntity: EntityDefinition = {
  type: 'calendar_conflict',
  table: calendarSyncConflicts,
  linkable: false,
  undoable: false,
};

export const calendarMirrorSeriesEntity: EntityDefinition = {
  type: 'calendar_mirror_series',
  table: calendarMirrorSeries,
  linkable: false,
  undoable: false,
};

function habitSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.title), body: '' };
}

function goalSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.description)]),
  };
}

export const habitEntity: EntityDefinition = {
  type: 'habit',
  table: habits,
  linkable: true,
  undoable: true,
  searchDoc: habitSearchDoc,
};

export const habitLogEntity: EntityDefinition = {
  type: 'habit_log',
  table: habitLogs,
  linkable: false,
  undoable: true,
};

export const goalEntity: EntityDefinition = {
  type: 'goal',
  table: goals,
  linkable: true,
  undoable: true,
  searchDoc: goalSearchDoc,
};

export const goalCheckinEntity: EntityDefinition = {
  type: 'goal_checkin',
  table: goalCheckins,
  linkable: false,
  undoable: true,
};

export const goalMilestoneEntity: EntityDefinition = {
  type: 'goal_milestone',
  table: goalMilestones,
  linkable: false,
  undoable: true,
};

export const lifeWheelScoreEntity: EntityDefinition = {
  type: 'life_wheel_score',
  table: lifeWheelScores,
  linkable: false,
  undoable: true,
};

function financeAccountSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.name), body: '' };
}

function financeTransactionSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.description),
    body: searchBody([text(row.note)]),
  };
}

function financeRecurrenceSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.description), body: '' };
}

export const financeAccountEntity: EntityDefinition = {
  type: 'finance_account',
  table: financeAccounts,
  linkable: true,
  undoable: true,
  searchDoc: financeAccountSearchDoc,
};

export const financeCategoryEntity: EntityDefinition = {
  type: 'finance_category',
  table: financeCategories,
  linkable: false,
  undoable: true,
};

export const financeTransactionEntity: EntityDefinition = {
  type: 'finance_transaction',
  table: financeTransactions,
  linkable: true,
  undoable: true,
  searchDoc: financeTransactionSearchDoc,
};

export const financeRecurrenceEntity: EntityDefinition = {
  type: 'finance_recurrence',
  table: financeRecurrences,
  linkable: true,
  undoable: true,
  searchDoc: financeRecurrenceSearchDoc,
};

export const financeBudgetEntity: EntityDefinition = {
  type: 'finance_budget',
  table: financeBudgets,
  linkable: false,
  undoable: true,
};

export const financeImportBatchEntity: EntityDefinition = {
  type: 'finance_import_batch',
  table: financeImportBatches,
  linkable: false,
  undoable: true,
};

function projectSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.name),
    body: searchBody([text(row.description)]),
  };
}

export const cupolaEntity: EntityDefinition = {
  type: 'cupola',
  table: cupolas,
  linkable: false,
  undoable: true,
};

export const cupolaMemberEntity: EntityDefinition = {
  type: 'cupola_member',
  table: cupolaMembers,
  linkable: false,
  undoable: true,
};

export const projectEntity: EntityDefinition = {
  type: 'project',
  table: projects,
  linkable: true,
  undoable: true,
  searchDoc: projectSearchDoc,
};

export const projectStatusEntity: EntityDefinition = {
  type: 'project_status',
  table: projectStatuses,
  linkable: false,
  undoable: true,
};

export const projectMilestoneEntity: EntityDefinition = {
  type: 'project_milestone',
  table: projectMilestones,
  linkable: false,
  undoable: true,
};

export const projectMemberAreaEntity: EntityDefinition = {
  type: 'project_member_area',
  table: projectMemberAreas,
  linkable: false,
  undoable: true,
};

function personSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const personId = row.id;
  const userId = row.userId;
  if (typeof personId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  const emails = db
    .select({ address: personEmails.address, addressKey: personEmails.addressKey })
    .from(personEmails)
    .where(
      and(
        eq(personEmails.userId, userId),
        eq(personEmails.personId, personId),
        isNull(personEmails.deletedAt),
      ),
    )
    .orderBy(asc(personEmails.createdAt), asc(personEmails.id))
    .all();
  const phones = db
    .select({ number: personPhones.number, numberKey: personPhones.numberKey })
    .from(personPhones)
    .where(
      and(
        eq(personPhones.userId, userId),
        eq(personPhones.personId, personId),
        isNull(personPhones.deletedAt),
      ),
    )
    .orderBy(asc(personPhones.createdAt), asc(personPhones.id))
    .all();
  const personLinkRows = db
    .select({ label: personLinks.label })
    .from(personLinks)
    .where(
      and(
        eq(personLinks.userId, userId),
        eq(personLinks.personId, personId),
        isNull(personLinks.deletedAt),
      ),
    )
    .orderBy(asc(personLinks.createdAt), asc(personLinks.id))
    .all();
  return {
    title: text(row.name),
    body: searchBody([
      text(row.nickname),
      text(row.company),
      text(row.role),
      ...emails.flatMap((email) => [text(email.address), text(email.addressKey)]),
      ...phones.flatMap((phone) => [text(phone.number), text(phone.numberKey)]),
      ...personLinkRows.map((link) => text(link.label)),
    ]),
  };
}

export const personEntity: EntityDefinition = {
  type: 'person',
  table: people,
  linkable: true,
  undoable: true,
  searchDoc: personSearchDoc,
};

export const circleEntity: EntityDefinition = {
  type: 'circle',
  table: circles,
  linkable: false,
  undoable: true,
};

export const personCircleEntity: EntityDefinition = {
  type: 'person_circle',
  table: personCircles,
  linkable: false,
  undoable: true,
};

export const personInteractionEntity: EntityDefinition = {
  type: 'person_interaction',
  table: personInteractions,
  linkable: false,
  undoable: true,
};

export const personDateEntity: EntityDefinition = {
  type: 'person_date',
  table: personDates,
  linkable: false,
  undoable: true,
};

export const personEmailEntity: EntityDefinition = {
  type: 'person_email',
  table: personEmails,
  linkable: false,
  undoable: true,
};

export const personPhoneEntity: EntityDefinition = {
  type: 'person_phone',
  table: personPhones,
  linkable: false,
  undoable: true,
};

export const personLinkEntity: EntityDefinition = {
  type: 'person_link',
  table: personLinks,
  linkable: false,
  undoable: true,
};

export const eventPersonEntity: EntityDefinition = {
  type: 'event_person',
  table: eventPeople,
  linkable: false,
  undoable: true,
};

export const taskPersonEntity: EntityDefinition = {
  type: 'task_person',
  table: taskPeople,
  linkable: false,
  undoable: true,
};

function travelTripSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const tripId = row.id;
  const userId = row.userId;
  if (typeof tripId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  const stops = db
    .select({ city: travelStops.city, country: travelStops.country })
    .from(travelStops)
    .where(
      and(
        eq(travelStops.userId, userId),
        eq(travelStops.tripId, tripId),
        isNull(travelStops.deletedAt),
      ),
    )
    .orderBy(asc(travelStops.position), asc(travelStops.id))
    .all();
  return {
    title: text(row.name),
    body: searchBody(stops.flatMap((stop) => [text(stop.city), text(stop.country)])),
  };
}

export const travelTripEntity: EntityDefinition = {
  type: 'travel_trip',
  table: travelTrips,
  linkable: true,
  undoable: true,
  searchDoc: travelTripSearchDoc,
};

function travelReservationSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([
      text(row.type),
      text(row.place),
      text(row.confirmationCode),
      text(row.airline),
      text(row.flightNumber),
    ]),
  };
}

export const travelReservationEntity: EntityDefinition = {
  type: 'travel_reservation',
  table: travelReservations,
  linkable: true,
  undoable: true,
  searchDoc: travelReservationSearchDoc,
};

function travelPlaceSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.name),
    body: searchBody([text(row.city), text(row.country), text(row.note)]),
  };
}

export const travelPlaceEntity: EntityDefinition = {
  type: 'travel_place',
  table: travelPlaces,
  linkable: true,
  undoable: true,
  searchDoc: travelPlaceSearchDoc,
};

export const travelStopEntity: EntityDefinition = {
  type: 'travel_stop',
  table: travelStops,
  linkable: false,
  undoable: true,
};

export const travelItineraryItemEntity: EntityDefinition = {
  type: 'travel_itinerary_item',
  table: travelItineraryItems,
  linkable: false,
  undoable: true,
};

export const travelBudgetEntity: EntityDefinition = {
  type: 'travel_budget',
  table: travelBudgets,
  linkable: false,
  undoable: true,
};

export const travelRateEntity: EntityDefinition = {
  type: 'travel_rate',
  table: travelRates,
  linkable: false,
  undoable: true,
};

export const travelChecklistEntity: EntityDefinition = {
  type: 'travel_checklist',
  table: travelChecklists,
  linkable: false,
  undoable: true,
};

export const travelChecklistItemEntity: EntityDefinition = {
  type: 'travel_checklist_item',
  table: travelChecklistItems,
  linkable: false,
  undoable: true,
};

export const travelChecklistTemplateItemEntity: EntityDefinition = {
  type: 'travel_checklist_template_item',
  table: travelChecklistTemplateItems,
  linkable: false,
  undoable: true,
};

export const travelCompanionEntity: EntityDefinition = {
  type: 'travel_companion',
  table: travelCompanions,
  linkable: false,
  undoable: true,
};

function dreamHorizonText(row: JsonObject): string {
  const kind = text(row.horizonKind);
  if (kind === 'year') {
    return typeof row.horizonYear === 'number' ? String(row.horizonYear) : '';
  }
  if (kind === 'someday') {
    return 'Algum dia';
  }
  return text(row.horizonDay);
}

function dreamTagNames(db: CupulaDatabase, userId: string, dreamId: string): string[] {
  return db
    .select({ name: tags.name })
    .from(taggings)
    .innerJoin(
      tags,
      and(eq(tags.id, taggings.tagId), eq(tags.userId, userId), isNull(tags.deletedAt)),
    )
    .where(
      and(
        eq(taggings.userId, userId),
        eq(taggings.entityType, 'dream'),
        eq(taggings.entityId, dreamId),
        isNull(taggings.deletedAt),
      ),
    )
    .orderBy(asc(tags.nameKey))
    .all()
    .map((row) => row.name);
}

function dreamSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const dreamId = row.id;
  const userId = row.userId;
  if (typeof dreamId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  return {
    title: text(row.title),
    body: searchBody([
      text(row.phrase),
      ...dreamTagNames(db, userId, dreamId),
      dreamHorizonText(row),
    ]),
  };
}

function dreamBoardSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.name), body: '' };
}

export const dreamEntity: EntityDefinition = {
  type: 'dream',
  table: dreams,
  linkable: true,
  undoable: true,
  searchDoc: dreamSearchDoc,
};

export const dreamBoardEntity: EntityDefinition = {
  type: 'dream_board',
  table: dreamBoards,
  linkable: false,
  undoable: true,
  searchDoc: dreamBoardSearchDoc,
};

export const dreamBoardItemEntity: EntityDefinition = {
  type: 'dream_board_item',
  table: dreamBoardItems,
  linkable: false,
  undoable: true,
};

export const dreamLinkEntity: EntityDefinition = {
  type: 'dream_link',
  table: dreamLinks,
  linkable: false,
  undoable: true,
};

export const DREAM_DELETE_TYPE = 'dream_delete';
export const DREAM_BOARD_DELETE_TYPE = 'dream_board_delete';
export const DREAM_BOARD_LAYOUT_TYPE = 'dream_board_layout';
export const DREAM_TRANSFORM_TYPE = 'dream_transform';

interface DreamDeleteState {
  readonly dream: JsonObject;
  readonly items: readonly JsonObject[];
  readonly links: readonly JsonObject[];
  readonly taggings: readonly JsonObject[];
  readonly mentions: readonly JsonObject[];
}

export function dreamDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  dreamId: string,
): JsonObject | null {
  const dream = db.select().from(dreams).where(eq(dreams.id, dreamId)).get();
  if (dream === undefined) {
    return null;
  }
  return {
    dream: toJsonObject(dream),
    items: childRows(db, dreamBoardItems, eq(dreamBoardItems.dreamId, dreamId)),
    links: childRows(db, dreamLinks, eq(dreamLinks.dreamId, dreamId)),
    taggings: childRows(
      db,
      taggings,
      and(eq(taggings.entityType, 'dream'), eq(taggings.entityId, dreamId)),
    ),
    mentions: childRows(
      db,
      links,
      and(
        eq(links.targetType, 'dream'),
        eq(links.targetId, dreamId),
        eq(links.relation, 'mentions'),
      ),
    ),
  };
}

function readDreamDeleteState(value: unknown): DreamDeleteState {
  const message = 'Retrato da exclusão de sonho inválido.';
  const state = readObject(value, message);
  return {
    dream: readObject(state.dream, message),
    items: readObjectsIfPresent(state.items, message),
    links: readObjectsIfPresent(state.links, message),
    taggings: readObjectsIfPresent(state.taggings, message),
    mentions: readObjectsIfPresent(state.mentions, message),
  };
}

export const dreamDeleteUndo: UndoHandler = {
  type: DREAM_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return dreamDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readDreamDeleteState(snapshot);
    writeRow(db, dreams, state.dream, now);
    for (const row of state.items) {
      writeRow(db, dreamBoardItems, row, now);
    }
    for (const row of state.links) {
      writeRow(db, dreamLinks, row, now);
    }
    for (const row of state.taggings) {
      writeRow(db, taggings, row, now);
    }
    for (const row of state.mentions) {
      writeRow(db, links, row, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'dream',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

interface DreamBoardDeleteState {
  readonly board: JsonObject;
  readonly items: readonly JsonObject[];
  readonly main: JsonObject | null;
}

function dreamBoardScope(scope: JsonObject): SQL {
  const cupolaId = readNullableString(scope.cupolaId);
  if (cupolaId !== null) {
    return eq(dreamBoards.cupolaId, cupolaId);
  }
  const ownerId = requiredString(scope.userId, 'Retrato da exclusão de quadro inválido.');
  return sql.join([eq(dreamBoards.userId, ownerId), isNull(dreamBoards.cupolaId)], sql` and `);
}

export function dreamBoardDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  boardId: string,
): JsonObject | null {
  const board = db.select().from(dreamBoards).where(eq(dreamBoards.id, boardId)).get();
  if (board === undefined) {
    return null;
  }
  const main = db
    .select()
    .from(dreamBoards)
    .where(
      and(
        isNull(dreamBoards.deletedAt),
        eq(dreamBoards.isMain, true),
        dreamBoardScope({ userId: board.userId, cupolaId: board.cupolaId }),
      ),
    )
    .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
    .get();
  return {
    board: toJsonObject(board),
    items: childRows(db, dreamBoardItems, eq(dreamBoardItems.boardId, boardId)),
    main: main === undefined ? null : toJsonObject(main),
  };
}

function readDreamBoardDeleteState(value: unknown): DreamBoardDeleteState {
  const message = 'Retrato da exclusão de quadro inválido.';
  const state = readObject(value, message);
  return {
    board: readObject(state.board, message),
    items: readObjectsIfPresent(state.items, message),
    main: readObjectOrNull(state.main, message),
  };
}

export const dreamBoardDeleteUndo: UndoHandler = {
  type: DREAM_BOARD_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return dreamBoardDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readDreamBoardDeleteState(snapshot);
    const boardId = readRowId(state.board, 'Retrato da exclusão de quadro inválido.');
    if (state.board.isMain === true) {
      db.update(dreamBoards)
        .set({ isMain: false, updatedAt: now })
        .where(
          and(
            isNull(dreamBoards.deletedAt),
            eq(dreamBoards.isMain, true),
            ne(dreamBoards.id, boardId),
            dreamBoardScope(state.board),
          ),
        )
        .run();
    }
    writeRow(db, dreamBoards, state.board, now);
    for (const row of state.items) {
      writeRow(db, dreamBoardItems, row, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(dreamBoards).where(eq(dreamBoards.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'dream_board',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

interface DreamBoardLayoutState {
  readonly boardId: string;
  readonly items: readonly JsonObject[];
}

export function dreamBoardLayoutSnapshot(
  db: CupulaDatabase,
  _userId: string,
  boardId: string,
): JsonObject | null {
  const board = db.select().from(dreamBoards).where(eq(dreamBoards.id, boardId)).get();
  if (board === undefined) {
    return null;
  }
  return {
    boardId,
    items: childRows(db, dreamBoardItems, eq(dreamBoardItems.boardId, boardId)),
  };
}

function readDreamBoardLayoutState(value: unknown): DreamBoardLayoutState {
  const message = 'Retrato do layout do quadro inválido.';
  const state = readObject(value, message);
  return {
    boardId: requiredString(state.boardId, message),
    items: readObjectsIfPresent(state.items, message),
  };
}

export const dreamBoardLayoutUndo: UndoHandler = {
  type: DREAM_BOARD_LAYOUT_TYPE,
  snapshot(db, userId, entityId) {
    return dreamBoardLayoutSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readDreamBoardLayoutState(snapshot);
    for (const row of state.items) {
      writeRow(db, dreamBoardItems, row, now);
    }
  },
};

const DREAM_TARGET_TABLES = {
  goal: goals,
  project: projects,
  travel_trip: travelTrips,
  travel_place: travelPlaces,
} as const;

function isDreamTargetType(value: string): value is keyof typeof DREAM_TARGET_TABLES {
  return Object.hasOwn(DREAM_TARGET_TABLES, value);
}

function dreamTargetRow(
  db: CupulaDatabase,
  targetType: string,
  targetId: string,
): JsonObject | null {
  switch (targetType) {
    case 'goal': {
      const row = db.select().from(goals).where(eq(goals.id, targetId)).get();
      return row === undefined ? null : toJsonObject(row);
    }
    case 'project': {
      const row = db.select().from(projects).where(eq(projects.id, targetId)).get();
      return row === undefined ? null : toJsonObject(row);
    }
    case 'travel_trip': {
      const row = db.select().from(travelTrips).where(eq(travelTrips.id, targetId)).get();
      return row === undefined ? null : toJsonObject(row);
    }
    case 'travel_place': {
      const row = db.select().from(travelPlaces).where(eq(travelPlaces.id, targetId)).get();
      return row === undefined ? null : toJsonObject(row);
    }
    default:
      return null;
  }
}

function liveDreamLinks(db: CupulaDatabase, dreamId: string): JsonObject[] {
  return db
    .select()
    .from(dreamLinks)
    .where(and(eq(dreamLinks.dreamId, dreamId), isNull(dreamLinks.deletedAt)))
    .orderBy(asc(dreamLinks.createdAt), asc(dreamLinks.id))
    .all()
    .map(toJsonObject);
}

export function dreamTransformSnapshot(
  db: CupulaDatabase,
  _userId: string,
  dreamId: string,
): JsonObject | null {
  const dream = db.select().from(dreams).where(eq(dreams.id, dreamId)).get();
  if (dream === undefined) {
    return null;
  }
  return {
    dream: toJsonObject(dream),
    entries: liveDreamLinks(db, dreamId).map((link) => {
      const targetType = text(link.targetType);
      const targetId = text(link.targetId);
      return { link, targetType, target: dreamTargetRow(db, targetType, targetId) };
    }),
  };
}

interface DreamTransformEntry {
  readonly link: JsonObject;
  readonly targetType: string;
  readonly target: JsonObject | null;
}

interface DreamTransformState {
  readonly dream: JsonObject;
  readonly entries: readonly DreamTransformEntry[];
}

function readDreamTransformState(value: unknown): DreamTransformState {
  const message = 'Retrato da transformação do sonho inválido.';
  const state = readObject(value, message);
  return {
    dream: readObject(state.dream, message),
    entries: readObjectsIfPresent(state.entries, message).map((entry) => ({
      link: readObject(entry.link, message),
      targetType: requiredString(entry.targetType, message),
      target: readObjectOrNull(entry.target, message),
    })),
  };
}

export const dreamTransformUndo: UndoHandler = {
  type: DREAM_TRANSFORM_TYPE,
  snapshot(db, userId, entityId) {
    return dreamTransformSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato da transformação do sonho inválido.';
    const state = readDreamTransformState(snapshot);
    writeRow(db, dreams, state.dream, now);
    const keep = new Set<string>();
    for (const entry of state.entries) {
      keep.add(readRowId(entry.link, message));
      if (!isDreamTargetType(entry.targetType)) {
        throw new ValidationError(message);
      }
      if (entry.target !== null) {
        writeRow(db, DREAM_TARGET_TABLES[entry.targetType], entry.target, now);
      }
      writeRow(db, dreamLinks, entry.link, now);
    }
    for (const link of liveDreamLinks(db, entityId)) {
      const linkId = readRowId(link, message);
      if (keep.has(linkId)) {
        continue;
      }
      const targetType = requiredString(link.targetType, message);
      const targetId = requiredString(link.targetId, message);
      if (!isDreamTargetType(targetType)) {
        throw new ValidationError(message);
      }
      const registry = createRegistry();
      registry.setDeleted(db, registry.get(targetType), userId, targetId, now, now);
      writeRow(db, dreamLinks, { ...link, deletedAt: now }, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'dream',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
    const links = db.select().from(dreamLinks).where(eq(dreamLinks.dreamId, entityId)).all();
    const synced = new Set<string>();
    for (const link of links) {
      if (!isDreamTargetType(link.targetType)) {
        continue;
      }
      const key = `${link.targetType}:${link.targetId}`;
      if (synced.has(key)) {
        continue;
      }
      synced.add(key);
      const target = dreamTargetRow(db, link.targetType, link.targetId);
      if (target === null) {
        continue;
      }
      core.syncSearch(
        readNullableString(target.userId) ?? userId,
        link.targetType,
        link.targetId,
        target,
      );
    }
  },
};

export const TRAVEL_EXPENSE_TYPE = 'travel_expense';
export const TRAVEL_EXPENSE_DELETE_TYPE = 'travel_expense_delete';

interface TravelExpenseState {
  readonly expense: JsonObject | null;
  readonly transaction: JsonObject | null;
}

export function travelExpenseSnapshot(
  db: CupulaDatabase,
  _userId: string,
  expenseId: string,
): JsonObject {
  const expense = db.select().from(travelExpenses).where(eq(travelExpenses.id, expenseId)).get();
  const transactionId = expense === undefined ? null : expense.transactionId;
  const transaction =
    transactionId === null
      ? undefined
      : db
          .select()
          .from(financeTransactions)
          .where(eq(financeTransactions.id, transactionId))
          .get();
  return {
    expense: expense === undefined ? null : toJsonObject(expense),
    transaction: transaction === undefined ? null : toJsonObject(transaction),
  };
}

function readTravelExpenseState(snapshot: JsonObject): TravelExpenseState {
  const message = 'Retrato do gasto de viagem inválido.';
  const state = readObject(snapshot, message);
  return {
    expense: readObjectOrNull(state.expense, message),
    transaction: readObjectOrNull(state.transaction, message),
  };
}

function restoreTravelExpenseState(
  db: CupulaDatabase,
  entityId: string,
  state: TravelExpenseState,
  now: number,
): void {
  if (state.expense === null) {
    const current = db.select().from(travelExpenses).where(eq(travelExpenses.id, entityId)).get();
    if (current !== undefined && current.deletedAt === null) {
      db.update(travelExpenses)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(travelExpenses.id, entityId))
        .run();
      if (current.transactionId !== null) {
        db.update(financeTransactions)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(financeTransactions.id, current.transactionId))
          .run();
      }
    }
    return;
  }
  if (state.transaction !== null) {
    writeRow(db, financeTransactions, state.transaction, now);
  }
  writeRow(db, travelExpenses, state.expense, now);
}

const travelExpenseUndoBase: Omit<UndoHandler, 'type'> = {
  snapshot(db, userId, entityId) {
    return travelExpenseSnapshot(db, userId, entityId);
  },
  restore(db, _userId, entityId, snapshot, now) {
    restoreTravelExpenseState(db, entityId, readTravelExpenseState(snapshot), now);
  },
};

export const travelExpenseUndo: UndoHandler = {
  ...travelExpenseUndoBase,
  type: TRAVEL_EXPENSE_TYPE,
};

export const travelExpenseDeleteUndo: UndoHandler = {
  ...travelExpenseUndoBase,
  type: TRAVEL_EXPENSE_DELETE_TYPE,
};

export const TRAVEL_PHOTO_TYPE = 'travel_photo';

interface TravelPhotoState {
  readonly photo: JsonObject | null;
  readonly file: JsonObject | null;
  readonly cover: { readonly tripId: string; readonly coverFileId: string | null } | null;
}

export function travelPhotoSnapshot(
  db: CupulaDatabase,
  _userId: string,
  photoId: string,
): JsonObject {
  const photo = db.select().from(travelPhotos).where(eq(travelPhotos.id, photoId)).get();
  if (photo === undefined) {
    return { photo: null, file: null, cover: null };
  }
  const file = db.select().from(files).where(eq(files.id, photo.fileId)).get();
  const trip = db
    .select({ id: travelTrips.id, coverFileId: travelTrips.coverFileId })
    .from(travelTrips)
    .where(eq(travelTrips.id, photo.tripId))
    .get();
  return {
    photo: toJsonObject(photo),
    file: file === undefined ? null : toJsonObject(file),
    cover: trip === undefined ? null : { tripId: trip.id, coverFileId: trip.coverFileId },
  };
}

function readTravelPhotoState(snapshot: JsonObject): TravelPhotoState {
  const message = 'Retrato da foto da viagem inválido.';
  const state = readObject(snapshot, message);
  const cover = readObjectOrNull(state.cover, message);
  return {
    photo: readObjectOrNull(state.photo, message),
    file: readObjectOrNull(state.file, message),
    cover:
      cover === null
        ? null
        : {
            tripId: requiredString(cover.tripId, message),
            coverFileId: readNullableString(cover.coverFileId),
          },
  };
}

const travelPhotoUndoBase: Omit<UndoHandler, 'type'> = {
  snapshot(db, userId, entityId) {
    return travelPhotoSnapshot(db, userId, entityId);
  },
  restore(db, _userId, entityId, snapshot, now) {
    const state = readTravelPhotoState(snapshot);
    if (state.photo === null) {
      const current = db.select().from(travelPhotos).where(eq(travelPhotos.id, entityId)).get();
      if (current !== undefined && current.deletedAt === null) {
        db.update(travelPhotos)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(travelPhotos.id, entityId))
          .run();
        db.update(files)
          .set({ deletedAt: now, updatedAt: now })
          .where(and(eq(files.id, current.fileId), isNull(files.deletedAt)))
          .run();
        db.update(travelTrips)
          .set({ coverFileId: null, updatedAt: now })
          .where(
            and(eq(travelTrips.id, current.tripId), eq(travelTrips.coverFileId, current.fileId)),
          )
          .run();
      }
      return;
    }
    if (state.file !== null) {
      writeRow(db, files, state.file, now);
    }
    writeRow(db, travelPhotos, state.photo, now);
    if (state.cover !== null) {
      db.update(travelTrips)
        .set({ coverFileId: state.cover.coverFileId, updatedAt: now })
        .where(eq(travelTrips.id, state.cover.tripId))
        .run();
    }
  },
};

export const travelPhotoUndo: UndoHandler = {
  ...travelPhotoUndoBase,
  type: TRAVEL_PHOTO_TYPE,
};

export const TRAVEL_CHECKLIST_APPLY_TYPE = 'travel_checklist_apply';

interface TravelChecklistState {
  readonly checklist: JsonObject | null;
  readonly items: readonly JsonObject[];
}

export function travelChecklistApplySnapshot(
  db: CupulaDatabase,
  _userId: string,
  checklistId: string,
): JsonObject {
  const checklist = db
    .select()
    .from(travelChecklists)
    .where(eq(travelChecklists.id, checklistId))
    .get();
  if (checklist === undefined) {
    return { checklist: null, items: [] };
  }
  const items = db
    .select()
    .from(travelChecklistItems)
    .where(eq(travelChecklistItems.checklistId, checklistId))
    .orderBy(asc(travelChecklistItems.position), asc(travelChecklistItems.id))
    .all();
  return { checklist: toJsonObject(checklist), items: items.map(toJsonObject) };
}

function readTravelChecklistState(snapshot: JsonObject): TravelChecklistState {
  const message = 'Retrato da checklist da viagem inválido.';
  const state = readObject(snapshot, message);
  return {
    checklist: readObjectOrNull(state.checklist, message),
    items: readObjects(state.items, message),
  };
}

const travelChecklistApplyUndoBase: Omit<UndoHandler, 'type'> = {
  snapshot(db, userId, entityId) {
    return travelChecklistApplySnapshot(db, userId, entityId);
  },
  restore(db, _userId, entityId, snapshot, now) {
    const state = readTravelChecklistState(snapshot);
    if (state.checklist === null) {
      db.update(travelChecklists)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(eq(travelChecklists.id, entityId), isNull(travelChecklists.deletedAt)))
        .run();
      db.update(travelChecklistItems)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(travelChecklistItems.checklistId, entityId),
            isNull(travelChecklistItems.deletedAt),
          ),
        )
        .run();
      return;
    }
    writeRow(db, travelChecklists, state.checklist, now);
    db.update(travelChecklistItems)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(eq(travelChecklistItems.checklistId, entityId), isNull(travelChecklistItems.deletedAt)),
      )
      .run();
    for (const item of state.items) {
      writeRow(db, travelChecklistItems, item, now);
    }
  },
};

export const travelChecklistApplyUndo: UndoHandler = {
  ...travelChecklistApplyUndoBase,
  type: TRAVEL_CHECKLIST_APPLY_TYPE,
};

export const TRAVEL_CHECKLIST_TEMPLATE_TYPE = 'travel_checklist_template';

interface TravelChecklistTemplateState {
  readonly template: JsonObject | null;
  readonly items: readonly JsonObject[];
}

export function travelChecklistTemplateSnapshot(
  db: CupulaDatabase,
  _userId: string,
  templateId: string,
): JsonObject {
  const template = db
    .select()
    .from(travelChecklistTemplates)
    .where(eq(travelChecklistTemplates.id, templateId))
    .get();
  if (template === undefined) {
    return { template: null, items: [] };
  }
  const items = db
    .select()
    .from(travelChecklistTemplateItems)
    .where(eq(travelChecklistTemplateItems.templateId, templateId))
    .orderBy(asc(travelChecklistTemplateItems.position), asc(travelChecklistTemplateItems.id))
    .all();
  return { template: toJsonObject(template), items: items.map(toJsonObject) };
}

function readTravelChecklistTemplateState(snapshot: JsonObject): TravelChecklistTemplateState {
  const message = 'Retrato do modelo de checklist inválido.';
  const state = readObject(snapshot, message);
  return {
    template: readObjectOrNull(state.template, message),
    items: readObjects(state.items, message),
  };
}

const travelChecklistTemplateUndoBase: Omit<UndoHandler, 'type'> = {
  snapshot(db, userId, entityId) {
    return travelChecklistTemplateSnapshot(db, userId, entityId);
  },
  restore(db, _userId, entityId, snapshot, now) {
    const state = readTravelChecklistTemplateState(snapshot);
    if (state.template === null) {
      db.update(travelChecklistTemplateItems)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(travelChecklistTemplateItems.templateId, entityId),
            isNull(travelChecklistTemplateItems.deletedAt),
          ),
        )
        .run();
      db.update(travelChecklistTemplates)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(travelChecklistTemplates.id, entityId),
            isNull(travelChecklistTemplates.deletedAt),
          ),
        )
        .run();
      return;
    }
    writeRow(db, travelChecklistTemplates, state.template, now);
    db.update(travelChecklistTemplateItems)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(travelChecklistTemplateItems.templateId, entityId),
          isNull(travelChecklistTemplateItems.deletedAt),
        ),
      )
      .run();
    for (const item of state.items) {
      writeRow(db, travelChecklistTemplateItems, item, now);
    }
  },
};

export const travelChecklistTemplateUndo: UndoHandler = {
  ...travelChecklistTemplateUndoBase,
  type: TRAVEL_CHECKLIST_TEMPLATE_TYPE,
};

export const TRAVEL_ITINERARY_MOVE_TYPE = 'travel_itinerary_move';

function travelItineraryOrder(
  db: CupulaDatabase,
  tripId: string,
): { readonly id: string; readonly day: string | null; readonly position: number }[] {
  return db
    .select({
      id: travelItineraryItems.id,
      day: travelItineraryItems.day,
      position: travelItineraryItems.position,
    })
    .from(travelItineraryItems)
    .where(and(eq(travelItineraryItems.tripId, tripId), isNull(travelItineraryItems.deletedAt)))
    .orderBy(
      asc(travelItineraryItems.day),
      asc(travelItineraryItems.position),
      asc(travelItineraryItems.id),
    )
    .all();
}

export function travelItineraryMoveSnapshot(
  db: CupulaDatabase,
  _userId: string,
  entityId: string,
): JsonObject | null {
  const item = db
    .select({ tripId: travelItineraryItems.tripId })
    .from(travelItineraryItems)
    .where(eq(travelItineraryItems.id, entityId))
    .get();
  if (item !== undefined) {
    return { itemId: entityId, tripId: item.tripId, items: travelItineraryOrder(db, item.tripId) };
  }
  const trip = db
    .select({ id: travelTrips.id })
    .from(travelTrips)
    .where(eq(travelTrips.id, entityId))
    .get();
  if (trip === undefined) {
    return null;
  }
  return { itemId: null, tripId: trip.id, items: travelItineraryOrder(db, trip.id) };
}

interface TravelItineraryMoveState {
  readonly itemId: string | null;
  readonly tripId: string;
  readonly items: readonly {
    readonly id: string;
    readonly day: string | null;
    readonly position: number;
  }[];
}

function readTravelItineraryMoveState(snapshot: JsonObject): TravelItineraryMoveState {
  const message = 'Retrato da movimentação do roteiro inválido.';
  const state = readObject(snapshot, message);
  if (!Array.isArray(state.items)) {
    throw new ValidationError(message);
  }
  return {
    itemId: readNullableString(state.itemId),
    tripId: requiredString(state.tripId, message),
    items: state.items.map((entry) => {
      const row = readObject(entry, message);
      if (typeof row.position !== 'number') {
        throw new ValidationError(message);
      }
      return {
        id: readRowId(row, message),
        day: readNullableString(row.day),
        position: row.position,
      };
    }),
  };
}

const travelItineraryMoveUndoBase: Omit<UndoHandler, 'type'> = {
  snapshot(db, userId, entityId) {
    return travelItineraryMoveSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readTravelItineraryMoveState(snapshot);
    for (const item of state.items) {
      db.update(travelItineraryItems)
        .set({ day: item.day, position: item.position, updatedAt: now })
        .where(eq(travelItineraryItems.id, item.id))
        .run();
    }
  },
};

export const travelItineraryMoveUndo: UndoHandler = {
  ...travelItineraryMoveUndoBase,
  type: TRAVEL_ITINERARY_MOVE_TYPE,
};

export const TRAVEL_TRIP_DELETE_TYPE = 'travel_trip_delete';

function childRows(
  db: CupulaDatabase,
  table: EntityTable,
  conditions: SQL | undefined,
): JsonObject[] {
  return db
    .select()
    .from(table)
    .where(and(isNull(table.deletedAt), conditions))
    .orderBy(asc(table.createdAt), asc(table.id))
    .all()
    .map(toJsonObject);
}

export function travelTripDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  tripId: string,
): JsonObject | null {
  const trip = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
  if (trip === undefined) {
    return null;
  }
  const stops = childRows(db, travelStops, eq(travelStops.tripId, tripId));
  const itineraryItems = childRows(
    db,
    travelItineraryItems,
    eq(travelItineraryItems.tripId, tripId),
  );
  const reservations = childRows(db, travelReservations, eq(travelReservations.tripId, tripId));
  const expenses = childRows(db, travelExpenses, eq(travelExpenses.tripId, tripId));
  const transactions = expenses.flatMap((expense) => {
    const transactionId = readNullableString(expense.transactionId);
    if (transactionId === null) {
      return [];
    }
    const row = db
      .select()
      .from(financeTransactions)
      .where(eq(financeTransactions.id, transactionId))
      .get();
    return row === undefined ? [] : [toJsonObject(row)];
  });
  const photos = childRows(db, travelPhotos, eq(travelPhotos.tripId, tripId));
  const photoFiles = photos.flatMap((photo) => {
    const fileId = readNullableString(photo.fileId);
    if (fileId === null) {
      return [];
    }
    const row = db.select().from(files).where(eq(files.id, fileId)).get();
    return row === undefined ? [] : [toJsonObject(row)];
  });
  const reservationIds = reservations.flatMap((reservation) => {
    const id = readNullableString(reservation.id);
    return id === null ? [] : [id];
  });
  const reservationAttachments =
    reservationIds.length === 0
      ? []
      : db
          .select()
          .from(attachments)
          .where(
            and(
              eq(attachments.entityType, 'travel_reservation'),
              inArray(attachments.entityId, reservationIds),
              isNull(attachments.deletedAt),
            ),
          )
          .orderBy(asc(attachments.createdAt), asc(attachments.id))
          .all()
          .map(toJsonObject);
  const attachmentFiles = reservationAttachments.flatMap((attachment) => {
    const fileId = readNullableString(attachment.fileId);
    if (fileId === null) {
      return [];
    }
    const row = db.select().from(files).where(eq(files.id, fileId)).get();
    return row === undefined ? [] : [toJsonObject(row)];
  });
  const places = db
    .select({
      id: travelPlaces.id,
      tripId: travelPlaces.tripId,
      itineraryItemId: travelPlaces.itineraryItemId,
    })
    .from(travelPlaces)
    .where(eq(travelPlaces.tripId, tripId))
    .orderBy(asc(travelPlaces.id))
    .all()
    .map(toJsonObject);
  const budgets = childRows(db, travelBudgets, eq(travelBudgets.tripId, tripId));
  const checklists = childRows(db, travelChecklists, eq(travelChecklists.tripId, tripId));
  const checklistItems = checklists.flatMap((checklist) =>
    childRows(
      db,
      travelChecklistItems,
      eq(travelChecklistItems.checklistId, readRowId(checklist, 'Retrato de viagem inválido.')),
    ),
  );
  const companions = childRows(db, travelCompanions, eq(travelCompanions.tripId, tripId));
  const tripTaggings = childRows(
    db,
    taggings,
    and(eq(taggings.entityType, 'travel_trip'), eq(taggings.entityId, tripId)),
  );
  const page =
    trip.pageId === null
      ? undefined
      : db
          .select({
            id: pages.id,
            cupolaId: pages.cupolaId,
            parentId: pages.parentId,
          })
          .from(pages)
          .where(eq(pages.id, trip.pageId))
          .get();
  return {
    trip: toJsonObject(trip),
    page: page === undefined ? null : toJsonObject(page),
    stops,
    itineraryItems,
    reservations,
    expenses,
    transactions,
    photos,
    files: photoFiles,
    attachments: reservationAttachments,
    attachmentFiles,
    places,
    budgets,
    checklists,
    checklistItems,
    companions,
    taggings: tripTaggings,
    dreamLinks: childRows(
      db,
      dreamLinks,
      and(eq(dreamLinks.targetType, 'travel_trip'), eq(dreamLinks.targetId, tripId)),
    ),
  };
}

function readTravelTripDeleteState(snapshot: JsonObject): {
  readonly trip: JsonObject;
  readonly page: JsonObject | null;
  readonly stops: readonly JsonObject[];
  readonly itineraryItems: readonly JsonObject[];
  readonly reservations: readonly JsonObject[];
  readonly expenses: readonly JsonObject[];
  readonly transactions: readonly JsonObject[];
  readonly photos: readonly JsonObject[];
  readonly files: readonly JsonObject[];
  readonly attachments: readonly JsonObject[];
  readonly attachmentFiles: readonly JsonObject[];
  readonly places: readonly JsonObject[];
  readonly budgets: readonly JsonObject[];
  readonly checklists: readonly JsonObject[];
  readonly checklistItems: readonly JsonObject[];
  readonly companions: readonly JsonObject[];
  readonly taggings: readonly JsonObject[];
  readonly dreamLinks: readonly JsonObject[];
} {
  const message = 'Retrato da exclusão de viagem inválido.';
  const state = readObject(snapshot, message);
  return {
    trip: readObject(state.trip, message),
    page: readObjectOrNull(state.page, message),
    stops: readObjects(state.stops, message),
    itineraryItems: readObjects(state.itineraryItems, message),
    reservations: readObjects(state.reservations, message),
    expenses: readObjects(state.expenses, message),
    transactions: readObjects(state.transactions, message),
    photos: readObjects(state.photos, message),
    files: readObjects(state.files, message),
    attachments: readObjectsIfPresent(state.attachments, message),
    attachmentFiles: readObjectsIfPresent(state.attachmentFiles, message),
    places: readObjectsIfPresent(state.places, message),
    budgets: readObjects(state.budgets, message),
    checklists: readObjects(state.checklists, message),
    checklistItems: readObjects(state.checklistItems, message),
    companions: readObjects(state.companions, message),
    taggings: readObjects(state.taggings, message),
    dreamLinks: readObjectsIfPresent(state.dreamLinks, message),
  };
}

export const travelTripDeleteUndo: UndoHandler = {
  type: TRAVEL_TRIP_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return travelTripDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readTravelTripDeleteState(snapshot);
    writeRow(db, travelTrips, state.trip, now);
    if (state.page !== null) {
      const message = 'Retrato da exclusão de viagem inválido.';
      db.update(pages)
        .set({
          cupolaId: readNullableString(state.page.cupolaId),
          parentId: readNullableString(state.page.parentId),
          updatedAt: now,
        })
        .where(eq(pages.id, readRowId(state.page, message)))
        .run();
    }
    for (const row of state.stops) {
      writeRow(db, travelStops, row, now);
    }
    for (const row of state.itineraryItems) {
      writeRow(db, travelItineraryItems, row, now);
    }
    for (const row of state.reservations) {
      writeRow(db, travelReservations, row, now);
    }
    for (const row of state.attachmentFiles) {
      writeRow(db, files, row, now);
    }
    for (const row of state.attachments) {
      writeRow(db, attachments, row, now);
    }
    for (const row of state.transactions) {
      writeRow(db, financeTransactions, row, now);
    }
    for (const row of state.expenses) {
      writeRow(db, travelExpenses, row, now);
    }
    for (const row of state.files) {
      writeRow(db, files, row, now);
    }
    for (const row of state.photos) {
      writeRow(db, travelPhotos, row, now);
    }
    for (const row of state.budgets) {
      writeRow(db, travelBudgets, row, now);
    }
    for (const row of state.checklists) {
      writeRow(db, travelChecklists, row, now);
    }
    for (const row of state.checklistItems) {
      writeRow(db, travelChecklistItems, row, now);
    }
    for (const row of state.companions) {
      writeRow(db, travelCompanions, row, now);
    }
    for (const row of state.places) {
      writeRow(db, travelPlaces, row, now);
    }
    for (const row of state.taggings) {
      writeRow(db, taggings, row, now);
    }
    for (const row of state.dreamLinks) {
      writeRow(db, dreamLinks, row, now);
    }
  },
  resync(db, userId, entityId, snapshot, core) {
    const trip = db.select().from(travelTrips).where(eq(travelTrips.id, entityId)).get();
    core.syncSearch(
      trip?.userId ?? userId,
      'travel_trip',
      entityId,
      trip === undefined ? null : toJsonObject(trip),
    );
    const state = readTravelTripDeleteState(snapshot);
    for (const reservation of state.reservations) {
      const reservationId = readRowId(reservation, 'Retrato da exclusão de viagem inválido.');
      const row = db
        .select()
        .from(travelReservations)
        .where(eq(travelReservations.id, reservationId))
        .get();
      core.syncSearch(
        row?.userId ?? userId,
        'travel_reservation',
        reservationId,
        row === undefined ? null : toJsonObject(row),
      );
    }
  },
};

const UNDO_IMMUTABLE_COLUMNS = new Set(['id', 'userId', 'createdAt']);

function readObject(value: unknown, message: string): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value as JsonObject;
}

function readObjectOrNull(value: unknown, message: string): JsonObject | null {
  return value === null || value === undefined ? null : readObject(value, message);
}

function readObjects(value: unknown, message: string): JsonObject[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value.map((item) => readObject(item, message));
}

function readObjectsIfPresent(value: unknown, message: string): JsonObject[] {
  return value === undefined || value === null ? [] : readObjects(value, message);
}

function readRowId(row: JsonObject, message: string): string {
  if (typeof row.id !== 'string') {
    throw new ValidationError(message);
  }
  return row.id;
}

function readNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function writeRow(db: CupulaDatabase, table: EntityTable, snapshot: JsonObject, now: number): void {
  const id = readRowId(snapshot, 'Retrato sem id.');
  const assignments: SQL[] = [];
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (UNDO_IMMUTABLE_COLUMNS.has(key) || !Object.hasOwn(snapshot, key)) {
      continue;
    }
    const value: unknown = key === 'updatedAt' ? now : snapshot[key];
    const driverValue: unknown = value === null ? null : column.mapToDriverValue(value);
    assignments.push(sql`${sql.identifier(column.name)} = ${driverValue}`);
  }
  if (assignments.length === 0) {
    return;
  }
  db.run(sql`update ${table} set ${sql.join(assignments, sql`, `)} where ${eq(table.id, id)}`);
}

export const PROJECT_DELETE_TYPE = 'project_delete';

function projectDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  projectId: string,
): JsonObject | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (project === undefined) {
    return null;
  }
  const milestones = db
    .select()
    .from(projectMilestones)
    .where(eq(projectMilestones.projectId, projectId))
    .orderBy(asc(projectMilestones.id))
    .all();
  const areas = db
    .select()
    .from(projectMemberAreas)
    .where(eq(projectMemberAreas.projectId, projectId))
    .orderBy(asc(projectMemberAreas.id))
    .all();
  const links = db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      milestoneId: tasks.milestoneId,
      position: tasks.position,
    })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.position), asc(tasks.id))
    .all();
  const note =
    project.pageId === null
      ? undefined
      : db.select().from(pages).where(eq(pages.id, project.pageId)).get();
  return {
    project: toJsonObject(project),
    note: note === undefined ? null : toJsonObject(note),
    milestones: milestones.map(toJsonObject),
    areas: areas.map(toJsonObject),
    tasks: links.map(toJsonObject),
    dreamLinks: childRows(
      db,
      dreamLinks,
      and(eq(dreamLinks.targetType, 'project'), eq(dreamLinks.targetId, projectId)),
    ),
  };
}

export const projectDeleteUndo: UndoHandler = {
  type: PROJECT_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return projectDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de projeto inválido.';
    const project = readObject(snapshot.project, message);
    const cupolaId = requiredString(project.cupolaId, message);
    const statusId = readNullableString(project.statusId);
    const statuses = db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
      .all();
    const liveStatus = statuses.find((row) => row.id === statusId);
    const status = liveStatus ?? defaultStatusFor(statuses);
    if (status === null) {
      throw new ValidationError(message);
    }
    writeRow(
      db,
      projects,
      liveStatus === undefined
        ? {
            ...project,
            statusId: status.id,
            closedAt: closedAtFor(status.kind, now, null),
          }
        : project,
      now,
    );
    const note = readObjectOrNull(snapshot.note, message);
    if (note !== null) {
      writeRow(db, pages, note, now);
    }
    for (const milestone of readObjects(snapshot.milestones, message)) {
      writeRow(db, projectMilestones, milestone, now);
    }
    for (const area of readObjects(snapshot.areas, message)) {
      writeRow(db, projectMemberAreas, area, now);
    }
    for (const link of readObjects(snapshot.tasks, message)) {
      db.update(tasks)
        .set({
          projectId: readNullableString(link.projectId),
          milestoneId: readNullableString(link.milestoneId),
          position: typeof link.position === 'number' ? link.position : 0,
          updatedAt: now,
        })
        .where(eq(tasks.id, readRowId(link, message)))
        .run();
    }
    for (const link of readObjectsIfPresent(snapshot.dreamLinks, message)) {
      writeRow(db, dreamLinks, link, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(projects).where(eq(projects.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'project',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

export const GOAL_DELETE_TYPE = 'goal_delete';

function goalDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  goalId: string,
): JsonObject | null {
  const goal = db.select().from(goals).where(eq(goals.id, goalId)).get();
  if (goal === undefined) {
    return null;
  }
  return {
    row: toJsonObject(goal),
    dreamLinks: childRows(
      db,
      dreamLinks,
      and(eq(dreamLinks.targetType, 'goal'), eq(dreamLinks.targetId, goalId)),
    ),
  };
}

interface TargetDeleteState {
  readonly row: JsonObject;
  readonly dreamLinks: readonly JsonObject[];
}

function readTargetDeleteState(snapshot: JsonObject, message: string): TargetDeleteState {
  const state = readObject(snapshot, message);
  return {
    row: readObject(state.row, message),
    dreamLinks: readObjectsIfPresent(state.dreamLinks, message),
  };
}

export const goalDeleteUndo: UndoHandler = {
  type: GOAL_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return goalDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readTargetDeleteState(snapshot, 'Retrato da exclusão de meta inválido.');
    writeRow(db, goals, state.row, now);
    for (const link of state.dreamLinks) {
      writeRow(db, dreamLinks, link, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(goals).where(eq(goals.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'goal',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

export const TRAVEL_PLACE_DELETE_TYPE = 'travel_place_delete';

function travelPlaceDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  placeId: string,
): JsonObject | null {
  const place = db.select().from(travelPlaces).where(eq(travelPlaces.id, placeId)).get();
  if (place === undefined) {
    return null;
  }
  return {
    row: toJsonObject(place),
    dreamLinks: childRows(
      db,
      dreamLinks,
      and(eq(dreamLinks.targetType, 'travel_place'), eq(dreamLinks.targetId, placeId)),
    ),
  };
}

export const travelPlaceDeleteUndo: UndoHandler = {
  type: TRAVEL_PLACE_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return travelPlaceDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const state = readTargetDeleteState(snapshot, 'Retrato da exclusão de lugar inválido.');
    writeRow(db, travelPlaces, state.row, now);
    for (const link of state.dreamLinks) {
      writeRow(db, dreamLinks, link, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(travelPlaces).where(eq(travelPlaces.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'travel_place',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

export const PROJECT_NOTE_TYPE = 'project_note';

export function projectNoteState(
  db: CupulaDatabase,
  _userId: string,
  projectId: string,
  extraPageIds: readonly string[] = [],
): JsonObject | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (project === undefined) {
    return null;
  }
  const pageIds = new Set<string>(extraPageIds);
  if (project.pageId !== null) {
    pageIds.add(project.pageId);
  }
  const notes = [...pageIds]
    .sort((a, b) => a.localeCompare(b))
    .map((pageId) => db.select().from(pages).where(eq(pages.id, pageId)).get())
    .filter((row): row is NonNullable<typeof row> => row !== undefined)
    .map(toJsonObject);
  return { project: toJsonObject(project), notes };
}

export const projectNoteUndo: UndoHandler = {
  type: PROJECT_NOTE_TYPE,
  snapshot(db, userId, projectId) {
    return projectNoteState(db, userId, projectId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da nota do projeto inválido.';
    writeRow(db, projects, readObject(snapshot.project, message), now);
    for (const note of readObjects(snapshot.notes, message)) {
      writeRow(db, pages, note, now);
    }
  },
};

export const PROJECT_AREA_TYPE = 'project_area';

export const projectAreaUndo: UndoHandler = {
  type: PROJECT_AREA_TYPE,
  snapshot(db, userId, projectId) {
    const area = db
      .select()
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.projectId, projectId),
          eq(projectMemberAreas.userId, userId),
          isNull(projectMemberAreas.deletedAt),
        ),
      )
      .get();
    return {
      projectId,
      userId,
      area: area === undefined ? null : toJsonObject(area),
    };
  },
  restore(db, userId, projectId, snapshot, now) {
    const area = readObjectOrNull(snapshot.area, 'Retrato da área do projeto inválido.');
    if (area === null) {
      db.update(projectMemberAreas)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(projectMemberAreas.projectId, projectId),
            eq(projectMemberAreas.userId, userId),
            isNull(projectMemberAreas.deletedAt),
          ),
        )
        .run();
      return;
    }
    writeRow(db, projectMemberAreas, area, now);
  },
};

export const PROJECT_STATUS_DELETE_TYPE = 'project_status_delete';

export const projectStatusDeleteUndo: UndoHandler = {
  type: PROJECT_STATUS_DELETE_TYPE,
  snapshot(db, _userId, statusId) {
    const status = db.select().from(projectStatuses).where(eq(projectStatuses.id, statusId)).get();
    if (status === undefined) {
      return null;
    }
    const moved = db
      .select({ id: projects.id, statusId: projects.statusId, closedAt: projects.closedAt })
      .from(projects)
      .where(and(eq(projects.statusId, statusId), isNull(projects.deletedAt)))
      .orderBy(asc(projects.id))
      .all();
    return { status: toJsonObject(status), projects: moved.map(toJsonObject) };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de status inválido.';
    writeRow(db, projectStatuses, readObject(snapshot.status, message), now);
    for (const project of readObjects(snapshot.projects, message)) {
      const statusId = readNullableString(project.statusId);
      if (statusId === null) {
        throw new ValidationError(message);
      }
      db.update(projects)
        .set({
          statusId,
          closedAt: typeof project.closedAt === 'number' ? project.closedAt : null,
          revision: sql`${projects.revision} + 1`,
          updatedAt: now,
        })
        .where(eq(projects.id, readRowId(project, message)))
        .run();
    }
  },
};

export const PROJECT_MILESTONE_DELETE_TYPE = 'project_milestone_delete';

export const projectMilestoneDeleteUndo: UndoHandler = {
  type: PROJECT_MILESTONE_DELETE_TYPE,
  snapshot(db, _userId, milestoneId) {
    const milestone = db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.id, milestoneId))
      .get();
    if (milestone === undefined) {
      return null;
    }
    const links = db
      .select({ id: tasks.id, milestoneId: tasks.milestoneId, position: tasks.position })
      .from(tasks)
      .where(and(eq(tasks.milestoneId, milestoneId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position), asc(tasks.id))
      .all();
    return { milestone: toJsonObject(milestone), tasks: links.map(toJsonObject) };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de marco inválido.';
    writeRow(db, projectMilestones, readObject(snapshot.milestone, message), now);
    for (const link of readObjects(snapshot.tasks, message)) {
      db.update(tasks)
        .set({
          milestoneId: readNullableString(link.milestoneId),
          position: typeof link.position === 'number' ? link.position : 0,
          updatedAt: now,
        })
        .where(eq(tasks.id, readRowId(link, message)))
        .run();
    }
  },
};

export const CUPOLA_DELETE_TYPE = 'cupola_delete';

export const cupolaDeleteUndo: UndoHandler = {
  type: CUPOLA_DELETE_TYPE,
  snapshot(db, _userId, cupolaId) {
    const cupola = db.select().from(cupolas).where(eq(cupolas.id, cupolaId)).get();
    if (cupola === undefined) {
      return null;
    }
    const members = db
      .select()
      .from(cupolaMembers)
      .where(eq(cupolaMembers.cupolaId, cupolaId))
      .orderBy(asc(cupolaMembers.id))
      .all();
    const statuses = db
      .select()
      .from(projectStatuses)
      .where(eq(projectStatuses.cupolaId, cupolaId))
      .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
      .all();
    return {
      cupola: toJsonObject(cupola),
      members: members.map(toJsonObject),
      statuses: statuses.map(toJsonObject),
    };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de cúpula inválido.';
    writeRow(db, cupolas, readObject(snapshot.cupola, message), now);
    for (const member of readObjects(snapshot.members, message)) {
      writeRow(db, cupolaMembers, member, now);
    }
    for (const status of readObjects(snapshot.statuses, message)) {
      writeRow(db, projectStatuses, status, now);
    }
  },
};

export const CUPOLA_MEMBER_REMOVE_TYPE = 'cupola_member_remove';

export const PERSON_DELETE_TYPE = 'person_delete';
export const PERSON_PHOTO_TYPE = 'person_photo';
export const PERSON_CONTACT_TYPE = 'person_contact';
export const PERSON_CADENCE_TYPE = 'person_cadence';
export const CONTACTED_SUMMARY = 'Já falei';
const CONTACTED_SUMMARIES = [CONTACTED_SUMMARY, 'Falei com ela'];
export const CIRCLE_DELETE_TYPE = 'circle_delete';
export const PERSON_IMPORT_BATCH_TYPE = 'person_import_batch';
export const PERSON_IMPORT_UNDO_TYPE = 'person_import_undo';
export const TAGGING_TYPE = 'tagging';

interface PersonState {
  readonly person: JsonObject;
  readonly emails: readonly JsonObject[];
  readonly phones: readonly JsonObject[];
  readonly personLinks: readonly JsonObject[];
  readonly dates: readonly JsonObject[];
  readonly taggings: readonly JsonObject[];
  readonly circles: readonly JsonObject[];
  readonly interactions: readonly JsonObject[];
  readonly eventPeople: readonly JsonObject[];
  readonly taskPeople: readonly JsonObject[];
  readonly mentions: readonly JsonObject[];
  readonly photo: JsonObject | null;
}

function liveChildRows(
  db: CupulaDatabase,
  table: EntityTable,
  userId: string,
  conditions: SQL | undefined,
): JsonObject[] {
  return db
    .select()
    .from(table)
    .where(and(eq(table.userId, userId), isNull(table.deletedAt), conditions))
    .orderBy(asc(table.createdAt), asc(table.id))
    .all()
    .map(toJsonObject);
}

export function personDeleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  personId: string,
): JsonObject | null {
  const person = db
    .select()
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.id, personId)))
    .get();
  if (person === undefined) {
    return null;
  }
  const photo =
    person.photoFileId === null
      ? undefined
      : db
          .select()
          .from(files)
          .where(and(eq(files.userId, userId), eq(files.id, person.photoFileId)))
          .get();
  return {
    person: toJsonObject(person),
    emails: liveChildRows(db, personEmails, userId, eq(personEmails.personId, personId)),
    phones: liveChildRows(db, personPhones, userId, eq(personPhones.personId, personId)),
    personLinks: liveChildRows(db, personLinks, userId, eq(personLinks.personId, personId)),
    dates: liveChildRows(db, personDates, userId, eq(personDates.personId, personId)),
    taggings: liveChildRows(
      db,
      taggings,
      userId,
      and(eq(taggings.entityType, 'person'), eq(taggings.entityId, personId)),
    ),
    circles: liveChildRows(db, personCircles, userId, eq(personCircles.personId, personId)),
    interactions: liveChildRows(
      db,
      personInteractions,
      userId,
      eq(personInteractions.personId, personId),
    ),
    eventPeople: liveChildRows(db, eventPeople, userId, eq(eventPeople.personId, personId)),
    taskPeople: liveChildRows(db, taskPeople, userId, eq(taskPeople.personId, personId)),
    mentions: liveChildRows(
      db,
      links,
      userId,
      and(
        eq(links.targetType, 'person'),
        eq(links.targetId, personId),
        eq(links.relation, 'mentions'),
      ),
    ),
    photo: photo === undefined ? null : toJsonObject(photo),
  };
}

function readPersonState(value: unknown, message: string): PersonState {
  const snapshot = readObject(value, message);
  return {
    person: readObject(snapshot.person, message),
    emails: readObjects(snapshot.emails, message),
    phones: readObjects(snapshot.phones, message),
    personLinks: readObjects(snapshot.personLinks, message),
    dates: readObjects(snapshot.dates, message),
    taggings: readObjects(snapshot.taggings, message),
    circles: readObjects(snapshot.circles, message),
    interactions: readObjects(snapshot.interactions, message),
    eventPeople: readObjects(snapshot.eventPeople, message),
    taskPeople: readObjects(snapshot.taskPeople, message),
    mentions: readObjects(snapshot.mentions, message),
    photo: readObjectOrNull(snapshot.photo, message),
  };
}

function restorePersonState(
  db: CupulaDatabase,
  _userId: string,
  state: PersonState,
  now: number,
): void {
  if (state.photo !== null) {
    writeRow(db, files, state.photo, now);
  }
  writeRow(db, people, state.person, now);
  for (const row of state.emails) {
    writeRow(db, personEmails, row, now);
  }
  for (const row of state.phones) {
    writeRow(db, personPhones, row, now);
  }
  for (const row of state.personLinks) {
    writeRow(db, personLinks, row, now);
  }
  for (const row of state.dates) {
    writeRow(db, personDates, row, now);
  }
  for (const row of state.taggings) {
    writeRow(db, taggings, row, now);
  }
  for (const row of state.circles) {
    writeRow(db, personCircles, row, now);
  }
  for (const row of state.interactions) {
    writeRow(db, personInteractions, row, now);
  }
  for (const row of state.eventPeople) {
    writeRow(db, eventPeople, row, now);
  }
  for (const row of state.taskPeople) {
    writeRow(db, taskPeople, row, now);
  }
  for (const row of state.mentions) {
    writeRow(db, links, row, now);
  }
}

function assertPersonDestination(
  db: CupulaDatabase,
  userId: string,
  state: PersonState,
  message: string,
): void {
  const person = state.person;
  const personId = readRowId(person, message);
  if (requiredString(person.userId, message) !== userId) {
    conflict();
  }
  const pageId = readNullableString(person.pageId);
  if (pageId !== null) {
    const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
    if (
      page === undefined ||
      page.deletedAt !== null ||
      page.cupolaId !== null ||
      page.userId !== userId
    ) {
      conflict();
    }
    const others = db
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.pageId, pageId), isNull(people.deletedAt)))
      .all();
    if (others.some((row) => row.id !== personId)) {
      conflict();
    }
  }
  const areaId = readNullableString(person.lifeAreaId);
  if (areaId !== null) {
    const area = db.select().from(lifeAreas).where(eq(lifeAreas.id, areaId)).get();
    if (area === undefined || area.userId !== userId) {
      conflict();
    }
  }
  for (const row of [...state.emails, ...state.phones, ...state.personLinks, ...state.dates]) {
    if (readNullableString(row.userId) !== userId) {
      conflict();
    }
  }
  for (const row of state.circles) {
    if (readNullableString(row.userId) !== userId) {
      conflict();
    }
    const circleId = readNullableString(row.circleId);
    const circle =
      circleId === null
        ? undefined
        : db.select().from(circles).where(eq(circles.id, circleId)).get();
    if (circle === undefined || circle.userId !== userId) {
      conflict();
    }
  }
  for (const row of state.taggings) {
    if (readNullableString(row.userId) !== userId) {
      conflict();
    }
    const tagId = readNullableString(row.tagId);
    const tag = tagId === null ? undefined : db.select().from(tags).where(eq(tags.id, tagId)).get();
    if (tag === undefined || tag.userId !== userId) {
      conflict();
    }
  }
  for (const row of state.interactions) {
    if (readNullableString(row.userId) !== userId) {
      conflict();
    }
  }
  for (const row of [...state.eventPeople, ...state.taskPeople, ...state.mentions]) {
    if (readNullableString(row.userId) !== userId) {
      conflict();
    }
  }
  if (state.photo !== null) {
    if (
      readNullableString(state.photo.userId) !== userId ||
      readRowId(state.photo, message) !== readNullableString(person.photoFileId)
    ) {
      conflict();
    }
  }
}

export const personDeleteUndo: UndoHandler = {
  type: PERSON_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return personDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    restorePersonState(
      db,
      userId,
      readPersonState(snapshot, 'Retrato da exclusão de pessoa inválido.'),
      now,
    );
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(people).where(eq(people.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'person',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

function personPhotoSnapshot(
  db: CupulaDatabase,
  userId: string,
  personId: string,
): JsonObject | null {
  const person = db
    .select()
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.id, personId)))
    .get();
  if (person === undefined) {
    return null;
  }
  const photo =
    person.photoFileId === null
      ? undefined
      : db
          .select()
          .from(files)
          .where(and(eq(files.userId, userId), eq(files.id, person.photoFileId)))
          .get();
  return {
    person: toJsonObject(person),
    photo: photo === undefined ? null : toJsonObject(photo),
  };
}

export function personContactSnapshot(
  db: CupulaDatabase,
  userId: string,
  personId: string,
): JsonObject | null {
  const person = db
    .select()
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.id, personId)))
    .get();
  if (person === undefined) {
    return null;
  }
  const contactInteractionIds = db
    .select({ id: personInteractions.id })
    .from(personInteractions)
    .where(
      and(
        eq(personInteractions.userId, userId),
        eq(personInteractions.personId, personId),
        inArray(personInteractions.summary, CONTACTED_SUMMARIES),
        isNull(personInteractions.deletedAt),
      ),
    )
    .orderBy(asc(personInteractions.id))
    .all()
    .map((row) => row.id);
  return { person: toJsonObject(person), contactInteractionIds };
}

export function personCadenceSnapshot(
  db: CupulaDatabase,
  userId: string,
  personId: string,
): JsonObject | null {
  const person = db
    .select()
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.id, personId)))
    .get();
  return person === undefined ? null : { person: toJsonObject(person) };
}

export const personContactUndo: UndoHandler = {
  type: PERSON_CONTACT_TYPE,
  snapshot(db, userId, entityId) {
    return personContactSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato do contato com a pessoa inválido.';
    const state = readObject(snapshot, message);
    const person = readObject(state.person, message);
    if (
      readRowId(person, message) !== entityId ||
      readNullableString(person.userId) !== userId ||
      !Array.isArray(state.contactInteractionIds)
    ) {
      throw new ValidationError(message);
    }
    const keep = new Set(
      state.contactInteractionIds.filter((id): id is string => typeof id === 'string'),
    );
    const live = db
      .select({ id: personInteractions.id })
      .from(personInteractions)
      .where(
        and(
          eq(personInteractions.userId, userId),
          eq(personInteractions.personId, entityId),
          inArray(personInteractions.summary, CONTACTED_SUMMARIES),
          isNull(personInteractions.deletedAt),
        ),
      )
      .all();
    for (const row of live) {
      if (keep.has(row.id)) {
        continue;
      }
      db.update(personInteractions)
        .set({ deletedAt: now, updatedAt: now })
        .where(eq(personInteractions.id, row.id))
        .run();
    }
    writeRow(db, people, person, now);
  },
};

export const personCadenceUndo: UndoHandler = {
  type: PERSON_CADENCE_TYPE,
  snapshot(db, userId, entityId) {
    return personCadenceSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato da cadência da pessoa inválido.';
    const state = readObject(snapshot, message);
    const person = readObject(state.person, message);
    if (readRowId(person, message) !== entityId || readNullableString(person.userId) !== userId) {
      throw new ValidationError(message);
    }
    writeRow(db, people, person, now);
  },
};

export const personPhotoUndo: UndoHandler = {
  type: PERSON_PHOTO_TYPE,
  snapshot(db, userId, entityId) {
    return personPhotoSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato da foto da pessoa inválido.';
    const state = readObject(snapshot, message);
    const person = readObject(state.person, message);
    const photo = readObjectOrNull(state.photo, message);
    const current = db.select().from(people).where(eq(people.id, entityId)).get();
    const restoreFileId = readNullableString(person.photoFileId);
    const currentFileId = current?.photoFileId ?? null;
    if (currentFileId !== null && currentFileId !== restoreFileId) {
      const currentFile = db
        .select()
        .from(files)
        .where(and(eq(files.userId, userId), eq(files.id, currentFileId)))
        .get();
      if (currentFile !== undefined) {
        db.update(files)
          .set({ deletedAt: currentFile.deletedAt ?? now, updatedAt: now })
          .where(eq(files.id, currentFileId))
          .run();
      }
    }
    if (photo !== null) {
      writeRow(db, files, photo, now);
    }
    writeRow(db, people, person, now);
  },
};

export const personEditUndo: UndoHandler = {
  type: 'person',
  snapshot(db, userId, entityId) {
    const person = db
      .select()
      .from(people)
      .where(and(eq(people.userId, userId), eq(people.id, entityId)))
      .get();
    if (person === undefined) {
      return null;
    }
    return {
      person: toJsonObject(person),
      emails: liveChildRows(db, personEmails, userId, eq(personEmails.personId, entityId)),
      phones: liveChildRows(db, personPhones, userId, eq(personPhones.personId, entityId)),
      personLinks: liveChildRows(db, personLinks, userId, eq(personLinks.personId, entityId)),
      dates: liveChildRows(db, personDates, userId, eq(personDates.personId, entityId)),
      taggings: liveChildRows(
        db,
        taggings,
        userId,
        and(eq(taggings.entityType, 'person'), eq(taggings.entityId, entityId)),
      ),
      circles: liveChildRows(db, personCircles, userId, eq(personCircles.personId, entityId)),
    };
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato da edição de pessoa inválido.';
    const state = readObject(snapshot, message);
    const person = readObject(state.person, message);
    const emails = readObjects(state.emails, message);
    const phones = readObjects(state.phones, message);
    const personLinksRows = readObjects(state.personLinks, message);
    const dates = readObjects(state.dates, message);
    const taggingsRows = readObjects(state.taggings, message);
    const circlesRows = readObjects(state.circles, message);
    for (const table of [personEmails, personPhones, personLinks, personDates]) {
      db.update(table)
        .set(softDelete(now))
        .where(and(eq(table.userId, userId), eq(table.personId, entityId)))
        .run();
    }
    db.update(taggings)
      .set(softDelete(now))
      .where(
        and(
          eq(taggings.userId, userId),
          eq(taggings.entityType, 'person'),
          eq(taggings.entityId, entityId),
        ),
      )
      .run();
    db.update(personCircles)
      .set(softDelete(now))
      .where(and(eq(personCircles.userId, userId), eq(personCircles.personId, entityId)))
      .run();
    writeRow(db, people, person, now);
    for (const row of emails) {
      writeRow(db, personEmails, row, now);
    }
    for (const row of phones) {
      writeRow(db, personPhones, row, now);
    }
    for (const row of personLinksRows) {
      writeRow(db, personLinks, row, now);
    }
    for (const row of dates) {
      writeRow(db, personDates, row, now);
    }
    for (const row of taggingsRows) {
      writeRow(db, taggings, row, now);
    }
    for (const row of circlesRows) {
      writeRow(db, personCircles, row, now);
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(people).where(eq(people.id, entityId)).get();
    core.syncSearch(userId, 'person', entityId, row === undefined ? null : toJsonObject(row));
  },
};

export function circleDeleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  circleId: string,
): JsonObject | null {
  const circle = db
    .select()
    .from(circles)
    .where(and(eq(circles.userId, userId), eq(circles.id, circleId)))
    .get();
  if (circle === undefined) {
    return null;
  }
  return {
    circle: toJsonObject(circle),
    associations: liveChildRows(db, personCircles, userId, eq(personCircles.circleId, circleId)),
  };
}

export const circleDeleteUndo: UndoHandler = {
  type: CIRCLE_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return circleDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de círculo inválido.';
    const state = readObject(snapshot, message);
    writeRow(db, circles, readObject(state.circle, message), now);
    for (const row of readObjects(state.associations, message)) {
      writeRow(db, personCircles, row, now);
    }
  },
};

interface ImportBatchState {
  readonly batch: JsonObject;
  readonly people: readonly { readonly id: string; readonly state: PersonState }[];
}

function readImportBatchState(snapshot: JsonObject): ImportBatchState {
  const message = 'Retrato da importação de contatos inválido.';
  const batch = readObject(snapshot.batch, message);
  if (!Array.isArray(snapshot.people)) {
    throw new ValidationError(message);
  }
  return {
    batch,
    people: snapshot.people.map((item) => {
      const entry = readObject(item, message);
      const id = readRowId(entry, message);
      return { id, state: readPersonState(entry.state, message) };
    }),
  };
}

export function personImportBatchSnapshot(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
): JsonObject | null {
  const batch = db
    .select()
    .from(personImportBatches)
    .where(and(eq(personImportBatches.userId, userId), eq(personImportBatches.id, batchId)))
    .get();
  if (batch === undefined) {
    return null;
  }
  const rows = db
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.importBatchId, batchId)))
    .orderBy(asc(people.createdAt), asc(people.id))
    .all();
  return {
    batch: toJsonObject(batch),
    people: rows.map((row) => ({ id: row.id, state: personDeleteSnapshot(db, userId, row.id) })),
  };
}

export const personImportBatchUndo: UndoHandler = {
  type: PERSON_IMPORT_BATCH_TYPE,
  snapshot(db, userId, entityId) {
    return personImportBatchSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const state = readImportBatchState(snapshot);
    writeRow(db, personImportBatches, state.batch, now);
    for (const item of state.people) {
      restorePersonState(db, userId, item.state, now);
    }
  },
  resync(db, userId, _entityId, snapshot, core) {
    const state = readImportBatchState(snapshot);
    for (const item of state.people) {
      const row = db.select().from(people).where(eq(people.id, item.id)).get();
      core.syncSearch(
        row?.userId ?? userId,
        'person',
        item.id,
        row === undefined ? null : toJsonObject(row),
      );
    }
  },
};

export const personImportUndo: UndoHandler = {
  ...personImportBatchUndo,
  type: PERSON_IMPORT_UNDO_TYPE,
};

function taggingSnapshot(db: CupulaDatabase, entityId: string): JsonObject | null {
  const row = db
    .select({ entityType: taggings.entityType })
    .from(taggings)
    .where(eq(taggings.entityId, entityId))
    .orderBy(asc(taggings.createdAt), asc(taggings.id))
    .get();
  if (row === undefined) {
    return null;
  }
  const live = db
    .select({ tagId: taggings.tagId })
    .from(taggings)
    .where(
      and(
        eq(taggings.entityType, row.entityType),
        eq(taggings.entityId, entityId),
        isNull(taggings.deletedAt),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  return { entityType: row.entityType, entityId, tagIds: live.map((item) => item.tagId) };
}

function readTagIds(value: unknown, message: string): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value.map((item: unknown) => {
    if (typeof item !== 'string') {
      throw new ValidationError(message);
    }
    return item;
  });
}

export const taggingUndo: UndoHandler = {
  type: TAGGING_TYPE,
  snapshot(db, _userId, entityId) {
    return taggingSnapshot(db, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const message = 'Retrato das tags inválido.';
    const entityType = requiredString(snapshot.entityType, message);
    const tagIds = readTagIds(snapshot.tagIds, message);
    const wanted = new Set(tagIds);
    const rows = db
      .select()
      .from(taggings)
      .where(and(eq(taggings.entityType, entityType), eq(taggings.entityId, entityId)))
      .all();
    const kept = new Set<string>();
    for (const tagId of tagIds) {
      const candidates = rows
        .filter((row) => row.tagId === tagId)
        .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
      const keep = candidates[0];
      if (keep === undefined) {
        const owner = rows[0]?.userId ?? userId;
        db.insert(taggings)
          .values({
            id: newId(),
            userId: owner,
            createdAt: now,
            updatedAt: now,
            tagId,
            entityType,
            entityId,
          })
          .run();
        continue;
      }
      kept.add(keep.id);
      for (const row of candidates) {
        const deletedAt = row.id === keep.id ? null : (row.deletedAt ?? now);
        if (row.deletedAt !== deletedAt) {
          db.update(taggings)
            .set({ deletedAt, updatedAt: now })
            .where(eq(taggings.id, row.id))
            .run();
        }
      }
    }
    for (const row of rows) {
      if (kept.has(row.id) || wanted.has(row.tagId)) {
        continue;
      }
      if (row.deletedAt === null) {
        db.update(taggings)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(taggings.id, row.id))
          .run();
      }
    }
  },
};

export const JOURNAL_STAR_TYPE = 'journal_star';

function liveJournalDay(
  db: CupulaDatabase,
  userId: string,
  day: string,
): typeof journalDays.$inferSelect | undefined {
  return db
    .select()
    .from(journalDays)
    .where(
      and(eq(journalDays.userId, userId), eq(journalDays.day, day), isNull(journalDays.deletedAt)),
    )
    .get();
}

function softDeleteJournalDay(db: CupulaDatabase, userId: string, day: string, now: number): void {
  db.update(journalDays)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(eq(journalDays.userId, userId), eq(journalDays.day, day), isNull(journalDays.deletedAt)),
    )
    .run();
}

export function journalStarSnapshot(
  db: CupulaDatabase,
  userId: string,
  day: string,
): JsonObject | null {
  const row = liveJournalDay(db, userId, day);
  return { day, row: row === undefined ? null : toJsonObject(row) };
}

export const journalStarUndo: UndoHandler = {
  type: JOURNAL_STAR_TYPE,
  snapshot(db, userId, day) {
    return journalStarSnapshot(db, userId, day);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const message = 'Retrato da estrela do diário inválido.';
    const day = requiredString(snapshot.day, message);
    const row = readObjectOrNull(snapshot.row, message);
    if (row === null) {
      softDeleteJournalDay(db, userId, day, now);
      return;
    }
    writeRow(db, journalDays, row, now);
  },
};

export const REVIEW_SKIP_TYPE = 'review_skip';

function liveWeeklyReview(
  db: CupulaDatabase,
  userId: string,
  weekStart: string,
): typeof weeklyReviews.$inferSelect | undefined {
  return db
    .select()
    .from(weeklyReviews)
    .where(
      and(
        eq(weeklyReviews.userId, userId),
        eq(weeklyReviews.weekStart, weekStart),
        isNull(weeklyReviews.deletedAt),
      ),
    )
    .get();
}

function softDeleteWeeklyReview(
  db: CupulaDatabase,
  userId: string,
  weekStart: string,
  now: number,
): void {
  db.update(weeklyReviews)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        eq(weeklyReviews.userId, userId),
        eq(weeklyReviews.weekStart, weekStart),
        isNull(weeklyReviews.deletedAt),
      ),
    )
    .run();
}

export function reviewSkipSnapshot(
  db: CupulaDatabase,
  userId: string,
  weekStart: string,
): JsonObject | null {
  const review = liveWeeklyReview(db, userId, weekStart);
  return { weekStart, review: review === undefined ? null : toJsonObject(review) };
}

export const reviewSkipUndo: UndoHandler = {
  type: REVIEW_SKIP_TYPE,
  snapshot(db, userId, weekStart) {
    return reviewSkipSnapshot(db, userId, weekStart);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const message = 'Retrato do pulo da revisão inválido.';
    const weekStart = requiredString(snapshot.weekStart, message);
    const review = readObjectOrNull(snapshot.review, message);
    if (review === null) {
      softDeleteWeeklyReview(db, userId, weekStart, now);
      return;
    }
    writeRow(db, weeklyReviews, review, now);
  },
};

export const REVIEW_COMPLETE_TYPE = 'review_complete';

function liveFocusRows(
  db: CupulaDatabase,
  userId: string,
  weekStarts: readonly string[],
): JsonObject[] {
  if (weekStarts.length === 0) {
    return [];
  }
  return db
    .select()
    .from(taskFocus)
    .where(
      and(
        eq(taskFocus.userId, userId),
        inArray(taskFocus.weekStart, [...weekStarts]),
        isNull(taskFocus.deletedAt),
      ),
    )
    .orderBy(asc(taskFocus.createdAt), asc(taskFocus.id))
    .all()
    .map(toJsonObject);
}

function reviewNoteState(db: CupulaDatabase, userId: string, pageId: string): JsonObject | null {
  const page = db
    .select()
    .from(pages)
    .where(and(eq(pages.userId, userId), eq(pages.id, pageId), isNull(pages.deletedAt)))
    .get();
  if (page === undefined) {
    return null;
  }
  const content = db
    .select()
    .from(pageContents)
    .where(
      and(
        eq(pageContents.userId, userId),
        eq(pageContents.pageId, pageId),
        isNull(pageContents.deletedAt),
      ),
    )
    .get();
  return {
    page: toJsonObject(page),
    content: content === undefined ? null : toJsonObject(content),
  };
}

export function reviewCompleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  weekStart: string,
): JsonObject | null {
  const review = liveWeeklyReview(db, userId, weekStart);
  const pageId = review?.pageId ?? null;
  const weekStarts = [weekStart, addDays(weekStart, 7)];
  return {
    weekStart,
    review: review === undefined ? null : toJsonObject(review),
    note: pageId === null ? null : reviewNoteState(db, userId, pageId),
    focus: { weekStarts, rows: liveFocusRows(db, userId, weekStarts) },
  };
}

function readStringList(value: unknown, message: string): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value.map((item) => requiredString(item, message));
}

function softDeleteFocusRow(db: CupulaDatabase, focusId: string, now: number): void {
  db.update(taskFocus)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(taskFocus.id, focusId), isNull(taskFocus.deletedAt)))
    .run();
}

function restoreReviewFocus(
  db: CupulaDatabase,
  userId: string,
  value: unknown,
  now: number,
  message: string,
): void {
  const focus = readObject(value, message);
  const weekStarts = readStringList(focus.weekStarts, message);
  const rows = readObjectsIfPresent(focus.rows, message);
  const keep = new Set(rows.map((row) => readRowId(row, message)));
  for (const row of liveFocusRows(db, userId, weekStarts)) {
    const id = readRowId(row, message);
    if (!keep.has(id)) {
      softDeleteFocusRow(db, id, now);
    }
  }
  for (const row of rows) {
    writeRow(db, taskFocus, row, now);
  }
}

export const reviewCompleteUndo: UndoHandler = {
  type: REVIEW_COMPLETE_TYPE,
  snapshot(db, userId, weekStart) {
    return reviewCompleteSnapshot(db, userId, weekStart);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const message = 'Retrato da revisão concluída inválido.';
    const weekStart = requiredString(snapshot.weekStart, message);
    const review = readObjectOrNull(snapshot.review, message);
    const note = readObjectOrNull(snapshot.note, message);
    const current = liveWeeklyReview(db, userId, weekStart);
    const currentPageId = current?.pageId ?? null;
    if (review === null) {
      softDeleteWeeklyReview(db, userId, weekStart, now);
    } else {
      writeRow(db, weeklyReviews, review, now);
    }
    if (note === null) {
      if (currentPageId !== null) {
        db.update(pages)
          .set({ deletedAt: now, updatedAt: now })
          .where(and(eq(pages.id, currentPageId), isNull(pages.deletedAt)))
          .run();
      }
    } else {
      writeRow(db, pages, readObject(note.page, message), now);
      const content = readObjectOrNull(note.content, message);
      if (content !== null) {
        writeRow(db, pageContents, content, now);
      }
    }
    restoreReviewFocus(db, userId, snapshot.focus, now, message);
  },
};

export const TASK_FOCUS_TYPE = 'task_focus';
export const TASK_UNFOCUS_TYPE = 'task_unfocus';

export function focusSnapshot(
  db: CupulaDatabase,
  userId: string,
  focusId: string,
): JsonObject | null {
  const row = db
    .select()
    .from(taskFocus)
    .where(and(eq(taskFocus.id, focusId), eq(taskFocus.userId, userId)))
    .get();
  return row === undefined ? null : { focus: toJsonObject(row) };
}

export const taskUnfocusUndo: UndoHandler = {
  type: TASK_UNFOCUS_TYPE,
  snapshot(db, userId, focusId) {
    return focusSnapshot(db, userId, focusId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato do foco da semana inválido.';
    writeRow(db, taskFocus, readObject(snapshot.focus, message), now);
  },
};

export const journalDayEntity: EntityDefinition = {
  type: 'journal_day',
  table: journalDays,
  linkable: false,
  undoable: true,
};

export const weeklyReviewEntity: EntityDefinition = {
  type: 'weekly_review',
  table: weeklyReviews,
  linkable: false,
  undoable: true,
};

export const mcpApprovalEntity: EntityDefinition = {
  type: 'mcp_approval',
  table: mcpApprovals,
  linkable: false,
  undoable: false,
};

export const taskFocusEntity: EntityDefinition = {
  type: 'task_focus',
  table: taskFocus,
  linkable: false,
  undoable: true,
};

export const UNDO_STALE_MESSAGE =
  'Este item foi alterado depois; desfaça primeiro a alteração mais recente.';

function requiredString(value: unknown, message: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(message);
  }
  return value;
}

function conflict(): never {
  throw new ConflictError(UNDO_STALE_MESSAGE);
}

function liveCupolaRole(
  db: CupulaDatabase,
  cupolaId: string,
  userId: string,
): CupolaRole | undefined {
  const cupola = db.select().from(cupolas).where(eq(cupolas.id, cupolaId)).get();
  if (cupola === undefined || cupola.deletedAt !== null) {
    return undefined;
  }
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  return cupola.isPersonal && cupola.userId === userId ? 'owner' : undefined;
}

function assertLiveRole(
  db: CupulaDatabase,
  userId: string,
  cupolaId: string,
  minimum: CupolaRole,
): void {
  const role = liveCupolaRole(db, cupolaId, userId);
  if (role === undefined || ROLE_RANK[role] < ROLE_RANK[minimum]) {
    conflict();
  }
}

function liveProjectCupola(
  db: CupulaDatabase,
  projectId: string,
  userId: string,
  minimum: CupolaRole,
): void {
  const project = db
    .select({ cupolaId: projects.cupolaId, deletedAt: projects.deletedAt })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();
  if (project === undefined || project.deletedAt !== null) {
    conflict();
  }
  assertLiveRole(db, userId, project.cupolaId, minimum);
}

function assertTaskDestination(db: CupulaDatabase, link: JsonObject, projectId: string): void {
  const message = 'Retrato da exclusão inválido.';
  const row = db
    .select({
      projectId: tasks.projectId,
      milestoneId: tasks.milestoneId,
      deletedAt: tasks.deletedAt,
    })
    .from(tasks)
    .where(eq(tasks.id, readRowId(link, message)))
    .get();
  if (row === undefined || row.deletedAt !== null) {
    conflict();
  }
  if (row.projectId !== null && row.projectId !== projectId) {
    conflict();
  }
}

function assertTravelTripAccess(
  db: CupulaDatabase,
  tripId: string,
  userId: string,
  minimum: CupolaRole,
): void {
  const trip = db
    .select({
      cupolaId: travelTrips.cupolaId,
      userId: travelTrips.userId,
      deletedAt: travelTrips.deletedAt,
    })
    .from(travelTrips)
    .where(eq(travelTrips.id, tripId))
    .get();
  if (trip === undefined || trip.deletedAt !== null) {
    conflict();
  }
  if (trip.cupolaId === null) {
    if (trip.userId !== userId) {
      conflict();
    }
    return;
  }
  assertLiveRole(db, userId, trip.cupolaId, minimum);
}

function assertDreamScopeAccess(
  db: CupulaDatabase,
  userId: string,
  ownerId: string,
  cupolaId: string | null,
  minimum: CupolaRole,
): void {
  if (cupolaId === null) {
    if (ownerId !== userId) {
      conflict();
    }
    return;
  }
  assertLiveRole(db, userId, cupolaId, minimum);
}

function assertTravelPageFree(db: CupulaDatabase, tripId: string, pageId: string | null): void {
  if (pageId === null) {
    return;
  }
  const page = db
    .select({ id: pages.id, deletedAt: pages.deletedAt })
    .from(pages)
    .where(eq(pages.id, pageId))
    .get();
  if (page === undefined || page.deletedAt !== null) {
    conflict();
  }
  const others = db
    .select({ id: travelTrips.id })
    .from(travelTrips)
    .where(and(eq(travelTrips.pageId, pageId), isNull(travelTrips.deletedAt)))
    .all();
  if (others.some((row) => row.id !== tripId)) {
    conflict();
  }
}

function snapshotReservationOfFile(
  db: CupulaDatabase,
  fileId: string,
  snapshot: JsonObject,
): string | null {
  const live = db
    .select({ entityId: attachments.entityId })
    .from(attachments)
    .where(
      and(
        eq(attachments.fileId, fileId),
        eq(attachments.entityType, 'travel_reservation'),
        isNull(attachments.deletedAt),
      ),
    )
    .get();
  if (live !== undefined) {
    return live.entityId;
  }
  const rows = snapshot.attachments;
  if (!Array.isArray(rows)) {
    return null;
  }
  for (const entry of rows) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      continue;
    }
    const entityId = entry['entityId'];
    if (typeof entityId === 'string') {
      return entityId;
    }
  }
  return null;
}

function assertTravelFilesFree(
  db: CupulaDatabase,
  tripId: string,
  photoId: string,
  fileId: string | null,
): void {
  if (fileId === null) {
    return;
  }
  const photos = db
    .select({ id: travelPhotos.id })
    .from(travelPhotos)
    .where(and(eq(travelPhotos.fileId, fileId), isNull(travelPhotos.deletedAt)))
    .all();
  if (photos.some((row) => row.id !== photoId)) {
    conflict();
  }
  const covers = db
    .select({ id: travelTrips.id })
    .from(travelTrips)
    .where(and(eq(travelTrips.coverFileId, fileId), isNull(travelTrips.deletedAt)))
    .all();
  if (covers.some((row) => row.id !== tripId)) {
    conflict();
  }
}

export function assertUndoDestination(
  db: CupulaDatabase,
  userId: string,
  entityType: string,
  entityId: string,
  snapshot: JsonObject,
): void {
  const projectMessage = 'Retrato da exclusão de projeto inválido.';
  const milestoneMessage = 'Retrato da exclusão de marco inválido.';
  switch (entityType) {
    case GOAL_DELETE_TYPE: {
      const message = 'Retrato da exclusão de meta inválido.';
      const state = readTargetDeleteState(snapshot, message);
      if (requiredString(state.row.userId, message) !== userId) {
        conflict();
      }
      const goalId = readRowId(state.row, message);
      for (const link of state.dreamLinks) {
        if (
          readNullableString(link.targetType) !== 'goal' ||
          readNullableString(link.targetId) !== goalId
        ) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_PLACE_DELETE_TYPE: {
      const message = 'Retrato da exclusão de lugar inválido.';
      const state = readTargetDeleteState(snapshot, message);
      if (requiredString(state.row.userId, message) !== userId) {
        conflict();
      }
      const placeId = readRowId(state.row, message);
      for (const link of state.dreamLinks) {
        if (
          readNullableString(link.targetType) !== 'travel_place' ||
          readNullableString(link.targetId) !== placeId
        ) {
          conflict();
        }
      }
      return;
    }
    case PROJECT_DELETE_TYPE: {
      const project = readObject(snapshot.project, projectMessage);
      const projectId = readRowId(project, projectMessage);
      const cupolaId = requiredString(project.cupolaId, projectMessage);
      assertLiveRole(db, userId, cupolaId, 'owner');
      const statuses = db
        .select()
        .from(projectStatuses)
        .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
        .all();
      const statusId = readNullableString(project.statusId);
      if (
        !statuses.some((status) => status.id === statusId) &&
        defaultStatusFor(statuses) === null
      ) {
        conflict();
      }
      const note = readObjectOrNull(snapshot.note, projectMessage);
      if (note !== null && readNullableString(note.cupolaId) !== cupolaId) {
        conflict();
      }
      for (const milestone of readObjects(snapshot.milestones, projectMessage)) {
        if (readNullableString(milestone.projectId) !== projectId) {
          conflict();
        }
      }
      for (const area of readObjects(snapshot.areas, projectMessage)) {
        if (readNullableString(area.projectId) !== projectId) {
          conflict();
        }
      }
      for (const link of readObjects(snapshot.tasks, projectMessage)) {
        if (readNullableString(link.projectId) !== projectId) {
          conflict();
        }
        assertTaskDestination(db, link, projectId);
      }
      return;
    }
    case PROJECT_NOTE_TYPE: {
      const project = readObject(snapshot.project, 'Retrato da nota do projeto inválido.');
      const cupolaId = requiredString(project.cupolaId, 'Retrato da nota do projeto inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      const current = db
        .select({ deletedAt: projects.deletedAt })
        .from(projects)
        .where(eq(projects.id, readRowId(project, 'Retrato da nota do projeto inválido.')))
        .get();
      if (current === undefined || current.deletedAt !== null) {
        conflict();
      }
      for (const note of readObjects(snapshot.notes, 'Retrato da nota do projeto inválido.')) {
        const noteCupola = readNullableString(note.cupolaId);
        if (noteCupola !== null && noteCupola !== cupolaId) {
          conflict();
        }
      }
      return;
    }
    case PROJECT_AREA_TYPE:
      liveProjectCupola(db, entityId, userId, 'viewer');
      return;
    case PROJECT_STATUS_DELETE_TYPE: {
      const status = readObject(snapshot.status, 'Retrato da exclusão de status inválido.');
      const cupolaId = requiredString(status.cupolaId, 'Retrato da exclusão de status inválido.');
      assertLiveRole(db, userId, cupolaId, 'owner');
      return;
    }
    case PROJECT_MILESTONE_DELETE_TYPE: {
      const milestone = readObject(snapshot.milestone, milestoneMessage);
      const milestoneId = readRowId(milestone, milestoneMessage);
      const projectId = requiredString(milestone.projectId, milestoneMessage);
      liveProjectCupola(db, projectId, userId, 'editor');
      for (const link of readObjects(snapshot.tasks, milestoneMessage)) {
        if (readNullableString(link.milestoneId) !== milestoneId) {
          conflict();
        }
        const row = db
          .select({
            projectId: tasks.projectId,
            milestoneId: tasks.milestoneId,
            deletedAt: tasks.deletedAt,
          })
          .from(tasks)
          .where(eq(tasks.id, readRowId(link, milestoneMessage)))
          .get();
        if (
          row === undefined ||
          row.deletedAt !== null ||
          row.projectId !== projectId ||
          (row.milestoneId !== null && row.milestoneId !== milestoneId)
        ) {
          conflict();
        }
      }
      return;
    }
    case CUPOLA_DELETE_TYPE: {
      const cupola = readObject(snapshot.cupola, 'Retrato da exclusão de cúpula inválido.');
      if (requiredString(cupola.userId, 'Retrato da exclusão de cúpula inválido.') !== userId) {
        conflict();
      }
      return;
    }
    case CUPOLA_MEMBER_REMOVE_TYPE: {
      const membership = readObject(snapshot.membership, 'Retrato da remoção de membro inválido.');
      const cupolaId = requiredString(
        membership.cupolaId,
        'Retrato da remoção de membro inválido.',
      );
      assertLiveRole(db, userId, cupolaId, 'owner');
      return;
    }
    case 'person': {
      if (snapshot['person'] === undefined) {
        return;
      }
      const message = 'Retrato da edição de pessoa inválido.';
      const state = readObject(snapshot, message);
      assertPersonDestination(
        db,
        userId,
        {
          person: readObject(state.person, message),
          emails: readObjects(state.emails, message),
          phones: readObjects(state.phones, message),
          personLinks: readObjects(state.personLinks, message),
          dates: readObjects(state.dates, message),
          taggings: readObjects(state.taggings, message),
          circles: readObjects(state.circles, message),
          interactions: [],
          eventPeople: [],
          taskPeople: [],
          mentions: [],
          photo: null,
        },
        message,
      );
      return;
    }
    case PERSON_DELETE_TYPE: {
      const message = 'Retrato da exclusão de pessoa inválido.';
      assertPersonDestination(db, userId, readPersonState(snapshot, message), message);
      return;
    }
    case PERSON_IMPORT_BATCH_TYPE:
    case PERSON_IMPORT_UNDO_TYPE: {
      const message = 'Retrato da importação de contatos inválido.';
      const state = readImportBatchState(snapshot);
      if (requiredString(state.batch.userId, message) !== userId) {
        conflict();
      }
      for (const item of state.people) {
        assertPersonDestination(db, userId, item.state, message);
      }
      return;
    }
    case PERSON_PHOTO_TYPE: {
      const message = 'Retrato da foto da pessoa inválido.';
      const state = readObject(snapshot, message);
      const person = readObject(state.person, message);
      if (requiredString(person.userId, message) !== userId) {
        conflict();
      }
      const photo = readObjectOrNull(state.photo, message);
      if (photo !== null && requiredString(photo.userId, message) !== userId) {
        conflict();
      }
      return;
    }
    case CIRCLE_DELETE_TYPE: {
      const message = 'Retrato da exclusão de círculo inválido.';
      const state = readObject(snapshot, message);
      const circle = readObject(state.circle, message);
      const circleId = readRowId(circle, message);
      if (requiredString(circle.userId, message) !== userId) {
        conflict();
      }
      for (const row of readObjects(state.associations, message)) {
        if (
          requiredString(row.userId, message) !== userId ||
          readNullableString(row.circleId) !== circleId
        ) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_TRIP_DELETE_TYPE: {
      const message = 'Retrato da exclusão de viagem inválido.';
      const state = readTravelTripDeleteState(snapshot);
      const trip = state.trip;
      const tripId = readRowId(trip, message);
      const cupolaId = readNullableString(trip.cupolaId);
      if (cupolaId === null) {
        if (readNullableString(trip.userId) !== userId) {
          conflict();
        }
      } else {
        assertLiveRole(db, userId, cupolaId, 'owner');
      }
      const current = db
        .select({ deletedAt: travelTrips.deletedAt })
        .from(travelTrips)
        .where(eq(travelTrips.id, tripId))
        .get();
      if (current === undefined || current.deletedAt === null) {
        conflict();
      }
      assertTravelPageFree(db, tripId, readNullableString(trip.pageId));
      if (state.page !== null) {
        const pageId = readRowId(state.page, message);
        const live = db
          .select({
            cupolaId: pages.cupolaId,
            parentId: pages.parentId,
            deletedAt: pages.deletedAt,
          })
          .from(pages)
          .where(eq(pages.id, pageId))
          .get();
        if (live === undefined || live.deletedAt !== null) {
          conflict();
        }
        if (live.cupolaId !== null || live.parentId !== null) {
          conflict();
        }
      }
      for (const expense of state.expenses) {
        const expenseId = readRowId(expense, message);
        const transactionId = readNullableString(expense.transactionId);
        if (transactionId === null) {
          continue;
        }
        const transaction = db
          .select({
            travelExpenseId: financeTransactions.travelExpenseId,
            deletedAt: financeTransactions.deletedAt,
          })
          .from(financeTransactions)
          .where(eq(financeTransactions.id, transactionId))
          .get();
        if (
          transaction === undefined ||
          (transaction.deletedAt === null && transaction.travelExpenseId !== expenseId)
        ) {
          conflict();
        }
      }
      for (const photo of state.photos) {
        assertTravelFilesFree(
          db,
          tripId,
          readRowId(photo, message),
          readNullableString(photo.fileId),
        );
      }
      for (const place of state.places) {
        const placeId = readRowId(place, message);
        const live = db
          .select({ tripId: travelPlaces.tripId })
          .from(travelPlaces)
          .where(eq(travelPlaces.id, placeId))
          .get();
        if (live !== undefined && live.tripId !== null && live.tripId !== tripId) {
          conflict();
        }
      }
      for (const row of [
        ...state.stops,
        ...state.itineraryItems,
        ...state.reservations,
        ...state.expenses,
        ...state.budgets,
        ...state.checklists,
        ...state.companions,
      ]) {
        if (readNullableString(row.tripId) !== tripId) {
          conflict();
        }
      }
      for (const row of state.taggings) {
        if (
          readNullableString(row.entityType) !== 'travel_trip' ||
          readNullableString(row.entityId) !== tripId
        ) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_EXPENSE_TYPE:
    case TRAVEL_EXPENSE_DELETE_TYPE: {
      const state = readTravelExpenseState(snapshot);
      const expense = state.expense;
      if (expense === null) {
        return;
      }
      const message = 'Retrato do gasto de viagem inválido.';
      const expenseId = readRowId(expense, message);
      const tripId = requiredString(expense.tripId, message);
      assertTravelTripAccess(db, tripId, userId, 'editor');
      const transactionId =
        state.transaction === null ? null : readRowId(state.transaction, message);
      if (transactionId !== null) {
        const others = db
          .select({ id: travelExpenses.id })
          .from(travelExpenses)
          .where(
            and(eq(travelExpenses.transactionId, transactionId), isNull(travelExpenses.deletedAt)),
          )
          .all();
        if (others.some((row) => row.id !== expenseId)) {
          conflict();
        }
        const holders = db
          .select({ id: financeTransactions.id })
          .from(financeTransactions)
          .where(
            and(
              eq(financeTransactions.travelExpenseId, expenseId),
              isNull(financeTransactions.deletedAt),
            ),
          )
          .all();
        if (holders.some((row) => row.id !== transactionId)) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_PHOTO_TYPE: {
      const state = readTravelPhotoState(snapshot);
      if (state.photo === null) {
        return;
      }
      const message = 'Retrato da foto da viagem inválido.';
      const photoId = readRowId(state.photo, message);
      const tripId = requiredString(state.photo.tripId, message);
      assertTravelTripAccess(db, tripId, userId, 'editor');
      assertTravelFilesFree(db, tripId, photoId, readNullableString(state.photo.fileId));
      return;
    }
    case TRAVEL_CHECKLIST_APPLY_TYPE: {
      const state = readTravelChecklistState(snapshot);
      if (state.checklist === null) {
        return;
      }
      const message = 'Retrato da checklist da viagem inválido.';
      const tripId = requiredString(state.checklist.tripId, message);
      assertTravelTripAccess(db, tripId, userId, 'editor');
      const checklistId = readRowId(state.checklist, message);
      for (const item of state.items) {
        if (readNullableString(item.checklistId) !== checklistId) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_CHECKLIST_TEMPLATE_TYPE: {
      const state = readTravelChecklistTemplateState(snapshot);
      if (state.template === null) {
        return;
      }
      const message = 'Retrato do modelo de checklist inválido.';
      const templateId = readRowId(state.template, message);
      if (requiredString(state.template.userId, message) !== userId) {
        conflict();
      }
      for (const item of state.items) {
        if (readNullableString(item.templateId) !== templateId) {
          conflict();
        }
      }
      return;
    }
    case TRAVEL_ITINERARY_MOVE_TYPE: {
      const state = readTravelItineraryMoveState(snapshot);
      assertTravelTripAccess(db, state.tripId, userId, 'editor');
      for (const item of state.items) {
        const row = db
          .select({
            tripId: travelItineraryItems.tripId,
            deletedAt: travelItineraryItems.deletedAt,
          })
          .from(travelItineraryItems)
          .where(eq(travelItineraryItems.id, item.id))
          .get();
        if (row === undefined || row.deletedAt !== null || row.tripId !== state.tripId) {
          conflict();
        }
      }
      return;
    }
    case DREAM_DELETE_TYPE: {
      const message = 'Retrato do sonho inválido.';
      const dream = readObject(snapshot.dream, message);
      const dreamId = readRowId(dream, message);
      if (dreamId !== entityId) {
        conflict();
      }
      assertDreamScopeAccess(
        db,
        userId,
        requiredString(dream.userId, message),
        readNullableString(dream.cupolaId),
        'editor',
      );
      for (const item of readObjectsIfPresent(snapshot.items, message)) {
        if (readNullableString(item.dreamId) !== dreamId) {
          conflict();
        }
      }
      for (const link of readObjectsIfPresent(snapshot.links, message)) {
        if (readNullableString(link.dreamId) !== dreamId) {
          conflict();
        }
      }
      for (const mention of readObjectsIfPresent(snapshot.mentions, message)) {
        if (
          readNullableString(mention.targetType) !== 'dream' ||
          readNullableString(mention.targetId) !== dreamId
        ) {
          conflict();
        }
      }
      return;
    }
    case DREAM_TRANSFORM_TYPE: {
      const message = 'Retrato da transformação do sonho inválido.';
      const dream = readObject(snapshot.dream, message);
      const dreamId = readRowId(dream, message);
      if (dreamId !== entityId) {
        conflict();
      }
      assertDreamScopeAccess(
        db,
        userId,
        requiredString(dream.userId, message),
        readNullableString(dream.cupolaId),
        'editor',
      );
      for (const entry of readObjectsIfPresent(snapshot.entries, message)) {
        const link = readObject(entry.link, message);
        if (readNullableString(link.dreamId) !== dreamId) {
          conflict();
        }
        if (!isDreamTargetType(requiredString(entry.targetType, message))) {
          conflict();
        }
      }
      return;
    }
    case DREAM_BOARD_DELETE_TYPE: {
      const message = 'Retrato do quadro inválido.';
      const board = readObject(snapshot.board, message);
      if (readRowId(board, message) !== entityId) {
        conflict();
      }
      assertDreamScopeAccess(
        db,
        userId,
        requiredString(board.userId, message),
        readNullableString(board.cupolaId),
        'owner',
      );
      for (const item of readObjectsIfPresent(snapshot.items, message)) {
        if (readNullableString(item.boardId) !== entityId) {
          conflict();
        }
      }
      const main = readObjectOrNull(snapshot.main, message);
      if (main !== null) {
        if (
          readNullableString(main.userId) !== readNullableString(board.userId) ||
          readNullableString(main.cupolaId) !== readNullableString(board.cupolaId)
        ) {
          conflict();
        }
      }
      return;
    }
    case DREAM_BOARD_LAYOUT_TYPE: {
      const message = 'Retrato do layout do quadro inválido.';
      const boardId = requiredString(snapshot.boardId, message);
      if (boardId !== entityId) {
        conflict();
      }
      const board = db
        .select({
          userId: dreamBoards.userId,
          cupolaId: dreamBoards.cupolaId,
          deletedAt: dreamBoards.deletedAt,
        })
        .from(dreamBoards)
        .where(eq(dreamBoards.id, boardId))
        .get();
      if (board === undefined || board.deletedAt !== null) {
        conflict();
      }
      assertDreamScopeAccess(db, userId, board.userId, board.cupolaId, 'editor');
      for (const item of readObjectsIfPresent(snapshot.items, message)) {
        if (readNullableString(item.boardId) !== boardId) {
          conflict();
        }
      }
      return;
    }
    case 'travel_trip':
      assertTravelTripAccess(db, entityId, userId, 'editor');
      return;
    case 'travel_budget':
      assertTravelTripAccess(
        db,
        requiredString(snapshot.tripId, 'Retrato do orçamento da viagem inválido.'),
        userId,
        'editor',
      );
      return;
    case 'travel_cover': {
      const message = 'Retrato da capa da viagem inválido.';
      const tripId = requiredString(snapshot.tripId, message);
      const coverFileId = readNullableString(snapshot.coverFileId);
      assertTravelTripAccess(db, tripId, userId, 'editor');
      if (coverFileId !== null) {
        const photo = db
          .select({ id: travelPhotos.id })
          .from(travelPhotos)
          .where(
            and(
              eq(travelPhotos.tripId, tripId),
              eq(travelPhotos.fileId, coverFileId),
              isNull(travelPhotos.deletedAt),
            ),
          )
          .get();
        if (photo === undefined) {
          conflict();
        }
      }
      return;
    }
    case 'travel_reservation_file': {
      const message = 'Retrato do anexo da reserva inválido.';
      const reservationId = snapshotReservationOfFile(db, entityId, snapshot);
      if (reservationId === null) {
        conflict();
      }
      const reservation = db
        .select({ tripId: travelReservations.tripId, deletedAt: travelReservations.deletedAt })
        .from(travelReservations)
        .where(eq(travelReservations.id, reservationId))
        .get();
      if (reservation === undefined || reservation.deletedAt !== null) {
        conflict();
      }
      assertTravelTripAccess(db, reservation.tripId, userId, 'editor');
      const holders = db
        .select({ entityId: attachments.entityId })
        .from(attachments)
        .where(
          and(
            eq(attachments.fileId, entityId),
            eq(attachments.entityType, 'travel_reservation'),
            isNull(attachments.deletedAt),
          ),
        )
        .all();
      if (holders.some((row) => row.entityId !== reservationId)) {
        conflict();
      }
      const otherFiles = readObjects(snapshot.attachments, message);
      for (const row of otherFiles) {
        if (readNullableString(row.fileId) !== entityId) {
          conflict();
        }
      }
      return;
    }
    case 'travel_reservation_delete':
    case 'travel_reservation_paid': {
      const message =
        entityType === 'travel_reservation_paid'
          ? 'Retrato do pagamento da reserva inválido.'
          : 'Retrato da exclusão da reserva inválido.';
      const reservation = readObjectOrNull(snapshot.reservation, message);
      if (reservation === null) {
        return;
      }
      assertTravelTripAccess(db, requiredString(reservation.tripId, message), userId, 'editor');
      return;
    }
    case 'project': {
      const cupolaId = requiredString(snapshot.cupolaId, 'Retrato do projeto inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      return;
    }
    case 'project_status': {
      const cupolaId = requiredString(snapshot.cupolaId, 'Retrato do status inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      return;
    }
    case 'project_milestone':
      liveProjectCupola(
        db,
        requiredString(snapshot.projectId, 'Retrato do marco inválido.'),
        userId,
        'editor',
      );
      return;
    case 'project_member_area':
      liveProjectCupola(
        db,
        requiredString(snapshot.projectId, 'Retrato da área do projeto inválido.'),
        userId,
        'viewer',
      );
      return;
    case 'cupola':
      if (requiredString(snapshot.userId, 'Retrato da cúpula inválido.') !== userId) {
        conflict();
      }
      return;
    default:
      return;
  }
}

export function createRegistry(): EntityRegistry {
  const registry = new EntityRegistry();
  registry.register({ type: 'tag', table: tags, linkable: true, undoable: true });
  registry.register({ type: 'life_area', table: lifeAreas, linkable: true, undoable: true });
  registry.register({
    type: 'reminder',
    table: reminders,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({ title: text(row.title), body: '' }),
  });
  registry.register({ type: 'link', table: links, linkable: false, undoable: true });
  registry.register({
    type: 'file',
    table: files,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({
      title: text(row.originalName),
      body: text(row.extractedText).slice(0, NOTE_LIMITS.indexedTextLength),
    }),
    contentColumns: ['extractedText'],
  });
  registry.register({
    type: 'notification',
    table: notifications,
    linkable: false,
    undoable: false,
  });
  registry.register(pageEntity);
  registry.register(noteTemplateEntity);
  registry.register(pageVersionEntity);
  registry.register(noteDbRowEntity);
  registry.register(calendarEntity);
  registry.register(eventEntity);
  registry.register(taskEntity);
  registry.register(routineEntity);
  registry.register(routineStepEntity);
  registry.register(routineCheckEntity);
  registry.register(calendarAccountEntity);
  registry.register(calendarAccountCalendarEntity);
  registry.register(calendarConflictEntity);
  registry.register(calendarMirrorSeriesEntity);
  registry.register(habitEntity);
  registry.register(habitLogEntity);
  registry.register(goalEntity);
  registry.register(goalCheckinEntity);
  registry.register(goalMilestoneEntity);
  registry.register(lifeWheelScoreEntity);
  registry.register(financeAccountEntity);
  registry.register(financeCategoryEntity);
  registry.register(financeTransactionEntity);
  registry.register(financeRecurrenceEntity);
  registry.register(financeBudgetEntity);
  registry.register(financeImportBatchEntity);
  registry.register(cupolaEntity);
  registry.register(cupolaMemberEntity);
  registry.register(projectEntity);
  registry.register(projectStatusEntity);
  registry.register(projectMilestoneEntity);
  registry.register(projectMemberAreaEntity);
  registry.register(personEntity);
  registry.register(circleEntity);
  registry.register(personCircleEntity);
  registry.register(personInteractionEntity);
  registry.register(personDateEntity);
  registry.register(personEmailEntity);
  registry.register(personPhoneEntity);
  registry.register(personLinkEntity);
  registry.register(eventPersonEntity);
  registry.register(taskPersonEntity);
  registry.register(travelTripEntity);
  registry.register(travelReservationEntity);
  registry.register(travelPlaceEntity);
  registry.register(travelStopEntity);
  registry.register(travelItineraryItemEntity);
  registry.register(travelBudgetEntity);
  registry.register(travelRateEntity);
  registry.register(travelChecklistEntity);
  registry.register(travelChecklistItemEntity);
  registry.register(travelChecklistTemplateItemEntity);
  registry.register(travelCompanionEntity);
  registry.register(dreamEntity);
  registry.register(dreamBoardEntity);
  registry.register(dreamBoardItemEntity);
  registry.register(dreamLinkEntity);
  registry.register(journalDayEntity);
  registry.register(weeklyReviewEntity);
  registry.register(taskFocusEntity);
  registry.register(mcpApprovalEntity);
  registry.registerUndoHandler(journalStarUndo);
  registry.registerUndoHandler(reviewSkipUndo);
  registry.registerUndoHandler(reviewCompleteUndo);
  registry.registerUndoHandler(taskUnfocusUndo);
  registry.registerUndoHandler(projectDeleteUndo);
  registry.registerUndoHandler(goalDeleteUndo);
  registry.registerUndoHandler(travelPlaceDeleteUndo);
  registry.registerUndoHandler(projectNoteUndo);
  registry.registerUndoHandler(projectAreaUndo);
  registry.registerUndoHandler(projectStatusDeleteUndo);
  registry.registerUndoHandler(projectMilestoneDeleteUndo);
  registry.registerUndoHandler(cupolaDeleteUndo);
  registry.registerUndoHandler(lifeAreaOrderUndo);
  registry.registerUndoHandler(personDeleteUndo);
  registry.registerUndoHandler(personImportBatchUndo);
  registry.registerUndoHandler(personImportUndo);
  registry.registerUndoHandler(personPhotoUndo);
  registry.registerUndoHandler(personContactUndo);
  registry.registerUndoHandler(personCadenceUndo);
  registry.registerUndoHandler(circleDeleteUndo);
  registry.registerUndoHandler(taggingUndo);
  registry.registerUndoHandler(travelTripDeleteUndo);
  registry.registerUndoHandler(travelExpenseUndo);
  registry.registerUndoHandler(travelExpenseDeleteUndo);
  registry.registerUndoHandler(travelPhotoUndo);
  registry.registerUndoHandler(travelChecklistApplyUndo);
  registry.registerUndoHandler(travelChecklistTemplateUndo);
  registry.registerUndoHandler(travelItineraryMoveUndo);
  registry.registerUndoHandler(dreamDeleteUndo);
  registry.registerUndoHandler(dreamBoardDeleteUndo);
  registry.registerUndoHandler(dreamBoardLayoutUndo);
  registry.registerUndoHandler(dreamTransformUndo);
  return registry;
}
