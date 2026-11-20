import { createRoute } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { z } from 'zod';
import {
  errorEnvelopeSchema,
  googleCalendarListSchema,
  googleCalendarsInputSchema,
  googleCallbackQuerySchema,
  googleConflictListSchema,
  googleConnectResultSchema,
  googleDisconnectInputSchema,
  googleDisconnectResultSchema,
  googleStatusSchema,
  googleSyncResultSchema,
  limitQuerySchema,
} from '@cupula/contracts';
import type { GoogleConflictList, GoogleSyncResult, LimitQuery } from '@cupula/contracts';
import { GoogleApiError, InvalidStateError } from '@cupula/domain';
import type { Ctx, GoogleAccountsService } from '@cupula/domain';
import { canonicalOrigin, resolvePort } from '../config.ts';
import { HttpError } from '../errors.ts';
import { ctxOf, GOOGLE_CALLBACK_PATH } from '../env.ts';
import type { App, AppEnv, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['integrations'];

const GOOGLE_CALLBACK_RESULTS = ['conectado', 'recusado', 'expirado', 'erro', 'fechado'] as const;
type GoogleCallbackResult = (typeof GOOGLE_CALLBACK_RESULTS)[number];

function closedOutcome(value: string): GoogleCallbackResult {
  for (const outcome of GOOGLE_CALLBACK_RESULTS) {
    if (outcome === value) {
      return outcome;
    }
  }
  return 'erro';
}

function redirectTo(c: Context<AppEnv>, location: string): Response {
  return c.redirect(location, 303);
}

function settingsLocation(port: number, result: GoogleCallbackResult): string {
  const target = new URL('/configuracoes/integracoes', canonicalOrigin(port));
  target.searchParams.set('google', result);
  return target.href;
}

function lockedLocation(port: number): string {
  const target = new URL('/entrar', canonicalOrigin(port));
  target.searchParams.set('google', 'fechado');
  return target.href;
}

const googleCallback = createRoute({
  method: 'get',
  path: GOOGLE_CALLBACK_PATH,
  tags,
  summary: 'Volta do Google (loopback do app Desktop, sem sessão)',
  description:
    'O Google devolve `code`/`state` (ou `error`) em `127.0.0.1:<porta>`; a rota troca o código ' +
    'pelo token no servidor, consome o `state` e responde `303` para `/configuracoes/integracoes` ' +
    'com um código fechado em `?google=`. Cofre selado vai para `/entrar?google=fechado`.',
  request: { query: googleCallbackQuerySchema },
  responses: {
    303: {
      description: 'Redireciona para a tela de Configurações com `?google=<código fechado>`.',
      headers: z.object({ Location: z.string() }),
    },
    default: {
      description: 'Também `303` com código fechado; nunca JSON, HTML com dado ou eco do Google.',
      headers: z.object({ Location: z.string() }),
    },
  },
});

const googleStatus = createRoute({
  method: 'get',
  path: '/api/v1/integrations/google/status',
  tags,
  summary: 'Estado da conexão com o Google (sem token)',
  description:
    'Reflete o `.env` em `configured` e a conta em `status`; `calendars`, `pendingPushes` e ' +
    '`unsupportedSeries` alimentam a tela de Integrações. Nenhum campo carrega token.',
  responses: {
    200: jsonContent(googleStatusSchema, 'Estado da integração.'),
    default: errorResponse,
  },
});

const googleConnect = createRoute({
  method: 'post',
  path: '/api/v1/integrations/google/connect',
  tags,
  summary: 'Começa o fluxo OAuth e devolve a URL de autorização',
  description:
    'Gera `state` e PKCE no servidor e devolve `{ authorizationUrl, expiresAt }`; quem navega é ' +
    'a tela (2.4). Sem `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` responde `409` apontando o README.',
  responses: {
    200: jsonContent(googleConnectResultSchema, 'URL de autorização e validade do `state`.'),
    409: jsonContent(errorEnvelopeSchema, 'Google não configurado no `.env` deste computador.'),
    default: errorResponse,
  },
});

const googleCalendarsList = createRoute({
  method: 'get',
  path: '/api/v1/integrations/google/calendars',
  tags,
  summary: 'Lista os calendários do Google (chamada viva, até 250)',
  description:
    'Chama o `calendarList` na hora, persiste o resultado e devolve a lista com `accessRole`, ' +
    '`selectable` e a paleta da Cúpula. Só `owner` pode ser escolhido (2.1).',
  responses: {
    200: jsonContent(googleCalendarListSchema, 'Calendários remotos conhecidos.'),
    409: jsonContent(errorEnvelopeSchema, 'Google desconectado ou precisando reconectar.'),
    502: jsonContent(errorEnvelopeSchema, 'O Google não respondeu (código fechado no erro).'),
    default: errorResponse,
  },
});

const googleCalendarsPut = createRoute({
  method: 'put',
  path: '/api/v1/integrations/google/calendars',
  tags,
  summary: 'Escolhe os calendários a sincronizar (lista completa)',
  description:
    'Recebe a lista inteira, como `PUT /calendars/order`: o conjunto precisa ser o da conta, ' +
    'cada calendário uma vez. Desmarcar para de sincronizar sem apagar evento (2.9).',
  request: { body: jsonBody(googleCalendarsInputSchema) },
  responses: {
    200: jsonContent(googleCalendarListSchema, 'Calendários após a escolha.'),
    409: jsonContent(errorEnvelopeSchema, 'Google desconectado ou precisando reconectar.'),
    default: errorResponse,
  },
});

const googleDisconnect = createRoute({
  method: 'post',
  path: '/api/v1/integrations/google/disconnect',
  tags,
  summary: 'Desconecta a conta (revoga no Google e decide o destino dos eventos)',
  description:
    '`keepEvents: true` (padrão da tela) mantém os eventos importados como cópia local; ' +
    '`false` apaga só o que veio do Google, com contagem no retorno (2.11).',
  request: { body: jsonBody(googleDisconnectInputSchema) },
  responses: {
    200: jsonContent(googleDisconnectResultSchema, 'Resultado da desconexão.'),
    409: jsonContent(errorEnvelopeSchema, 'O Google já está desconectado.'),
    default: errorResponse,
  },
});

export const GOOGLE_SYNC_ROUTE = createRoute({
  method: 'post',
  path: '/api/v1/integrations/google/sync',
  tags,
  summary: 'Roda uma sincronização agora (trava de 10 s)',
  description:
    'Uma rodada manual: puxa, empurra e reconcilia. Menos de 10 s desde a última responde ' +
    '`429` com `details.retryAfterMs`; conta desconectada responde `409`.',
  responses: {
    200: jsonContent(googleSyncResultSchema, 'Contadores da rodada.'),
    409: jsonContent(errorEnvelopeSchema, 'Google desconectado ou precisando reconectar.'),
    429: jsonContent(
      errorEnvelopeSchema,
      'Rodada recente demais; `details.retryAfterMs` diz quanto esperar.',
    ),
    default: errorResponse,
  },
});

export const GOOGLE_CONFLICTS_ROUTE = createRoute({
  method: 'get',
  path: '/api/v1/integrations/google/conflicts',
  tags,
  summary: 'Lista os conflitos de sincronização resolvidos (até 50)',
  description: 'Só nomes de campo e o vencedor; nunca valor de campo nem texto do evento (2.6).',
  request: { query: limitQuerySchema },
  responses: {
    200: jsonContent(googleConflictListSchema, 'Conflitos recentes.'),
    default: errorResponse,
  },
});

interface GoogleSyncSurface {
  readonly syncNow: (ctx: Ctx) => GoogleSyncResult | Promise<GoogleSyncResult>;
  readonly conflicts: (ctx: Ctx, query: LimitQuery) => GoogleConflictList;
}

function hasGoogleSync(
  service: GoogleAccountsService,
): service is GoogleAccountsService & GoogleSyncSurface {
  return (
    typeof Reflect.get(service, 'syncNow') === 'function' &&
    typeof Reflect.get(service, 'conflicts') === 'function'
  );
}

async function translateGoogle<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GoogleApiError) {
      throw new HttpError(502, error.code, error.message);
    }
    throw error;
  }
}

export function registerGoogleRoutes(app: App, deps: RouteDeps): void {
  const { vault } = deps;
  const port = resolvePort(process.env);

  app.openapi(
    googleCallback,
    async (c) => {
      if (vault.state !== 'open') {
        return redirectTo(c, lockedLocation(port));
      }
      const query = c.req.valid('query');
      let outcome: GoogleCallbackResult = 'erro';
      try {
        outcome = closedOutcome(
          await vault.services.googleAccounts.completeConnect({
            ...(query.code === undefined ? {} : { code: query.code }),
            ...(query.state === undefined ? {} : { state: query.state }),
            ...(query.error === undefined ? {} : { error: query.error }),
          }),
        );
      } catch {
        outcome = 'erro';
      }
      return redirectTo(c, settingsLocation(port, outcome));
    },
    (result, c) =>
      result.success
        ? undefined
        : redirectTo(
            c,
            vault.state === 'open' ? settingsLocation(port, 'erro') : lockedLocation(port),
          ),
  );

  app.openapi(googleStatus, (c) =>
    c.json(vault.services.googleAccounts.status(ctxOf(c, vault)), 200),
  );
  app.openapi(googleConnect, (c) =>
    c.json(vault.services.googleAccounts.beginConnect(ctxOf(c, vault)), 200),
  );

  app.openapi(googleCalendarsList, async (c) =>
    c.json(
      await translateGoogle(() => vault.services.googleAccounts.listCalendars(ctxOf(c, vault))),
      200,
    ),
  );
  app.openapi(googleCalendarsPut, (c) =>
    c.json(vault.services.googleAccounts.setSelection(ctxOf(c, vault), c.req.valid('json')), 200),
  );
  app.openapi(googleDisconnect, async (c) =>
    c.json(
      await translateGoogle(() =>
        vault.services.googleAccounts.disconnect(ctxOf(c, vault), c.req.valid('json')),
      ),
      200,
    ),
  );

  registerGoogleMotorRoutes(app, deps);
}

export function registerGoogleMotorRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(GOOGLE_SYNC_ROUTE, async (c) => {
    const accounts = vault.services.googleAccounts;
    if (!hasGoogleSync(accounts)) {
      throw new InvalidStateError('A sincronização ainda não está disponível nesta versão.');
    }
    return c.json(await accounts.syncNow(ctxOf(c, vault)), 200);
  });
  app.openapi(GOOGLE_CONFLICTS_ROUTE, (c) => {
    const accounts = vault.services.googleAccounts;
    if (!hasGoogleSync(accounts)) {
      throw new InvalidStateError('Os conflitos ainda não estão disponíveis nesta versão.');
    }
    return c.json(accounts.conflicts(ctxOf(c, vault), c.req.valid('query')), 200);
  });
}
