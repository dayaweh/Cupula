import {
  DEFAULT_SETTINGS,
  docToMarkdown,
  editorDocSchema,
  setTaggingsInputSchema,
  settingsSchema,
  taggingsQuerySchema,
  type ActivityEntry,
  type Backup,
  type EditorDoc,
  type ErrorCode,
  type FileMeta,
  type Job,
  type LifeArea,
  type NoteDbField,
  type NoteDbRow,
  type NoteTemplateDetail,
  type Notification,
  type PageAncestor,
  type PageDetail,
  type PageGraph,
  type PageLink,
  type PageLinkTarget,
  type PageSummary,
  type PageVersionDetail,
  type PageVersionKind,
  type PageVersionSummary,
  type Reminder,
  type SearchHit,
  type ServerState,
  type Settings,
  type Status,
  type Tag,
} from '@cupula/contracts';
import { vi } from 'vitest';

/** Senha mestra do servidor de mentira. */
export const FAKE_PASSWORD = 'uma frase bem comprida';
const ORIGIN = 'http://cupula.localhost:4317';
const PREFIX = '/api/v1';

export interface FakeCall {
  method: string;
  /** Caminho depois de `/api/v1`. */
  path: string;
  query: URLSearchParams;
  headers: Headers;
  credentials: RequestCredentials | undefined;
  /** Corpo como foi enviado (texto), e já interpretado. */
  rawBody: string | undefined;
  body: unknown;
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  /** Corpo fora do JSON (exportação em Markdown), com o tipo que o servidor devolveria. */
  raw?: { text: string; contentType: string };
}

function ok(body: unknown, status = 200): Reply {
  return { status, body };
}

function fail(
  status: number,
  code: ErrorCode,
  message: string,
  headers?: Record<string, string>,
): Reply {
  return { status, body: { error: { code, message } }, ...(headers ? { headers } : {}) };
}

/** Erro com `details`, como o `409` de revisão do conteúdo (seção 2.7). */
function failWithDetails(
  status: number,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown>,
): Reply {
  return { status, body: { error: { code, message, details } } };
}

/** Título normalizado, a mesma ideia de `tagNameKey` (sem caixa e sem acento). */
function noteTitleKey(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();
}

/** Alvos `[[ ]]` de um documento, na ordem em que aparecem, sem repetir. */
function collectWikilinkTargets(doc: EditorDoc): string[] {
  const targets = new Set<string>();
  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (node['type'] === 'wikilink') {
      const attrs = node['attrs'];
      if (isRecord(attrs) && typeof attrs['target'] === 'string') targets.add(attrs['target']);
    }
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };
  for (const block of doc.content) visit(block);
  return [...targets];
}

/** Registro interno da página: metadados + conteúdo, como `pages` + `page_contents`. */
interface FakePageRecord {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  coverFileId: string | null;
  coverColor: string | null;
  position: number;
  isFavorite: boolean;
  isPinned: boolean;
  inboxedAt: number | null;
  contentUpdatedAt: number | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  doc: EditorDoc;
  revision: number;
}

/** Versão guardada: resumo + documento, como `page_versions`. */
interface FakeVersionRecord extends PageVersionSummary {
  doc: EditorDoc;
  data: Record<string, unknown> | null;
}

/** Vínculo `[[ ]]`, resolvido ou pendente (seção 2.5). */
interface FakePageLink {
  id: string;
  sourceId: string;
  targetId: string | null;
  targetTitleKey: string;
  createdAt: number;
}

interface FakeOwnTemplate {
  ref: string;
  name: string;
  description: string;
  icon: string | null;
  doc: EditorDoc;
}

/** Opções de `addPage`, só para preparar o estado dos testes. */
export interface FakePageOptions {
  parentId?: string | null;
  icon?: string | null;
  favorite?: boolean;
  pinned?: boolean;
  inbox?: boolean;
  position?: number;
  doc?: EditorDoc;
  contentUpdatedAt?: number | null;
}

/** Modelos embutidos de mentira: bastam dois para o fake exercitar a lista mista. */
const FAKE_BUILTIN_TEMPLATES = [
  {
    ref: 'b.meeting',
    name: 'Reunião',
    description: 'Pauta, decisões e próximos passos.',
    icon: '🗓️',
  },
  {
    ref: 'b.journal',
    name: 'Diário',
    description: 'Um registro do dia.',
    icon: '📔',
  },
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(body: unknown, key: string): string {
  const value = isRecord(body) ? body[key] : undefined;
  return typeof value === 'string' ? value : '';
}

/** Página de lista por cursor numérico, como as rotas da fase 0 do fake. */
function paginate<T>(
  items: readonly T[],
  query: URLSearchParams,
  fallbackLimit = 50,
): { items: T[]; nextCursor: string | null } {
  const limit = Math.max(1, Number(query.get('limit') ?? String(fallbackLimit)));
  const start = Math.max(0, Number(query.get('cursor') ?? '0'));
  const page = items.slice(start, start + limit);
  const next = start + limit;
  return { items: page, nextCursor: next < items.length ? String(next) : null };
}

function isDbFieldType(value: unknown): value is NoteDbField['fieldType'] {
  return (
    value === 'text' ||
    value === 'number' ||
    value === 'date' ||
    value === 'checkbox' ||
    value === 'select' ||
    value === 'url' ||
    value === 'file'
  );
}

function isDbValue(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/**
 * Servidor da Cúpula de mentira, em memória, para os testes do front. Guarda o estado,
 * responde às rotas da fase 0 no formato dos contratos e anota cada chamada recebida.
 */
export class FakeApi {
  state: ServerState = 'open';
  authenticated = true;
  locked = false;
  version = '0.0.0-teste';
  /** Quando há valor, as rotas de senha respondem `429` com esse `Retry-After`. */
  retryAfterSeconds: number | null = null;
  /** Simula o servidor fora do ar: toda chamada falha na rede. */
  offline = false;
  settings: Settings = structuredClone(DEFAULT_SETTINGS);
  tags: Tag[] = [];
  /** Tags por entidade (`GET/PUT /taggings`), como a tabela `taggings` da fase 0. */
  taggings: { entityType: string; entityId: string; tagIds: string[] }[] = [];
  lifeAreas: LifeArea[] = [];
  reminders: Reminder[] = [];
  notifications: Notification[] = [];
  activity: ActivityEntry[] = [];
  backups: Backup[] = [];
  jobs: Job[] = [];
  searchHits: SearchHit[] = [];
  /** Páginas de Anotações: metadados + documento + revisão. */
  pages: FakePageRecord[] = [];
  pageVersions: FakeVersionRecord[] = [];
  noteLinks: FakePageLink[] = [];
  noteDbFields: NoteDbField[] = [];
  noteDbRows: NoteDbRow[] = [];
  noteTemplates: FakeOwnTemplate[] = [];
  files: FileMeta[] = [];
  /** Anexos: qual arquivo entrou em qual página no upload multipart. */
  attachments: { fileId: string; pageId: string | null }[] = [];
  /** Respostas forçadas por rota (`"POST /tags"`), no lugar do comportamento normal. */
  readonly forced = new Map<string, Reply>();
  /** Respostas forçadas só quando a chamada satisfaz o predicado (ex.: documento enviado). */
  readonly forcedWhen = new Map<string, { when: (call: FakeCall) => boolean; reply: Reply }[]>();
  readonly calls: FakeCall[] = [];
  now = Date.UTC(2026, 10, 13, 15, 0);
  #nextId = 1;

  id(): string {
    const id = `00000000-0000-7000-8000-${this.#nextId.toString(16).padStart(12, '0')}`;
    this.#nextId += 1;
    return id;
  }

  status(): Status {
    return {
      state: this.state,
      authenticated: this.authenticated,
      locked: this.locked,
      version: this.version,
    };
  }

  /** Chamadas feitas a uma rota, ex.: `callsTo('POST', '/tags')`. */
  callsTo(method: string, path: string): FakeCall[] {
    return this.calls.filter((call) => call.method === method && call.path === path);
  }

  force(route: string, status: number, code: ErrorCode, message = 'Erro simulado.'): void {
    this.forced.set(route, fail(status, code, message));
  }

  /**
   * Falha só na chamada que satisfizer `when` (ex.: o segundo `PATCH` que devolve o documento
   * do servidor). As demais chamadas à mesma rota seguem o comportamento normal.
   */
  forceWhen(
    route: string,
    when: (call: FakeCall) => boolean,
    status: number,
    code: ErrorCode,
    message = 'Erro simulado.',
  ): void {
    const entries = this.forcedWhen.get(route) ?? [];
    entries.push({ when, reply: fail(status, code, message) });
    this.forcedWhen.set(route, entries);
  }

  /** Remove as falhas condicionais de uma rota (as incondicionais ficam). */
  clearForcedWhen(route: string): void {
    this.forcedWhen.delete(route);
  }

  addReminder(title: string, dueAt: number, status: Reminder['status'] = 'pending'): Reminder {
    const reminder: Reminder = {
      id: this.id(),
      title,
      dueAt,
      rrule: null,
      status,
      snoozedUntil: null,
      entityType: null,
      entityId: null,
      createdAt: this.now,
      updatedAt: this.now,
    };
    this.reminders.push(reminder);
    return reminder;
  }

  addNotification(title: string, read = false): Notification {
    const notification: Notification = {
      id: this.id(),
      reminderId: null,
      title,
      body: null,
      link: null,
      readAt: read ? this.now : null,
      createdAt: this.now,
    };
    this.notifications.push(notification);
    return notification;
  }

  addBackup(kind: Backup['kind'] = 'auto'): Backup {
    const backup: Backup = {
      id: this.id(),
      kind,
      path: `C:\\dados\\backups\\${this.backups.length + 1}`,
      size: 1_572_864,
      sha256: 'a'.repeat(64),
      verifiedAt: null,
      createdAt: this.now,
    };
    this.backups.push(backup);
    return backup;
  }

  log(
    action: ActivityEntry['action'],
    entityType: string,
    entityId: string,
    summary: string,
    undoable = action !== 'custom',
  ): ActivityEntry {
    const entry: ActivityEntry = {
      id: this.id(),
      actorType: 'user',
      actorId: null,
      action,
      entityType,
      entityId,
      summary,
      before: null,
      after: null,
      requestId: null,
      undoneAt: null,
      undoOfId: null,
      undoable,
      createdAt: this.now,
    };
    this.activity.unshift(entry);
    return entry;
  }

  /* ---------- Estado inicial de Anotações, para os testes ---------- */

  /** Documento vazio válido: um parágrafo com `blockId`. */
  emptyDoc(): EditorDoc {
    return {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'paragraph', attrs: { blockId: this.id() } }],
    };
  }

  addPage(title: string, options: FakePageOptions = {}): PageDetail {
    const parentId = options.inbox === true ? null : (options.parentId ?? null);
    const siblings = this.pages.filter(
      (page) => page.deletedAt === null && page.parentId === parentId,
    );
    const record: FakePageRecord = {
      id: this.id(),
      parentId,
      title,
      icon: options.icon ?? null,
      coverFileId: null,
      coverColor: null,
      position: options.position ?? siblings.length,
      isFavorite: options.favorite === true,
      isPinned: options.pinned === true,
      inboxedAt: options.inbox === true ? this.now : null,
      contentUpdatedAt: options.contentUpdatedAt ?? null,
      createdAt: this.now,
      updatedAt: this.now,
      deletedAt: null,
      doc: options.doc ?? this.emptyDoc(),
      revision: 1,
    };
    this.pages.push(record);
    if (record.title !== '') this.#resolvePendingLinks(noteTitleKey(record.title), record.id);
    return this.#detail(record);
  }

  addBacklink(sourceId: string, targetId: string): FakePageLink {
    const target = this.#record(targetId);
    if (!target) throw new Error('Página de destino inexistente no fake.');
    const link: FakePageLink = {
      id: this.id(),
      sourceId,
      targetId,
      targetTitleKey: noteTitleKey(target.title),
      createdAt: this.now,
    };
    this.noteLinks.push(link);
    return link;
  }

  /** Referência `[[título]]` ainda não resolvida (seção 2.5). */
  addPendingLink(sourceId: string, title: string): FakePageLink {
    const link: FakePageLink = {
      id: this.id(),
      sourceId,
      targetId: null,
      targetTitleKey: noteTitleKey(title),
      createdAt: this.now,
    };
    this.noteLinks.push(link);
    return link;
  }

  addOwnTemplate(name: string, doc?: EditorDoc): NoteTemplateDetail {
    const template: FakeOwnTemplate = {
      ref: this.id(),
      name,
      description: '',
      icon: null,
      doc: doc ?? this.emptyDoc(),
    };
    this.noteTemplates.push(template);
    return { ...this.#templateSummary(template), doc: template.doc };
  }

  /** Versão manual pronta, para o painel de histórico começar com dados. */
  addVersion(
    pageId: string,
    kind: PageVersionKind = 'manual',
    label: string | null = null,
  ): PageVersionSummary {
    const record = this.#record(pageId);
    if (!record) throw new Error('Página inexistente no fake.');
    return this.#versionSummary(this.#createVersion(record, kind, label));
  }

  /* ---------- Apoio de Anotações ---------- */

  #record(id: string): FakePageRecord | undefined {
    return this.pages.find((page) => page.id === id);
  }

  #alive(id: string): FakePageRecord | undefined {
    return this.pages.find((page) => page.id === id && page.deletedAt === null);
  }

  #summary(record: FakePageRecord): PageSummary {
    const childCount = this.pages.filter(
      (page) => page.deletedAt === null && page.parentId === record.id,
    ).length;
    return {
      id: record.id,
      parentId: record.parentId,
      title: record.title,
      icon: record.icon,
      coverFileId: record.coverFileId,
      coverColor: record.coverColor,
      position: record.position,
      isFavorite: record.isFavorite,
      isPinned: record.isPinned,
      inboxedAt: record.inboxedAt,
      contentUpdatedAt: record.contentUpdatedAt,
      hasChildren: childCount > 0,
      childCount,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      deletedAt: record.deletedAt,
    };
  }

  #ancestors(record: FakePageRecord): PageAncestor[] {
    const ancestors: PageAncestor[] = [];
    const seen = new Set<string>();
    let cursor = record.parentId;
    while (cursor !== null && ancestors.length < 32 && !seen.has(cursor)) {
      seen.add(cursor);
      const parent = this.#record(cursor);
      if (!parent) break;
      ancestors.unshift({ id: parent.id, title: parent.title, icon: parent.icon });
      cursor = parent.parentId;
    }
    return ancestors;
  }

  #detail(record: FakePageRecord): PageDetail {
    return {
      ...this.#summary(record),
      doc: record.doc,
      revision: record.revision,
      ancestors: this.#ancestors(record),
    };
  }

  #versionSummary(record: FakeVersionRecord): PageVersionSummary {
    return {
      id: record.id,
      pageId: record.pageId,
      title: record.title,
      kind: record.kind,
      label: record.label,
      actorType: record.actorType,
      revision: record.revision,
      size: record.size,
      partial: record.partial,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  #versionDetail(record: FakeVersionRecord): PageVersionDetail {
    return { ...this.#versionSummary(record), doc: record.doc, data: record.data };
  }

  #createVersion(
    page: FakePageRecord,
    kind: PageVersionKind,
    label: string | null,
  ): FakeVersionRecord {
    const version: FakeVersionRecord = {
      id: this.id(),
      pageId: page.id,
      title: page.title,
      kind,
      label,
      actorType: 'user',
      revision: page.revision,
      size: new TextEncoder().encode(JSON.stringify(page.doc)).length,
      partial: false,
      createdAt: this.now,
      updatedAt: this.now,
      doc: page.doc,
      data: null,
    };
    this.pageVersions.unshift(version);
    return version;
  }

  /** `[[ ]]` do documento vira linha em `noteLinks`, resolvida só com título único (2.5). */
  #reconcileLinks(pageId: string, doc: EditorDoc): void {
    this.noteLinks = this.noteLinks.filter((link) => link.sourceId !== pageId);
    const alive = this.pages.filter((page) => page.deletedAt === null);
    for (const target of collectWikilinkTargets(doc)) {
      const key = noteTitleKey(target);
      if (key === '') continue;
      const matches = alive.filter((page) => noteTitleKey(page.title) === key);
      const resolved = matches.length === 1 ? matches[0] : undefined;
      this.noteLinks.push({
        id: this.id(),
        sourceId: pageId,
        targetId: resolved?.id ?? null,
        targetTitleKey: key,
        createdAt: this.now,
      });
    }
  }

  #resolvePendingLinks(titleKey: string, pageId: string): void {
    for (const link of this.noteLinks) {
      if (link.targetId === null && link.targetTitleKey === titleKey) link.targetId = pageId;
    }
  }

  #templateSummary(template: FakeOwnTemplate) {
    return {
      ref: template.ref,
      builtin: false,
      name: template.name,
      description: template.description,
      icon: template.icon,
    };
  }

  #templateDetail(ref: string): NoteTemplateDetail | undefined {
    const builtin = FAKE_BUILTIN_TEMPLATES.find((template) => template.ref === ref);
    if (builtin) return { ...builtin, builtin: true, doc: this.emptyDoc() };
    const own = this.noteTemplates.find((template) => template.ref === ref);
    return own ? { ...this.#templateSummary(own), doc: own.doc } : undefined;
  }

  /** Ids da subárvore, incluindo as páginas já na lixeira (para restaurar e purgar). */
  #subtreeIds(rootId: string): string[] {
    const ids: string[] = [];
    const queue = [rootId];
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined || ids.includes(current)) continue;
      const page = this.#record(current);
      if (!page) continue;
      ids.push(current);
      for (const child of this.pages) {
        if (child.parentId === current) queue.push(child.id);
      }
    }
    return ids;
  }

  /** Troca o `fetch` global por este servidor. O `vi.unstubAllGlobals()` do setup desfaz. */
  install(): this {
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
      this.#fetch(input, init),
    );
    return this;
  }

  #fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input), ORIGIN);
    const method = (init.method ?? 'GET').toUpperCase();
    const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname;
    const rawBody = typeof init.body === 'string' ? init.body : undefined;
    let body: unknown;
    try {
      if (rawBody !== undefined) body = JSON.parse(rawBody);
    } catch {
      body = undefined;
    }
    const headers = new Headers(init.headers);
    const call: FakeCall = {
      method,
      path,
      query: url.searchParams,
      headers,
      credentials: init.credentials,
      rawBody,
      body,
    };
    this.calls.push(call);
    if (this.offline) return Promise.reject(new TypeError('Failed to fetch'));

    const reply = this.#route(method, path, url.searchParams, body, headers, init.body, call);
    return Promise.resolve(
      new Response(reply.raw ? reply.raw.text : JSON.stringify(reply.body), {
        status: reply.status,
        headers: {
          'Content-Type': reply.raw ? reply.raw.contentType : 'application/json',
          ...reply.headers,
        },
      }),
    );
  }

  #password(body: unknown): Reply | null {
    if (this.retryAfterSeconds !== null) {
      return fail(429, 'rate_limited', 'Muitas tentativas. Aguarde antes de tentar de novo.', {
        'Retry-After': String(this.retryAfterSeconds),
      });
    }
    if (textOf(body, 'password') !== FAKE_PASSWORD) {
      return fail(401, 'unauthorized', 'Não foi possível autenticar.');
    }
    return null;
  }

  #session(): Reply {
    return ok({ expiresAt: this.now + 7 * 86_400_000, locked: this.locked });
  }

  #route(
    method: string,
    path: string,
    query: URLSearchParams,
    body: unknown,
    headers: Headers,
    requestBody: RequestInit['body'],
    call: FakeCall,
  ): Reply {
    const route = `${method} ${path}`;
    const forced = this.forced.get(route);
    if (forced) return forced;
    const conditional = this.forcedWhen.get(route)?.find((entry) => entry.when(call));
    if (conditional) return conditional.reply;

    if (method !== 'GET' && headers.get('X-Cupula-Request') !== '1') {
      return fail(403, 'forbidden', 'Requisição recusada.');
    }

    if (route === 'GET /status') return ok(this.status());
    if (route === 'POST /auth/setup') {
      if (this.state !== 'uninitialized') return fail(409, 'invalid_state', 'Já configurada.');
      this.state = 'open';
      this.authenticated = true;
      return this.#session();
    }
    if (route === 'POST /auth/login') {
      const denied = this.#password(body);
      if (denied) return denied;
      this.state = 'open';
      this.authenticated = true;
      this.locked = false;
      return this.#session();
    }

    if (!this.authenticated) return fail(401, 'unauthorized', 'Sessão inválida ou expirada.');
    if (route === 'POST /auth/logout') {
      this.authenticated = false;
      this.locked = false;
      return ok({ ok: true });
    }
    if (route === 'POST /auth/unlock') {
      const denied = this.#password(body);
      if (denied) return denied;
      this.locked = false;
      return this.#session();
    }
    if (this.locked) return fail(423, 'locked', 'Sessão bloqueada.');

    if (route === 'POST /auth/lock') {
      this.locked = true;
      return ok({ ok: true });
    }
    if (route === 'POST /auth/change-password') {
      if (textOf(body, 'currentPassword') !== FAKE_PASSWORD) {
        return fail(401, 'unauthorized', 'Não foi possível autenticar.');
      }
      return ok({ ok: true });
    }

    if (route === 'GET /settings') return ok(this.settings);
    if (route === 'PATCH /settings') {
      // A senha não faz parte das preferências: sai antes de montar o resultado.
      const patch = isRecord(body)
        ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'password'))
        : {};
      const backup = isRecord(patch.backup) ? patch.backup : {};
      // Como o servidor: caminho de rede é recusado, e trocar a pasta exige a senha.
      if (typeof backup.dir === 'string' && backup.dir.startsWith('\\\\')) {
        return fail(400, 'validation_error', 'A pasta de backup precisa ser um caminho absoluto.');
      }
      if (backup.dir !== undefined && backup.dir !== this.settings.backup.dir) {
        if (!isRecord(body) || body.password === undefined) {
          return fail(403, 'forbidden', 'Confirme a senha mestra para trocar a pasta de backup.');
        }
        const denied = this.#password(body);
        if (denied) return denied;
      }
      this.settings = settingsSchema.parse({
        ...this.settings,
        ...patch,
        backup: { ...this.settings.backup, ...backup },
      });
      return ok(this.settings);
    }

    if (route === 'GET /reminders') {
      const statuses = (query.get('status') ?? '').split(',').filter(Boolean);
      const open = this.reminders.filter(
        (item) => statuses.length === 0 || statuses.includes(item.status),
      );
      const limit = Math.max(1, Number(query.get('limit') ?? '20'));
      const start = Number(query.get('cursor') ?? '0');
      const items = open.slice(start, start + limit);
      const next = start + limit;
      return ok({ items, nextCursor: next < open.length ? String(next) : null });
    }
    if (route === 'POST /reminders') {
      const dueAt = isRecord(body) && typeof body.dueAt === 'number' ? body.dueAt : this.now;
      const reminder = this.addReminder(textOf(body, 'title'), dueAt);
      this.log('create', 'reminder', reminder.id, 'Lembrete criado');
      return ok(reminder, 201);
    }
    const reminderId = /^\/reminders\/([^/]+)$/.exec(path)?.[1];
    if (reminderId !== undefined) {
      const reminder = this.reminders.find((item) => item.id === reminderId);
      if (!reminder) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(reminder, isRecord(body) ? body : {});
        this.log('update', 'reminder', reminder.id, 'Lembrete alterado');
        return ok(reminder);
      }
      if (method === 'DELETE') {
        this.reminders = this.reminders.filter((item) => item.id !== reminderId);
        this.log('delete', 'reminder', reminder.id, 'Lembrete excluído');
        return ok({ ok: true });
      }
    }

    /* ---------- Anotações: páginas (seção 5.1) ---------- */

    if (route === 'GET /pages') {
      const parentId = query.get('parentId');
      if (parentId !== null && !this.#alive(parentId)) {
        return fail(404, 'not_found', 'Página mãe não encontrada.');
      }
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.parentId === parentId)
        .sort((a, b) => a.position - b.position || a.createdAt - b.createdAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/favorites') {
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.isFavorite)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/recent') {
      const limit = Math.max(1, Number(query.get('limit') ?? '20'));
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.contentUpdatedAt !== null)
        .sort((a, b) => (b.contentUpdatedAt ?? 0) - (a.contentUpdatedAt ?? 0))
        .slice(0, limit)
        .map((page) => this.#summary(page));
      return ok({ items, nextCursor: null });
    }
    if (route === 'GET /pages/inbox') {
      const items = this.pages
        .filter((page) => page.deletedAt === null && page.inboxedAt !== null)
        .sort((a, b) => (b.inboxedAt ?? 0) - (a.inboxedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/trash') {
      const items = this.pages
        .filter((page) => page.deletedAt !== null)
        .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
        .map((page) => this.#summary(page));
      return ok(paginate(items, query));
    }
    if (route === 'GET /pages/graph') {
      const taggedId = query.get('tagId');
      if (taggedId !== null) {
        // O fake não liga tags a páginas: com filtro por tag, o grafo vem vazio.
        return ok({ nodes: [], edges: [], truncated: false });
      }
      const aliveIds = new Set(
        this.pages.filter((page) => page.deletedAt === null).map((page) => page.id),
      );
      const allEdges = this.noteLinks.filter(
        (link) =>
          link.targetId !== null && aliveIds.has(link.sourceId) && aliveIds.has(link.targetId),
      );
      const pageId = query.get('pageId');
      let selectedIds = aliveIds;
      let selectedEdges = allEdges;
      if (pageId !== null) {
        if (!aliveIds.has(pageId)) return fail(404, 'not_found', 'Página não encontrada.');
        const depth = Math.min(2, Math.max(1, Number(query.get('depth') ?? '1')));
        const seen = new Set([pageId]);
        let frontier = [pageId];
        for (let step = 0; step < depth; step += 1) {
          const next: string[] = [];
          for (const current of frontier) {
            for (const edge of allEdges) {
              const neighbour =
                edge.sourceId === current
                  ? edge.targetId
                  : edge.targetId === current
                    ? edge.sourceId
                    : null;
              if (neighbour !== null && !seen.has(neighbour)) {
                seen.add(neighbour);
                next.push(neighbour);
              }
            }
          }
          frontier = next;
        }
        selectedIds = seen;
        selectedEdges = allEdges.filter(
          (edge) => seen.has(edge.sourceId) && edge.targetId !== null && seen.has(edge.targetId),
        );
      }
      const nodes = this.pages
        .filter((page) => page.deletedAt === null && selectedIds.has(page.id))
        .map((page) => ({ id: page.id, title: page.title, icon: page.icon }));
      const edges = selectedEdges.flatMap((link) =>
        link.targetId === null ? [] : [{ sourceId: link.sourceId, targetId: link.targetId }],
      );
      const graph: PageGraph = {
        nodes: nodes.slice(0, 500),
        edges: edges.slice(0, 2_000),
        truncated: nodes.length > 500 || edges.length > 2_000,
      };
      return ok(graph);
    }
    if (route === 'GET /pages/link-targets') {
      const term = noteTitleKey(query.get('q') ?? '');
      const items: PageLinkTarget[] = this.pages
        .filter(
          (page) =>
            page.deletedAt === null && term !== '' && noteTitleKey(page.title).includes(term),
        )
        .slice(0, 10)
        .map((page) => ({ id: page.id, title: page.title, icon: page.icon }));
      return ok({ items });
    }
    if (route === 'POST /pages') {
      const parentValue = isRecord(body) ? body['parentId'] : undefined;
      let parentId: string | null = null;
      if (typeof parentValue === 'string') {
        if (!this.#alive(parentValue)) return fail(404, 'not_found', 'Página mãe não encontrada.');
        parentId = parentValue;
      }
      const inbox = isRecord(body) && body['inbox'] === true;
      if (inbox) parentId = null;

      let doc = this.emptyDoc();
      const templateRef =
        isRecord(body) && typeof body['templateRef'] === 'string' ? body['templateRef'] : null;
      if (templateRef !== null) {
        const template = this.#templateDetail(templateRef);
        if (!template) return fail(404, 'not_found', 'Modelo não encontrado.');
        doc = template.doc;
      }
      if (isRecord(body) && body['doc'] !== undefined) {
        const parsed = editorDocSchema.safeParse(body['doc']);
        if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
        doc = parsed.data;
      }

      const iconValue = isRecord(body) ? body['icon'] : undefined;
      const icon = typeof iconValue === 'string' ? iconValue : null;
      const positionValue = isRecord(body) ? body['position'] : undefined;
      const position = typeof positionValue === 'number' ? positionValue : undefined;
      const page = this.addPage(textOf(body, 'title'), {
        parentId,
        doc,
        inbox,
        icon,
        ...(position === undefined ? {} : { position }),
      });
      return ok(page, 201);
    }

    const pageRestoreMatch = /^\/pages\/([^/]+)\/restore$/.exec(path);
    if (pageRestoreMatch && method === 'POST') {
      const id = pageRestoreMatch[1];
      const record = id === undefined ? undefined : this.#record(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      if (record.deletedAt === null) {
        return fail(409, 'invalid_state', 'A página não está na lixeira.');
      }
      const parent = record.parentId === null ? undefined : this.#record(record.parentId);
      if (record.parentId !== null && (parent === undefined || parent.deletedAt !== null)) {
        return fail(409, 'conflict', 'Restaure a página mãe primeiro.');
      }
      for (const pageId of this.#subtreeIds(record.id)) {
        const page = this.#record(pageId);
        if (page) {
          page.deletedAt = null;
          page.updatedAt = this.now;
        }
      }
      return ok(this.#detail(record));
    }

    const pagePurgeMatch = /^\/pages\/([^/]+)\/purge$/.exec(path);
    if (pagePurgeMatch && method === 'DELETE') {
      const id = pagePurgeMatch[1];
      const record = id === undefined ? undefined : this.#record(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      if (record.deletedAt === null) {
        return fail(409, 'conflict', 'A página precisa estar na lixeira.');
      }
      const ids = this.#subtreeIds(record.id);
      const idsSet = new Set(ids);
      const links = this.noteLinks.filter(
        (link) =>
          idsSet.has(link.sourceId) || (link.targetId !== null && idsSet.has(link.targetId)),
      ).length;
      this.pages = this.pages.filter((page) => !idsSet.has(page.id));
      this.pageVersions = this.pageVersions.filter((version) => !idsSet.has(version.pageId));
      this.noteLinks = this.noteLinks.filter(
        (link) =>
          !idsSet.has(link.sourceId) && (link.targetId === null || !idsSet.has(link.targetId)),
      );
      this.noteDbFields = this.noteDbFields.filter((field) => !idsSet.has(field.pageId));
      this.noteDbRows = this.noteDbRows.filter((row) => !idsSet.has(row.pageId));
      return ok({ pages: ids.length, files: 0, blobs: 0, links });
    }

    if (route === 'DELETE /pages/trash') {
      const trashed = this.pages.filter((page) => page.deletedAt !== null);
      const idsSet = new Set(trashed.map((page) => page.id));
      const links = this.noteLinks.filter(
        (link) =>
          idsSet.has(link.sourceId) || (link.targetId !== null && idsSet.has(link.targetId)),
      ).length;
      this.pages = this.pages.filter((page) => page.deletedAt === null);
      this.pageVersions = this.pageVersions.filter((version) => !idsSet.has(version.pageId));
      this.noteLinks = this.noteLinks.filter(
        (link) =>
          !idsSet.has(link.sourceId) && (link.targetId === null || !idsSet.has(link.targetId)),
      );
      this.noteDbFields = this.noteDbFields.filter((field) => !idsSet.has(field.pageId));
      this.noteDbRows = this.noteDbRows.filter((row) => !idsSet.has(row.pageId));
      return ok({ pages: trashed.length, files: 0, blobs: 0, links });
    }

    const pageMoveMatch = /^\/pages\/([^/]+)\/move$/.exec(path);
    if (pageMoveMatch && method === 'PUT') {
      const id = pageMoveMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const parentValue = isRecord(body) ? body['parentId'] : undefined;
      const parentId = typeof parentValue === 'string' ? parentValue : null;
      if (parentId !== null) {
        if (!this.#alive(parentId)) return fail(404, 'not_found', 'Página mãe não encontrada.');
        const seen = new Set<string>();
        let cursor: string | null = parentId;
        while (cursor !== null && !seen.has(cursor)) {
          if (cursor === record.id) {
            return fail(409, 'conflict', 'Não dá para mover uma página para dentro dela mesma.');
          }
          seen.add(cursor);
          cursor = this.#record(cursor)?.parentId ?? null;
        }
      }
      const positionValue = isRecord(body) ? body['position'] : undefined;
      record.parentId = parentId;
      record.position = typeof positionValue === 'number' ? positionValue : 0;
      record.inboxedAt = null;
      record.updatedAt = this.now;
      return ok(this.#summary(record));
    }

    const pageContentMatch = /^\/pages\/([^/]+)\/content$/.exec(path);
    if (pageContentMatch && method === 'PATCH') {
      const id = pageContentMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const baseValue = isRecord(body) ? body['baseRevision'] : undefined;
      const baseRevision = typeof baseValue === 'number' ? baseValue : 0;
      if (baseRevision !== record.revision) {
        return failWithDetails(409, 'conflict', 'A nota mudou em outra aba.', {
          currentRevision: record.revision,
          updatedAt: record.contentUpdatedAt ?? this.now,
        });
      }
      const parsed = editorDocSchema.safeParse(isRecord(body) ? body['doc'] : undefined);
      if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');

      const lastAuto = this.pageVersions.find(
        (version) => version.pageId === record.id && version.kind === 'auto',
      );
      const autoDue = lastAuto === undefined || this.now - lastAuto.createdAt >= 10 * 60_000;
      const versionId = autoDue ? this.#createVersion(record, 'auto', null).id : null;

      record.doc = parsed.data;
      record.revision += 1;
      record.contentUpdatedAt = this.now;
      record.updatedAt = this.now;
      this.#reconcileLinks(record.id, record.doc);
      return ok({ revision: record.revision, updatedAt: record.contentUpdatedAt, versionId });
    }

    const pageExportMatch = /^\/pages\/([^/]+)\/export\.md$/.exec(path);
    if (pageExportMatch && method === 'GET') {
      const id = pageExportMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const markdown = docToMarkdown(record.doc, {
        title: record.title,
        icon: record.icon,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
      const safe =
        record.title
          .replace(/[^\p{L}\p{N} _-]/gu, '')
          .trim()
          .slice(0, 80) || 'nota';
      return {
        status: 200,
        body: null,
        headers: { 'Content-Disposition': `attachment; filename="${safe}.md"` },
        raw: { text: markdown, contentType: 'text/markdown; charset=utf-8' },
      };
    }

    const pageBacklinksMatch = /^\/pages\/([^/]+)\/backlinks$/.exec(path);
    if (pageBacklinksMatch && method === 'GET') {
      const id = pageBacklinksMatch[1];
      const record = id === undefined ? undefined : this.#alive(id);
      if (!id || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const key = noteTitleKey(record.title);
      const items: PageLink[] = [];
      for (const link of this.noteLinks) {
        const source = this.#record(link.sourceId);
        if (!source) continue;
        const resolved = link.targetId === record.id;
        const pending = link.targetId === null && link.targetTitleKey === key;
        if (!resolved && !pending) continue;
        items.push({
          linkId: link.id,
          pageId: source.id,
          title: source.title,
          icon: source.icon,
          targetId: link.targetId,
          targetTitleKey: link.targetTitleKey,
          pending,
          deletedAt: source.deletedAt,
          createdAt: link.createdAt,
          updatedAt: source.updatedAt,
        });
      }
      items.sort((a, b) => b.createdAt - a.createdAt);
      return ok(paginate(items, query));
    }

    /* ---------- Anotações: versões (seção 5.2) ---------- */

    const versionSessionEndMatch = /^\/pages\/([^/]+)\/versions\/session-end$/.exec(path);
    if (versionSessionEndMatch && method === 'POST') {
      const pageId = versionSessionEndMatch[1];
      const record = pageId === undefined ? undefined : this.#alive(pageId);
      if (!pageId || !record) return fail(404, 'not_found', 'Página não encontrada.');
      // Como o serviço: só cria se o documento mudou desde a última versão (2.6).
      const last = this.pageVersions.find((version) => version.pageId === pageId);
      const changed = last === undefined || JSON.stringify(last.doc) !== JSON.stringify(record.doc);
      const version = changed ? this.#createVersion(record, 'auto', null) : null;
      return ok({ version: version === null ? null : this.#versionSummary(version) });
    }

    const versionRestoreMatch = /^\/pages\/([^/]+)\/versions\/([^/]+)\/restore$/.exec(path);
    if (versionRestoreMatch && method === 'POST') {
      const pageId = versionRestoreMatch[1];
      const versionId = versionRestoreMatch[2];
      const record = pageId === undefined ? undefined : this.#alive(pageId);
      if (!pageId || !record) return fail(404, 'not_found', 'Página não encontrada.');
      const version =
        versionId === undefined
          ? undefined
          : this.pageVersions.find((item) => item.id === versionId && item.pageId === record.id);
      if (!version) return fail(404, 'not_found', 'Versão não encontrada.');
      const baseValue = isRecord(body) ? body['baseRevision'] : undefined;
      const baseRevision = typeof baseValue === 'number' ? baseValue : 0;
      if (baseRevision !== record.revision) {
        return failWithDetails(409, 'conflict', 'A nota mudou em outra aba.', {
          currentRevision: record.revision,
          updatedAt: record.contentUpdatedAt ?? this.now,
        });
      }
      this.#createVersion(record, 'pre_restore', null);
      record.doc = version.doc;
      record.revision += 1;
      record.contentUpdatedAt = this.now;
      record.updatedAt = this.now;
      this.#reconcileLinks(record.id, record.doc);
      return ok({
        ...this.#detail(record),
        restoredData: version.data !== null,
        partial: version.partial,
      });
    }

    const versionDetailMatch = /^\/pages\/([^/]+)\/versions\/([^/]+)$/.exec(path);
    if (versionDetailMatch && method === 'GET') {
      const pageId = versionDetailMatch[1];
      const versionId = versionDetailMatch[2];
      if (pageId === undefined || !this.#record(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const version = this.pageVersions.find(
        (item) => item.id === versionId && item.pageId === pageId,
      );
      if (!version) return fail(404, 'not_found', 'Versão não encontrada.');
      return ok(this.#versionDetail(version));
    }

    const versionsMatch = /^\/pages\/([^/]+)\/versions$/.exec(path);
    if (versionsMatch) {
      const pageId = versionsMatch[1];
      if (pageId === undefined || !this.#record(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      if (method === 'GET') {
        const items = this.pageVersions
          .filter((version) => version.pageId === pageId)
          .map((version) => this.#versionSummary(version));
        return ok(paginate(items, query, 20));
      }
      if (method === 'POST') {
        const record = this.#alive(pageId);
        if (!record) return fail(404, 'not_found', 'Página não encontrada.');
        const labelValue = isRecord(body) ? body['label'] : undefined;
        const label = typeof labelValue === 'string' ? labelValue : null;
        return ok(this.#versionSummary(this.#createVersion(record, 'manual', label)), 201);
      }
    }

    /* ---------- Anotações: banco de dados do bloco (seção 5.3) ---------- */

    const noteDbRowMatch = /^\/pages\/([^/]+)\/databases\/([^/]+)\/rows\/([^/]+)$/.exec(path);
    if (noteDbRowMatch) {
      const pageId = noteDbRowMatch[1];
      const blockId = noteDbRowMatch[2];
      const rowId = noteDbRowMatch[3];
      if (pageId === undefined || blockId === undefined || rowId === undefined) {
        return fail(404, 'not_found', 'Linha não encontrada.');
      }
      if (!this.#record(pageId)) return fail(404, 'not_found', 'Página não encontrada.');
      const row = this.noteDbRows.find(
        (item) => item.id === rowId && item.pageId === pageId && item.blockId === blockId,
      );
      if (!row) return fail(404, 'not_found', 'Linha não encontrada.');
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        const values = body['values'];
        if (isRecord(values)) {
          const fields = this.noteDbFields.filter(
            (field) => field.pageId === pageId && field.blockId === blockId,
          );
          for (const [key, value] of Object.entries(values)) {
            if (!fields.some((field) => field.key === key)) {
              return fail(400, 'validation_error', 'Campo desconhecido na linha.');
            }
            if (!isDbValue(value)) return fail(400, 'validation_error', 'Valor inválido.');
            row.values[key] = value;
          }
        }
        const positionValue = body['position'];
        if (typeof positionValue === 'number') row.position = positionValue;
        row.updatedAt = this.now;
        return ok(row);
      }
      if (method === 'DELETE') {
        this.noteDbRows = this.noteDbRows.filter((item) => item.id !== rowId);
        return ok({ ok: true });
      }
    }

    const noteDbMatch = /^\/pages\/([^/]+)\/databases\/([^/]+)\/(fields|rows)$/.exec(path);
    if (noteDbMatch) {
      const pageId = noteDbMatch[1];
      const blockId = noteDbMatch[2];
      const kind = noteDbMatch[3];
      if (pageId === undefined || blockId === undefined || kind === undefined) {
        return fail(404, 'not_found', 'Bloco não encontrado.');
      }
      if (!this.#record(pageId)) return fail(404, 'not_found', 'Página não encontrada.');

      if (kind === 'fields' && method === 'GET') {
        const items = this.noteDbFields
          .filter((field) => field.pageId === pageId && field.blockId === blockId)
          .sort((a, b) => a.position - b.position);
        return ok({ items });
      }
      if (kind === 'fields' && method === 'PUT') {
        const rawFields = isRecord(body) && Array.isArray(body['fields']) ? body['fields'] : null;
        if (!rawFields) return fail(400, 'validation_error', 'Informe os campos do bloco.');
        if (rawFields.length > 30) return fail(409, 'conflict', 'Teto de campos do bloco.');
        const fields: NoteDbField[] = [];
        for (const [index, raw] of rawFields.entries()) {
          if (!isRecord(raw)) return fail(400, 'validation_error', 'Campo inválido.');
          const key = raw['key'];
          const label = raw['label'];
          const fieldType = raw['fieldType'];
          if (typeof key !== 'string' || typeof label !== 'string' || !isDbFieldType(fieldType)) {
            return fail(400, 'validation_error', 'Campo inválido.');
          }
          const rawOptions = raw['options'];
          const options: NonNullable<NoteDbField['options']> = [];
          if (Array.isArray(rawOptions)) {
            for (const option of rawOptions) {
              if (!isRecord(option)) continue;
              const optionId = option['id'];
              const optionLabel = option['label'];
              if (typeof optionId !== 'string' || typeof optionLabel !== 'string') continue;
              const color = option['color'];
              options.push(
                typeof color === 'string'
                  ? { id: optionId, label: optionLabel, color }
                  : { id: optionId, label: optionLabel, color: null },
              );
            }
          }
          const positionValue = raw['position'];
          fields.push({
            id: this.id(),
            pageId,
            blockId,
            key,
            label,
            fieldType,
            options: fieldType === 'select' ? options : null,
            position: typeof positionValue === 'number' ? positionValue : index,
            createdAt: this.now,
            updatedAt: this.now,
          });
        }
        this.noteDbFields = this.noteDbFields.filter(
          (field) => !(field.pageId === pageId && field.blockId === blockId),
        );
        this.noteDbFields.push(...fields);
        return ok({ items: fields });
      }
      if (kind === 'rows' && method === 'GET') {
        const items = this.noteDbRows
          .filter((row) => row.pageId === pageId && row.blockId === blockId)
          .sort((a, b) => a.position - b.position);
        return ok(paginate(items, query));
      }
      if (kind === 'rows' && method === 'POST') {
        if (!isRecord(body) || !isRecord(body['values'])) {
          return fail(400, 'validation_error', 'Informe os valores da linha.');
        }
        const fields = this.noteDbFields.filter(
          (field) => field.pageId === pageId && field.blockId === blockId,
        );
        const values: NoteDbRow['values'] = {};
        for (const [key, value] of Object.entries(body['values'])) {
          if (!fields.some((field) => field.key === key)) {
            return fail(400, 'validation_error', 'Campo desconhecido na linha.');
          }
          if (!isDbValue(value)) return fail(400, 'validation_error', 'Valor inválido.');
          values[key] = value;
        }
        const siblings = this.noteDbRows.filter(
          (row) => row.pageId === pageId && row.blockId === blockId,
        );
        const positionValue = body['position'];
        const row: NoteDbRow = {
          id: this.id(),
          pageId,
          blockId,
          values,
          position: typeof positionValue === 'number' ? positionValue : siblings.length,
          createdAt: this.now,
          updatedAt: this.now,
        };
        this.noteDbRows.push(row);
        return ok(row, 201);
      }
    }

    /* ---------- Anotações: modelos (seção 5.4) ---------- */

    if (route === 'GET /templates') {
      const items = [
        ...FAKE_BUILTIN_TEMPLATES.map((template) => ({ ...template, builtin: true })),
        ...this.noteTemplates.map((template) => this.#templateSummary(template)),
      ];
      return ok({ items });
    }
    if (route === 'POST /templates') {
      const name = textOf(body, 'name');
      if (
        this.noteTemplates.some((template) => noteTitleKey(template.name) === noteTitleKey(name))
      ) {
        return fail(409, 'conflict', 'Já existe um modelo com esse nome.');
      }
      const parsed = editorDocSchema.safeParse(isRecord(body) ? body['doc'] : undefined);
      if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
      const description = textOf(body, 'description');
      const iconValue = isRecord(body) ? body['icon'] : undefined;
      const template: FakeOwnTemplate = {
        ref: this.id(),
        name,
        description,
        icon: typeof iconValue === 'string' ? iconValue : null,
        doc: parsed.data,
      };
      this.noteTemplates.push(template);
      return ok(this.#templateSummary(template), 201);
    }
    const templateMatch = /^\/templates\/([^/]+)$/.exec(path);
    if (templateMatch) {
      const ref = templateMatch[1];
      if (ref === undefined) return fail(404, 'not_found', 'Modelo não encontrado.');
      const detail = this.#templateDetail(ref);
      if (!detail) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (detail.builtin && method !== 'GET') {
        return fail(403, 'forbidden', 'Modelo embutido não pode ser alterado.');
      }
      if (method === 'GET') return ok(detail);
      const own = this.noteTemplates.find((template) => template.ref === ref);
      if (!own) return fail(404, 'not_found', 'Modelo não encontrado.');
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        if (typeof body['name'] === 'string') {
          const name = body['name'];
          const duplicate = this.noteTemplates.some(
            (template) =>
              template.ref !== ref && noteTitleKey(template.name) === noteTitleKey(name),
          );
          if (duplicate) return fail(409, 'conflict', 'Já existe um modelo com esse nome.');
          own.name = name;
        }
        if (typeof body['description'] === 'string') own.description = body['description'];
        if (body['icon'] === null || typeof body['icon'] === 'string') {
          own.icon = typeof body['icon'] === 'string' ? body['icon'] : null;
        }
        if (body['doc'] !== undefined) {
          const parsed = editorDocSchema.safeParse(body['doc']);
          if (!parsed.success) return fail(400, 'validation_error', 'Documento inválido.');
          own.doc = parsed.data;
        }
        return ok(this.#templateSummary(own));
      }
      if (method === 'DELETE') {
        this.noteTemplates = this.noteTemplates.filter((template) => template.ref !== ref);
        return ok({ ok: true });
      }
    }

    /* ---------- Anotações: upload de anexo (seção 2.10) ---------- */

    const fileMetaMatch = /^\/files\/([^/]+)\/meta$/.exec(path);
    if (fileMetaMatch && method === 'GET') {
      const id = fileMetaMatch[1];
      const meta = id === undefined ? undefined : this.files.find((file) => file.id === id);
      if (!meta) return fail(404, 'not_found', 'Arquivo não encontrado.');
      return ok(meta);
    }

    if (route === 'POST /files') {
      const form = requestBody instanceof FormData ? requestBody : null;
      if (form === null) return fail(400, 'validation_error', 'Envie multipart/form-data.');
      const uploaded = form.get('file');
      if (!(uploaded instanceof File)) {
        return fail(400, 'validation_error', 'Envie exatamente um arquivo no campo "file".');
      }
      const pageIdValue = form.get('pageId');
      const pageId = typeof pageIdValue === 'string' ? pageIdValue : null;
      if (pageId !== null && !this.#alive(pageId)) {
        return fail(404, 'not_found', 'Página não encontrada.');
      }
      const inline =
        uploaded.type.startsWith('image/') ||
        uploaded.type === 'application/pdf' ||
        uploaded.type === 'text/plain';
      const meta: FileMeta = {
        id: this.id(),
        mime: uploaded.type === '' ? 'application/octet-stream' : uploaded.type,
        size: uploaded.size,
        sha256: 'a'.repeat(64),
        originalName: uploaded.name,
        safeName: uploaded.name.replace(/[^\w.\- ]/g, '_'),
        disposition: inline ? 'inline' : 'attachment',
        width: null,
        height: null,
        createdAt: this.now,
        updatedAt: this.now,
      };
      this.files.push(meta);
      this.attachments.push({ fileId: meta.id, pageId });
      return ok(meta, 201);
    }

    /* ---------- Anotações: página por id (por último, para não capturar as estáticas) ---------- */

    const pageByIdMatch = /^\/pages\/([^/]+)$/.exec(path);
    if (pageByIdMatch) {
      const id = pageByIdMatch[1];
      const stored = id === undefined ? undefined : this.#record(id);
      if (!id || !stored) return fail(404, 'not_found', 'Página não encontrada.');
      if (method === 'DELETE') {
        if (stored.deletedAt !== null) {
          return fail(409, 'conflict', 'A página já está na lixeira.');
        }
        const ids = this.#subtreeIds(stored.id).filter((pageId) => {
          const page = this.#record(pageId);
          return page !== undefined && page.deletedAt === null;
        });
        for (const pageId of ids) {
          const page = this.#record(pageId);
          if (page) {
            page.deletedAt = this.now;
            page.updatedAt = this.now;
          }
        }
        return ok({ ok: true, trashed: ids.length });
      }
      // Conteúdo e metadados de página na lixeira não são lidos nem alterados por aqui.
      if (stored.deletedAt !== null) return fail(404, 'not_found', 'Página não encontrada.');
      const record = stored;
      if (method === 'GET') return ok(this.#detail(record));
      if (method === 'PATCH') {
        if (!isRecord(body)) return fail(400, 'validation_error', 'Corpo inválido.');
        if (typeof body['title'] === 'string') {
          record.title = body['title'];
          this.#resolvePendingLinks(noteTitleKey(record.title), record.id);
        }
        if (body['icon'] === null || typeof body['icon'] === 'string') {
          record.icon = typeof body['icon'] === 'string' ? body['icon'] : null;
        }
        if (body['coverFileId'] === null || typeof body['coverFileId'] === 'string') {
          record.coverFileId = typeof body['coverFileId'] === 'string' ? body['coverFileId'] : null;
        }
        if (body['coverColor'] === null || typeof body['coverColor'] === 'string') {
          record.coverColor = typeof body['coverColor'] === 'string' ? body['coverColor'] : null;
        }
        if (typeof body['isFavorite'] === 'boolean') record.isFavorite = body['isFavorite'];
        if (typeof body['isPinned'] === 'boolean') record.isPinned = body['isPinned'];
        record.updatedAt = this.now;
        return ok(this.#summary(record));
      }
    }

    if (route === 'GET /tags') return ok({ items: this.tags });
    if (route === 'GET /taggings') {
      const parsed = taggingsQuerySchema.safeParse({
        entityType: query.get('entityType'),
        entityId: query.get('entityId'),
      });
      if (!parsed.success) return fail(400, 'validation_error', 'Consulta de tags inválida.');
      const found = this.taggings.find(
        (item) =>
          item.entityType === parsed.data.entityType && item.entityId === parsed.data.entityId,
      );
      return ok({
        entityType: parsed.data.entityType,
        entityId: parsed.data.entityId,
        tagIds: found?.tagIds ?? [],
      });
    }
    if (route === 'PUT /taggings') {
      const parsed = setTaggingsInputSchema.safeParse(body);
      if (!parsed.success) return fail(400, 'validation_error', 'Tags inválidas.');
      if (parsed.data.tagIds.some((id) => !this.tags.some((tag) => tag.id === id))) {
        return fail(400, 'validation_error', 'Tag inexistente.');
      }
      const { entityType, entityId, tagIds } = parsed.data;
      this.taggings = this.taggings.filter(
        (item) => !(item.entityType === entityType && item.entityId === entityId),
      );
      this.taggings.push({ entityType, entityId, tagIds: [...tagIds] });
      return ok({ entityType, entityId, tagIds: [...tagIds] });
    }
    if (route === 'POST /tags') {
      const name = textOf(body, 'name');
      if (this.tags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) {
        return fail(409, 'conflict', 'Já existe uma tag com esse nome.');
      }
      const color = isRecord(body) && typeof body.color === 'string' ? body.color : null;
      const tag: Tag = { id: this.id(), name, color, createdAt: this.now, updatedAt: this.now };
      this.tags.push(tag);
      this.log('create', 'tag', tag.id, 'Tag criada');
      return ok(tag, 201);
    }
    const tagId = /^\/tags\/([^/]+)$/.exec(path)?.[1];
    if (tagId !== undefined) {
      const tag = this.tags.find((item) => item.id === tagId);
      if (!tag) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(tag, isRecord(body) ? body : {});
        return ok(tag);
      }
      if (method === 'DELETE') {
        this.tags = this.tags.filter((item) => item.id !== tagId);
        return ok({ ok: true });
      }
    }

    if (route === 'GET /life-areas') return ok({ items: this.lifeAreas });
    if (route === 'POST /life-areas') {
      const position =
        isRecord(body) && typeof body.position === 'number' ? body.position : this.lifeAreas.length;
      const area: LifeArea = {
        id: this.id(),
        name: textOf(body, 'name'),
        color: null,
        icon: null,
        position,
        createdAt: this.now,
        updatedAt: this.now,
      };
      this.lifeAreas.push(area);
      return ok(area, 201);
    }
    if (route === 'PUT /life-areas/order') {
      const ids =
        isRecord(body) && Array.isArray(body.ids)
          ? body.ids.filter((id): id is string => typeof id === 'string')
          : [];
      if (ids.length !== this.lifeAreas.length || new Set(ids).size !== ids.length) {
        return fail(400, 'validation_error', 'A ordem precisa incluir todas as áreas.');
      }
      const ordered: LifeArea[] = [];
      for (const [position, id] of ids.entries()) {
        const area = this.lifeAreas.find((item) => item.id === id);
        if (!area) return fail(400, 'validation_error', 'Área desconhecida na ordem.');
        ordered.push({ ...area, position });
      }
      this.lifeAreas = ordered;
      this.log('custom', 'life_area_order', 'life-areas', 'Ordem das áreas alterada', false);
      return ok({ items: this.lifeAreas });
    }
    const areaId = /^\/life-areas\/([^/]+)$/.exec(path)?.[1];
    if (areaId !== undefined) {
      const area = this.lifeAreas.find((item) => item.id === areaId);
      if (!area) return fail(404, 'not_found', 'Registro não encontrado.');
      if (method === 'PATCH') {
        Object.assign(area, isRecord(body) ? body : {});
        return ok(area);
      }
      if (method === 'DELETE') {
        this.lifeAreas = this.lifeAreas.filter((item) => item.id !== areaId);
        return ok({ ok: true });
      }
    }

    if (route === 'GET /notifications') {
      const unreadOnly = query.get('unreadOnly') === 'true';
      const items = this.notifications.filter((item) => !unreadOnly || item.readAt === null);
      return ok({ items, nextCursor: null });
    }
    const readId = /^\/notifications\/([^/]+)\/read$/.exec(path)?.[1];
    if (readId !== undefined && method === 'POST') {
      const notification = this.notifications.find((item) => item.id === readId);
      if (!notification) return fail(404, 'not_found', 'Registro não encontrado.');
      notification.readAt = this.now;
      return ok(notification);
    }

    if (route === 'GET /activity') {
      const limit = Number(query.get('limit') ?? '50');
      const start = Number(query.get('cursor') ?? '0');
      const items = this.activity.slice(start, start + limit);
      const next = start + limit;
      return ok({ items, nextCursor: next < this.activity.length ? String(next) : null });
    }
    const undoId = /^\/activity\/([^/]+)\/undo$/.exec(path)?.[1];
    if (undoId !== undefined && method === 'POST') {
      const entry = this.activity.find((item) => item.id === undoId);
      if (!entry) return fail(404, 'not_found', 'Registro não encontrado.');
      if (entry.undoneAt !== null) return fail(409, 'conflict', 'Esta ação já foi desfeita.');
      entry.undoneAt = this.now;
      if (entry.action === 'create' && entry.entityType === 'reminder') {
        this.reminders = this.reminders.filter((item) => item.id !== entry.entityId);
      }
      if (entry.action === 'create' && entry.entityType === 'tag') {
        this.tags = this.tags.filter((item) => item.id !== entry.entityId);
      }
      const undo = this.log('delete', entry.entityType, entry.entityId, 'Criação desfeita', false);
      undo.undoOfId = entry.id;
      return ok(undo);
    }

    if (route === 'GET /search') {
      const q = (query.get('q') ?? '').toLowerCase();
      return ok({ items: this.searchHits.filter((hit) => hit.title.toLowerCase().includes(q)) });
    }

    if (route === 'GET /backups') return ok({ items: this.backups });
    if (route === 'POST /backups') {
      return ok(this.addBackup('manual'), 201);
    }
    const verifyId = /^\/backups\/([^/]+)\/verify$/.exec(path)?.[1];
    if (verifyId !== undefined && method === 'POST') {
      const backup = this.backups.find((item) => item.id === verifyId);
      if (!backup) return fail(404, 'not_found', 'Registro não encontrado.');
      backup.verifiedAt = this.now;
      return ok({ id: backup.id, ok: true, problems: [], verifiedAt: this.now });
    }
    if (route === 'POST /export') {
      const denied = this.#password(body);
      if (denied) return denied;
      return ok({ path: 'C:\\dados\\exports\\2026-11-13', tables: 17, rows: 42, files: 0 }, 201);
    }
    if (route === 'GET /system/jobs') return ok({ items: this.jobs });

    return fail(404, 'not_found', 'Rota não encontrada.');
  }
}
