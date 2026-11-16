import type { GoogleStatus } from '@cupula/contracts';
import { formatDateTime } from '@cupula/i18n';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GoogleStatusLine } from './google-status-line.tsx';

/*
 * Linha de status da integração (contrato da fase 3, seções 7.3 e 7.5).
 *
 * O que está em teste: o texto relativo da última sincronização com `title` absoluto, o
 * anúncio em `aria-live="polite"`, o código de erro fechado traduzido (nunca a mensagem do
 * Google) e os contadores do status.
 */

const NOW = Date.UTC(2026, 10, 16, 12, 0);

function status(overrides: Partial<GoogleStatus> = {}): GoogleStatus {
  return {
    configured: true,
    connected: true,
    status: 'connected',
    accountEmail: 'dona@exemplo.com',
    connectedAt: NOW - 86_400_000,
    scopes: [],
    lastSyncAt: null,
    lastSyncResult: null,
    error: null,
    calendars: { total: 2, selected: 1, readOnly: 0 },
    pendingPushes: 0,
    unsupportedSeries: 0,
    nextPollAt: null,
    ...overrides,
  };
}

function line(overrides: Partial<GoogleStatus> = {}, syncing = false) {
  return <GoogleStatusLine status={status(overrides)} syncing={syncing} now={NOW} />;
}

describe('linha de status do Google (7.3 e 7.5)', () => {
  it('mostra "há 2 minutos" com a data absoluta no title e anuncia em aria-live', () => {
    const lastSyncAt = NOW - 2 * 60_000;
    render(line({ lastSyncAt, lastSyncResult: 'ok' }));

    const live = screen.getByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent('Última sincronização há 2 minutos');
    expect(screen.getByText('Sincronizado')).toBeInTheDocument();

    const text = screen.getByText('Última sincronização há 2 minutos');
    expect(text).toHaveAttribute('title', `Última sincronização em ${formatDateTime(lastSyncAt)}`);
  });

  it('distingue uma rodada em andamento e não mostra a data anterior', () => {
    render(line({ lastSyncAt: NOW - 3_600_000, lastSyncResult: 'ok' }, true));

    const live = screen.getByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveTextContent('Sincronizando agora…');
    expect(live).not.toHaveTextContent('Última sincronização');
  });

  it('traduz o código fechado do erro e não ecoa texto do Google', () => {
    render(line({ error: { code: 'rate_limited', at: NOW - 30_000 } }));

    const live = screen.getByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveTextContent('Falha ao sincronizar: O Google pediu para esperar um pouco.');
    expect(live.textContent).not.toContain('googleapis.com');
    expect(live.textContent).not.toMatch(/refresh_token|access_token/);
  });

  it('mostra "ainda não sincronizou" e "desconectado" nos estados vazios', () => {
    const { rerender } = render(line());
    expect(screen.getByRole('status', { name: 'Status da sincronização' })).toHaveTextContent(
      'Ainda não sincronizou',
    );

    rerender(
      <GoogleStatusLine
        status={status({ status: 'disconnected', connected: false, accountEmail: null })}
        syncing={false}
        now={NOW}
      />,
    );
    expect(screen.getByRole('status', { name: 'Status da sincronização' })).toHaveTextContent(
      'Google desconectado',
    );
  });

  it('conta as alterações pendentes e as séries fora do formato da Cúpula', () => {
    render(line({ pendingPushes: 3, unsupportedSeries: 2 }));

    const live = screen.getByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveTextContent('3 alterações a enviar');
    expect(live).toHaveTextContent('2 séries com regra fora do formato da Cúpula');
  });

  it('marca "Parcial" quando a última rodada não terminou tudo', () => {
    render(line({ lastSyncAt: NOW - 5 * 60_000, lastSyncResult: 'partial' }));
    expect(screen.getByText('Parcial')).toBeInTheDocument();
  });
});
