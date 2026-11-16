import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, lt, lte } from 'drizzle-orm';
import { notDeleted, sessions, softDelete } from '@cupula/db';
import type { Core } from '../core.ts';
import { IntegrityError } from '../errors.ts';
import { googleEndpointsFromEnv } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import type { Scheduler } from '../scheduler.ts';
import { nextTimeOfDay } from '../time.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createAgendaService } from './agenda.ts';
import type { AgendaService } from './agenda.ts';
import { createBackupsService } from './backups.ts';
import type { BackupsService } from './backups.ts';
import { createCalendarsService, calendarOrderUndo } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { eventDeleteUndo, eventOccurrenceUndo, eventSeriesUndo } from './events-occurrences.ts';
import { createExporterService } from './exporter.ts';
import type { ExporterService } from './exporter.ts';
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
import { createLifeAreasService } from './life-areas.ts';
import type { LifeAreasService } from './life-areas.ts';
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
  /** Fase 3 (4.2): conexão, calendários remotos e desconexão do Google. */
  readonly googleAccounts: GoogleAccountsService;
}

/**
 * O que o `Vault` entrega ao serviço do Google (contrato da fase 3, seções 2.2, 2.3 e 4.4).
 *
 * A `tokensKey` é a subchave `tokens` derivada da chave mestra na abertura do cofre; ela
 * **não** vem do banco e não vai para a exportação. `redirectUri` é o loopback da porta real
 * do servidor, montado em `apps/server`. Sem `clientId`/`clientSecret` o servidor sobe
 * normal: `status.configured` é `false` e o "Conectar" explica o que falta.
 */
export interface GoogleServiceOptions {
  readonly tokensKey: Buffer;
  readonly redirectUri: string;
  readonly clientId?: string | null | undefined;
  readonly clientSecret?: string | null | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
}

/**
 * Porta padrão do app: só é usada quando o serviço do Google é montado **sem** as opções do
 * servidor (teste de domínio que chama `createServices(core)` direto). O servidor sempre
 * passa o `redirectUri` da porta real.
 */
const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

/**
 * Opções do serviço do Google. Sem o bloco do servidor (chamada direta em teste de domínio),
 * o serviço nasce sem credencial — logo, nunca sela token — e com uma chave descartável, que
 * a produção jamais usa: o `Vault` sempre passa a subchave `tokens` da chave mestra (4.4).
 */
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
    clientSecret: google.clientSecret ?? null, // scan-secrets: allow (identificador, não é valor)
    endpoints,
  };
}

export function createServices(core: Core, google?: GoogleServiceOptions): Services {
  // Estados que não são uma linha de tabela ganham o desfazer do registro (seção 3.4).
  core.registry.registerUndoHandler(pageMoveUndo);
  core.registry.registerUndoHandler(pageTrashUndo);
  // Fase 2 (2.9): a ordem dos calendários e a divisão/exclusão de série têm manipulador
  // próprio, no padrão de `page_trash`, e a ligação é aqui — o serviço não se registra.
  core.registry.registerUndoHandler(calendarOrderUndo);
  core.registry.registerUndoHandler(eventSeriesUndo);
  core.registry.registerUndoHandler(eventDeleteUndo);
  // QA-2-15: a ocorrência alterada ("só este") tem retrato próprio — o desfazer remove a
  // exceção criada em vez de gravar uma segunda mudança idêntica à série.
  core.registry.registerUndoHandler(eventOccurrenceUndo);
  // B1 + B5 (seção 2.12): os sete modelos embutidos vivem em código, e o `PagesService`
  // recebe o catálogo aqui para `templateRef: 'b.<slug>'` resolver.
  registerBuiltinNoteTemplates(builtinNoteTemplateDoc);

  // B3 (seção 2.6): o gancho de versão automática é desta instância, não do módulo. A variável
  // intermediária fecha o laço `pages` → `pageVersions` → `pages.saveContent`.
  let pageVersions: PageVersionsService | null = null;
  const pages = createPagesService(core, {
    autoVersion: (ctx, event) =>
      pageVersions?.maybeSnapshot(ctx, event.pageId, { trigger: 'interval' })?.id ?? null,
  });
  pageVersions = createPageVersionsService(core, {
    saveContent: (ctx, pageId, input) => pages.saveContent(ctx, pageId, input),
    pageDetail: (ctx, pageId) => pages.get(ctx, pageId),
  });

  // A fase 2 (4.2, 4.3 e 4.6) entrega `calendars`, `events` e `agenda`; `tasks` e `routines`
  // vêm das tarefas B3 e B4.
  return {
    settings: createSettingsService(core),
    activity: createActivityService(core),
    tags: createTagsService(core),
    lifeAreas: createLifeAreasService(core),
    links: createLinksService(core),
    reminders: createRemindersService(core),
    notifications: createNotificationsService(core),
    files: createFilesService(core),
    search: createSearchService(core),
    backups: createBackupsService(core),
    exporter: createExporterService(core),
    pages,
    pageVersions,
    noteDatabases: createNoteDatabasesService(core),
    noteTemplates: createNoteTemplatesService(core, pages),
    pageLinks: createPageLinksService(core),
    // B3 e B4: `createTasksService` registra sozinho o desfazer `task_move`; quem liga não
    // registra de novo (ver o comentário do serviço).
    tasks: createTasksService(core),
    routines: createRoutinesService(core),
    // B1, B2 e B5 (seções 4.2, 4.3 e 4.6): calendários, eventos e o feed da agenda, que é a
    // única porta para "o que tem neste intervalo" e já nasce com as quatro fontes.
    calendars: createCalendarsService(core),
    events: createEventsService(core),
    agenda: createAgendaService(core),
    // Fase 3 (B2, 4.2): a conta Google. `syncNow`/`conflicts` chegam com B3/B4; o bloco de
    // opções vem do `Vault`, que deriva a subchave `tokens` e conhece a porta do servidor.
    googleAccounts: createGoogleAccountsService(core, googleAccountsOptions(google)),
  };
}

/**
 * Nomes das tarefas da agenda (contrato da fase 2, seção 4.8). O nome nasce aqui, no ponto
 * de registro; o manipulador entra em `registerDefaultJobs` e a tarefa em `ensureDefaultJobs`
 * quando o serviço da pista B chegar. Antecipar a tarefa só produziria falha de tick, porque
 * `Scheduler` recusa rodar tipo sem manipulador.
 */
export const AGENDA_REMINDER_HORIZON_JOB_KIND = 'agenda.reminder_horizon';
export const AGENDA_PRUNE_JOB_KIND = 'agenda.prune';

export const JOB_KINDS = Object.freeze({
  backupDaily: BACKUP_JOB_KIND,
  remindersFire: 'reminders.fire',
  sessionsCleanup: 'sessions.cleanup',
  filesOrphans: FILES_ORPHANS_JOB_KIND,
  notesPurgeDeleted: NOTES_PURGE_DELETED_JOB_KIND,
  agendaReminderHorizon: AGENDA_REMINDER_HORIZON_JOB_KIND,
  agendaPrune: AGENDA_PRUNE_JOB_KIND,
});

const REMINDERS_INTERVAL_MS = 60_000;
const SESSIONS_CLEANUP_INTERVAL_MS = 60 * 60_000;
/** Sessões encerradas ficam um tempo para auditoria e depois saem do banco de vez. */
const SESSION_RETENTION_MS = 30 * 24 * 60 * 60_000;

/** Registra os manipuladores das tarefas da fase 0. */
export interface DefaultJobHooks {
  /** Sessões encerradas pela limpeza (expiradas): quem guarda estado por sessão o descarta. */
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
    // Lido depois do backup: se a pessoa mudou o horário enquanto ele rodava, o próximo
    // já sai no horário novo (REV-0-18).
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

  // B6 (seção 4.8): blob sem linha em `files` e linha de nota apagada há mais de 30 dias.
  scheduler.register(JOB_KINDS.filesOrphans, createFilesOrphansJob(core, services.files));
  scheduler.register(
    JOB_KINDS.notesPurgeDeleted,
    createNotesPurgeDeletedJob(core, (ctx, id) => services.pages.purge(ctx, id)),
  );

  // B6 (seção 4.8): horizonte de 30 dias dos lembretes de item e poda de 2 anos.
  scheduler.register(JOB_KINDS.agendaReminderHorizon, createReminderHorizonJob(core));
  scheduler.register(JOB_KINDS.agendaPrune, createAgendaPruneJob(core));
}

/** Cria as tarefas recorrentes do usuário que ainda não existirem. */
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
}

export type {
  ActivityService,
  AgendaService,
  BackupsService,
  CalendarsService,
  EventsService,
  ExporterService,
  FilesService,
  GoogleAccountsService,
  LifeAreasService,
  LinksService,
  NoteDatabasesService,
  NoteTemplatesService,
  NotificationsService,
  PageLinksService,
  PageVersionsService,
  PagesService,
  RemindersService,
  SearchService,
  SettingsService,
  TagsService,
};
