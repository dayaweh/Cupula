import type {
  GoogleCalendarsInput,
  GoogleConflict,
  GoogleDisconnectInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as calendarApi from './calendar.ts';
import * as googleApi from './google.ts';
import { queryKeys } from './hooks.ts';

/**
 * Hooks da integração com o Google Calendar (contrato da fase 3, seções 5.3 e 7).
 *
 * Regra de cache: sem invalidação global. Cada mutação invalida só o que mudou:
 * - **sincronizar agora** refaz `['google']`, `['agenda']`, `['events']` e os avisos (a rodada
 *   pode trazer evento novo, mudar o status e criar erro no sino na mesma tela — I18 e
 *   QA-3-08);
 * - **escolher calendário** refaz `['google']` (o status conta os escolhidos), `['calendars']`
 *   (nasce ou religa o espelho local) e `['agenda']` (o espelho pode aparecer na grade);
 * - **desconectar** refaz só `['google','status']` (a lista remota não é mais consultável —
 *   refazê-la depois da desconexão só produziria `409` no console, QA-3-09), os calendários
 *   locais, a agenda, os eventos e as atividades (a desconexão entra no histórico).
 *
 * Este é o único lugar da integração com React: `google.ts` é cliente puro.
 */

/** Prefixo de tudo que é evento (`['events', id]` e `['events', 'list', …]`). */
const EVENTS_PREFIX: QueryKey = ['events'];

/**
 * Chaves de cache da integração. `googleKeys.calendars` é a lista remota com a escolha; a
 * lista local continua em `['calendars']`.
 */
export const googleKeys = {
  /** Prefixo de toda a integração, para invalidar status, calendários e conflitos juntos. */
  all: ['google'] as const,
  status: ['google', 'status'] as const,
  calendars: ['google', 'calendars'] as const,
  conflicts: ['google', 'conflicts'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/* ------------------------------------------------------------------------------------------------
 * Consultas
 * ---------------------------------------------------------------------------------------------- */

/** `GET …/status`: o estado da conexão e da última rodada. */
export function useGoogleStatus(enabled = true) {
  return useQuery({
    queryKey: googleKeys.status,
    queryFn: ({ signal }) => googleApi.getGoogleStatus(signal),
    enabled,
  });
}

/**
 * `GET …/calendars`: chamada viva no servidor, então só roda quando a conta está conectada.
 * Sem conexão a rota responderia `409`, e a tela mostraria erro em vez do estado vazio.
 */
export function useGoogleCalendars(enabled = true) {
  return useQuery({
    queryKey: googleKeys.calendars,
    queryFn: ({ signal }) => googleApi.getGoogleCalendars(signal),
    enabled,
  });
}

/** `GET …/conflicts`: conflitos resolvidos, no máximo 50. */
export function useGoogleConflicts(limit?: number, enabled = true) {
  return useQuery({
    queryKey: googleKeys.conflicts,
    queryFn: ({ signal }) => googleApi.getGoogleConflicts(limit, signal),
    enabled,
  });
}

/**
 * Conflito como a tela precisa (2.6): o registro da API mais o **título** do evento, que a
 * rota não carrega. O título vem de `GET /events/:id` (mesma chave do diálogo, então o cache é
 * compartilhado); evento apagado depois do conflito fica sem título e a lista diz isso.
 */
export interface GoogleConflictView {
  readonly id: string;
  readonly title: string | null;
  readonly winner: GoogleConflict['winner'];
  readonly resolvedAt: number;
}

const EMPTY_CONFLICTS: readonly GoogleConflict[] = [];

/**
 * Conflitos resolvidos prontos para a tela de status (REV-3-10 e 2.6). `useSyncNow` invalida
 * `['google']`, então a contagem acompanha a rodada sem recarregar a página.
 */
export function useGoogleConflictItems(
  limit = 20,
  enabled = true,
): {
  readonly items: readonly GoogleConflictView[];
  readonly loading: boolean;
} {
  const conflicts = useGoogleConflicts(limit, enabled);
  const rows = conflicts.data?.items ?? EMPTY_CONFLICTS;
  const details = useQueries({
    queries: rows.map((conflict) => ({
      queryKey: agendaKeys.event(conflict.eventId),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        calendarApi.getEvent(conflict.eventId, {}, signal),
      staleTime: 60_000,
      enabled,
    })),
  });
  const items: GoogleConflictView[] = rows.map((conflict, index) => ({
    id: conflict.id,
    title: details[index]?.data?.title ?? null,
    winner: conflict.winner,
    resolvedAt: conflict.resolvedAt,
  }));
  return { items, loading: conflicts.isPending };
}

/* ------------------------------------------------------------------------------------------------
 * Mutações
 * ---------------------------------------------------------------------------------------------- */

/**
 * `POST …/connect`: a URL do Google e a validade do `state`.
 *
 * A mutação **não** navega: quem chama faz `window.location.assign(result.authorizationUrl)`
 * depois de resolver. Assim o teste da tela não depende de `location` do jsdom, e a escolha de
 * navegar fica no componente que tem o botão (2.4).
 */
export function useStartGoogleConnect() {
  return useMutation({
    mutationFn: () => googleApi.startGoogleConnect(),
  });
}

/**
 * `PUT …/calendars`: a escolha inteira. O espelho local nasce ao marcar e é escondido ao
 * desmarcar, então calendários e agenda são refeitos junto do status.
 */
export function useSetGoogleCalendars() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoogleCalendarsInput) => googleApi.putGoogleCalendars(input),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.status,
        googleKeys.calendars,
        agendaKeys.calendars,
        agendaKeys.feeds,
      ]),
  });
}

/**
 * `POST …/sync`: o botão "sincronizar agora" e o foco da janela.
 *
 * Invalida `['google']`, `['agenda']`, `['events']` (I18) e `['notifications']`: a rodada pode
 * criar aviso de erro no sino (I14) e o contador precisa acompanhar sem recarregar a página
 * (QA-3-08). O `429` da trava de 10 s sobe como `ApiError` com `details.retryAfterMs`, e a tela
 * só espera — não há o que invalidar.
 */
export function useSyncNow() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => googleApi.syncGoogleNow(),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.all,
        agendaKeys.feeds,
        EVENTS_PREFIX,
        queryKeys.notifications,
      ]),
  });
}

/**
 * `POST …/disconnect`: revoga no Google e decide o destino dos espelhos.
 *
 * `keepEvents: true` é o padrão da tela: os eventos importados ficam como cópia local, então a
 * agenda continua funcionando offline; com `false`, eles saem da grade.
 *
 * Invalida **só** o status dentro de `['google']`: a lista remota de calendários (`GET
 * …/calendars`) responderia `409` depois da desconexão, e refazê-la no mesmo ciclo gerava um
 * erro no console de um fluxo normal (QA-3-09). Ela fica em cache e é refeita quando a conta
 * reconectar (a consulta volta a ficar `enabled`).
 */
export function useDisconnectGoogle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoogleDisconnectInput) => googleApi.disconnectGoogle(input),
    onSuccess: () =>
      invalidate(client, [
        googleKeys.status,
        agendaKeys.calendars,
        agendaKeys.feeds,
        EVENTS_PREFIX,
        agendaKeys.activity,
      ]),
  });
}
