import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsArchivePage } from './archive.tsx';

/*
 * Arquivo de Projetos (contrato da fase 6, seções 2.3 e 7.3), contra a fake-api.
 *
 * Só cancelados; "Reabrir" escolhe um status não cancelado e devolve o projeto ao quadro.
 */

function todayDay(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}

function renderArchive(api: FakeApi, entry = '/projetos/arquivo') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsArchivePage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

describe('arquivo de projetos', () => {
  it('lista só os cancelados e reabre no status escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    const cancelled = statuses.find((item) => item.kind === 'cancelled');
    if (active === undefined || cancelled === undefined) throw new Error('Status ausente.');
    api.addProject('Reforma da cozinha', { cupolaId: casa.id, statusId: active.id });
    const archived = api.addProject('Projeto cancelado', {
      cupolaId: casa.id,
      statusId: cancelled.id,
      dueDay: shiftDay(todayDay(api.now), -10),
    });
    renderArchive(api, `/projetos/arquivo?cupula=${casa.id}`);

    const archive = await screen.findByRole('region', { name: 'Arquivo de projetos' });
    expect(within(archive).getByRole('article', { name: 'Projeto cancelado' })).toBeVisible();
    expect(within(archive).getByText('Projeto cancelado')).toBeVisible();
    expect(within(archive).queryByText('Reforma da cozinha')).toBeNull();
    expect(within(archive).getByText('1 projeto')).toBeVisible();

    await user.click(within(archive).getByRole('button', { name: 'Reabrir Projeto cancelado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reabrir projeto' });
    expect(
      within(dialog).getByText('Escolha o status para onde Projeto cancelado volta.'),
    ).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Cancelado' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Em andamento' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/${archived.id}`)[0]?.body).toMatchObject({
        statusId: active.id,
      });
    });
    expect(await screen.findByText('Projeto reaberto')).toBeVisible();
    expect(await screen.findByText('Nada no arquivo')).toBeVisible();
  });

  it('mostra o vazio quando não há cancelado', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderArchive(api, `/projetos/arquivo?cupula=${casa.id}`);
    expect(await screen.findByText('Nada no arquivo')).toBeVisible();
  });
});
