import { GOOGLE_LIMITS } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import {
  googleKeys,
  useDisconnectGoogle,
  useGoogleCalendars,
  useGoogleStatus,
  useSetGoogleCalendars,
  useStartGoogleConnect,
  useSyncNow,
} from './google-hooks.ts';
import { queryKeys } from './hooks.ts';

const HOUR = 60 * 60 * 1_000;
const FROM = Date.UTC(2026, 10, 13);
const TO = Date.UTC(2026, 10, 14);

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

/** Semeia uma consulta já resolvida, para observar só o efeito da invalidação. */
function seed(client: QueryClient, key: Parameters<QueryClient['setQueryData']>[0]): void {
  client.setQueryData(key, { pages: [], pageParams: [] });
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves de cache do Google (5.3)', () => {
  it('usa `google` com status, calendários e conflitos', () => {
    expect(googleKeys.all).toEqual(['google']);
    expect(googleKeys.status).toEqual(['google', 'status']);
    expect(googleKeys.calendars).toEqual(['google', 'calendars']);
    expect(googleKeys.conflicts).toEqual(['google', 'conflicts']);
  });
});

describe('hooks do Google: consultas', () => {
  it('lê o status e os calendários quando a conta está conectada', async () => {
    const { api, wrapper } = setup();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal', { isPrimary: true });

    const status = renderHook(() => useGoogleStatus(), { wrapper });
    await waitFor(() => {
      expect(status.result.current.isSuccess).toBe(true);
    });
    expect(status.result.current.data?.connected).toBe(true);

    const calendars = renderHook(() => useGoogleCalendars(), { wrapper });
    await waitFor(() => {
      expect(calendars.result.current.isSuccess).toBe(true);
    });
    expect(calendars.result.current.data?.items.map((item) => item.summary)).toEqual(['Pessoal']);
  });

  it('não consulta os calendários enquanto a conta não está conectada', async () => {
    const { api, wrapper } = setup();
    const calendars = renderHook(() => useGoogleCalendars(false), { wrapper });

    await Promise.resolve();
    expect(calendars.result.current.fetchStatus).toBe('idle');
    expect(api.callsTo('GET', '/integrations/google/calendars')).toHaveLength(0);
  });
});

describe('hooks do Google: conectar', () => {
  it('devolve a URL de autorização sem navegar por conta própria', async () => {
    const { api, wrapper } = setup();
    const connect = renderHook(() => useStartGoogleConnect(), { wrapper });

    let url = '';
    await act(async () => {
      const result = await connect.result.current.mutateAsync();
      url = result.authorizationUrl;
    });

    expect(url).toMatch(/^https:\/\/accounts\.google\.com\//);
    // A navegação é da tela; o jsdom continua na página de teste.
    expect(window.location.href).not.toContain('accounts.google.com');
    expect(api.callsTo('POST', '/integrations/google/connect')).toHaveLength(1);
  });
});

describe('hooks do Google: invalidação', () => {
  it('"sincronizar agora" refaz google, agenda e eventos, e o status muda sem recarregar (I18)', async () => {
    const { api, client, wrapper } = setup();
    api.connectGoogle();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 13, 10, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Dentista',
      startAt: start,
      endAt: start + HOUR,
    });

    const window = { from: FROM, to: TO };
    seed(client, agendaKeys.feed(window));
    seed(client, ['events', event.id]);
    seed(client, googleKeys.conflicts);
    seed(client, agendaKeys.tasks({ view: 'today' }));
    seed(client, queryKeys.unreadNotifications);

    const status = renderHook(() => useGoogleStatus(), { wrapper });
    await waitFor(() => {
      expect(status.result.current.isSuccess).toBe(true);
    });
    expect(status.result.current.data?.lastSyncAt).toBeNull();

    api.google.nextSync = { pulled: 1, pushed: 0, conflicts: 0, skipped: 0, errors: 0 };
    const sync = renderHook(() => useSyncNow(), { wrapper });
    await act(async () => {
      const result = await sync.result.current.mutateAsync();
      expect(result.pulled).toBe(1);
    });

    // I18: `['agenda']`, `['events']` e `['google']` são invalidados.
    expect(invalidated(client, agendaKeys.feed(window))).toBe(true);
    expect(invalidated(client, ['events', event.id])).toBe(true);
    expect(invalidated(client, googleKeys.conflicts)).toBe(true);
    expect(invalidated(client, agendaKeys.tasks({ view: 'today' }))).toBe(false);
    // QA-3-08: a rodada pode criar aviso no sino; o contador acompanha sem recarregar.
    expect(invalidated(client, queryKeys.unreadNotifications)).toBe(true);

    // O status é refeito na mesma tela, sem recarregar.
    await waitFor(() => {
      expect(status.result.current.data?.lastSyncAt).toBe(api.now);
    });
    expect(status.result.current.data?.nextPollAt).toBe(api.now + GOOGLE_LIMITS.pollIntervalMs);
  });

  it('a trava de 10 s sobe como erro e não invalida nada', async () => {
    const { api, client, wrapper } = setup();
    api.connectGoogle();
    const window = { from: FROM, to: TO };
    seed(client, agendaKeys.feed(window));

    const sync = renderHook(() => useSyncNow(), { wrapper });
    await act(async () => {
      await sync.result.current.mutateAsync();
    });
    // A consulta semeada foi refeita na primeira rodada; recria a chave limpa para a segunda.
    client.removeQueries({ queryKey: agendaKeys.feed(window), exact: true });
    seed(client, agendaKeys.feed(window));

    await act(async () => {
      await expect(sync.result.current.mutateAsync()).rejects.toMatchObject({ status: 429 });
    });
    expect(invalidated(client, agendaKeys.feed(window))).toBe(false);
  });

  it('mantém a mutação pendente enquanto a rodada está em andamento (sincronizando)', async () => {
    const { api, wrapper } = setup();
    api.connectGoogle();
    const release = api.holdGoogleSync();

    const sync = renderHook(() => useSyncNow(), { wrapper });
    act(() => {
      sync.result.current.mutate();
    });
    await waitFor(() => {
      expect(sync.result.current.isPending).toBe(true);
    });
    expect(sync.result.current.isSuccess).toBe(false);

    release();
    await waitFor(() => {
      expect(sync.result.current.isSuccess).toBe(true);
    });
  });

  it('desconectar refaz o status, não a lista remota, e não gera 409 no console (QA-3-09)', async () => {
    const { api, client, wrapper } = setup();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    const window = { from: FROM, to: TO };

    seed(client, googleKeys.status);
    seed(client, googleKeys.calendars);
    seed(client, agendaKeys.feed(window));

    const disconnect = renderHook(() => useDisconnectGoogle(), { wrapper });
    await act(async () => {
      await disconnect.result.current.mutateAsync({ keepEvents: true });
    });

    expect(invalidated(client, googleKeys.status)).toBe(true);
    expect(invalidated(client, agendaKeys.feed(window))).toBe(true);
    // A lista remota não é consultada de novo: a conta já está desconectada e a rota daria 409.
    expect(invalidated(client, googleKeys.calendars)).toBe(false);
    expect(api.callsTo('GET', '/integrations/google/calendars')).toHaveLength(0);
  });

  it('escolher calendário refaz google, calendários locais e agenda, sem tocar nas tarefas', async () => {
    const { api, client, wrapper } = setup();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal');
    api.addGoogleCalendar('Trabalho');
    const window = { from: FROM, to: TO };

    seed(client, googleKeys.status);
    seed(client, agendaKeys.calendars);
    seed(client, agendaKeys.feed(window));
    seed(client, agendaKeys.tasks({ view: 'today' }));

    const calendars = renderHook(() => useGoogleCalendars(), { wrapper });
    await waitFor(() => {
      expect(calendars.result.current.isSuccess).toBe(true);
    });
    expect(calendars.result.current.data?.items.every((item) => !item.isSelected)).toBe(true);

    const choose = renderHook(() => useSetGoogleCalendars(), { wrapper });
    await act(async () => {
      await choose.result.current.mutateAsync({
        items: [
          { googleCalendarId: 'cal-1', isSelected: true, palette: 'teal' },
          { googleCalendarId: 'cal-2', isSelected: false },
        ],
      });
    });

    expect(invalidated(client, googleKeys.status)).toBe(true);
    expect(invalidated(client, agendaKeys.calendars)).toBe(true);
    expect(invalidated(client, agendaKeys.feed(window))).toBe(true);
    expect(invalidated(client, agendaKeys.tasks({ view: 'today' }))).toBe(false);

    // A lista remota foi refeita: a escolha e a cor novas chegam sem recarregar.
    await waitFor(() => {
      const items = calendars.result.current.data?.items ?? [];
      expect(items.filter((item) => item.isSelected)).toHaveLength(1);
      expect(items[0]?.palette).toBe('teal');
    });
  });
});
