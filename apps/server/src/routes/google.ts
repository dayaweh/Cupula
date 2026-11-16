import { createRoute } from '@hono/zod-openapi';
import {
  errorEnvelopeSchema,
  googleCalendarListSchema,
  googleCalendarsInputSchema,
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
import { HttpError } from '../errors.ts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

/**
 * Rotas HTTP da integração com o Google Calendar (contrato da fase 3, seções 5.1, 6.4 e 9.3 C1).
 *
 * Nenhuma rota fala com o banco nem com a rede: tudo passa pelo `GoogleAccountsService` da
 * B2, que filtra por usuário, recusa quando a conta está desconectada (`409`) e nunca devolve
 * token (2.3). A rota só traduz HTTP: corpo/query do contrato, `ctx` da sessão e o erro do
 * Google para o envelope fechado da API.
 *
 * O callback é da tarefa **C2** e não aparece aqui. "Sincronizar agora" e conflitos dependem
 * do motor (B3/B4): as duas rotas estão declaradas abaixo, com os schemas do contrato, mas só
 * entram no registro quando o serviço expõe `syncNow`/`conflicts` (9.3 C1). Sem a interface,
 * a rota não existe de verdade — e não há handler falso respondendo no lugar.
 */

const tags = ['integrations'];

// ---------------------------------------------------------------------------------------
// Rotas da B2 (registradas agora)
// ---------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------
// Rotas do motor (B3/B4): declaradas, registradas só quando a interface existir
// ---------------------------------------------------------------------------------------

/**
 * "Sincronizar agora" (5.1). O `429` carrega `details.retryAfterMs` (trava de 10 s entre dois
 * cliques, 2.5) e o `409` é a conta desconectada. Exportada para a fiação da B6/C2: quando o
 * `GoogleAccountsService` expuser `syncNow`, `registerGoogleRoutes` a registra sozinha.
 */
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

/**
 * Conflitos resolvidos (5.1 e 2.6), no máximo 50. Exportada pelo mesmo motivo do `sync`: a
 * rota nasce quando `conflicts` existir no serviço.
 */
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

// ---------------------------------------------------------------------------------------
// Tradução de erro e fiação
// ---------------------------------------------------------------------------------------

/**
 * O que o motor vai acrescentar ao serviço (B3/B4). Enquanto não existir, a rota correspondente
 * fica fora do registro — sem `405` fantasma nem resposta inventada.
 */
interface GoogleSyncSurface {
  readonly syncNow: (ctx: Ctx) => GoogleSyncResult | Promise<GoogleSyncResult>;
  readonly conflicts: (ctx: Ctx, query: LimitQuery) => GoogleConflictList;
}

/** Confere em tempo de execução as duas funções do motor, sem `as` para calar o tipo. */
function hasGoogleSync(
  service: GoogleAccountsService,
): service is GoogleAccountsService & GoogleSyncSurface {
  return (
    typeof Reflect.get(service, 'syncNow') === 'function' &&
    typeof Reflect.get(service, 'conflicts') === 'function'
  );
}

/**
 * Traduz a falha do Google para o envelope da API: `502` com a **mensagem fechada** do próprio
 * erro de domínio (nunca a mensagem, o corpo ou o cabeçalho do Google — 6.3 e 6.4). O envelope
 * só conhece os códigos de `ERROR_CODES`, então o status é 502 e o código é `invalid_state`.
 */
async function translateGoogle<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof GoogleApiError) {
      throw new HttpError(502, 'invalid_state', error.message);
    }
    throw error;
  }
}

/** Registro das rotas do Google. O callback é da C2 e não mora aqui. */
export function registerGoogleRoutes(app: App, { vault }: RouteDeps): void {
  // `vault.services` só existe com o cofre aberto: cada handler resolve o serviço na hora
  // (o app é montado antes do login, como nas rotas da fase 2).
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
}

/**
 * Rotas do motor (B3/B4), **fora** do registro padrão enquanto `syncNow`/`conflicts` não
 * existirem no serviço (9.3 C1). Quando a interface chegar, o orquestrador chama esta função
 * no `app.ts`; ela não cria handler falso: sem o motor, responde `409` explicando o estado.
 */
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
