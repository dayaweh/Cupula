import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { and, eq, isNotNull, lt, lte } from 'drizzle-orm';
import { notDeleted, sessions, softDelete } from '@cupula/db';
import type { GoogleConflictList, GoogleSyncResult, LimitQuery } from '@cupula/contracts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError } from '../errors.ts';
import {
  createAwesomeApiRateClient,
  createFrankfurterRateClient,
  createNominatimPlaceSearchClient,
  createOpenFreeMapTileClient,
  createOpenverseImageClient,
} from '../external/index.ts';
import type {
  ImageSearchClient,
  MapTileClient,
  PlaceSearchClient,
  TravelRateClient,
} from '../external/index.ts';
import { createOpenMeteoWeatherClient } from '../external/open-meteo.ts';
import type { WeatherClient } from '../external/open-meteo.ts';
import { googleEndpointsFromEnv } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import type { Scheduler } from '../scheduler.ts';
import { nextTimeOfDay } from '../time.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createAgendaService } from './agenda.ts';
import type { AgendaService } from './agenda.ts';
import { createJournalService } from './journal.ts';
import type { JournalService } from './journal.ts';
import { createQuotesService } from './quotes.ts';
import type { QuotesService } from './quotes.ts';
import { createSpecialPagesService } from './special-pages.ts';
import type { SpecialPagesService } from './special-pages.ts';
import { createWeatherService } from './weather.ts';
import type { WeatherService } from './weather.ts';
import { createDreamBoardsService } from './dream-boards.ts';
import type { DreamBoardsService } from './dream-boards.ts';
import { createDreamImagesService } from './dream-images.ts';
import type { DreamImagesService } from './dream-images.ts';
import { createDreamLinksService } from './dream-links.ts';
import type { DreamLinksService } from './dream-links.ts';
import { listPageDreams, reconcileDreamMentions } from './dream-mentions.ts';
import type { DreamMentionScope } from './dream-mentions.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createBackupsService } from './backups.ts';
import type { BackupsService } from './backups.ts';
import { createCalendarsService, calendarOrderUndo } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createCupolasService } from './cupolas.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import type { ProjectStatusesService } from './project-statuses.ts';
import { createProjectsService } from './projects.ts';
import type { ProjectsService } from './projects.ts';
import type { CupolasService } from './cupolas.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { eventDeleteUndo, eventOccurrenceUndo, eventSeriesUndo } from './events-occurrences.ts';
import { createExporterService } from './exporter.ts';
import type { ExporterService } from './exporter.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceMaterializeJob, FINANCE_MATERIALIZE_JOB_KIND } from '../finance-jobs.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceReportsService } from './finance-reports.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import { createFinanceImportService } from './finance-import.ts';
import type { FinanceImportService } from './finance-import.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import {
  createFilesOrphansJob,
  createNotesPurgeDeletedJob,
  FILES_ORPHANS_JOB_KIND,
  NOTES_PURGE_DELETED_JOB_KIND,
} from './files-jobs.ts';
import { createFilesService } from './files.ts';
import type { FilesService } from './files.ts';
import { createGoogleAccountsService } from './google-accounts.ts';
import type { GoogleAccountsService, GoogleAccountsOptions } from './google-accounts.ts';
import {
  createGoogleMirrorRefreshJob,
  createGoogleMotor,
  createGoogleOutboxPruneJob,
  createGoogleSyncPollJob,
  createGoogleTokenRefreshJob,
  createMirrorLookup,
  GOOGLE_MIRROR_REFRESH_JOB_KIND,
  GOOGLE_OUTBOX_PRUNE_JOB_KIND,
  GOOGLE_SYNC_POLL_JOB_KIND,
  GOOGLE_TOKEN_REFRESH_JOB_KIND,
} from './google-jobs.ts';
import type { GoogleMotorService } from './google-jobs.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';
import type { GoogleMirrorService } from './google-mirror.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createHabitsService, habitOrderUndo } from './habits.ts';
import type { HabitsService } from './habits.ts';
import { createHomeService } from './home.ts';
import type { HomeService } from './home.ts';
import { createLifeAreaPanelService } from './life-area-panel.ts';
import type { LifeAreaPanelService } from './life-area-panel.ts';
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';
import { createLifeWheelService } from './life-wheel.ts';
import type { LifeWheelService } from './life-wheel.ts';
import { createLinksService } from './links.ts';
import type { LinksService } from './links.ts';
import { createNoteDatabasesService } from './note-databases.ts';
import type { NoteDatabasesService } from './note-databases.ts';
import { createNoteTemplatesService } from './note-templates.ts';
import type { NoteTemplatesService } from './note-templates.ts';
import { createNotificationsService } from './notifications.ts';
import type { NotificationsService } from './notifications.ts';
import { createPageLinksService } from './page-links.ts';
import type { PageLinksService } from './page-links.ts';
import { createPageVersionsService } from './page-versions.ts';
import type { PageVersionsService } from './page-versions.ts';
import {
  createPagesService,
  pageMoveUndo,
  pageTrashUndo,
  registerBuiltinNoteTemplates,
} from './pages.ts';
import type { PagesService } from './pages.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createAgendaPruneJob, createReminderHorizonJob } from './reminder-horizon.ts';
import { createPeopleService } from './people.ts';
import type { PeopleService } from './people.ts';
import { createCirclesService } from './circles.ts';
import type { CirclesService } from './circles.ts';
import { createPersonImportService } from './person-import.ts';
import type { PersonImportService } from './person-import.ts';
import { createPersonMentionsService } from './person-mentions.ts';
import type { PersonMentionsService } from './person-mentions.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';
import { createSearchService } from './search.ts';
import type { SearchService } from './search.ts';
import { BACKUP_JOB_KIND, createSettingsService, readSettings, userTimeZone } from './settings.ts';
import type { SettingsService } from './settings.ts';
import { createTagsService } from './tags.ts';
import type { TagsService } from './tags.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTaskFocusService } from './task-focus.ts';
import type { TaskFocusService } from './task-focus.ts';
import { createMapCache } from './map-cache.ts';
import type { MapCache } from './map-cache.ts';
import { createMapProxyService } from './map-proxy.ts';
import type { MapProxyService } from './map-proxy.ts';
import { createMcpAccessService } from './mcp-access.ts';
import type { McpAccessService } from './mcp-access.ts';
import { createMcpApprovalsService } from './mcp-approvals.ts';
import type { McpApprovalsService } from './mcp-approvals.ts';
import { createMcpClientsService } from './mcp-clients.ts';
import type { McpClientsService } from './mcp-clients.ts';
import { createMcpGateService } from './mcp-gate.ts';
import type { McpGateService, McpGateVault } from './mcp-gate.ts';
import type { McpToolDeps } from '../mcp/tools-base.ts';
import { createTravelChecklistsService } from './travel-checklists.ts';
import type { TravelChecklistsService } from './travel-checklists.ts';
import { createTravelCompanionsService } from './travel-companions.ts';
import type { TravelCompanionsService } from './travel-companions.ts';
import { createTravelGeocodingService } from './travel-geocoding.ts';
import type { TravelGeocodingService } from './travel-geocoding.ts';
import { createTravelItineraryService } from './travel-itinerary.ts';
import type { TravelItineraryService } from './travel-itinerary.ts';
import { createTravelMoneyService, onlineEnabled } from './travel-money.ts';
import type { TravelMoneyService } from './travel-money.ts';
import { createTravelPhotosService } from './travel-photos.ts';
import type { TravelPhotosService } from './travel-photos.ts';
import { createTravelPlacesService } from './travel-places.ts';
import type { TravelPlacesService } from './travel-places.ts';
import { createTravelReservationsService } from './travel-reservations.ts';
import type { TravelReservationsService } from './travel-reservations.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { createWeeklyReviewsService } from './weekly-reviews.ts';
import type { WeeklyReviewsService } from './weekly-reviews.ts';
import { createYearSummaryService } from './year-summary.ts';
import type { YearSummaryService } from './year-summary.ts';

export interface McpServices {
  readonly clients: McpClientsService;
  readonly access: McpAccessService;
  readonly approvals: McpApprovalsService;
  deps(vault: McpGateVault): McpToolDeps;
}

export interface Services {
  readonly settings: SettingsService;
  readonly activity: ActivityService;
  readonly tags: TagsService;
  readonly lifeAreas: LifeAreasService;
  readonly links: LinksService;
  readonly reminders: RemindersService;
  readonly notifications: NotificationsService;
  readonly files: FilesService;
  readonly search: SearchService;
  readonly specialPages: SpecialPagesService;
  readonly journal: JournalService;
  readonly weeklyReviews: WeeklyReviewsService;
  readonly taskFocus: TaskFocusService;
  readonly yearSummary: YearSummaryService;
  readonly lifeAreaPanel: LifeAreaPanelService;
  readonly home: HomeService;
  readonly weather: WeatherService;
  readonly quotes: QuotesService;
  readonly backups: BackupsService;
  readonly exporter: ExporterService;
  readonly pages: PagesService;
  readonly pageVersions: PageVersionsService;
  readonly noteDatabases: NoteDatabasesService;
  readonly noteTemplates: NoteTemplatesService;
  readonly pageLinks: PageLinksService;
  readonly calendars: CalendarsService;
  readonly events: EventsService;
  readonly agenda: AgendaService;
  readonly tasks: TasksService;
  readonly routines: RoutinesService;
  readonly habits: HabitsService;
  readonly goals: GoalsService;
  readonly lifeWheel: LifeWheelService;
  readonly cupolas: CupolasService;
  readonly projectStatuses: ProjectStatusesService;
  readonly projects: ProjectsService;
  readonly financeAccounts: FinanceAccountsService;
  readonly financeCategories: FinanceCategoriesService;
  readonly financeTransactions: FinanceTransactionsService;
  readonly financeRecurrences: FinanceRecurrencesService;
  readonly financeBudgets: FinanceBudgetsService;
  readonly financeReports: FinanceReportsService;
  readonly financeImport: FinanceImportService;
  readonly people: PeopleService;
  readonly circles: CirclesService;
  readonly personImport: PersonImportService;
  readonly personMentions: PersonMentionsService;
  readonly googleAccounts: GoogleAccountsWithSync;
  readonly googleSync: GoogleMotorService;
  readonly googleConflicts: GoogleConflictsService;
  readonly googleMirror: GoogleMirrorService;
  readonly travelTrips: TravelTripsService;
  readonly travelItinerary: TravelItineraryService;
  readonly travelReservations: TravelReservationsService;
  readonly travelMoney: TravelMoneyService;
  readonly travelChecklists: TravelChecklistsService;
  readonly travelPhotos: TravelPhotosService;
  readonly travelPlaces: TravelPlacesService;
  readonly travelCompanions: TravelCompanionsService;
  readonly mapProxy: MapProxyService;
  readonly travelGeocoding: TravelGeocodingService;
  readonly dreams: DreamsService;
  readonly dreamBoards: DreamBoardsService;
  readonly dreamImages: DreamImagesService;
  readonly dreamLinks: DreamLinksService;
  readonly dreamMentions: DreamMentionsService;
  readonly mcp: McpServices;
}

export interface DreamMentionsService {
  listPageDreams(ctx: Ctx, pageId: string): ReturnType<typeof listPageDreams>;
  reconcile(ctx: Ctx, pageId: string, scope: DreamMentionScope, doc: unknown): void;
}

export interface GoogleSyncSurface {
  syncNow(ctx: Ctx): Promise<GoogleSyncResult>;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
  dispose(): void;
}

export interface GoogleAccountsWithSync extends GoogleAccountsService, GoogleSyncSurface {}

export interface GoogleServiceOptions {
  readonly tokensKey: Buffer;
  readonly redirectUri: string;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
}

export interface TravelExternalClients {
  readonly rates?: TravelRateClient | undefined;
  readonly places?: PlaceSearchClient | undefined;
  readonly maps?: MapTileClient | undefined;
  readonly images?: ImageSearchClient | undefined;
  readonly weather?: WeatherClient | undefined;
}

export interface CreateServicesOptions {
  readonly google?: GoogleServiceOptions | undefined;
  readonly external?: TravelExternalClients | undefined;
}

const MAP_CACHE_DIR = 'map-cache';

function isCreateServicesOptions(
  options: GoogleServiceOptions | CreateServicesOptions,
): options is CreateServicesOptions {
  return 'google' in options || 'external' in options;
}

function splitServicesOptions(options: GoogleServiceOptions | CreateServicesOptions): {
  readonly google: GoogleServiceOptions | undefined;
  readonly external: TravelExternalClients;
} {
  if (isCreateServicesOptions(options)) {
    return { google: options.google, external: options.external ?? {} };
  }
  return { google: options, external: {} };
}

function productionRateClient(): TravelRateClient {
  const primary = createAwesomeApiRateClient();
  const fallback = createFrankfurterRateClient();
  return {
    async daily(pair, days) {
      const points = await primary.daily(pair, days).catch(() => []);
      if (points.length > 0) {
        return points;
      }
      return fallback.daily(pair, days);
    },
    async on(pair, day) {
      const point = await primary.on(pair, day).catch(() => null);
      return point ?? fallback.on(pair, day);
    },
  };
}

function createOnlineChecker(core: Core): (ctx: Ctx) => boolean {
  return (ctx) => onlineEnabled(core.db, ctx.userId);
}

function lazyMapCache(dir: string): MapCache {
  let creation: Promise<MapCache> | null = null;
  const cacheOf = (): Promise<MapCache> => (creation ??= createMapCache({ dir }));
  return {
    read: async (key) => (await cacheOf()).read(key),
    write: async (key, asset) => (await cacheOf()).write(key, asset),
    totalBytes: async () => (await cacheOf()).totalBytes(),
  };
}

const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

function googleAccountsOptions(google: GoogleServiceOptions | undefined): GoogleAccountsOptions {
  const endpoints = google?.endpoints ?? googleEndpointsFromEnv(process.env);
  if (google === undefined) {
    return {
      tokensKey: randomBytes(32),
      redirectUri: DEFAULT_GOOGLE_REDIRECT_URI,
      clientId: null,
      clientSecret: null,
      endpoints,
    };
  }
  return {
    tokensKey: google.tokensKey,
    redirectUri: google.redirectUri,
    clientId: google.clientId ?? null,
    clientSecret: google.clientSecret ?? null, // scan-secrets: allow
    endpoints,
  };
}

export function createServices(
  core: Core,
  options: GoogleServiceOptions | CreateServicesOptions = {},
): Services {
  const { google, external } = splitServicesOptions(options);
  core.registry.registerUndoHandler(pageMoveUndo);
  core.registry.registerUndoHandler(pageTrashUndo);
  core.registry.registerUndoHandler(calendarOrderUndo);
  core.registry.registerUndoHandler(eventSeriesUndo);
  core.registry.registerUndoHandler(eventDeleteUndo);
  core.registry.registerUndoHandler(habitOrderUndo);
  core.registry.registerUndoHandler(eventOccurrenceUndo);
  registerBuiltinNoteTemplates(builtinNoteTemplateDoc);

  const accountsOptions = googleAccountsOptions(google);
  const endpoints = google?.endpoints ?? googleEndpointsFromEnv(process.env);
  const googleMotor = createGoogleMotor(core, {
    tokensKey: accountsOptions.tokensKey,
    ...(accountsOptions.clientId === null ? {} : { clientId: accountsOptions.clientId }),
    ...(accountsOptions.clientSecret === null
      ? {}
      : { clientSecret: accountsOptions.clientSecret }), // scan-secrets: allow
    endpoints,
    ...(google?.fetch === undefined ? {} : { fetch: google.fetch }),
    logger: core.logger,
  });
  const accounts = createGoogleAccountsService(core, accountsOptions);
  const motorLookup = createMirrorLookup(core);

  let pageVersions: PageVersionsService | null = null;
  const pages = createPagesService(core, {
    autoVersion: (ctx, event) =>
      pageVersions?.maybeSnapshot(ctx, event.pageId, { trigger: 'interval' })?.id ?? null,
  });
  pageVersions = createPageVersionsService(core, {
    saveContent: (ctx, pageId, input) => pages.saveContent(ctx, pageId, input),
    pageDetail: (ctx, pageId) => pages.get(ctx, pageId),
  });
  const agenda = createAgendaService(core);
  const specialPages = createSpecialPagesService(core, { pages });
  const journal = createJournalService(core, { pages, agenda });
  const weather = createWeatherService(core, {
    client: external.weather ?? createOpenMeteoWeatherClient(),
  });
  const quotes = createQuotesService(core);

  const financeBudgets = createFinanceBudgetsService(core);
  const financeReports = createFinanceReportsService(core);
  const goals = createGoalsService(core);
  const reminders = createRemindersService(core);
  const online = createOnlineChecker(core);
  const travelMoney = createTravelMoneyService(core, {
    rates: external.rates ?? productionRateClient(),
    goals,
  });
  const travelReservations = createTravelReservationsService(core, {
    money: travelMoney,
    reminders,
  });
  const mapProxy = createMapProxyService({
    client: external.maps ?? createOpenFreeMapTileClient(),
    cache: lazyMapCache(path.join(core.dataDir, MAP_CACHE_DIR)),
    online,
  });
  const travelGeocoding = createTravelGeocodingService({
    client: external.places ?? createNominatimPlaceSearchClient(),
    online,
    now: core.now,
  });
  const projects = createProjectsService(core);
  const travelTrips = createTravelTripsService(core);
  const travelPlaces = createTravelPlacesService(core);
  const dreamImages = createDreamImagesService(core, {
    client: external.images ?? createOpenverseImageClient(),
  });
  const dreams = createDreamsService(core, { images: dreamImages });
  const dreamBoards = createDreamBoardsService(core);
  const dreamLinks = createDreamLinksService(core, {
    goals,
    projects,
    trips: travelTrips,
    places: travelPlaces,
    images: dreamImages,
  });
  const dreamMentions: DreamMentionsService = {
    listPageDreams: (ctx, pageId) => listPageDreams(core.db, ctx.userId, pageId),
    reconcile: (ctx, pageId, scope, doc) => {
      reconcileDreamMentions(core.db, scope, pageId, doc, ctx.now());
    },
  };
  const weeklyReviews = createWeeklyReviewsService(core, { pages, goals });
  const taskFocus = createTaskFocusService(core);
  const yearSummary = createYearSummaryService(core, { trips: travelTrips });
  const lifeAreas = createLifeAreasService(core);
  const habits = createHabitsService(core);
  const people = createPeopleService(core);
  const lifeAreaPanel = createLifeAreaPanelService(core, {
    areas: lifeAreas,
    goals,
    habits,
    people,
    trips: travelTrips,
  });
  const home = createHomeService(core, {
    budgets: financeBudgets,
    reports: financeReports,
    goals,
  });
  const mcpAccess = createMcpAccessService(core);
  const mcpApprovals = createMcpApprovalsService(core);
  let mcpGate: McpGateService | undefined;
  const mcp: McpServices = {
    clients: createMcpClientsService(core),
    access: mcpAccess,
    approvals: mcpApprovals,
    deps(vault: McpGateVault): McpToolDeps {
      mcpGate ??= createMcpGateService(core, { vault });
      return {
        core,
        services,
        gate: mcpGate,
        access: mcpAccess,
        approvals: mcpApprovals,
      };
    },
  };
  const services: Services = {
    settings: createSettingsService(core),
    activity: createActivityService(core),
    tags: createTagsService(core),
    lifeAreas,
    links: createLinksService(core),
    reminders,
    notifications: createNotificationsService(core),
    files: createFilesService(core),
    search: createSearchService(core),
    specialPages,
    journal,
    weeklyReviews,
    taskFocus,
    yearSummary,
    lifeAreaPanel,
    home,
    weather,
    quotes,
    backups: createBackupsService(core),
    exporter: createExporterService(core),
    pages,
    pageVersions,
    noteDatabases: createNoteDatabasesService(core),
    noteTemplates: createNoteTemplatesService(core, pages),
    pageLinks: createPageLinksService(core),
    tasks: createTasksService(core),
    routines: createRoutinesService(core),
    habits,
    goals,
    lifeWheel: createLifeWheelService(core),
    cupolas: createCupolasService(core),
    projectStatuses: createProjectStatusesService(core),
    projects,
    financeAccounts: createFinanceAccountsService(core),
    financeCategories: createFinanceCategoriesService(core),
    financeTransactions: createFinanceTransactionsService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    financeRecurrences: createFinanceRecurrencesService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    financeBudgets,
    financeReports,
    financeImport: createFinanceImportService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    people,
    circles: createCirclesService(core),
    personImport: createPersonImportService(core),
    personMentions: createPersonMentionsService(core),
    travelTrips,
    travelItinerary: createTravelItineraryService(core),
    travelReservations,
    travelMoney,
    travelChecklists: createTravelChecklistsService(core),
    travelPhotos: createTravelPhotosService(core),
    travelPlaces,
    travelCompanions: createTravelCompanionsService(core),
    mapProxy,
    travelGeocoding,
    dreams,
    dreamBoards,
    dreamImages,
    dreamLinks,
    dreamMentions,
    calendars: createCalendarsService(core),
    events: createEventsService(core, {
      outbox: googleMotor.pushService,
      findMirror: motorLookup.findMirror,
      assertScopeEditable: (ctx, eventId, scope) => {
        googleMotor.mirrorService.assertScopeEditable(ctx, eventId, scope);
      },
    }),
    agenda,
    googleAccounts: {
      ...accounts,
      syncNow: (ctx) => googleMotor.syncNow(ctx),
      conflicts: (ctx, query) => googleMotor.conflicts(ctx, query),
      dispose: () => {
        googleMotor.dispose();
      },
    },
    googleSync: googleMotor,
    googleConflicts: googleMotor.conflictsService,
    googleMirror: googleMotor.mirrorService,
    mcp,
  };
  return services;
}

export const AGENDA_REMINDER_HORIZON_JOB_KIND = 'agenda.reminder_horizon';
export const AGENDA_PRUNE_JOB_KIND = 'agenda.prune';
export const MCP_EXPIRE_APPROVALS_JOB_KIND = 'mcp.expire_approvals';
export const MCP_PURGE_JOB_KIND = 'mcp.purge';

export const JOB_KINDS = Object.freeze({
  backupDaily: BACKUP_JOB_KIND,
  remindersFire: 'reminders.fire',
  sessionsCleanup: 'sessions.cleanup',
  filesOrphans: FILES_ORPHANS_JOB_KIND,
  notesPurgeDeleted: NOTES_PURGE_DELETED_JOB_KIND,
  agendaReminderHorizon: AGENDA_REMINDER_HORIZON_JOB_KIND,
  agendaPrune: AGENDA_PRUNE_JOB_KIND,
  financeMaterialize: FINANCE_MATERIALIZE_JOB_KIND,
  googleSyncPoll: GOOGLE_SYNC_POLL_JOB_KIND,
  googleTokenRefresh: GOOGLE_TOKEN_REFRESH_JOB_KIND,
  googleMirrorRefresh: GOOGLE_MIRROR_REFRESH_JOB_KIND,
  googleOutboxPrune: GOOGLE_OUTBOX_PRUNE_JOB_KIND,
  mcpExpireApprovals: MCP_EXPIRE_APPROVALS_JOB_KIND,
  mcpPurge: MCP_PURGE_JOB_KIND,
});

const REMINDERS_INTERVAL_MS = 60_000;
const SESSIONS_CLEANUP_INTERVAL_MS = 60 * 60_000;
const SESSION_RETENTION_MS = 30 * 24 * 60 * 60_000;
const MCP_EXPIRE_INTERVAL_MS = 5 * 60_000;
const MCP_PURGE_INTERVAL_MS = 24 * 60 * 60_000;

export interface DefaultJobHooks {
  readonly onSessionsEnded?: (sessionIds: readonly string[]) => void;
}

export function registerDefaultJobs(
  scheduler: Scheduler,
  core: Core,
  services: Services,
  hooks: DefaultJobHooks = {},
): void {
  scheduler.register(JOB_KINDS.backupDaily, async (_job, ctx) => {
    if (readSettings(core.db, ctx.userId).backup.enabled) {
      const created = await services.backups.create(ctx, 'auto');
      const check = await services.backups.verify(ctx, created.id);
      if (!check.ok) {
        throw new IntegrityError('O backup automático não passou na verificação.');
      }
      await services.backups.prune(ctx);
    }
    const { time } = readSettings(core.db, ctx.userId).backup;
    return {
      nextRunAt: nextTimeOfDay(ctx.now(), time, userTimeZone(core.db, ctx.userId)),
    };
  });

  scheduler.register(JOB_KINDS.remindersFire, (_job, ctx) => {
    services.reminders.fireDue(ctx);
    return { nextRunAt: ctx.now() + REMINDERS_INTERVAL_MS };
  });

  scheduler.register(JOB_KINDS.sessionsCleanup, (_job, ctx) => {
    const now = ctx.now();
    const expired = and(
      eq(sessions.userId, ctx.userId),
      notDeleted(sessions),
      lte(sessions.expiresAt, now),
    );
    const ended = core.transaction(() => {
      const ids = core.db
        .select({ id: sessions.id })
        .from(sessions)
        .where(expired)
        .all()
        .map((row) => row.id);
      core.db.update(sessions).set(softDelete(now)).where(expired).run();
      core.db
        .delete(sessions)
        .where(
          and(
            eq(sessions.userId, ctx.userId),
            isNotNull(sessions.deletedAt),
            lt(sessions.deletedAt, now - SESSION_RETENTION_MS),
          ),
        )
        .run();
      return ids;
    });
    if (ended.length > 0) {
      hooks.onSessionsEnded?.(ended);
    }
    return { nextRunAt: now + SESSIONS_CLEANUP_INTERVAL_MS };
  });

  scheduler.register(JOB_KINDS.filesOrphans, createFilesOrphansJob(core, services.files));
  scheduler.register(
    JOB_KINDS.notesPurgeDeleted,
    createNotesPurgeDeletedJob(core, (ctx, id) => services.pages.purge(ctx, id)),
  );

  scheduler.register(JOB_KINDS.agendaReminderHorizon, createReminderHorizonJob(core));
  scheduler.register(JOB_KINDS.agendaPrune, createAgendaPruneJob(core));

  scheduler.register(
    JOB_KINDS.financeMaterialize,
    createFinanceMaterializeJob(core, services.financeRecurrences),
  );

  scheduler.register(JOB_KINDS.googleSyncPoll, createGoogleSyncPollJob(core, services.googleSync));
  scheduler.register(
    JOB_KINDS.googleTokenRefresh,
    createGoogleTokenRefreshJob(core, services.googleSync),
  );
  scheduler.register(
    JOB_KINDS.googleMirrorRefresh,
    createGoogleMirrorRefreshJob(core, services.googleSync),
  );
  scheduler.register(JOB_KINDS.googleOutboxPrune, createGoogleOutboxPruneJob(core));

  scheduler.register(JOB_KINDS.mcpExpireApprovals, (_job, ctx) => {
    services.mcp.approvals.expire(ctx.now());
    return { nextRunAt: ctx.now() + MCP_EXPIRE_INTERVAL_MS };
  });

  scheduler.register(JOB_KINDS.mcpPurge, (_job, ctx) => {
    services.mcp.access.purge(ctx.now());
    return { nextRunAt: ctx.now() + MCP_PURGE_INTERVAL_MS };
  });
}

export function ensureDefaultJobs(scheduler: Scheduler, core: Core, userId: string): void {
  const now = core.now();
  const { backup } = readSettings(core.db, userId);
  scheduler.ensureJob(
    userId,
    JOB_KINDS.backupDaily,
    nextTimeOfDay(now, backup.time, userTimeZone(core.db, userId)),
  );
  scheduler.ensureJob(userId, JOB_KINDS.remindersFire, now);
  scheduler.ensureJob(userId, JOB_KINDS.sessionsCleanup, now);
  scheduler.ensureJob(userId, JOB_KINDS.filesOrphans, now);
  scheduler.ensureJob(userId, JOB_KINDS.notesPurgeDeleted, now);
  scheduler.ensureJob(userId, JOB_KINDS.agendaReminderHorizon, now);
  scheduler.ensureJob(userId, JOB_KINDS.agendaPrune, now);
  scheduler.ensureJob(userId, JOB_KINDS.financeMaterialize, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleSyncPoll, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleTokenRefresh, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleMirrorRefresh, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleOutboxPrune, now);
  scheduler.ensureJob(userId, JOB_KINDS.mcpExpireApprovals, now);
  scheduler.ensureJob(userId, JOB_KINDS.mcpPurge, now);
}

export type {
  ActivityService,
  AgendaService,
  BackupsService,
  CalendarsService,
  CirclesService,
  DreamBoardsService,
  DreamImagesService,
  DreamLinksService,
  DreamsService,
  EventsService,
  ExporterService,
  FilesService,
  FinanceAccountsService,
  FinanceBudgetsService,
  FinanceCategoriesService,
  FinanceImportService,
  FinanceRecurrencesService,
  FinanceReportsService,
  FinanceTransactionsService,
  GoalsService,
  GoogleAccountsService,
  GoogleConflictsService,
  GoogleMirrorService,
  GoogleMotorService,
  HabitsService,
  HomeService,
  JournalService,
  LifeAreaPanelService,
  LifeAreasService,
  LifeWheelService,
  LinksService,
  MapProxyService,
  McpAccessService,
  McpApprovalsService,
  McpClientsService,
  McpGateService,
  McpGateVault,
  NoteDatabasesService,
  NoteTemplatesService,
  NotificationsService,
  PageLinksService,
  PageVersionsService,
  PagesService,
  PeopleService,
  PersonImportService,
  PersonMentionsService,
  QuotesService,
  RemindersService,
  SearchService,
  SettingsService,
  SpecialPagesService,
  TagsService,
  TaskFocusService,
  TravelChecklistsService,
  TravelCompanionsService,
  TravelGeocodingService,
  TravelItineraryService,
  TravelMoneyService,
  TravelPhotosService,
  TravelPlacesService,
  TravelReservationsService,
  TravelTripsService,
  WeatherService,
  WeeklyReviewsService,
  YearSummaryService,
};
