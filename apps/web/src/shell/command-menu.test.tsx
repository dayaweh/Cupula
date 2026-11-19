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
  day?: string | null;
}) {
  const user = userEvent.setup();
  const api = new FakeApi();
  api.searchHits.push({
    entityType: hit.entityType,
    entityId: hit.entityId,
    title: hit.title,
    snippet: hit.snippet ?? hit.title,
    ...(hit.day === undefined ? {} : { day: hit.day }),
  });
  const view = renderApp('/', { api });

  await user.keyboard('{Control>}k{/Control}');
  await user.keyboard(hit.title.slice(0, 6));
  const option = await screen.findByRole('option', { name: new RegExp(hit.title) });
  return { user, option, ...view };
}

describe('paleta: destino por tipo da busca (I8)', () => {
  it('evento abre o calendário com o id e o dia da ocorrência (QA-2-18)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'event',
      entityId: '00000000-0000-7000-8000-0000000000e1',
      title: 'Dentista',
      day: '2026-11-20',
    });
    expect(within(option).getByText('evento')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario');
      },
      { timeout: 10_000 },
    );
    // 2.14: o par `evento` + `data` é o destino do evento, e não o período de hoje.
    expect(router.state.location.search).toBe(
      '?evento=00000000-0000-7000-8000-0000000000e1&data=2026-11-20',
    );
  });

  it('evento sem data no resultado cai no período de hoje (REV-2-15)', async () => {
    const { user, router } = await openPaletteWith({
      entityType: 'event',
      entityId: '00000000-0000-7000-8000-0000000000e5',
      title: 'Consulta',
    });
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?evento=00000000-0000-7000-8000-0000000000e5');
  });

  it('tarefa abre a visão Tarefas de Projetos com o id no endereço (2.10 e 7.6)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'task',
      entityId: '00000000-0000-7000-8000-0000000000e2',
      title: 'Comprar café',
    });
    expect(within(option).getByText('tarefa')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/projetos/tarefas');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?tarefa=00000000-0000-7000-8000-0000000000e2');
  });

  it('rotina abre a aba de rotinas com o id e o dia da ocorrência (QA-2-12)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'routine',
      entityId: '00000000-0000-7000-8000-0000000000e3',
      title: 'Rotina da manhã',
      day: '2026-11-18',
    });
    expect(within(option).getByText('rotina')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario/rotinas');
      },
      { timeout: 10_000 },
    );
    // 2.14: o dia vem do resultado da busca (a próxima ocorrência), não do relógio.
    expect(router.state.location.search).toBe(
      '?rotina=00000000-0000-7000-8000-0000000000e3&dia=2026-11-18',
    );
  });

  it('rotina sem data no resultado continua abrindo o dia de hoje (QA-2-12)', async () => {
    const { user, router } = await openPaletteWith({
      entityType: 'routine',
      entityId: '00000000-0000-7000-8000-0000000000e6',
      title: 'Rotina da noite',
    });
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/calendario/rotinas');
      },
      { timeout: 10_000 },
    );
    const { year, month, day } = zonedParts(Date.now());
    const today = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
      day,
    ).padStart(2, '0')}`;
    expect(router.state.location.search).toBe(
      `?rotina=00000000-0000-7000-8000-0000000000e6&dia=${today}`,
    );
  });

  it('hábito abre o detalhe do hábito na área de metas (I6)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'habit',
      entityId: '00000000-0000-7000-8000-0000000000a1',
      title: 'Beber água',
    });
    expect(within(option).getByText('Hábito')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/metas/habitos/00000000-0000-7000-8000-0000000000a1',
        );
      },
      { timeout: 10_000 },
    );
  });

  it('meta abre o detalhe da meta na área de metas (I6)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'goal',
      entityId: '00000000-0000-7000-8000-0000000000a2',
      title: 'Ler 600 páginas',
    });
    expect(within(option).getByText('Meta')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/metas/metas/00000000-0000-7000-8000-0000000000a2',
        );
      },
      { timeout: 10_000 },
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

  it('conta de finanças abre o detalhe da conta (I5)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'finance_account',
      entityId: '00000000-0000-7000-8000-0000000000a3',
      title: 'Nubank',
    });
    expect(within(option).getByText('Conta')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/financas/contas/00000000-0000-7000-8000-0000000000a3',
        );
      },
      { timeout: 10_000 },
    );
  });

  it('lançamento abre a lista com o item em foco (I5)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'finance_transaction',
      entityId: '00000000-0000-7000-8000-0000000000a4',
      title: 'Mercado do mês',
    });
    expect(within(option).getByText('Lançamento')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/financas/lancamentos');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?lancamento=00000000-0000-7000-8000-0000000000a4');
  });

  it('recorrência abre a tela de recorrências (I5)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'finance_recurrence',
      entityId: '00000000-0000-7000-8000-0000000000a5',
      title: 'Aluguel',
    });
    expect(within(option).getByText('Recorrência')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/financas/recorrencias');
      },
      { timeout: 10_000 },
    );
  });

  it('projeto abre o detalhe do projeto (I8 e 7.9)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'project',
      entityId: '00000000-0000-7000-8000-0000000000a6',
      title: 'Reforma da cozinha',
    });
    expect(within(option).getByText('Projeto')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/projetos/00000000-0000-7000-8000-0000000000a6',
        );
      },
      { timeout: 10_000 },
    );
  });

  it('comando "Projetos" abre o quadro (7.9)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    const option = await screen.findByRole('option', { name: /^Projetos$/ });
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/projetos');
      },
      { timeout: 10_000 },
    );
  });

  it('comando "Novo lançamento" abre a lista com o formulário rápido (I5 e 7.2)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    const option = await screen.findByRole('option', { name: /Novo lançamento/ });
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/financas/lancamentos');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('?novo=1');
  });
});
