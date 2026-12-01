import type { LifeArea } from '@cupula/contracts';
import { TIME_ZONE, t } from '@cupula/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { LifeWheelPage } from './life-wheel-page.tsx';
import { currentMonth, monthLabel, shiftMonth } from './life-wheel-months.ts';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function setup(): FakeApi {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  api.install();
  return api;
}

describe('Roda da Vida: sonhos por área (fase 9, 2.16)', () => {
  it('mostra "N sonhos" por área e abre a biblioteca filtrada', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = addArea(api, 'Lar', 0);
    const saude = addArea(api, 'Saúde', 1);
    api.addDream('Casa de pedra', { lifeAreaId: lar.id });
    api.addDream('Cozinha nova', { lifeAreaId: lar.id, status: 'on_the_way' });
    api.addDream('Reforma pronta', { lifeAreaId: lar.id, status: 'realized' });
    api.addDream('Correr 10 km', { lifeAreaId: saude.id });
    api.addDream('Sem área');
    api.install();
    renderPage(api);

    await screen.findByRole('heading', { name: 'Avaliação do mês' });
    const region = await screen.findByRole('region', { name: 'Sonhos por área' });
    expect(within(region).getByRole('link', { name: /Lar.*3 sonhos/ })).toHaveAttribute(
      'href',
      `/sonhos/todos?area=${lar.id}`,
    );
    expect(within(region).getByRole('link', { name: /Saúde.*1 sonho/ })).toHaveAttribute(
      'href',
      `/sonhos/todos?area=${saude.id}`,
    );
    expect(within(region).getByText('3 sonhos')).toBeInTheDocument();
    expect(within(region).getByText('1 sonho')).toBeInTheDocument();
  });

  it('mantém a contagem de sonhos por área depois de salvar a avaliação', async () => {
    const user = userEvent.setup();
    const api = setup();
    const lar = addArea(api, 'Lar', 0);
    addArea(api, 'Saúde', 1);
    addArea(api, 'Estudos', 2);
    api.addDream('Casa de pedra', { lifeAreaId: lar.id });
    renderPage(api);

    const region = await screen.findByRole('region', { name: 'Sonhos por área' });
    expect(within(region).getByText('1 sonho')).toBeInTheDocument();

    const baseFetch = globalThis.fetch;
    let delayed = false;
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (!delayed && method === 'GET' && url.includes('/api/v1/life-wheel?')) {
        delayed = true;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return baseFetch(input, init);
    };
    try {
      await rate(user, 'Lar', 7);
      await user.click(screen.getByRole('button', { name: 'Salvar avaliação' }));

      expect(await screen.findByText('Avaliação salva')).toBeInTheDocument();
      expect(
        within(screen.getByRole('region', { name: 'Sonhos por área' })).getByText('1 sonho'),
      ).toBeInTheDocument();
    } finally {
      globalThis.fetch = baseFetch;
    }
  });

  it('mostra zero para a área sem sonhos e nenhum item para sonho sem área', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const lar = addArea(api, 'Lar', 0);
    const saude = addArea(api, 'Saúde', 1);
    api.addDream('Casa de pedra', { lifeAreaId: lar.id });
    api.addDream('Sem área');
    api.install();
    renderPage(api);

    await screen.findByRole('heading', { name: 'Avaliação do mês' });
    const region = await screen.findByRole('region', { name: 'Sonhos por área' });
    expect(within(region).getByRole('link', { name: /Saúde.*0 sonhos/ })).toHaveAttribute(
      'href',
      `/sonhos/todos?area=${saude.id}`,
    );
    expect(within(region).queryByText('Sem área')).toBeNull();
  });
});

function renderPage(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/metas/roda-da-vida', element: <LifeWheelPage /> }], {
    initialEntries: ['/metas/roda-da-vida'],
  });
  return render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function addArea(api: FakeApi, name: string, position: number): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

async function rate(user: ReturnType<typeof userEvent.setup>, area: string, score: number) {
  const slider = await screen.findByRole('slider', { name: `Nota de ${area}` });
  slider.focus();
  await user.keyboard('{Home}');
  for (let step = 0; step < score; step += 1) {
    await user.keyboard('{ArrowRight}');
  }
}

function radarRegion() {
  return screen.getByRole('region', { name: 'Radar do mês' });
}

describe('Roda da Vida: avaliação do mês', () => {
  it('avalia por teclado e salva o mês inteiro, com o texto do usuário como texto', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    renderPage(api);

    const month = currentMonth(TIME_ZONE);
    await screen.findByRole('heading', { name: 'Avaliação do mês' });

    await rate(user, 'Saúde', 8);
    expect(screen.getByText('8 de 10')).toBeInTheDocument();

    const note = screen.getByLabelText('Nota sobre Saúde');
    await user.type(note, '<b>semana cheia</b>');
    expect(note).toHaveValue('<b>semana cheia</b>');
    expect(document.querySelector('b')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Salvar avaliação' }));

    expect(await screen.findByText('Avaliação salva')).toBeInTheDocument();
    const saved = api.callsTo('PUT', `/life-wheel/${month}`);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.body).toEqual({
      scores: [{ lifeAreaId: saude.id, score: 8, note: '<b>semana cheia</b>' }],
    });
    expect(api.lifeWheelScores).toHaveLength(1);
  });

  it('desabilita o mês futuro e navega para os anteriores', async () => {
    const user = userEvent.setup();
    const api = setup();
    addArea(api, 'Saúde', 0);
    addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    renderPage(api);

    const month = currentMonth(TIME_ZONE);
    const select = await screen.findByRole('combobox', { name: 'Mês da avaliação' });
    const nextButton = screen.getByRole('button', { name: 'Mês seguinte' });

    expect(nextButton).toBeDisabled();
    expect(
      within(select).queryByRole('option', { name: monthLabel(shiftMonth(month, 1), t) }),
    ).toBeNull();
    expect(within(select).getByRole('option', { name: monthLabel(month, t) })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));

    expect(await screen.findByRole('button', { name: 'Mês seguinte' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Mês da avaliação' })).toHaveValue(
      shiftMonth(month, -1),
    );
  });

  it('edita um mês passado e grava no mês certo', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    const month = shiftMonth(currentMonth(TIME_ZONE), -1);
    api.addLifeWheelScore(month, saude.id, 4);
    api.addLifeWheelScore(month, carreira.id, 6);
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Mês anterior' }));

    const slider = await screen.findByRole('slider', { name: 'Nota de Saúde' });
    await waitFor(() => {
      expect(slider).toHaveAttribute('aria-valuenow', '4');
    });
    slider.focus();
    await user.keyboard('{End}');
    expect(screen.getByText('10 de 10')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salvar avaliação' }));
    expect(await screen.findByText('Avaliação salva')).toBeInTheDocument();

    const saved = api.callsTo('PUT', `/life-wheel/${month}`);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.body).toEqual({
      scores: [
        { lifeAreaId: saude.id, score: 10 },
        { lifeAreaId: carreira.id, score: 6 },
      ],
    });
  });
});

describe('Roda da Vida: radar e evolução', () => {
  it('desenha o radar do mês e mostra a tabela equivalente', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    const estudos = addArea(api, 'Estudos', 2);
    const month = currentMonth(TIME_ZONE);
    api.addLifeWheelScore(month, saude.id, 8);
    api.addLifeWheelScore(month, carreira.id, 5);
    api.addLifeWheelScore(month, estudos.id, 7);
    renderPage(api);

    const radar = await screen.findByRole('region', { name: 'Radar do mês' });
    expect(
      within(radar).getByRole('img', { name: /Roda da Vida de .*: 3 áreas avaliadas/ }),
    ).toBeInTheDocument();

    await user.click(within(radar).getByRole('button', { name: 'Ver como tabela' }));

    const table = within(radar).getByRole('table', {
      name: `Notas da Roda da Vida de ${monthLabel(month, t)}, por área.`,
    });
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Saúde', 'Carreira', 'Estudos']);
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['8', '5', '7']);
    expect(within(radar).getByRole('button', { name: 'Ver como gráfico' })).toBeInTheDocument();
  });

  it('compara com o mês anterior na segunda camada do radar', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    const estudos = addArea(api, 'Estudos', 2);
    const month = currentMonth(TIME_ZONE);
    const before = shiftMonth(month, -1);
    api.addLifeWheelScore(month, saude.id, 8);
    api.addLifeWheelScore(month, carreira.id, 5);
    api.addLifeWheelScore(month, estudos.id, 7);
    api.addLifeWheelScore(before, saude.id, 6);
    api.addLifeWheelScore(before, carreira.id, 7);
    api.addLifeWheelScore(before, estudos.id, 4);
    renderPage(api);

    const radar = await screen.findByRole('region', { name: 'Radar do mês' });
    const switchLabel = `Comparar com ${monthLabel(before, t)}`;
    await user.click(within(radar).getByRole('switch', { name: switchLabel }));

    expect(
      within(radar).getByRole('img', {
        name: new RegExp(`Comparação com ${monthLabel(before, t)}`),
      }),
    ).toBeInTheDocument();

    await user.click(within(radar).getByRole('button', { name: 'Ver como tabela' }));
    const table = within(radar).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Área', monthLabel(month, t), monthLabel(before, t)]);
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['8', '6', '5', '7', '7', '4']);
  });

  it('desenha a evolução dos últimos 12 meses com tabela equivalente', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    const month = currentMonth(TIME_ZONE);
    api.addLifeWheelScore(shiftMonth(month, -2), saude.id, 3);
    api.addLifeWheelScore(shiftMonth(month, -1), saude.id, 5);
    api.addLifeWheelScore(month, saude.id, 7);
    renderPage(api);

    const evolution = await screen.findByRole('region', { name: 'Evolução por área' });
    expect(
      await within(evolution).findByRole('img', {
        name: /Evolução de Saúde de .*: 3 meses avaliados/,
      }),
    ).toBeInTheDocument();

    await user.click(within(evolution).getByRole('button', { name: 'Ver como tabela' }));
    const table = within(evolution).getByRole('table');
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['3', '5', '7']);
  });
});

describe('Roda da Vida: áreas e estados', () => {
  it('mantém a área apagada no histórico e tira das avaliações novas', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    const estudos = addArea(api, 'Estudos', 2);
    const before = shiftMonth(currentMonth(TIME_ZONE), -1);
    api.addLifeWheelScore(before, saude.id, 7);
    api.addLifeWheelScore(before, carreira.id, 4);
    api.addLifeWheelScore(before, estudos.id, 9);
    api.lifeAreas = api.lifeAreas.filter((area) => area.id !== carreira.id);
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Mês anterior' }));

    expect(await screen.findByRole('slider', { name: 'Nota de Saúde' })).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Nota de Carreira' })).toBeNull();

    const radar = radarRegion();
    await user.click(within(radar).getByRole('button', { name: 'Ver como tabela' }));
    const table = within(radar).getByRole('table');
    expect(
      within(table)
        .getAllByRole('rowheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Saúde', 'Estudos', 'Área removida']);
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['7', '9', '4']);

    await user.click(screen.getByRole('button', { name: 'Mês seguinte' }));
    expect(await screen.findByText('Ainda sem avaliação neste mês')).toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Nota de Carreira' })).toBeNull();
  });

  it('sem áreas da vida, convida a abrir as Configurações', async () => {
    const api = setup();
    renderPage(api);

    expect(
      await screen.findByRole('heading', { name: 'Nenhuma área da vida ainda' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Abrir Áreas da vida' })).toHaveAttribute(
      'href',
      '/configuracoes/areas',
    );
    expect(screen.queryByRole('combobox', { name: 'Mês da avaliação' })).toBeNull();
  });

  it('mostra o erro de carregamento com "tentar de novo"', async () => {
    const api = setup();
    addArea(api, 'Saúde', 0);
    addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    api.force('GET /life-wheel', 500, 'internal_error');
    renderPage(api);

    const errors = await screen.findAllByText('Não deu para carregar a Roda da Vida');
    expect(errors.length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Tentar de novo' }).length).toBeGreaterThan(0);
  });
});

describe('Roda da Vida: apagar a avaliação do mês (REV-4-11)', () => {
  it('limpa o mês com confirmação, manda a lista vazia e desfaz pelo aviso', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    const month = currentMonth(TIME_ZONE);
    api.addLifeWheelScore(month, saude.id, 8);
    renderPage(api);

    await screen.findByRole('slider', { name: 'Nota de Saúde' });
    await user.click(screen.getByRole('button', { name: 'Limpar avaliação do mês' }));

    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText(`Limpar a avaliação de ${monthLabel(month, t)}?`),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Limpar avaliação' }));

    expect(await screen.findByText('Avaliação do mês apagada')).toBeInTheDocument();
    expect(api.callsTo('PUT', `/life-wheel/${month}`)[0]?.body).toEqual({ scores: [] });
    expect(await screen.findByText('Ainda sem avaliação neste mês')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Limpar avaliação do mês' })).toBeNull();

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    expect(await screen.findByText('Avaliação desfeita')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.callsTo('PUT', `/life-wheel/${month}`)).toHaveLength(2);
    });
    expect(api.callsTo('PUT', `/life-wheel/${month}`)[1]?.body).toEqual({
      scores: [{ lifeAreaId: saude.id, score: 8 }],
    });
  });
});

describe('Roda da Vida: ver a área (2.9)', () => {
  it('mostra o link "Ver área" em cada área da avaliação e na lista', async () => {
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    renderPage(api);

    await screen.findByRole('heading', { name: 'Avaliação do mês' });
    const links = screen.getAllByRole('link', { name: /^Ver área de / });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      expect.arrayContaining([`/areas/${saude.id}`, `/areas/${carreira.id}`]),
    );
    expect(links.filter((link) => link.getAttribute('href') === `/areas/${saude.id}`)).toHaveLength(
      2,
    );
  });

  it('abre a Roda com a área focada quando o endereço traz ?area=', async () => {
    const api = setup();
    addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    const router = createMemoryRouter(
      [{ path: '/metas/roda-da-vida', element: <LifeWheelPage /> }],
      { initialEntries: [`/metas/roda-da-vida?area=${carreira.id}`] },
    );
    render(
      <AppProviders initialStatus={api.status()}>
        <RouterProvider router={router} />
      </AppProviders>,
    );

    const slider = await screen.findByRole('slider', { name: 'Nota de Carreira' });
    await waitFor(() => {
      expect(slider).toHaveFocus();
    });
  });
});

describe('Roda da Vida: desfazer', () => {
  it('devolve a avaliação anterior do mês pelo toast', async () => {
    const user = userEvent.setup();
    const api = setup();
    const saude = addArea(api, 'Saúde', 0);
    const carreira = addArea(api, 'Carreira', 1);
    addArea(api, 'Estudos', 2);
    const month = currentMonth(TIME_ZONE);
    api.addLifeWheelScore(month, saude.id, 5);
    api.addLifeWheelScore(month, carreira.id, 5);
    renderPage(api);

    const slider = await screen.findByRole('slider', { name: 'Nota de Saúde' });
    await waitFor(() => {
      expect(slider).toHaveAttribute('aria-valuenow', '5');
    });
    slider.focus();
    await user.keyboard('{End}');
    await user.click(screen.getByRole('button', { name: 'Salvar avaliação' }));

    expect(await screen.findByText('Avaliação salva')).toBeInTheDocument();
    expect(api.callsTo('PUT', `/life-wheel/${month}`)).toHaveLength(1);

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    expect(await screen.findByText('Avaliação desfeita')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.callsTo('PUT', `/life-wheel/${month}`)).toHaveLength(2);
    });
    expect(api.callsTo('PUT', `/life-wheel/${month}`)[1]?.body).toEqual({
      scores: [
        { lifeAreaId: saude.id, score: 5 },
        { lifeAreaId: carreira.id, score: 5 },
      ],
    });
    await waitFor(() => {
      expect(screen.getByRole('slider', { name: 'Nota de Saúde' })).toHaveAttribute(
        'aria-valuenow',
        '5',
      );
    });
  });
});
