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

/**
 * Rotas HTTP da integração com o Google Calendar (contrato da fase 3, seções 5.1, 6.4 e 9.3 C1).
 *
 * Nenhuma rota fala com o banco nem com a rede: tudo passa pelo `GoogleAccountsService` da
 * B2, que filtra por usuário, recusa quando a conta está desconectada (`409`) e nunca devolve
 * token (2.3). A rota só traduz HTTP: corpo/query do contrato, `ctx` da sessão e o erro do
 * Google para o envelope fechado da API.
 *
 * O callback (`GET /integrations/google/callback`) é a tarefa **C2** e fica no topo deste
 * arquivo: é público (o navegador chega do Google em `127.0.0.1:<porta>`), responde `303` e não
 * usa `ctxOf` — o usuário sai do `state` de uso único (2.2 e 5.1). "Sincronizar agora" e
 * conflitos são do motor (B3/B4) e entram pelo fim deste arquivo (`registerGoogleMotorRoutes`,
 * chamado pelo registro padrão desde a B6).
 */

const tags = ['integrations'];

// ---------------------------------------------------------------------------------------
// Callback do OAuth (C2). Registrado ANTES de qualquer `/integrations/google/{id}`
// ---------------------------------------------------------------------------------------

/**
 * Códigos fechados que chegam à tela em `?google=` (2.2, passo 5). Os quatro primeiros são os
 * de `GOOGLE_CONNECT_OUTCOMES` (B2); `fechado` é decidido aqui, quando o cofre está selado e
 * não há como ler o `state`. A rota reconfere o valor antes de montar a URL: nada fora desta
 * lista chega à tela, mesmo que o serviço mude.
 */
const GOOGLE_CALLBACK_RESULTS = ['conectado', 'recusado', 'expirado', 'erro', 'fechado'] as const;
type GoogleCallbackResult = (typeof GOOGLE_CALLBACK_RESULTS)[number];

/** Um dos códigos fechados; qualquer outra coisa vira `erro` (5.1 e 6.2). */
function closedOutcome(value: string): GoogleCallbackResult {
  for (const outcome of GOOGLE_CALLBACK_RESULTS) {
    if (outcome === value) {
      return outcome;
    }
  }
  return 'erro';
}

/**
 * `303` montado **pelo servidor**: `canonicalOrigin(port)` mais o caminho fixo, nunca o `Host`
 * recebido (que aqui é o de loopback) nem nada que o Google tenha mandado (5.1 e 6.2).
 */
function redirectTo(c: Context<AppEnv>, location: string): Response {
  return c.redirect(location, 303);
}

/** Destino da conexão bem ou mal sucedida: a tela de Configurações › Integrações. */
function settingsLocation(port: number, result: GoogleCallbackResult): string {
  const target = new URL('/configuracoes/integracoes', canonicalOrigin(port));
  target.searchParams.set('google', result);
  return target.href;
}

/** Destino do cofre selado: a tela de entrada, que explica como abrir o cofre. */
function lockedLocation(port: number): string {
  const target = new URL('/entrar', canonicalOrigin(port));
  target.searchParams.set('google', 'fechado');
  return target.href;
}

/**
 * `GET /api/v1/integrations/google/callback` (5.1, 6.2 e 9.3 C2).
 *
 * A rota é pública e sem sessão: quem chega é o navegador voltando do Google em
 * `127.0.0.1:<porta>`, onde o cookie `__Host-` não viaja. O usuário sai do `state` de uso único
 * (B2/S16). Resposta é **sempre** `303` com código fechado na query — nunca JSON, nunca HTML
 * com dado, nunca o `error_description` do Google. Cofre selado nem tenta ler o `state`:
 * manda para `/entrar?google=fechado`.
 */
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
    // A rota nunca responde JSON: qualquer saída fora do `303` esperado ainda é um `303` com
    // código fechado (5.1 e 6.2). O `default` documenta isso sem inventar um corpo de erro.
    default: {
      description: 'Também `303` com código fechado; nunca JSON, HTML com dado ou eco do Google.',
      headers: z.object({ Location: z.string() }),
    },
  },
});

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
 * erro de domínio (nunca a mensagem, o corpo ou o cabeçalho do Google — 6.3 e 6.4).
 *
 * O `code` do envelope é o `GoogleErrorCode` (5.1: "`502` Google fora, código fechado"): os
 * treze códigos de `GOOGLE_ERROR_CODES` entram em `ERROR_CODES` justamente por isto, e a tela
 * já os traduz (`googleErrorLabelKey`). Antes desta correção tudo virava `invalid_state` e a
 * resposta perdia a diferença entre "o Google pediu para esperar" e "conecte de novo"
 * (REV-3-09).
 */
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

/** Registro das rotas do Google. O callback vem primeiro; as demais não ganham exceção. */
export function registerGoogleRoutes(app: App, deps: RouteDeps): void {
  const { vault } = deps;
  // A porta do servidor não está em `RouteDeps` (arquivo de outro dono); é exatamente a que o
  // `main.ts` lê do mesmo ambiente. Serve só para o `Location` absoluto do `303` (5.1).
  const port = resolvePort(process.env);

  // 5.1: o callback é registrado antes de qualquer `/integrations/google/{id}` — a rota é
  // pública, responde `303` e resolve o usuário pelo `state`, nunca por `ctxOf`.
  app.openapi(
    googleCallback,
    async (c) => {
      // Cofre selado (ou ainda não configurado): sem a chave não dá para ler o `state` (2.2).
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
        // Falha inesperada vira o código fechado `erro`: a tela nunca recebe JSON, mensagem do
        // Google nem detalhe interno (6.2).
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

  // Fase 3 (B6): com o motor montado no serviço, "sincronizar agora" e conflitos entram no
  // mesmo registro — sem handler falso e sem segunda chamada no `app.ts`.
  registerGoogleMotorRoutes(app, deps);
}

/**
 * Rotas do motor (B3/B4): "sincronizar agora" e conflitos. Chamada por `registerGoogleRoutes`
 * desde a B6, quando o `GoogleAccountsService` passou a expor `syncNow`/`conflicts`. Se algum
 * teste trocar o serviço por um dublê incompleto, a rota responde `409` explicando o estado em
 * vez de inventar contadores.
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
