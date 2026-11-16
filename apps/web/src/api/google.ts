import {
  googleCalendarListSchema,
  googleConflictListSchema,
  googleConnectResultSchema,
  googleDisconnectResultSchema,
  googleStatusSchema,
  googleSyncResultSchema,
  type GoogleCalendarList,
  type GoogleCalendarsInput,
  type GoogleConflictList,
  type GoogleConnectResult,
  type GoogleDisconnectInput,
  type GoogleDisconnectResult,
  type GoogleStatus,
  type GoogleSyncResult,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

/**
 * Cliente da integração com o Google Calendar (contrato da fase 3, seções 5.1 e 5.3).
 *
 * Uma função por rota, no mesmo padrão de `calendar.ts`: entrada e saída vêm de
 * `@cupula/contracts`, toda resposta passa pelo schema antes de chegar às telas e as consultas
 * aceitam `AbortSignal` para o React Query cancelar ao desmontar.
 *
 * Nenhuma resposta daqui tem token (2.3) e nenhuma chamada sai do navegador para o Google: o
 * `POST …/connect` devolve a URL de autorização e quem navega é a tela (2.4). Este arquivo não
 * conhece React: as chaves de cache e o React Query ficam em `google-hooks.ts`.
 */

/** `GET /integrations/google/status`: estado da conexão, sem token e sem texto do Google. */
export const getGoogleStatus = (signal?: AbortSignal): Promise<GoogleStatus> =>
  apiRequest({
    path: '/integrations/google/status',
    schema: googleStatusSchema,
    ...(signal ? { signal } : {}),
  });

/**
 * `POST /integrations/google/connect`: devolve a URL do Google e a validade do `state`.
 *
 * É uma chamada de API, não uma navegação: quem chama faz `location.assign(result.authorizationUrl)`
 * depois. O `409` acontece quando faltam `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` no `.env`.
 */
export const startGoogleConnect = (): Promise<GoogleConnectResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/connect',
    schema: googleConnectResultSchema,
  });

/** `GET /integrations/google/calendars`: a lista viva do Google (chamada feita no servidor). */
export const getGoogleCalendars = (signal?: AbortSignal): Promise<GoogleCalendarList> =>
  apiRequest({
    path: '/integrations/google/calendars',
    schema: googleCalendarListSchema,
    ...(signal ? { signal } : {}),
  });

/** `PUT /integrations/google/calendars`: a escolha **inteira**, como `PUT /calendars/order`. */
export const putGoogleCalendars = (input: GoogleCalendarsInput): Promise<GoogleCalendarList> =>
  apiRequest({
    method: 'PUT',
    path: '/integrations/google/calendars',
    body: input,
    schema: googleCalendarListSchema,
  });

/**
 * `POST /integrations/google/sync`: uma rodada manual, com a trava de 10 s do servidor.
 *
 * A rajada responde `429` com `details.retryAfterMs`; a tela usa o número para explicar a espera.
 */
export const syncGoogleNow = (): Promise<GoogleSyncResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/sync',
    schema: googleSyncResultSchema,
  });

/** `POST /integrations/google/disconnect`: revoga no Google e decide o destino dos espelhos. */
export const disconnectGoogle = (input: GoogleDisconnectInput): Promise<GoogleDisconnectResult> =>
  apiRequest({
    method: 'POST',
    path: '/integrations/google/disconnect',
    body: input,
    schema: googleDisconnectResultSchema,
  });

/**
 * `GET /integrations/google/conflicts`: conflitos resolvidos, no máximo 50.
 *
 * `limit` é opcional e o servidor corta em 50; a lista é curta de propósito (2.6).
 */
export const getGoogleConflicts = (
  limit?: number,
  signal?: AbortSignal,
): Promise<GoogleConflictList> =>
  apiRequest({
    path: '/integrations/google/conflicts',
    query: { limit },
    schema: googleConflictListSchema,
    ...(signal ? { signal } : {}),
  });
