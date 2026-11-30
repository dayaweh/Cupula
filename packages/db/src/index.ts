export * from './schema/index.ts';
export * as schema from './schema/index.ts';

export { DatabaseKeyError, openDatabase, UnencryptedMemoryDatabaseError } from './open.ts';
export type {
  CupulaDatabase,
  DatabaseHandle,
  DatabaseKeyErrorReason,
  OpenDatabaseOptions,
  SqliteDatabase,
} from './open.ts';

export { hasPendingMigrations, migrate } from './migrate.ts';
export { backupDatabase, BackupDestinationExistsError, verifyDatabaseFile } from './backup.ts';
export type { VerifyResult } from './backup.ts';
export { isId, newId } from './id.ts';
export { PERSONAL_CUPOLA_NAME, seedPersonalCupola } from './projects-seed.ts';
export { DEFAULT_CIRCLES, ensureDefaultCircles, insertDefaultCircles } from './people-seed.ts';
export { DEFAULT_TRAVEL_CHECKLISTS, ensureTravelChecklistTemplates } from './travel-seed.ts';
export { emailKey, personNameKey, phoneDigits } from './person-keys.ts';
export { notDeleted, restore, scoped, softDelete, touch } from './scope.ts';
export { searchIndex } from './search.ts';
export { tagNameKey } from './tag-name.ts';
export type { SearchDocument, SearchHit, SearchQuery, SearchRef } from './search.ts';
export {
  DreamImportError,
  DREAM_IMPORT_TABLES,
  dumpTable,
  listTables,
  loadTable,
  recalculateTravelChecklistCounts,
  settleDreamImport,
  settleTodayImport,
  UnknownTableError,
} from './export.ts';
export type { SqlValue, TableRow, TodayImportSettlement } from './export.ts';
