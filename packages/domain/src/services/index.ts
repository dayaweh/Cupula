import { randomBytes } from 'node:crypto';
import { and, eq, isNotNull, lt, lte } from 'drizzle-orm';
import { notDeleted, sessions, softDelete } from '@cupula/db';
import type { GoogleConflictList, GoogleSyncResult, LimitQuery } from '@cupula/contracts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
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
  /** Fase 4 (4.2): hábitos, registro do dia, agenda e lembretes de hábito. */
  readonly habits: HabitsService;
  /** Fase 4 (4.3): metas manuais e por hábito, marcos e progresso. */
  readonly goals: GoalsService;
  /** Fase 4 (4.4): a Roda da Vida, uma avaliação por mês. */
  readonly lifeWheel: LifeWheelService;
  /**
   * Fase 5 (4.2 e 4.3): contas, categorias e lançamentos. Os três compartilham as tabelas
   * `finance_*` e o cartão; recorrências, orçamento, relatórios e importação entram na
   * mesma porta nas pistas B3 a B5.
   */
  readonly cupolas: CupolasService;
  readonly projectStatuses: ProjectStatusesService;
  readonly projects: ProjectsService;
  readonly financeAccounts: FinanceAccountsService;
  readonly financeCategories: FinanceCategoriesService;
  readonly financeTransactions: FinanceTransactionsService;
  /**
   * Fase 5 (4.4): recorrências e assinaturas, a materialização do job diário e o painel de
   * Assinaturas. A criação do lançamento continua sendo do serviço de lançamentos.
   */
  readonly financeRecurrences: FinanceRecurrencesService;
  /** Fase 5 (2.6 e 4.5): orçamento mensal por categoria e os alertas de 80 % e 100 %. */
  readonly financeBudgets: FinanceBudgetsService;
  /** Fase 5 (2.8 e 4.5): os seis painéis e a visão geral, calculados na leitura. */
  readonly financeReports: FinanceReportsService;
  /** Fase 5 (2.9 e 4.5): importação de extrato CSV/OFX (prévia, commit e desfazer do lote). */
  readonly financeImport: FinanceImportService;
  /**
   * Fase 3 (4.2): conexão, calendários remotos e desconexão do Google, mais a superfície do
   * motor que as rotas e a tela usam (`syncNow` com a trava de 10 s e `conflicts`).
   */
  readonly googleAccounts: GoogleAccountsService & GoogleSyncSurface;
  /** Fase 3 (4.3): a rodada completa, a renovação de token e o espelho. */
  readonly googleSync: GoogleMotorService;
  /** Fase 3 (2.6): resolução e listagem dos conflitos. */
  readonly googleConflicts: GoogleConflictsService;
  /** Fase 3 (2.8): séries do Google fora da gramática. */
  readonly googleMirror: GoogleMirrorService;
}

/**
 * O que o motor acrescenta ao serviço de contas (B6). As rotas do "sincronizar agora" e dos
 * conflitos verificam em tempo de execução; o tipo aqui é o que evita `as` no registro.
 */
export interface GoogleSyncSurface {
  syncNow(ctx: Ctx): Promise<GoogleSyncResult>;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
  /** Zera o cache de access token em memória; chamado no `Vault.close()` (2.3). */
  dispose(): void;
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
  /** `fetch` injetável (testes de integração); produção usa o global do Node (2.4). */
  readonly fetch?: typeof fetch | undefined;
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
  // Fase 4 (I8): a ordem dos hábitos é um estado, não uma linha de tabela; o serviço não se
  // registra sozinho, como no desfazer da ordem dos calendários e das áreas da vida.
  core.registry.registerUndoHandler(habitOrderUndo);
  // QA-2-15: a ocorrência alterada ("só este") tem retrato próprio — o desfazer remove a
  // exceção criada em vez de gravar uma segunda mudança idêntica à série.
  core.registry.registerUndoHandler(eventOccurrenceUndo);
  // B1 + B5 (seção 2.12): os sete modelos embutidos vivem em código, e o `PagesService`
  // recebe o catálogo aqui para `templateRef: 'b.<slug>'` resolver.
  registerBuiltinNoteTemplates(builtinNoteTemplateDoc);

  // Fase 3 (4.3): o motor do Google é uma peça só — token, puxada, envio, conflito e espelho
  // —, montada aqui para a conta, as rotas e os jobs enxergarem a mesma instância.
  const accountsOptions = googleAccountsOptions(google);
  // O motor usa os **mesmos** endpoints do serviço de contas: o bloco do servidor quando ele
  // existe, senão o ambiente (servidor falso no e2e, `GOOGLE_ENDPOINTS` em produção).
  const endpoints = google?.endpoints ?? googleEndpointsFromEnv(process.env);
  const googleMotor = createGoogleMotor(core, {
    tokensKey: accountsOptions.tokensKey,
    ...(accountsOptions.clientId === null ? {} : { clientId: accountsOptions.clientId }),
    ...(accountsOptions.clientSecret === null // scan-secrets: allow (identificador, não é valor)
      ? {}
      : { clientSecret: accountsOptions.clientSecret }), // scan-secrets: allow (identificador, não é valor)
    endpoints,
    ...(google?.fetch === undefined ? {} : { fetch: google.fetch }),
    logger: core.logger,
  });
  const accounts = createGoogleAccountsService(core, accountsOptions);
  const motorLookup = createMirrorLookup(core);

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
  // Orçamento antes dos lançamentos: criar ou editar despesa avalia os alertas (I10).
  const financeBudgets = createFinanceBudgetsService(core);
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
    // Fase 4 (4.2): hábitos. As metas e a Roda da Vida (4.3 e 4.4) vêm logo abaixo; cada
    // serviço registra o próprio desfazer de estado na construção (`goal_order` e
    // `life_wheel_month`), então aqui não se registra manipulador de novo.
    habits: createHabitsService(core),
    goals: createGoalsService(core),
    lifeWheel: createLifeWheelService(core),
    // Fase 5 (4.2 e 4.3): contas, categorias e lançamentos. As próximas pistas de finanças
    // entram aqui, nesta mesma ordem: `financeRecurrences` (B3: recorrências, job e
    // assinaturas), `financeBudgets` (B4: orçamento e alertas), `financeReports` (B4:
    // relatórios e visão geral) e `financeImport` (B5: CSV/OFX). Cada fábrica registra o
    // próprio desfazer de estado, como as de cima.
    cupolas: createCupolasService(core),
    projectStatuses: createProjectStatusesService(core),
    projects: createProjectsService(core),
    financeAccounts: createFinanceAccountsService(core),
    financeCategories: createFinanceCategoriesService(core),
    financeTransactions: createFinanceTransactionsService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    // B3 (4.4 e 4.7): recorrências e assinaturas. A materialização é chamada pelo job e na
    // abertura do cofre. A B4 registra `financeBudgets` e `financeReports` logo depois.
    // Materializar despesa avalia os alertas de orçamento, como a escrita do dono (REV-5-06).
    financeRecurrences: createFinanceRecurrencesService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    financeBudgets,
    financeReports: createFinanceReportsService(core),
    // A importação grava despesas: avalia os alertas de orçamento depois do lote (REV-5-07).
    financeImport: createFinanceImportService(core, {
      onExpenseChanged: (ctx, change) => {
        financeBudgets.checkBudgetAlerts(ctx, change);
      },
    }),
    // B1, B2, B5 e B3 (seções 4.2, 4.3, 4.4 e 4.6): calendários, eventos e o feed da agenda,
    // que é a única porta para "o que tem neste intervalo" e já nasce com as seis fontes.
    calendars: createCalendarsService(core),
    // B6 (seção 2.5): escrita num calendário-espelho entra na fila do Google na mesma
    // transação; o hash decide se há o que enviar.
    events: createEventsService(core, {
      outbox: googleMotor.pushService,
      findMirror: motorLookup.findMirror,
      assertScopeEditable: (ctx, eventId, scope) => {
        googleMotor.mirrorService.assertScopeEditable(ctx, eventId, scope);
      },
    }),
    agenda: createAgendaService(core),
    // Fase 3 (B2, 4.2 e B6): a conta Google com a superfície do motor por cima. O bloco de
    // opções vem do `Vault`, que deriva a subchave `tokens` e conhece a porta do servidor.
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
  // Fase 5 (4.7): materialização diária das recorrências e efetivação automática.
  financeMaterialize: FINANCE_MATERIALIZE_JOB_KIND,
  // Fase 3 (4.5): os quatro jobs do motor do Google.
  googleSyncPoll: GOOGLE_SYNC_POLL_JOB_KIND,
  googleTokenRefresh: GOOGLE_TOKEN_REFRESH_JOB_KIND,
  googleMirrorRefresh: GOOGLE_MIRROR_REFRESH_JOB_KIND,
  googleOutboxPrune: GOOGLE_OUTBOX_PRUNE_JOB_KIND,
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

  // Fase 5 (4.7): job diário que materializa as recorrências e efetiva o que tem
  // "efetivar automaticamente"; roda também na abertura do cofre (`vault.ts`).
  scheduler.register(
    JOB_KINDS.financeMaterialize,
    createFinanceMaterializeJob(core, services.financeRecurrences),
  );

  // Fase 3 (4.5): polling de 5 min, renovação de token de 1 h, espelho diário e poda diária.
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
  // Fase 5 (4.7): materialização diária, criada junto com os jobs da agenda.
  scheduler.ensureJob(userId, JOB_KINDS.financeMaterialize, now);
  // Fase 3 (4.5): criados na abertura do cofre, junto com os da fase 2 (4.4).
  scheduler.ensureJob(userId, JOB_KINDS.googleSyncPoll, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleTokenRefresh, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleMirrorRefresh, now);
  scheduler.ensureJob(userId, JOB_KINDS.googleOutboxPrune, now);
}

export type {
  ActivityService,
  AgendaService,
  BackupsService,
  CalendarsService,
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
  LifeAreasService,
  LifeWheelService,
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
