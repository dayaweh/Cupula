import { zonedParts } from '@cupula/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';

/*
 * Destinos da busca global na paleta de comandos (contrato da fase 2, seções 2.14, 5.7 e
 * teste de integração I8).
 *
 * A paleta não é dona das telas: ela entrega o id no endereço que cada uma espera — evento em
 * `/calendario?evento=`, tarefa em `/calendario/tarefas?tarefa=` e rotina em
 * `/calendario/rotinas?rotina=`. O rótulo do tipo usa o mesmo vocabulário do feed (7.4).
 */

async function openPaletteWith(hit: {
  entityType: string;
  entityId: string;
  title: string;
  snippet?: string;
}) {
  const user = userEvent.setup();
  const api = new FakeApi();
  api.searchHits.push({
    entityType: hit.entityType,
    entityId: hit.entityId,
    title: hit.title,
    snippet: hit.snippet ?? hit.title,
  });
  const view = renderApp('/', { api });

  await user.keyboard('{Control>}k{/Control}');
  await user.keyboard(hit.title.slice(0, 6));
  const option = await screen.findByRole('option', { name: new RegExp(hit.title) });
  return { user, option, ...view };
}

describe('paleta: destino por tipo da busca (I8)', () => {
  it('evento abre o calendário com o id no endereço', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'event',
      entityId: '00000000-0000-7000-8000-0000000000e1',
      title: 'Dentista',
    });
    expect(within(option).getByText('evento')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?evento=00000000-0000-7000-8000-0000000000e1');
  });

  it('tarefa abre a aba de tarefas com o id no endereço', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'task',
      entityId: '00000000-0000-7000-8000-0000000000e2',
      title: 'Comprar café',
    });
    expect(within(option).getByText('tarefa')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario/tarefas');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?tarefa=00000000-0000-7000-8000-0000000000e2');
  });

  it('rotina abre a aba de rotinas com o id e o dia de hoje no endereço', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'routine',
      entityId: '00000000-0000-7000-8000-0000000000e3',
      title: 'Rotina da manhã',
    });
    expect(within(option).getByText('rotina')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario/rotinas');
      },
      { timeout: 10_000 },
    );
    // QA-2-12: o destino segue a 2.14 e leva o dia (hoje, no fuso do app) além do id.
    const { year, month, day } = zonedParts(Date.now());
    const today = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
      day,
    ).padStart(2, '0')}`;
    expect(router.state.location.search).toBe(
      `?rotina=00000000-0000-7000-8000-0000000000e3&dia=${today}`,
    );
  });

  it('lembrete abre a Início com o id no endereço para o cartão destacar (QA-2-08)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'reminder',
      entityId: '00000000-0000-7000-8000-0000000000e4',
      title: 'Tomar remédio',
    });
    expect(within(option).getByText('Lembrete')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?lembrete=00000000-0000-7000-8000-0000000000e4');
  });
});
