export { createCupula, LAST_SEEN_WRITE_INTERVAL_MS, SESSION_TTL_MS, Vault } from './vault.ts';
export type {
  AuthenticatedSession,
  AuthenticateOptions,
  CupulaOptions,
  ImportResult,
  SessionGrant,
  SessionMeta,
  SettingsUpdate,
} from './vault.ts';
export { validateBackupDir } from './backup-dir.ts';
export type { PathPlatform } from './backup-dir.ts';

export { silentLogger, systemCtx, userCtx } from './ctx.ts';
export type { Actor, Clock, Ctx, Logger } from './ctx.ts';

export {
  AUTH_FAILED_MESSAGE,
  ConflictError,
  DomainError,
  ForbiddenError,
  IntegrityError,
  InvalidStateError,
  LockedError,
  NotFoundError,
  PayloadTooLargeError,
  RateLimitedError,
  sanitizeError,
  SealedError,
  UnauthorizedError,
  ValidationError,
} from './errors.ts';

export { Core } from './core.ts';
export type { CoreOptions, MutationSpec } from './core.ts';
export { EntityRegistry } from './registry.ts';
export type { EntityDefinition, EntityTable, SearchDoc } from './registry.ts';
export { createRegistry } from './entities.ts';

export { GoogleApiError } from './google/errors.ts';
export {
  defaultRecurrenceLimits,
  expandSeries,
  nextAfter,
  parseAndCanonicalize,
  splitRule,
} from './recurrence.ts';
export type {
  Occurrence,
  RecurrenceLimits,
  RecurrenceRange,
  SeriesException,
  SeriesInput,
  SplitAnchor,
  SplitRuleResult,
} from './recurrence.ts';

export {
  addDays,
  allDayRange,
  assertSupportedTimeZone,
  DEFAULT_TIME_ZONE,
  dayStartMs,
  dayTimeToWallClock,
  daysBetween,
  formatDay,
  instantAtWallClock,
  isSupportedTimeZone,
  parseDay,
  resolveTimeZone,
  toZonedParts,
  wallClockAt,
  wallClockDay,
  weekdayName,
  weekdayOfDay,
  zonedDateTimeToInstant,
  zoneOffsetMs,
} from './calendar-time.ts';
export type { ZonedParts } from './calendar-time.ts';

export { DEFAULT_TICK_INTERVAL_MS, Scheduler, STALE_JOB_MS } from './scheduler.ts';
export type { JobHandler, JobOutcome, JobRun, TickResult } from './scheduler.ts';

export { THROTTLE_BASE_MS, THROTTLE_MAX_MS, THROTTLE_THRESHOLD } from './auth-state.ts';

export {
  createAwesomeApiRateClient,
  createFrankfurterRateClient,
  createNominatimPlaceSearchClient,
  createOpenFreeMapTileClient,
  EXTERNAL_HOSTS,
  EXTERNAL_USER_AGENT,
  ExternalError,
} from './external/index.ts';
export type {
  ExternalHttpDeps,
  ImageAsset,
  ImageSearchClient,
  ImageSearchItem,
  ImageSearchPage,
  MapAsset,
  MapTileClient,
  PlaceSearchClient,
  TravelRateClient,
  TravelRatePoint,
} from './external/index.ts';

export { ensureDefaultJobs, JOB_KINDS, registerDefaultJobs } from './services/index.ts';
export type {
  ActivityService,
  BackupsService,
  CirclesService,
  CreateServicesOptions,
  DreamBoardsService,
  DreamImagesService,
  DreamLinksService,
  DreamMentionsService,
  DreamsService,
  ExporterService,
  FilesService,
  GoogleAccountsService,
  GoogleServiceOptions,
  LifeAreasService,
  LinksService,
  MapProxyService,
  McpServices,
  NotificationsService,
  PeopleService,
  PersonImportService,
  PersonMentionsService,
  RemindersService,
  SearchService,
  Services,
  SettingsService,
  TagsService,
  TravelChecklistsService,
  TravelCompanionsService,
  TravelExternalClients,
  TravelGeocodingService,
  TravelItineraryService,
  TravelMoneyService,
  TravelPhotosService,
  TravelPlacesService,
  TravelReservationsService,
  TravelTripsService,
} from './services/index.ts';
export type { PersonImportCtx, PersonImportPreviewRequest } from './services/person-import.ts';
export type { FileContent, FileUploadInput } from './services/files.ts';
export { dispositionFor, sanitizeFileName } from './services/file-type.ts';
export { DEFAULT_LIFE_AREAS } from './services/life-areas.ts';
export { pageDocumentBytes } from './services/pages-content.ts';

export { callMcpTool, listMcpTools, MCP_TOOLS, McpToolError } from './mcp/tools.ts';
export type {
  McpTool,
  McpToolDeps,
  McpToolListing,
  McpToolModule,
  McpToolOutput,
  McpToolScope,
} from './mcp/tools.ts';
export { executeMcpApproval } from './mcp/approvals-exec.ts';
export { createMcpAccessService, MCP_PURGE_FINAL_STATUSES } from './services/mcp-access.ts';
export type { McpAccessPage, McpAccessQuery, McpAccessService } from './services/mcp-access.ts';
export { createMcpApprovalsService } from './services/mcp-approvals.ts';
export type {
  McpApprovalCreateInput,
  McpApprovalExecution,
  McpApprovalExecutor,
  McpApprovalOrder,
  McpApprovalsService,
} from './services/mcp-approvals.ts';
export {
  createMcpClientsService,
  MCP_LAST_USED_INTERVAL_MS,
  MCP_TOKEN_PATTERN,
  MCP_TOKEN_PREFIX,
} from './services/mcp-clients.ts';
export type {
  McpAuthenticatedClient,
  McpClientsService,
  McpClientWithToken,
} from './services/mcp-clients.ts';
export {
  createMcpGateService,
  MCP_AI_DISABLED_MESSAGE,
  MCP_MODULE_DISABLED_MESSAGE,
  MCP_RATE_LIMITED_MESSAGE,
  MCP_RPC_ERRORS,
  MCP_VAULT_LOCKED_MESSAGE,
  MCP_VAULT_SEALED_MESSAGE,
  McpGateError,
} from './services/mcp-gate.ts';
export type { McpGateCheckOptions, McpGateService, McpGateVault } from './services/mcp-gate.ts';

export { importExport, restoreBackup } from './cli.ts';
export type { ImportExportOptions, RestoreBackupOptions, RestoreBackupResult } from './cli.ts';
