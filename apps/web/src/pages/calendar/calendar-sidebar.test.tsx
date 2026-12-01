import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { CalendarSummary, GoogleStatus } from '@cupula/contracts';
import { describe, expect, it, vi } from 'vitest';
import { CalendarSidebar } from './calendar-sidebar.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderSidebar(overrides: Partial<Parameters<typeof CalendarSidebar>[0]> = {}) {
  const onCreateCalendar = vi.fn();
  const onEditCalendar = vi.fn();
  const onDeleteCalendar = vi.fn();
  const view = render(
    <CalendarSidebar
      calendars={[]}
      calendarsLoading={false}
      calendarsError={false}
      onRetryCalendars={vi.fn()}
      onCreateCalendar={onCreateCalendar}
      onEditCalendar={onEditCalendar}
      onDeleteCalendar={onDeleteCalendar}
      busyCalendarId={null}
      onToggleCalendar={vi.fn()}
      onChangePalette={vi.fn()}
      hiddenSources={[]}
      sourcesBusy={false}
      onToggleSource={vi.fn()}
      habitsInGrid={false}
      onToggleHabitsInGrid={vi.fn()}
      {...overrides}
    />,
  );
  return { view, onCreateCalendar, onEditCalendar, onDeleteCalendar };
}

describe('barra lateral: estado vazio do calendário (REV-2-02)', () => {
  it('isola o nome do calendário com bdi (SEG-2-04)', () => {
    const rlo = '\u202Egnp.exe';
    const { view } = renderSidebar({
      calendars: [
        {
          id: '0199c0de-0000-7000-8000-0000000000aa',
          name: rlo,
          palette: 'blue',
          position: 0,
          isVisible: true,
          isDefault: true,
          origin: 'local',
          googleCalendarId: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });

    const hidden = [...view.container.querySelectorAll('bdi')].map(
      (element) => element.textContent,
    );
    expect(hidden).toContain(rlo);
  });

  it('explica o que fazer e leva ao formulário de criação', async () => {
    const user = userEvent.setup();
    const { onCreateCalendar } = renderSidebar();

    expect(screen.getByText('Nenhum calendário ainda.')).toBeInTheDocument();
    expect(screen.getByText('Crie o primeiro para começar a marcar eventos.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Criar calendário' }));
    expect(onCreateCalendar).toHaveBeenCalledTimes(1);
  });

  it('o botão do cabeçalho cria calendário com a lista cheia também', async () => {
    const user = userEvent.setup();
    const { onCreateCalendar } = renderSidebar({
      calendars: [
        {
          id: '0199c0de-0000-7000-8000-0000000000aa',
          name: 'Pessoal',
          palette: 'blue',
          position: 0,
          isVisible: true,
          isDefault: true,
          origin: 'local',
          googleCalendarId: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Novo calendário' }));
    expect(onCreateCalendar).toHaveBeenCalledTimes(1);
  });
});

function googleCalendar(overrides: Partial<CalendarSummary> = {}): CalendarSummary {
  return {
    id: '0199c0de-0000-7000-8000-0000000000bb',
    name: 'Trabalho',
    palette: 'teal',
    position: 1,
    isVisible: true,
    isDefault: false,
    origin: 'google',
    googleCalendarId: 'cal-1',
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

function googleStatus(overrides: Partial<GoogleStatus> = {}): GoogleStatus {
  return {
    configured: true,
    connected: true,
    status: 'connected',
    accountEmail: 'dona@exemplo.com',
    connectedAt: 0,
    scopes: [],
    lastSyncAt: null,
    lastSyncResult: null,
    error: null,
    calendars: { total: 1, selected: 1, readOnly: 0 },
    pendingPushes: 0,
    unsupportedSeries: 0,
    nextPollAt: null,
    ...overrides,
  };
}

describe('barra lateral: calendário espelho do Google (fase 3, 7.4)', () => {
  it('marca o calendário do Google com a nuvem e o texto, nunca só o ícone', () => {
    renderSidebar({
      calendars: [googleCalendar()],
      google: { status: googleStatus(), syncing: false, onSyncNow: vi.fn() },
    });

    expect(screen.getByRole('img', { name: 'do Google' })).toHaveTextContent('do Google');
    expect(screen.queryByText('não sincronizando')).toBeNull();
  });

  it('escondido, continua na barra com "não sincronizando" (2.9)', () => {
    renderSidebar({
      calendars: [googleCalendar({ isVisible: false })],
      google: { status: googleStatus(), syncing: false, onSyncNow: vi.fn() },
    });

    expect(screen.getByText('não sincronizando')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Trabalho/ })).not.toBeChecked();
  });

  it('sem conta conectada, o espelho continua e avisa que não sincroniza (2.11)', () => {
    renderSidebar({ calendars: [googleCalendar()] });

    expect(screen.getByText('não sincronizando')).toBeInTheDocument();
  });

  it('calendário local não ganha a marca', () => {
    renderSidebar({
      calendars: [googleCalendar({ id: 'local-1', origin: 'local', googleCalendarId: null })],
    });

    expect(screen.queryByRole('img', { name: 'do Google' })).toBeNull();
  });

  it('sem conta, a seção do Google não aparece e o app segue local', () => {
    renderSidebar({ calendars: [googleCalendar()] });

    expect(screen.queryByRole('button', { name: 'Sincronizar agora' })).toBeNull();
  });

  it('não oferece "Apagar": manda desmarcar em Configurações › Integrações (REV-3-21)', async () => {
    const user = userEvent.setup();
    const { onDeleteCalendar } = renderSidebar({ calendars: [googleCalendar()] });

    await user.click(screen.getByRole('button', { name: 'Ações de Trabalho' }));

    expect(screen.queryByRole('menuitem', { name: 'Apagar calendário' })).toBeNull();
    expect(
      screen.getByText(
        'Calendário do Google: para parar de sincronizar, desmarque-o em Configurações › Integrações.',
      ),
    ).toBeInTheDocument();
    expect(onDeleteCalendar).not.toHaveBeenCalled();
  });
});

describe('barra lateral: fontes do feed (fase 5, decisão 15)', () => {
  it('Finanças aparece marcada por padrão, ao contrário de Hábitos na grade', () => {
    renderSidebar();

    const finance = screen.getByRole('checkbox', { name: /Finanças/ });
    expect(finance).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Hábitos/ })).not.toBeChecked();
  });

  it('a fonte "Projetos" liga e desliga como as outras e nasce marcada (fase 6, 2.7)', async () => {
    const user = userEvent.setup();
    const onToggleSource = vi.fn();
    renderSidebar({ onToggleSource });

    const projects = screen.getByRole('checkbox', { name: /Projetos/ });
    expect(projects).toBeChecked();

    await user.click(projects);
    expect(onToggleSource).toHaveBeenCalledWith('projects');
  });

  it('fonte "Projetos" escondida nas preferências aparece desmarcada', () => {
    renderSidebar({ hiddenSources: ['projects'] });

    expect(screen.getByRole('checkbox', { name: /Projetos/ })).not.toBeChecked();
  });

  it('a fonte "Pessoas" nasce ligada e alterna pela barra lateral (fase 7, 2.5 e 7.12)', async () => {
    const user = userEvent.setup();
    const onToggleSource = vi.fn();
    renderSidebar({ onToggleSource });

    const people = screen.getByRole('checkbox', { name: 'Pessoas' });
    expect(people).toBeChecked();

    await user.click(people);
    expect(onToggleSource).toHaveBeenCalledWith('people');
  });

  it('fonte "Pessoas" desligada nas preferências aparece desmarcada', () => {
    renderSidebar({ hiddenSources: ['people'] });

    expect(screen.getByRole('checkbox', { name: 'Pessoas' })).not.toBeChecked();
  });

  it('a fonte "Viagens" nasce ligada e alterna pela barra lateral (fase 8, I1)', async () => {
    const user = userEvent.setup();
    const onToggleSource = vi.fn();
    renderSidebar({ onToggleSource });

    const travel = screen.getByRole('checkbox', { name: 'Viagens' });
    expect(travel).toBeChecked();

    await user.click(travel);
    expect(onToggleSource).toHaveBeenCalledWith('travel');
  });

  it('fonte "Viagens" desligada nas preferências aparece desmarcada', () => {
    renderSidebar({ hiddenSources: ['travel'] });

    expect(screen.getByRole('checkbox', { name: 'Viagens' })).not.toBeChecked();
  });
});

describe('barra lateral: status do Google (fase 3, 7.1 e 7.5)', () => {
  it('conectado: status no aria-live e "sincronizar agora" pelo botão', async () => {
    const user = userEvent.setup();
    const onSyncNow = vi.fn();
    renderSidebar({
      google: {
        status: googleStatus({ lastSyncAt: FIXED_NOW - 120_000 }),
        syncing: false,
        onSyncNow,
      },
    });

    const live = screen.getByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveTextContent('Última sincronização há 2 minutos');

    const button = screen.getByRole('button', { name: 'Sincronizar agora' });
    expect(button).toBeEnabled();
    await user.click(button);
    expect(onSyncNow).toHaveBeenCalledTimes(1);
  });

  it('sem rodada nenhuma, o botão continua disponível', () => {
    renderSidebar({
      google: { status: googleStatus(), syncing: false, onSyncNow: vi.fn() },
    });

    expect(screen.getByText('Ainda não sincronizou')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeEnabled();
  });

  it('sincronizando: botão desligado, com o motivo no aria-describedby (7.5)', () => {
    renderSidebar({
      google: { status: googleStatus(), syncing: true, onSyncNow: vi.fn() },
    });

    const button = screen.getByRole('button', { name: 'Sincronizando…' });
    expect(button).toBeDisabled();
    const help = screen.getByText('A sincronização já está em andamento.');
    expect(button).toHaveAttribute('aria-describedby', help.id);
  });

  it('precisa reconectar: botão desligado apontando para as Configurações', () => {
    renderSidebar({
      google: {
        status: googleStatus({ status: 'reconnect_required', connected: false }),
        syncing: false,
        onSyncNow: vi.fn(),
      },
    });

    const button = screen.getByRole('button', { name: 'Sincronizar agora' });
    expect(button).toBeDisabled();
    const help = screen.getByText('Conecte o Google nas Configurações para sincronizar.');
    expect(button).toHaveAttribute('aria-describedby', help.id);
  });

  it('mostra os conflitos resolvidos nas últimas 24 h com título e vencedor (2.6)', () => {
    const now = FIXED_NOW;
    renderSidebar({
      google: {
        status: googleStatus(),
        syncing: false,
        onSyncNow: vi.fn(),
        conflicts: [
          { id: 'c1', title: 'Standup', winner: 'remote', resolvedAt: now - 60_000 },
          { id: 'c2', title: 'Retro', winner: 'local', resolvedAt: now - 120_000 },
        ],
      },
    });

    const summary = screen.getByText('2 conflitos resolvidos nas últimas 24 h');
    expect(summary).toBeInTheDocument();
    expect(screen.getByText('Standup')).toBeInTheDocument();
    expect(screen.getByText('Retro')).toBeInTheDocument();
    expect(screen.getByText('o Google venceu')).toBeInTheDocument();
    expect(screen.getByText('a Cúpula venceu')).toBeInTheDocument();
  });

  it('conflito de mais de 24 h não entra na contagem', () => {
    renderSidebar({
      google: {
        status: googleStatus(),
        syncing: false,
        onSyncNow: vi.fn(),
        conflicts: [
          { id: 'c1', title: 'Antigo', winner: 'remote', resolvedAt: FIXED_NOW - 2 * 86_400_000 },
        ],
      },
    });

    expect(screen.queryByText(/conflitos resolvidos/)).toBeNull();
  });
});
