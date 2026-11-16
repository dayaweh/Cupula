import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { ExportResult, ServerState, Settings, SettingsPatch } from '@cupula/contracts';
import {
  assertPasswordPolicy,
  createKeystore,
  deriveSubkey,
  encryptBlob,
  generateToken,
  hashToken,
  InvalidPasswordError,
  parseKeystore,
  rewrapKeystore,
  unlockKeystore,
  WeakPasswordError,
  zeroize,
} from '@cupula/crypto';
import type { KdfParams, Keystore } from '@cupula/crypto';
import {
  hasPendingMigrations,
  isId,
  loadTable,
  migrate,
  notDeleted,
  openDatabase,
  sessions,
  softDelete,
  touch,
  UnknownTableError,
  users,
} from '@cupula/db';
import type { DatabaseHandle, Session } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { PasswordThrottle } from './auth-state.ts';
import { writeBackupFolder } from './backup-folder.ts';
import type { WrittenBackup } from './backup-folder.ts';
import { Core } from './core.ts';
import { silentLogger, systemCtx, userCtx } from './ctx.ts';
import type { Clock, Ctx, Logger } from './ctx.ts';
import { createRegistry } from './entities.ts';
import {
  AUTH_FAILED_MESSAGE,
  ForbiddenError,
  IntegrityError,
  InvalidStateError,
  LockedError,
  RateLimitedError,
  SealedError,
  UnauthorizedError,
  ValidationError,
} from './errors.ts';
import { BACKUP_PARTIAL_NAME, EXPORT_PARTIAL_NAME, removeOrphanPartials } from './partials.ts';
import {
  AUTH_STATE_FILE,
  BACKUPS_DIR,
  DB_FILE,
  EXPORTS_DIR,
  FILES_DIR,
  KEYSTORE_FILE,
  writeFileAtomic,
} from './paths.ts';
import { Scheduler } from './scheduler.ts';
import { recordBackup } from './services/backups.ts';
import { EXPORT_DATA_FILE, exportDataSchema, IMPORT_EXCLUDED_TABLES } from './services/exporter.ts';
import { createServices, ensureDefaultJobs, registerDefaultJobs } from './services/index.ts';
import type { GoogleServiceOptions, Services } from './services/index.ts';
import { seedLifeAreas } from './services/life-areas.ts';
import { reindexUser } from './services/search.ts';
import { cachedSettings, readSettings, REAUTH_REQUIRED_MESSAGE } from './services/settings.ts';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;
/** No máximo uma escrita de `last_seen_at` por sessão neste intervalo. */
export const LAST_SEEN_WRITE_INTERVAL_MS = 60_000;
const MAX_TOKEN_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 300;
const DEFAULT_DISPLAY_NAME = 'Você';
/**
 * Loopback da porta padrão do app. Só é usado quando o cofre é montado sem
 * `google.redirectUri` (chamada direta em teste de domínio); o servidor sempre passa a porta
 * real por `apps/server/src/main.ts`.
 */
const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

/** Texto de ambiente sem espaços; vazio vira `null` (2.2: sem credencial o app sobe normal). */
function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
}

export interface CupulaOptions {
  /** Pasta de dados (`CUPULA_DATA_DIR`). */
  readonly dataDir: string;
  /** Relógio em milissegundos UTC. Padrão: `Date.now`. */
  readonly now?: Clock;
  readonly logger?: Logger;
  readonly scheduler?: {
    /** Liga o laço do agendador assim que o cofre abre. Padrão: desligado. */
    readonly autoStart?: boolean;
    readonly intervalMs?: number;
  };
  /**
   * SOMENTE PARA TESTES: parâmetros de KDF fracos, para os testes não levarem meio segundo
   * por senha. O servidor nunca passa esta opção.
   */
  readonly testKdf?: KdfParams;
  /**
   * Opções da integração com o Google. O servidor monta este bloco a partir do `.env` e da
   * porta real (`apps/server/src/main.ts`); sem ele, o cofre lê `GOOGLE_CLIENT_ID`/
   * `GOOGLE_CLIENT_SECRET` do ambiente e a integração fica `configured: false`.
   */
  readonly google?: GoogleConnectionOptions;
  /**
   * SOMENTE PARA TESTES: subchave `tokens` conhecida, para provar que `close()` a zera. O
   * servidor nunca passa esta opção: a subchave é sempre derivada da chave mestra (2.3).
   */
  readonly testTokensKey?: Buffer;
}

/** O que o servidor sabe da integração antes de a chave mestra ser derivada (2.2 e 4.4). */
export interface GoogleConnectionOptions {
  readonly clientId?: string | null;
  readonly clientSecret?: string | null;
  /** Loopback da porta real do servidor; o padrão só vale para chamada de teste. */
  readonly redirectUri?: string;
}

export interface SessionMeta {
  readonly userAgent?: string;
  /** Id da requisição, só para o log de falhas de autenticação. */
  readonly requestId?: string;
}

/** Onde a senha foi pedida; entra no log de falhas, nunca a senha. */
type AuthAction = 'login' | 'unlock' | 'change-password' | 'reauth';

interface AuthAudit {
  readonly action: AuthAction;
  readonly requestId: string;
}

export interface AuthenticateOptions {
  /**
   * A requisição é ação da pessoa e renova o prazo de inatividade. Requisição de fundo
   * (consulta periódica) passa `false`: valida e aplica o bloqueio, sem renovar. Padrão: sim.
   */
  readonly activity?: boolean;
}

/** `PATCH /settings`: a alteração e, quando ela troca a pasta de backup, a senha mestra. */
export type SettingsUpdate = SettingsPatch;

/** Devolvido por setup e login. O `token` vai para o cookie e não é guardado em lugar nenhum. */
export interface SessionGrant {
  readonly token: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly expiresAt: number;
}

export interface AuthenticatedSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly locked: boolean;
  readonly expiresAt: number;
}

export interface ImportResult {
  readonly tables: number;
  readonly rows: number;
  readonly files: number;
  /** Arquivos listados em `files` cujo conteúdo não veio na pasta da exportação. */
  readonly missingFiles: number;
}

interface OpenState {
  readonly core: Core;
  readonly services: Services;
  readonly scheduler: Scheduler;
  readonly userId: string;
  readonly dbKey: Buffer;
  readonly filesKey: Buffer;
  /** Subchave `tokens` (2.3): cifra o refresh token e o `code_verifier`; some no `close()`. */
  readonly tokensKey: Buffer;
}

function readCount(row: unknown): number {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'n') : 0;
  return typeof value === 'number' ? value : 0;
}

/**
 * Objeto único do processo: guarda o estado (`uninitialized | sealed | open`), a pasta de
 * dados e, com o cofre aberto, o banco, a chave de arquivos, os serviços e o agendador.
 */
export class Vault {
  readonly dataDir: string;
  readonly #now: Clock;
  readonly #logger: Logger;
  readonly #testKdf: KdfParams | undefined;
  readonly #testTokensKey: Buffer | undefined;
  readonly #google: GoogleConnectionOptions | undefined;
  readonly #schedulerOptions: NonNullable<CupulaOptions['scheduler']>;
  readonly #throttle: PasswordThrottle;
  /** Último uso de cada sessão, exato; o banco recebe isso no máximo uma vez por minuto. */
  readonly #lastSeen = new Map<string, number>();
  #open: OpenState | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: CupulaOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.#now = options.now ?? Date.now;
    this.#logger = options.logger ?? silentLogger;
    this.#testKdf = options.testKdf;
    this.#testTokensKey = options.testTokensKey;
    this.#google = options.google;
    this.#schedulerOptions = options.scheduler ?? {};
    this.#throttle = new PasswordThrottle(path.join(this.dataDir, AUTH_STATE_FILE), this.#now);
  }

  get state(): ServerState {
    if (this.#open !== undefined) {
      return 'open';
    }
    return existsSync(this.#keystorePath) ? 'sealed' : 'uninitialized';
  }

  /** Serviços de domínio. Só existem com o cofre aberto. */
  get services(): Services {
    return this.#requireOpen().services;
  }

  get scheduler(): Scheduler {
    return this.#requireOpen().scheduler;
  }

  /** Contexto de uma requisição do usuário autenticado. */
  ctx(session: { readonly userId: string }, requestId: string): Ctx {
    return userCtx(session.userId, requestId, this.#now);
  }

  get #keystorePath(): string {
    return path.join(this.dataDir, KEYSTORE_FILE);
  }

  get #dbPath(): string {
    return path.join(this.dataDir, DB_FILE);
  }

  #requireOpen(): OpenState {
    if (this.#open === undefined) {
      if (this.state === 'uninitialized') {
        throw new InvalidStateError('A Cúpula ainda não foi configurada.');
      }
      throw new SealedError();
    }
    return this.#open;
  }

  /**
   * Fila única para tudo que deriva chave: cada derivação aloca 256 MiB, e pedidos
   * simultâneos não podem multiplicar isso. Também impede dois setups ao mesmo tempo.
   */
  #exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  get #parseOptions(): { allowWeakKdfForTests?: boolean } {
    return this.#testKdf === undefined ? {} : { allowWeakKdfForTests: true };
  }

  get #createOptions(): { kdfParams?: KdfParams } {
    return this.#testKdf === undefined ? {} : { kdfParams: this.#testKdf };
  }

  async #readKeystore(): Promise<Keystore> {
    const parsed: unknown = JSON.parse(await readFile(this.#keystorePath, 'utf8'));
    return parseKeystore(parsed, this.#parseOptions);
  }

  static #assertPolicy(password: string): void {
    try {
      assertPasswordPolicy(password);
    } catch (error) {
      if (error instanceof WeakPasswordError) {
        // A mensagem da política só fala de tamanho; nunca repete a senha.
        throw new ValidationError(error.message);
      }
      throw error;
    }
  }

  /**
   * Confere a senha desembrulhando a chave mestra. Com a espera ativa nem tenta derivar.
   * Quem chama zera a chave devolvida.
   */
  async #verifyPassword(password: string, audit: AuthAudit): Promise<Buffer> {
    await this.#assertAllowed(audit);
    const keystore = await this.#readKeystore();
    let masterKey: Buffer;
    try {
      masterKey = await unlockKeystore(keystore, password, this.#parseOptions);
    } catch (error) {
      if (error instanceof InvalidPasswordError) {
        await this.#registerFailure(audit);
        throw new UnauthorizedError(AUTH_FAILED_MESSAGE);
      }
      throw error;
    }
    await this.#throttle.reset();
    return masterKey;
  }

  /** Confere o limite de tentativas e deixa rastro no log quando ele recusa (ASVS V7). */
  async #assertAllowed(audit: AuthAudit): Promise<void> {
    try {
      await this.#throttle.assertAllowed();
    } catch (error) {
      if (error instanceof RateLimitedError) {
        this.#logger.warn('Tentativa de senha recusada pelo limite de tentativas.', {
          event: 'auth.throttled',
          action: audit.action,
          requestId: audit.requestId,
          retryAfterMs: error.retryAfterMs,
        });
      }
      throw error;
    }
  }

  /** Conta a falha e a registra no log, com a contagem; nunca com a senha. */
  async #registerFailure(audit: AuthAudit): Promise<void> {
    const { failures, delayMs } = await this.#throttle.registerFailure();
    this.#logger.warn('Senha incorreta.', {
      event: 'auth.failed',
      action: audit.action,
      requestId: audit.requestId,
      failures,
    });
    if (delayMs > 0) {
      this.#logger.warn('Limite de tentativas atingido; espera iniciada.', {
        event: 'auth.lockout',
        action: audit.action,
        requestId: audit.requestId,
        failures,
        delayMs,
      });
    }
  }

  #buildOpenState(
    handle: DatabaseHandle,
    dbKey: Buffer,
    filesKey: Buffer,
    tokensKey: Buffer,
    userId: string,
  ): OpenState {
    const core = new Core({
      handle,
      registry: createRegistry(),
      dataDir: this.dataDir,
      fileStore: new DiskFileStore(path.join(this.dataDir, FILES_DIR)),
      filesKey,
      dbKey,
      logger: this.#logger,
      now: this.#now,
    });
    const services = createServices(core, this.#googleServiceOptions(tokensKey));
    const scheduler = new Scheduler(core);
    registerDefaultJobs(scheduler, core, services, {
      // Sessão expirada pela limpeza também sai do mapa em memória (REV-0-25).
      onSessionsEnded: (ids) => {
        for (const id of ids) {
          this.#lastSeen.delete(id);
        }
      },
    });
    return { core, services, scheduler, userId, dbKey, filesKey, tokensKey };
  }

  /**
   * Opções do serviço do Google (4.4). A subchave `tokens` vem da chave mestra, nunca do
   * banco; as credenciais vêm do bloco do servidor ou, na falta dele, do ambiente. Nenhum
   * valor daqui vai para log (6.4).
   */
  #googleServiceOptions(tokensKey: Buffer): GoogleServiceOptions {
    const google = this.#google;
    const clientId = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_ID : google.clientId,
    );
    const clientSecret /* scan-secrets: allow (identificador) */ = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_SECRET : google.clientSecret, // scan-secrets: allow (identificador, não é valor)
    );
    return {
      tokensKey,
      redirectUri: google?.redirectUri ?? DEFAULT_GOOGLE_REDIRECT_URI,
      clientId,
      clientSecret,
    };
  }

  #activate(open: OpenState): void {
    ensureDefaultJobs(open.scheduler, open.core, open.userId);
    // Cofre novo e cofre antigo ganham o calendário "Pessoal" **aqui**, na abertura: o
    // primeiro uso da fase 2 precisa de destino para evento, e `GET /calendars` não escreve
    // (REV-2-02 e SEG-2-10). Idempotente: com calendário, não faz nada.
    open.services.calendars.ensureDefault(userCtx(open.userId, 'startup', this.#now));
    this.#open = open;
    if (this.#schedulerOptions.autoStart === true) {
      open.scheduler.start(this.#schedulerOptions.intervalMs);
    }
    this.#logger.info('Cofre aberto.');
  }

  #createSession(open: OpenState, meta: SessionMeta, summary: string): SessionGrant {
    const token = generateToken();
    const now = this.#now();
    const expiresAt = now + SESSION_TTL_MS;
    const { core, userId } = open;
    const ctx = userCtx(userId, 'auth', this.#now);
    const sessionId = core.mutate(
      ctx,
      // Sem retrato: a linha da sessão tem o hash do token, que não vai para o histórico.
      { action: 'custom', entityType: 'session', entityId: userId, summary, snapshot: () => null },
      () => {
        const [row] = core.db
          .insert(sessions)
          .values({
            userId,
            createdAt: now,
            updatedAt: now,
            tokenHash: hashToken(token),
            expiresAt,
            lastSeenAt: now,
            userAgent:
              meta.userAgent?.replace(/\p{Cc}/gu, '').slice(0, MAX_USER_AGENT_LENGTH) ?? null,
          })
          .returning({ id: sessions.id })
          .all();
        if (row === undefined) {
          throw new Error('A sessão não foi criada.');
        }
        return row.id;
      },
    );
    this.#lastSeen.set(sessionId, now);
    return { token, sessionId, userId, expiresAt };
  }

  /**
   * Cria cofre de chaves e banco. O `keystore.json` é gravado por último: se algo falhar
   * antes, a pasta volta a ficar sem banco e o estado continua `uninitialized`.
   */
  async #initialize(
    password: string,
    seed: (open: OpenState) => Promise<void>,
  ): Promise<OpenState> {
    if (this.state !== 'uninitialized') {
      throw new InvalidStateError('A Cúpula já foi configurada.');
    }
    Vault.#assertPolicy(password);
    await mkdir(this.dataDir, { recursive: true });
    if (existsSync(this.#dbPath)) {
      throw new InvalidStateError(
        'A pasta de dados tem um banco, mas não tem o cofre de chaves. Restaure um backup ou use outra pasta.',
      );
    }
    const filesDir = path.join(this.dataDir, FILES_DIR);
    const hadFilesDir = existsSync(filesDir);

    const { keystore, masterKey } = await createKeystore(password, this.#createOptions);
    let dbKey: Buffer;
    let filesKey: Buffer;
    let tokensKey: Buffer;
    try {
      dbKey = deriveSubkey(masterKey, 'db');
      filesKey = deriveSubkey(masterKey, 'files');
      // Fase 3 (2.3): subchave própria dos segredos de integração; morre no `close()`.
      tokensKey = this.#testTokensKey ?? deriveSubkey(masterKey, 'tokens');
    } finally {
      zeroize(masterKey);
    }

    let handle: DatabaseHandle | undefined;
    try {
      handle = openDatabase({ path: this.#dbPath, key: dbKey });
      migrate(handle);
      // O usuário provisório só serve para montar os serviços; a semente define o definitivo.
      const draft = this.#buildOpenState(handle, dbKey, filesKey, tokensKey, '');
      await seed(draft);
      const user = handle.db
        .select({ id: users.id })
        .from(users)
        .where(notDeleted(users))
        .orderBy(asc(users.createdAt), asc(users.id))
        .get();
      if (user === undefined) {
        throw new ValidationError('Os dados não têm nenhum usuário.');
      }
      await writeFileAtomic(this.#keystorePath, `${JSON.stringify(keystore, null, 2)}\n`);
      return { ...draft, userId: user.id };
    } catch (error) {
      handle?.close();
      zeroize(dbKey);
      zeroize(filesKey);
      zeroize(tokensKey);
      for (const suffix of ['', '-wal', '-shm']) {
        await rm(`${this.#dbPath}${suffix}`, { force: true }).catch(() => undefined);
      }
      if (!hadFilesDir) {
        await rm(filesDir, { recursive: true, force: true }).catch(() => undefined);
      }
      throw error;
    }
  }

  /** Só em `uninitialized`: cria o cofre, o banco, o usuário, as áreas padrão e a primeira sessão. */
  setup(password: string, meta: SessionMeta = {}): Promise<SessionGrant> {
    return this.#exclusive(async () => {
      const open = await this.#initialize(password, (draft) => {
        const now = this.#now();
        draft.core.transaction(() => {
          const [user] = draft.core.db
            .insert(users)
            .values({ displayName: DEFAULT_DISPLAY_NAME, createdAt: now, updatedAt: now })
            .returning({ id: users.id })
            .all();
          if (user === undefined) {
            throw new Error('O usuário não foi criado.');
          }
          seedLifeAreas(draft.core.db, user.id, now);
        });
        return Promise.resolve();
      });
      this.#activate(open);
      return this.#createSession(open, meta, 'Cúpula configurada e sessão iniciada');
    });
  }

  /**
   * Só em `uninitialized`: cria o cofre com a senha dada e carrega uma exportação
   * (`data.json` e `files/<id>`), cifrando os arquivos de novo. Não cria sessão.
   */
  setupFromExport(password: string, exportDir: string): Promise<ImportResult> {
    return this.#exclusive(async () => {
      if (this.state !== 'uninitialized') {
        throw new InvalidStateError('A importação só funciona em uma pasta de dados vazia.');
      }
      const filesDir = path.join(this.dataDir, FILES_DIR);
      if (existsSync(filesDir) && readdirSync(filesDir).length > 0) {
        throw new InvalidStateError('A importação só funciona em uma pasta de dados vazia.');
      }
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(path.join(exportDir, EXPORT_DATA_FILE), 'utf8'));
      } catch {
        throw new ValidationError('Não foi possível ler o data.json da exportação.');
      }
      const parsed = exportDataSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ValidationError('O data.json da exportação tem formato inválido.');
      }
      const tables = Object.entries(parsed.data.tables).filter(
        ([name]) => !IMPORT_EXCLUDED_TABLES.includes(name),
      );
      // A pasta já foi conferida vazia: sai agora para que, se a importação falhar, a limpeza
      // de `#initialize` leve junto os blobs gravados por esta execução (REV-0-15).
      if (existsSync(filesDir)) {
        await rmdir(filesDir);
      }

      let rows = 0;
      let fileCount = 0;
      let missingFiles = 0;
      const open = await this.#initialize(password, async ({ core }) => {
        try {
          core.transaction(() => {
            // A ordem das tabelas no JSON não segue as chaves estrangeiras.
            core.handle.sqlite.pragma('defer_foreign_keys = ON');
            for (const [name, tableRows] of tables) {
              rows += loadTable(core.handle, name, tableRows).inserted;
            }
          });
        } catch (error) {
          if (error instanceof UnknownTableError) {
            throw new ValidationError('A exportação tem uma tabela que esta versão não conhece.');
          }
          throw error;
        }

        const fileRows = parsed.data.tables.files ?? [];
        for (const row of fileRows) {
          const { id, storage_key: storageKey, sha256 } = row;
          // Os ids viram nome de arquivo logo abaixo: só passa o que for id de verdade.
          if (!isId(id) || !isId(storageKey)) {
            throw new ValidationError('A exportação tem um arquivo com identificador inválido.');
          }
          const source = path.join(exportDir, FILES_DIR, id);
          if (!existsSync(source)) {
            // A linha entra (a exportação pode ter vindo sem o arquivo), mas quem importou
            // fica sabendo quantos ficaram de fora.
            missingFiles += 1;
            continue;
          }
          const plain = await readFile(source);
          if (createHash('sha256').update(plain).digest('hex') !== sha256) {
            throw new IntegrityError('Um arquivo da exportação não confere com o seu SHA-256.');
          }
          await core.fileStore.put(storageKey, encryptBlob(core.filesKey, plain, id));
          fileCount += 1;
        }

        // O índice de busca não vai na exportação: é refeito a partir dos dados.
        core.transaction(() => {
          const everyone = core.db
            .select({ id: users.id })
            .from(users)
            .where(notDeleted(users))
            .all();
          for (const user of everyone) {
            reindexUser(core, user.id);
          }
        });
      });
      this.#activate(open);
      if (missingFiles > 0) {
        this.#logger.warn('Arquivos listados na exportação não foram encontrados.', {
          missingFiles,
        });
      }
      return { tables: tables.length, rows, files: fileCount, missingFiles };
    });
  }

  /** Abre o banco: migra (com backup antes, se o banco já tinha dados) e acha o usuário. */
  async #unseal(masterKey: Buffer): Promise<OpenState> {
    if (!existsSync(this.#dbPath)) {
      throw new InvalidStateError('O banco de dados não está na pasta de dados.');
    }
    const dbKey = deriveSubkey(masterKey, 'db');
    const filesKey = deriveSubkey(masterKey, 'files');
    const tokensKey = this.#testTokensKey ?? deriveSubkey(masterKey, 'tokens');
    let handle: DatabaseHandle | undefined;
    try {
      handle = openDatabase({ path: this.#dbPath, key: dbKey });
      const tableCount = readCount(
        handle.sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get(),
      );
      let preMigration: WrittenBackup | undefined;
      if (hasPendingMigrations(handle) && tableCount > 0) {
        preMigration = await writeBackupFolder({
          handle,
          dataDir: this.dataDir,
          fileStore: new DiskFileStore(path.join(this.dataDir, FILES_DIR)),
          // Sempre na pasta padrão: as preferências estão no banco que ainda vai ser migrado.
          root: path.join(this.dataDir, BACKUPS_DIR),
          kind: 'pre_migration',
          now: this.#now(),
        });
        this.#logger.info('Backup feito antes da migração.');
      }
      migrate(handle);

      const user = handle.db
        .select({ id: users.id })
        .from(users)
        .where(notDeleted(users))
        .orderBy(asc(users.createdAt), asc(users.id))
        .get();
      if (user === undefined) {
        throw new InvalidStateError('O banco de dados não tem usuário.');
      }
      const open = this.#buildOpenState(handle, dbKey, filesKey, tokensKey, user.id);
      if (preMigration !== undefined) {
        recordBackup(
          open.core,
          systemCtx(user.id, 'pre-migration', this.#now),
          'pre_migration',
          preMigration,
        );
      }
      return open;
    } catch (error) {
      handle?.close();
      zeroize(dbKey);
      zeroize(filesKey);
      zeroize(tokensKey);
      throw error;
    }
  }

  /**
   * Na abertura, nenhuma exportação ou backup está em andamento neste processo: pasta
   * provisória que sobrou é de um processo que caiu no meio (REV-0-02 e REV-0-14). A de
   * exportação tem dados em claro e não pode ficar esquecida no disco.
   */
  async #removeOrphanPartials(open: OpenState): Promise<void> {
    await removeOrphanPartials(
      path.join(this.dataDir, EXPORTS_DIR),
      EXPORT_PARTIAL_NAME,
      this.#logger,
    );
    const backupRoots = new Set([path.join(this.dataDir, BACKUPS_DIR)]);
    const configured = readSettings(open.core.db, open.userId).backup.dir;
    if (configured !== null) {
      backupRoots.add(configured);
    }
    for (const root of backupRoots) {
      await removeOrphanPartials(root, BACKUP_PARTIAL_NAME, this.#logger);
    }
  }

  /** Encerra todas as sessões vivas do usuário. */
  #endAllSessions(open: OpenState): void {
    const now = this.#now();
    open.core.transaction(() => {
      open.core.db
        .update(sessions)
        .set(softDelete(now))
        .where(and(eq(sessions.userId, open.userId), notDeleted(sessions)))
        .run();
    });
    this.#lastSeen.clear();
  }

  /**
   * Em `sealed`, abre o banco e encerra as sessões que ficaram de antes; em `open`, só
   * confere a senha. Cria uma sessão.
   */
  login(password: string, meta: SessionMeta = {}): Promise<SessionGrant> {
    return this.#exclusive(async () => {
      if (this.state === 'uninitialized') {
        throw new InvalidStateError('A Cúpula ainda não foi configurada.');
      }
      const masterKey = await this.#verifyPassword(password, {
        action: 'login',
        requestId: meta.requestId ?? 'auth',
      });
      try {
        if (this.#open === undefined) {
          const open = await this.#unseal(masterKey);
          // Reiniciar encerra o acesso: um cookie de antes não pode voltar a valer só
          // porque alguém fez login depois.
          this.#endAllSessions(open);
          await this.#removeOrphanPartials(open);
          this.#activate(open);
        }
      } finally {
        zeroize(masterKey);
      }
      return this.#createSession(this.#requireOpen(), meta, 'Sessão iniciada');
    });
  }

  #findSession(open: OpenState, sessionId: string): Session {
    const row = open.core.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .get();
    if (row === undefined) {
      throw new UnauthorizedError();
    }
    return row;
  }

  #endSession(open: OpenState, sessionId: string, now: number): void {
    open.core.db
      .update(sessions)
      .set(softDelete(now))
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .run();
    this.#lastSeen.delete(sessionId);
  }

  /**
   * Valida o token do cookie. Aplica a expiração absoluta e o bloqueio por inatividade
   * (marcando `locked_at`). Lança `UnauthorizedError` se não houver sessão válida, o que
   * inclui o cofre fechado: reiniciar o servidor encerra o acesso até novo login.
   */
  authenticate(token: string, options: AuthenticateOptions = {}): AuthenticatedSession {
    const open = this.#open;
    if (open === undefined || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new UnauthorizedError();
    }
    const { db } = open.core;
    const row = db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, hashToken(token)), notDeleted(sessions)))
      .get();
    if (row === undefined) {
      throw new UnauthorizedError();
    }
    const now = this.#now();
    if (now >= row.expiresAt) {
      open.core.transaction(() => {
        this.#endSession(open, row.id, now);
      });
      throw new UnauthorizedError();
    }

    let locked = row.lockedAt !== null;
    if (!locked) {
      const lastSeen = Math.max(row.lastSeenAt, this.#lastSeen.get(row.id) ?? 0);
      const autoLockMs = cachedSettings(open.core, row.userId).autoLockMinutes * 60_000;
      if (now - lastSeen >= autoLockMs) {
        locked = true;
        db.update(sessions)
          .set({ lockedAt: now, ...touch(now) })
          .where(eq(sessions.id, row.id))
          .run();
      } else if (options.activity !== false) {
        this.#lastSeen.set(row.id, now);
        if (now - row.lastSeenAt >= LAST_SEEN_WRITE_INTERVAL_MS) {
          db.update(sessions)
            .set({ lastSeenAt: now, ...touch(now) })
            .where(eq(sessions.id, row.id))
            .run();
        }
      }
    }
    return { userId: row.userId, sessionId: row.id, locked, expiresAt: row.expiresAt };
  }

  /** Bloqueio manual da sessão. */
  lock(sessionId: string): void {
    const open = this.#requireOpen();
    const session = this.#findSession(open, sessionId);
    if (session.lockedAt !== null) {
      return;
    }
    const now = this.#now();
    open.core.mutate(
      userCtx(session.userId, 'auth', this.#now),
      {
        action: 'custom',
        entityType: 'session',
        entityId: session.userId,
        summary: 'Sessão bloqueada',
        snapshot: () => null,
      },
      () => {
        open.core.db
          .update(sessions)
          .set({ lockedAt: now, ...touch(now) })
          .where(eq(sessions.id, sessionId))
          .run();
      },
    );
    // SEG-3-08: bloquear = esquecer o access token do Google por enquanto. O cofre continua
    // aberto (o job de polling segue rodando), então o próximo poll renova o token: custa um
    // `refresh` e tira da memória um segredo que ninguém precisa enquanto a tela está travada.
    open.services.googleAccounts.dispose();
  }

  /** Desbloqueia a sessão conferindo a senha (sujeito ao limite de tentativas). */
  unlock(sessionId: string, password: string, requestId = 'auth'): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      zeroize(await this.#verifyPassword(password, { action: 'unlock', requestId }));
      const now = this.#now();
      open.core.mutate(
        userCtx(session.userId, 'auth', this.#now),
        {
          action: 'custom',
          entityType: 'session',
          entityId: session.userId,
          summary: 'Sessão desbloqueada',
          snapshot: () => null,
        },
        () => {
          open.core.db
            .update(sessions)
            .set({ lockedAt: null, lastSeenAt: now, ...touch(now) })
            .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
            .run();
        },
      );
      this.#lastSeen.set(sessionId, now);
    });
  }

  /** Encerra a sessão. Idempotente. */
  logout(sessionId: string): void {
    const open = this.#requireOpen();
    const session = open.core.db
      .select({ userId: sessions.userId })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .get();
    if (session === undefined) {
      return;
    }
    open.core.mutate(
      userCtx(session.userId, 'auth', this.#now),
      {
        action: 'custom',
        entityType: 'session',
        entityId: session.userId,
        summary: 'Sessão encerrada',
        snapshot: () => null,
      },
      () => {
        this.#endSession(open, sessionId, this.#now());
      },
    );
  }

  /**
   * Troca a senha mestra: reembrulha a chave mestra, grava o cofre de forma atômica e
   * encerra as outras sessões. Banco e arquivos não são recriptografados.
   */
  changePassword(
    sessionId: string,
    currentPassword: string,
    newPassword: string,
    requestId = 'auth',
  ): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      if (session.lockedAt !== null) {
        throw new LockedError();
      }
      Vault.#assertPolicy(newPassword);
      const audit: AuthAudit = { action: 'change-password', requestId };
      await this.#assertAllowed(audit);
      const keystore = await this.#readKeystore();
      let rewrapped: Keystore;
      try {
        rewrapped = await rewrapKeystore(keystore, currentPassword, newPassword, {
          ...this.#createOptions,
          ...this.#parseOptions,
        });
      } catch (error) {
        if (error instanceof InvalidPasswordError) {
          await this.#registerFailure(audit);
          throw new UnauthorizedError(AUTH_FAILED_MESSAGE);
        }
        throw error;
      }
      await this.#throttle.reset();
      await writeFileAtomic(this.#keystorePath, `${JSON.stringify(rewrapped, null, 2)}\n`);

      const now = this.#now();
      open.core.mutate(
        userCtx(session.userId, 'auth', this.#now),
        {
          action: 'custom',
          entityType: 'vault',
          entityId: session.userId,
          summary: 'Senha mestra alterada; outras sessões encerradas',
          snapshot: () => null,
        },
        () => {
          open.core.db
            .update(sessions)
            .set(softDelete(now))
            .where(
              and(
                eq(sessions.userId, session.userId),
                ne(sessions.id, sessionId),
                notDeleted(sessions),
              ),
            )
            .run();
        },
      );
      this.#lastSeen.clear();
      this.#lastSeen.set(sessionId, now);
    });
  }

  /**
   * Reautenticação para ação sensível: confere a senha mestra de uma sessão aberta e
   * desbloqueada, com o mesmo limite de tentativas do login. Senha errada é o erro genérico.
   */
  confirmPassword(sessionId: string, password: string, requestId: string): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      if (session.lockedAt !== null) {
        throw new LockedError();
      }
      zeroize(await this.#verifyPassword(password, { action: 'reauth', requestId }));
    });
  }

  /**
   * Altera as preferências. Trocar a pasta de backup exige a senha mestra na mesma chamada:
   * quem tem só a sessão (cookie vazado, XSS, agente) não redireciona os backups. A pasta é
   * validada antes de a senha ser conferida, para entrada inválida não gastar tentativa.
   */
  async updateSettings(ctx: Ctx, sessionId: string, input: SettingsUpdate): Promise<Settings> {
    const { password, ...patch } = input;
    const { settings } = this.services;
    if (!settings.prepare(ctx, patch).reauthenticate) {
      return settings.patch(ctx, patch);
    }
    if (password === undefined) {
      throw new ForbiddenError(REAUTH_REQUIRED_MESSAGE);
    }
    await this.confirmPassword(sessionId, password, ctx.requestId);
    return this.services.settings.patch(ctx, patch, { reauthenticated: true });
  }

  /** Exportação completa em claro: exige a senha mestra na mesma chamada. */
  async exportPlain(ctx: Ctx, sessionId: string, password: string): Promise<ExportResult> {
    await this.confirmPassword(sessionId, password, ctx.requestId);
    return this.services.exporter.exportAll(ctx);
  }

  /** Fecha o banco e zera as chaves da memória. O estado volta a `sealed`. */
  close(): void {
    const open = this.#open;
    if (open === undefined) {
      return;
    }
    this.#open = undefined;
    open.scheduler.stop();
    // Fase 3 (2.3 e 4.4): o cache de access token morre antes do banco — nenhum token sobra
    // em memória depois do fechamento.
    open.services.googleAccounts.dispose();
    open.core.handle.close();
    zeroize(open.dbKey);
    zeroize(open.filesKey);
    // Fase 3 (2.3 e 6.4): a subchave `tokens` não sobrevive ao fechamento; o cache de access
    // token em memória morre junto com o objeto de serviços que a segura.
    zeroize(open.tokensKey);
    this.#lastSeen.clear();
    this.#logger.info('Cofre fechado.');
  }
}

/** Ponto de entrada único do domínio. */
export function createCupula(options: CupulaOptions): Vault {
  return new Vault(options);
}
