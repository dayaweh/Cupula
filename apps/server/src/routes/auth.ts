import { createRoute } from '@hono/zod-openapi';
import type { Context } from 'hono';
import {
  changePasswordInputSchema,
  loginInputSchema,
  okSchema,
  sessionInfoSchema,
  setupInputSchema,
  statusSchema,
  unlockInputSchema,
} from '@cupula/contracts';
import type { SessionMeta } from '@cupula/domain';
import { sessionOf } from '../env.ts';
import type { App, AppEnv, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';
import { clearSessionCookie, readSession, setSessionCookie } from '../session.ts';

const tags = ['auth'];

const statusRoute = createRoute({
  method: 'get',
  path: '/api/v1/status',
  tags: ['system'],
  summary: 'Estado do servidor e da sessão',
  responses: { 200: jsonContent(statusSchema, 'Estado atual.'), default: errorResponse },
});

const setupRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/setup',
  tags,
  summary: 'Cria a senha mestra, o cofre, o banco e a primeira sessão',
  request: { body: jsonBody(setupInputSchema) },
  responses: {
    200: jsonContent(sessionInfoSchema, 'Sessão criada; o token vai só no cookie.'),
    default: errorResponse,
  },
});

const loginRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/login',
  tags,
  summary: 'Abre o banco se estiver selado e cria sessão',
  request: { body: jsonBody(loginInputSchema) },
  responses: {
    200: jsonContent(sessionInfoSchema, 'Sessão criada; o token vai só no cookie.'),
    default: errorResponse,
  },
});

const sessionRoute = createRoute({
  method: 'get',
  path: '/api/v1/auth/session',
  tags,
  summary: 'Dados da sessão atual',
  responses: { 200: jsonContent(sessionInfoSchema, 'Sessão atual.'), default: errorResponse },
});

const logoutRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/logout',
  tags,
  summary: 'Encerra a sessão',
  responses: { 200: jsonContent(okSchema, 'Sessão encerrada.'), default: errorResponse },
});

const lockRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/lock',
  tags,
  summary: 'Bloqueia a sessão',
  responses: { 200: jsonContent(okSchema, 'Sessão bloqueada.'), default: errorResponse },
});

const unlockRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/unlock',
  tags,
  summary: 'Desbloqueia a sessão com a senha',
  request: { body: jsonBody(unlockInputSchema) },
  responses: {
    200: jsonContent(sessionInfoSchema, 'Sessão desbloqueada.'),
    default: errorResponse,
  },
});

const changePasswordRoute = createRoute({
  method: 'post',
  path: '/api/v1/auth/change-password',
  tags,
  summary: 'Troca a senha mestra e encerra as outras sessões',
  request: { body: jsonBody(changePasswordInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Senha trocada.'), default: errorResponse },
});

function sessionMeta(c: Context<AppEnv>): SessionMeta {
  const userAgent = c.req.header('user-agent');
  const requestId = c.get('requestId');
  return userAgent === undefined ? { requestId } : { userAgent, requestId };
}

export function registerAuthRoutes(app: App, { vault, now, version }: RouteDeps): void {
  app.openapi(statusRoute, (c) => {
    // Consultar o estado não é atividade: não renova a sessão.
    const session = readSession(c, vault, { background: true });
    return c.json(
      {
        state: vault.state,
        authenticated: session !== undefined,
        locked: session?.locked ?? false,
        version,
      },
      200,
    );
  });

  app.openapi(setupRoute, async (c) => {
    const grant = await vault.setup(c.req.valid('json').password, sessionMeta(c));
    setSessionCookie(c, grant, now);
    return c.json({ expiresAt: grant.expiresAt, locked: false }, 200);
  });

  app.openapi(loginRoute, async (c) => {
    const grant = await vault.login(c.req.valid('json').password, sessionMeta(c));
    setSessionCookie(c, grant, now);
    return c.json({ expiresAt: grant.expiresAt, locked: false }, 200);
  });

  app.openapi(sessionRoute, (c) => {
    const session = sessionOf(c);
    return c.json({ expiresAt: session.expiresAt, locked: session.locked }, 200);
  });

  app.openapi(logoutRoute, (c) => {
    vault.logout(sessionOf(c).sessionId);
    clearSessionCookie(c);
    return c.json(OK, 200);
  });

  app.openapi(lockRoute, (c) => {
    vault.lock(sessionOf(c).sessionId);
    return c.json(OK, 200);
  });

  app.openapi(unlockRoute, async (c) => {
    const session = sessionOf(c);
    await vault.unlock(session.sessionId, c.req.valid('json').password, c.get('requestId'));
    return c.json({ expiresAt: session.expiresAt, locked: false }, 200);
  });

  app.openapi(changePasswordRoute, async (c) => {
    const { currentPassword, newPassword } = c.req.valid('json');
    await vault.changePassword(
      sessionOf(c).sessionId,
      currentPassword,
      newPassword,
      c.get('requestId'),
    );
    return c.json(OK, 200);
  });
}
