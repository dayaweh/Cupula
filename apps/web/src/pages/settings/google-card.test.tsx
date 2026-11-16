import type { GoogleCalendar, GoogleCalendarChoice, GoogleStatus } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { GoogleCard, GoogleDisconnectNotice, type GoogleCardProps } from './google-card.tsx';

/*
 * Cartão do Google nas Configurações (contrato da fase 3, seções 2.11, 7.3 e 7.5).
 *
 * Cobre os sete estados da 7.3, o diálogo da decisão 12 (manter por padrão, apagar como
 * segunda opção explícita, com a contagem de calendários), o `aria-live` do status, a
 * tradução dos códigos fechados e as garantias de S28/S29: nada de token, nada de HTML do
 * Google e nenhum endereço do Google vindo de texto remoto.
 */

const NOW = Date.UTC(2026, 10, 16, 12, 0);

function status(overrides: Partial<GoogleStatus> = {}): GoogleStatus {
  return {
    configured: true,
    connected: true,
    status: 'connected',
    accountEmail: 'dona@exemplo.com',
    connectedAt: NOW - 86_400_000,
    scopes: [
      'https://www.googleapis.com/auth/calendar.events.owned',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    ],
    lastSyncAt: NOW - 120_000,
    lastSyncResult: 'ok',
    error: null,
    calendars: { total: 2, selected: 1, readOnly: 1 },
    pendingPushes: 0,
    unsupportedSeries: 0,
    nextPollAt: NOW + 300_000,
    ...overrides,
  };
}

function calendar(overrides: Partial<GoogleCalendar> = {}): GoogleCalendar {
  return {
    googleCalendarId: 'cal-1',
    summary: 'Pessoal',
    accessRole: 'owner',
    isPrimary: true,
    selectable: true,
    isSelected: true,
    palette: 'teal',
    localCalendarId: null,
    ...overrides,
  };
}

function props(overrides: Partial<GoogleCardProps> = {}): GoogleCardProps {
  return {
    status: status(),
    calendars: [calendar()],
    calendarsLoading: false,
    calendarsError: null,
    connecting: false,
    syncing: false,
    syncError: null,
    disconnectPending: false,
    onConnect: vi.fn(),
    onSync: vi.fn(),
    onDisconnect: vi.fn(),
    onSaveCalendars: vi.fn<(items: GoogleCalendarChoice[]) => Promise<void>>(() =>
      Promise.resolve(),
    ),
    onRetry: vi.fn(),
    onRetryCalendars: vi.fn(),
    ...overrides,
  };
}

/**
 * O cartão conectado usa os hooks do React Query (conflitos da 2.6 desde o REV-3-10), então o
 * render de teste precisa de um provider e de um `fetch` falso — como no app de verdade.
 */
function renderCard(overrides: Partial<GoogleCardProps> = {}, api = new FakeApi()) {
  api.install();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <GoogleCard {...props(overrides)} />
    </QueryClientProvider>,
  );
  return { api, ...view };
}

const DISCONNECTED: Partial<GoogleStatus> = {
  connected: false,
  status: 'disconnected',
  accountEmail: null,
  connectedAt: null,
  scopes: [],
  lastSyncAt: null,
  lastSyncResult: null,
  calendars: { total: 0, selected: 0, readOnly: 0 },
  nextPollAt: null,
};

describe('cartão do Google: estados da 7.3', () => {
  it('sem .env: explica o que falta, cita o README.md e desabilita o botão', () => {
    render(<GoogleCard {...props({ status: status({ configured: false, ...DISCONNECTED }) })} />);

    expect(screen.getByText(/GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET/)).toBeInTheDocument();
    expect(screen.getByText('README.md')).toBeInTheDocument();
    // REV-3-18 foi encerrado pelo dono do produto: o app não serve o README.md, então o
    // cartão nomeia o arquivo sem link. A 7.3 fica atendida pelo texto, não por um `<a>`.
    expect(screen.queryByRole('link', { name: /README/ })).toBeNull();
    const button = screen.getByRole('button', { name: 'Conectar Google' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-describedby');
  });

  it('desconectado: fala o que sai e o que fica, e conecta', async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    render(<GoogleCard {...props({ status: status(DISCONNECTED), onConnect })} />);

    expect(screen.getByText(/Só os eventos dos calendários escolhidos/)).toBeInTheDocument();
    expect(screen.getByText(/continuam só neste computador/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Conectar Google' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('conectando: botão em espera com "Voltando do Google…" e aria-busy', () => {
    render(<GoogleCard {...props({ status: status(DISCONNECTED), connecting: true })} />);

    const button = screen.getByRole('button', { name: 'Voltando do Google…' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
  });

  it('conectado: e-mail, data, escopos, calendário com paleta e status em aria-live', () => {
    renderCard();

    expect(screen.getByText('dona@exemplo.com')).toBeInTheDocument();
    expect(screen.getByText(/Conectada em/)).toBeInTheDocument();
    expect(
      screen.getByText('Ver, criar, alterar e apagar eventos dos calendários que você é dono'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Ver a lista de calendários aos quais você está inscrito'),
    ).toBeInTheDocument();
    expect(screen.getByText('Pessoal')).toBeInTheDocument();
    expect(screen.getByText('Turquesa')).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Status da sincronização' })).toHaveAttribute(
      'aria-live',
      'polite',
    );

    // S28: nada de endereço do Google, nada de token.
    const text = document.body.textContent;
    expect(text).not.toContain('googleapis.com');
    expect(text).not.toContain('accounts.google.com');
    expect(text).not.toMatch(/refresh_token|access_token/);
  });

  it('nenhum calendário escolhido: estado vazio e o app segue local', () => {
    renderCard({
      calendars: [],
      status: status({ calendars: { total: 2, selected: 0, readOnly: 1 } }),
    });
    expect(
      screen.getByRole('heading', { name: 'Escolha pelo menos um calendário para sincronizar' }),
    ).toBeInTheDocument();
  });

  it('sincronizando: botão em loading com aria-busy e status próprio', () => {
    renderCard({ syncing: true });

    const button = screen.getByRole('button', { name: 'Sincronizando…' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    expect(screen.getByRole('status', { name: 'Status da sincronização' })).toHaveTextContent(
      'Sincronizando agora…',
    );
  });

  it('erro: ErrorState com o código traduzido e "tentar de novo"', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    renderCard({
      status: status({ error: { code: 'rate_limited', at: NOW } }),
      onRetry,
    });

    expect(screen.getByRole('heading', { name: 'Erro na sincronização' })).toBeInTheDocument();
    expect(screen.getByText('O Google pediu para esperar um pouco.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('erro manual de sincronização aparece como alerta sem bloquear a tela', () => {
    renderCard({
      syncError: 'O Google pediu para esperar 10 segundos antes de sincronizar de novo.',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('esperar 10 segundos');
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeInTheDocument();
  });

  it('reconnect_required: faixa de aviso, link de permissões e botão Reconectar', async () => {
    const user = userEvent.setup();
    const onConnect = vi.fn();
    renderCard({
      status: status({
        status: 'reconnect_required',
        connected: false,
        error: { code: 'unauthorized', at: NOW },
      }),
      onConnect,
    });

    expect(screen.getAllByText('Precisa reconectar').length).toBeGreaterThan(0);
    expect(screen.getByText(/O acesso expirou ou foi revogado no Google/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /myaccount.google.com\/permissions/ });
    expect(link).toHaveAttribute('href', 'https://myaccount.google.com/permissions');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(link).toHaveAttribute('target', '_blank');

    await user.click(screen.getByRole('button', { name: 'Reconectar' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Escolher calendários' })).toBeDisabled();
  });
});

describe('cartão do Google: desconectar (decisão 12 e 2.11)', () => {
  it('abre com "manter" e confirma a escolha padrão', async () => {
    const user = userEvent.setup();
    const onDisconnect = vi.fn();
    renderCard({
      status: status({ calendars: { total: 3, selected: 2, readOnly: 0 } }),
      onDisconnect,
    });

    await user.click(screen.getByRole('button', { name: 'Desconectar' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('Desconectar o Google?')).toBeInTheDocument();
    expect(within(dialog).getByText('2 calendários escolhidos')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Apagar também os eventos importados' }),
    ).not.toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
    expect(onDisconnect).toHaveBeenCalledWith(true);
  });

  it('apagar é a segunda opção explícita, marcada por quem confirma', async () => {
    const user = userEvent.setup();
    const onDisconnect = vi.fn();
    renderCard({ onDisconnect });

    await user.click(screen.getByRole('button', { name: 'Desconectar' }));
    const dialog = screen.getByRole('alertdialog');
    const remove = within(dialog).getByRole('checkbox', {
      name: 'Apagar também os eventos importados',
    });
    await user.click(remove);
    expect(remove).toBeChecked();
    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
    expect(onDisconnect).toHaveBeenCalledWith(false);
  });

  it('fecha com Esc sem desconectar', async () => {
    const user = userEvent.setup();
    const onDisconnect = vi.fn();
    renderCard({ onDisconnect });

    await user.click(screen.getByRole('button', { name: 'Desconectar' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it('o aviso depois usa a contagem real do servidor e pede revogação quando falhou', () => {
    const { rerender } = render(
      <GoogleDisconnectNotice result={{ revoked: true, events: 412, kept: true }} />,
    );
    expect(screen.getByText('412 eventos mantidos como cópia local.')).toBeInTheDocument();
    expect(screen.getByText('Acesso revogado no Google.')).toBeInTheDocument();

    rerender(<GoogleDisconnectNotice result={{ revoked: false, events: 412, kept: false }} />);
    expect(screen.getByText('412 eventos importados apagados.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /myaccount.google.com\/permissions/ })).toHaveAttribute(
      'href',
      'https://myaccount.google.com/permissions',
    );
  });
});

describe('cartão do Google: conflitos resolvidos (2.6 e REV-3-10)', () => {
  it('conta os das últimas 24 h e lista título, vencedor e quando', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    // O fake nasce em 13/11; a contagem é relativa ao relógio real do navegador.
    api.now = Date.now() - 60_000;
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      title: 'Standup',
      calendarId: calendar.id,
      origin: 'google',
    });
    api.addGoogleConflict({ eventId: event.id, winner: 'remote', fields: ['title'] });

    renderCard({}, api);

    const count = await screen.findByText('1 conflito resolvido nas últimas 24 h');
    expect(count).toBeInTheDocument();
    await user.click(count);
    expect(await screen.findByText('Standup')).toBeInTheDocument();
    expect(screen.getByText('o Google venceu')).toBeInTheDocument();
    expect(screen.queryByText('a Cúpula venceu')).toBeNull();
  });

  it('sem conflito nas últimas 24 h, o status não mostra contagem', async () => {
    const api = new FakeApi();
    api.now = Date.now() - 3 * 86_400_000;
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ title: 'Antigo', calendarId: calendar.id });
    api.addGoogleConflict({ eventId: event.id, winner: 'remote' });

    renderCard({}, api);

    expect(
      await screen.findByRole('status', { name: 'Status da sincronização' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/conflitos resolvidos/)).toBeNull();
  });
});

describe('cartão do Google: erro de calendários e S29', () => {
  it('erro ao carregar calendários tem "tentar de novo"', async () => {
    const user = userEvent.setup();
    const onRetryCalendars = vi.fn();
    renderCard({ calendarsError: new Error('sem rede'), onRetryCalendars });

    expect(screen.getByText('Não deu para carregar os calendários do Google')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetryCalendars).toHaveBeenCalledTimes(1);
  });

  it('nome hostil vindo do Google é texto puro, nunca HTML ou link', async () => {
    const user = userEvent.setup();
    const hostile = '<img src=x onerror="alert(1)">';
    renderCard({
      calendars: [calendar({ summary: hostile, palette: 'magenta' })],
    });

    expect(screen.getByText(hostile)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Escolher calendários' }));
    expect(within(screen.getByRole('dialog')).getByText(hostile)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });
});
