import {
  DEFAULT_SETTINGS,
  settingsSchema,
  type ActivityEntry,
  type Backup,
  type ErrorCode,
  type Job,
  type LifeArea,
  type Notification,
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(body: unknown, key: string): string {
  const value = isRecord(body) ? body[key] : undefined;
  return typeof value === 'string' ? value : '';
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
  lifeAreas: LifeArea[] = [];
  reminders: Reminder[] = [];
  notifications: Notification[] = [];
  activity: ActivityEntry[] = [];
  backups: Backup[] = [];
  jobs: Job[] = [];
  searchHits: SearchHit[] = [];
  /** Respostas forçadas por rota (`"POST /tags"`), no lugar do comportamento normal. */
  readonly forced = new Map<string, Reply>();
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
    this.calls.push({
      method,
      path,
      query: url.searchParams,
      headers,
      credentials: init.credentials,
      rawBody,
      body,
    });
    if (this.offline) return Promise.reject(new TypeError('Failed to fetch'));

    const reply = this.#route(method, path, url.searchParams, body, headers);
    return Promise.resolve(
      new Response(JSON.stringify(reply.body), {
        status: reply.status,
        headers: { 'Content-Type': 'application/json', ...reply.headers },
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
  ): Reply {
    const route = `${method} ${path}`;
    const forced = this.forced.get(route);
    if (forced) return forced;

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

    if (route === 'GET /tags') return ok({ items: this.tags });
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
