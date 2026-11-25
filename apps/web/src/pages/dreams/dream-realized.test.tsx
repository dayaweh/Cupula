import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamRealizedPage } from './dream-realized.tsx';

function renderRealized(api = new FakeApi(), path = '/sonhos/realizados') {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <DreamRealizedPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedRealized(api: FakeApi) {
  const lar = api.addLifeArea('Lar');
  const lazer = api.addLifeArea('Lazer');
  const casa = api.addCupola('Casa');
  const atelie = api.addDream('Ter um ateliê em casa', {
    lifeAreaId: lar.id,
    status: 'realized',
    realized: {
      day: '2026-09-14',
      note: 'A mesa comprida chegou numa terça.',
    },
  });
  const velejar = api.addDream('Aprender a velejar', {
    lifeAreaId: lazer.id,
    cupolaId: casa.id,
    status: 'realized',
    realized: { day: '2025-06-02', note: 'Quatro sábados no clube.' },
  });
  return { lar, lazer, casa, atelie, velejar };
}

describe('mural dos realizados', () => {
  it('mostra a linha do tempo por ano com data, título e "como foi"', async () => {
    const api = new FakeApi();
    const seeded = seedRealized(api);
    renderRealized(api);

    expect(await screen.findByRole('heading', { name: 'Realizados' })).toBeVisible();
    expect(await screen.findByText('2 sonhos realizados')).toBeVisible();
    expect(screen.getByRole('heading', { name: '2026' })).toBeVisible();
    expect(screen.getByRole('heading', { name: '2025' })).toBeVisible();

    const first = screen
      .getByRole('link', { name: 'Ter um ateliê em casa' })
      .closest('[role="article"]') as HTMLElement;
    expect(within(first).getByText('14 de setembro de 2026')).toBeVisible();
    expect(within(first).getByText('A mesa comprida chegou numa terça.')).toBeVisible();
    expect(within(first).getByText('realizado')).toBeVisible();
    expect(within(first).getByRole('button', { name: 'Levar de volta' })).toBeVisible();
    expect(within(first).getByRole('link', { name: 'Ter um ateliê em casa' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${seeded.atelie.id}`,
    );
  });

  it('filtra por cúpula e por área', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedRealized(api);
    renderRealized(api);

    await screen.findByRole('link', { name: 'Aprender a velejar' });
    await user.selectOptions(screen.getByLabelText('Cúpula'), seeded.casa.id);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Ter um ateliê em casa' })).toBeNull();
    });
    expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();
    expect(await screen.findByText('1 sonho realizado')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Cúpula'), '');
    await user.selectOptions(screen.getByLabelText('Área'), seeded.lazer.id);
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Aprender a velejar' })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Ter um ateliê em casa' })).toBeNull();
    });
  });

  it('leva um sonho de volta para o quadro com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedRealized(api);
    renderRealized(api);

    const link = await screen.findByRole('link', { name: 'Aprender a velejar' });
    const card = link.closest('[role="article"]') as HTMLElement;
    await user.click(within(card).getByRole('button', { name: 'Levar de volta' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.velejar.id}/unrealize`).length).toBe(1);
    });
    expect(await screen.findByText('Sonho levado de volta')).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Desfazer' })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Aprender a velejar' })).toBeNull();
    });
    expect(await screen.findByText('1 sonho realizado')).toBeVisible();
  });

  it('mostra o vazio e o vazio filtrado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const lar = api.addLifeArea('Lar');
    renderRealized(api);

    expect(await screen.findByText('Nenhum sonho realizado ainda')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Área'), lar.id);
    expect(await screen.findByText('Nenhum realizado com esses filtros')).toBeVisible();
  });

  it('mostra erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /dreams/realized', 500, 'internal_error', 'Falha simulada.');
    renderRealized(api);

    expect(await screen.findByText('Não foi possível carregar os realizados')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/dreams/realized').length).toBeGreaterThanOrEqual(2);
    });
  });
});
