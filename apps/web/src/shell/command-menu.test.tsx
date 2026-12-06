import { zonedParts } from '@cupula/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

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

describe('paleta: diário, revisão, Meu ano e busca em tudo (2.11)', () => {
  it('"Diário de hoje" abre o dia de hoje', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });
    const { year, month, day } = zonedParts(FIXED_NOW);
    const today = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Diário de hoje$/ }));

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(`/diario/${today}`);
      },
      { timeout: 10_000 },
    );
  });

  it('"Fazer revisão da semana" abre a revisão pendente', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Fazer revisão da semana$/ }));

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/revisao/2026-11-02');
      },
      { timeout: 10_000 },
    );
  });

  it('"Meu ano" abre o ano corrente', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Meu ano$/ }));

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/meu-ano/2026');
      },
      { timeout: 10_000 },
    );
  });

  it('"Buscar em tudo" aparece como última linha quando há texto e abre a busca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('cerâmica');
    const option = await screen.findByRole('option', { name: /^Buscar em tudo$/ });
    const options = screen.getAllByRole('option');
    expect(options.at(-1)).toBe(option);
    await user.click(option);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/busca');
    });
    expect(router.state.location.search).toBe('?q=cer%C3%A2mica');
  });

  it('com texto que casa um comando, o Enter abre o comando e não a busca', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('config');
    const settings = await screen.findByRole('option', { name: /^Configurações$/ });
    const searchAll = await screen.findByRole('option', { name: /^Buscar em tudo$/ });
    expect(screen.getAllByRole('option').at(-1)).toBe(searchAll);
    expect(screen.getAllByRole('option')[0]).toBe(settings);

    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/configuracoes');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe('');
  });

  it('com texto sem resultado, o Enter abre a busca com o texto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('zzzqqq');
    const searchAll = await screen.findByRole('option', { name: /^Buscar em tudo$/ });
    expect(screen.getAllByRole('option')).toEqual([searchAll]);

    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/busca');
    });
    expect(router.state.location.search).toBe('?q=zzzqqq');
  });

  it('"Buscar em tudo" não aparece com o campo vazio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await screen.findByRole('option', { name: /^Meu ano$/ });
    expect(screen.queryByRole('option', { name: /^Buscar em tudo$/ })).toBeNull();
  });

  it('mostra as buscas recentes quando o campo está vazio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.searchRecents.push({
      id: api.id(),
      query: 'cerâmica',
      queryKey: 'ceramica',
      usedAt: api.now,
    });
    renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('option', { name: /^cerâmica$/ })).toBeInTheDocument();
  });

  it('grava a recente ao escolher um resultado com texto digitado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const page = api.addPage('Cerâmica na varanda');
    api.searchHits.push({
      entityType: 'page',
      entityId: page.id,
      title: 'Cerâmica na varanda',
      snippet: 'Cerâmica na varanda',
    });
    renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('cerâmica');
    await user.click(await screen.findByRole('option', { name: /Cerâmica na varanda/ }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/search/recents')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/search/recents')[0]?.body).toEqual({ query: 'cerâmica' });
  });
});

describe('paleta: diário e revisão com o ícone do special (2.10)', () => {
  it('marca o resultado de diário e o de revisão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.searchHits.push(
      {
        entityType: 'page',
        entityId: api.id(),
        title: 'Diário: 30 de novembro',
        snippet: '',
        special: 'journal',
      },
      {
        entityType: 'page',
        entityId: api.id(),
        title: 'Revisão: semana 48',
        snippet: '',
        special: 'review',
      },
    );
    renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Diário');
    const journal = await screen.findByRole('option', { name: /Diário: 30 de novembro/ });
    expect(within(journal).getByText('Diário')).toBeInTheDocument();
    expect(journal.querySelector('.lucide-book-heart')).not.toBeNull();

    await user.keyboard('{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}');
    await user.keyboard('Revisão');
    const review = await screen.findByRole('option', { name: /Revisão: semana 48/ });
    expect(within(review).getByText('Revisão')).toBeInTheDocument();
    expect(review.querySelector('.lucide-calendar-check')).not.toBeNull();
  });
});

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
    const { year, month, day } = zonedParts(FIXED_NOW);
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

  it('pessoa abre o detalhe, com as iniciais e o tipo Pessoa (7.10 e I7)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'person',
      entityId: '00000000-0000-7000-8000-0000000000b1',
      title: 'Helena Prado',
    });
    expect(within(option).getByText('Pessoa')).toBeInTheDocument();
    expect(within(option).getByText('HP')).toBeInTheDocument();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/pessoas/00000000-0000-7000-8000-0000000000b1',
        );
      },
      { timeout: 10_000 },
    );
  });

  it('comando "Nova pessoa" abre a criação rápida e cria (7.10)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    const option = await screen.findByRole('option', { name: /^Nova pessoa$/ });
    await user.click(option);

    const dialog = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Tomás Albuquerque');
    await user.click(within(dialog).getByRole('button', { name: 'Criar pessoa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/people')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Nova pessoa' })).not.toBeInTheDocument();
    });
  });

  it('comandos de Pessoas levam à lista, a contatar e aos aniversários (7.10)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Ir para Pessoas$/ }));
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/pessoas');
      },
      { timeout: 10_000 },
    );

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^A contatar$/ }));
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/pessoas/a-contatar');
      },
      { timeout: 10_000 },
    );

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Aniversários$/ }));
    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/pessoas/aniversarios');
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

  it('viagem encontrada pela parada abre o detalhe (I10)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2026-11-25',
      endDay: '2026-11-30',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          startDay: '2026-11-25',
          endDay: '2026-11-30',
        },
      ],
    });
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Lisboa');
    const option = await screen.findByRole('option', { name: /Lisboa e Porto 2027/ });
    expect(within(option).getByText('Viagem')).toBeInTheDocument();
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(`/viagens/${trip.id}`);
      },
      { timeout: 10_000 },
    );
  });

  it('reserva abre a aba certa pelo tripId do resultado, sem varrer viagens (I10, REV-8-25)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const tripId = '00000000-0000-7000-8000-0000000000a1';
    const reservationId = '00000000-0000-7000-8000-0000000000a2';
    api.searchHits.push({
      entityType: 'travel_reservation',
      entityId: reservationId,
      title: 'Hotel Avenida',
      snippet: 'Lisboa · ZXCV99',
      day: '2026-11-25',
      tripId,
    });
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Hotel');
    const option = await screen.findByRole('option', { name: /Hotel Avenida/ });
    expect(within(option).getByText('Reserva')).toBeInTheDocument();
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(`/viagens/${tripId}`);
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe(`?aba=reservas&reserva=${reservationId}`);
    expect(api.callsTo('GET', '/travel/trips')).toHaveLength(0);
    expect(api.calls.filter((call) => call.path.endsWith('/reservations'))).toHaveLength(0);
  });

  it('lugar achado pelo nome abre "Quero conhecer" com o lugar em foco (I10)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const place = api.addTravelPlace('Sintra', { city: 'Sintra', country: 'Portugal' });
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('Sintra');
    const option = await screen.findByRole('option', { name: /Sintra/ });
    expect(within(option).getByText('Lugar')).toBeInTheDocument();
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/viagens/quero-conhecer');
      },
      { timeout: 10_000 },
    );
    expect(router.state.location.search).toBe(`?lugar=${place.id}`);
  });

  it('comando "Nova viagem" abre a criação (F6)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/', { api });

    await user.keyboard('{Control>}k{/Control}');
    const option = await screen.findByRole('option', { name: /^Nova viagem$/ });
    await user.click(option);

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe('/viagens/nova');
      },
      { timeout: 10_000 },
    );
  });

  it('sonho encontrado abre o detalhe, com o ícone de sonhos e o tipo Sonho (7.9 e 2.16)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'dream',
      entityId: '00000000-0000-7000-8000-0000000000c1',
      title: 'Casa de pedra',
    });
    expect(within(option).getByText('Sonho')).toBeInTheDocument();
    expect(option.querySelector('.lucide-sparkles')).not.toBeNull();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/sonhos/sonho/00000000-0000-7000-8000-0000000000c1',
        );
      },
      { timeout: 10_000 },
    );
  });

  it('quadro encontrado abre o quadro, com o ícone de sonhos e o tipo Quadro dos Sonhos (7.9 e 2.16)', async () => {
    const { user, option, router } = await openPaletteWith({
      entityType: 'dream_board',
      entityId: '00000000-0000-7000-8000-0000000000c2',
      title: 'Família dos sonhos',
    });
    expect(within(option).getByText('Quadro dos Sonhos')).toBeInTheDocument();
    expect(option.querySelector('.lucide-sparkles')).not.toBeNull();
    await user.keyboard('{Enter}');

    await waitFor(
      () => {
        expect(router.state.location.pathname).toBe(
          '/sonhos/quadros/00000000-0000-7000-8000-0000000000c2',
        );
      },
      { timeout: 10_000 },
    );
  });
});

describe('paleta: pedidos e atividade da IA (2.10)', () => {
  it('"Pedidos da IA" abre /ia/pedidos', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/', { api: new FakeApi() });

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Pedidos da IA$/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/ia/pedidos');
    });
  });

  it('"Atividade da IA" abre /ia/atividade', async () => {
    const user = userEvent.setup();
    const { router } = renderApp('/', { api: new FakeApi() });

    await user.keyboard('{Control>}k{/Control}');
    await user.click(await screen.findByRole('option', { name: /^Atividade da IA$/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/ia/atividade');
    });
  });

  it('achar pelo apelido "aprovar" leva aos pedidos', async () => {
    const user = userEvent.setup();
    renderApp('/', { api: new FakeApi() });

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('aprovar');

    expect(await screen.findByRole('option', { name: /^Pedidos da IA$/ })).toBeInTheDocument();
  });
});
