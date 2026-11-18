import { TIME_ZONE, t } from '@cupula/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import {
  dayInZone,
  dayTick,
  monthLabel,
  monthTick,
  shiftDay,
  shiftMonth,
  todayDay,
} from './finance-format.ts';
import { FinanceReportsPage } from './reports-page.tsx';

/*
 * Relatórios de Finanças (contrato da fase 5, seção 2.8) contra a fake-api: os seis painéis,
 * cada um com valores formatados, gráfico e tabela equivalente; período escolhível dentro dos
 * tetos; detalhe de subcategoria; teclado nos controles e no "ver como tabela".
 *
 * As datas são relativas ao dia real porque a tela usa o fuso do usuário; o fake fica no dia
 * 15 do mês corrente para o orçamento e a projeção caírem no mesmo mês da tela.
 */

interface Fixture {
  api: FakeApi;
  month: string;
  today: string;
}

function setup(): Fixture {
  const today = dayInZone(Date.now(), TIME_ZONE);
  const month = today.slice(0, 7);
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  const api = new FakeApi();
  api.now = Date.UTC(year, number - 1, 15, 15, 0);
  api.install();
  seed(api, month);
  return { api, month, today };
}

function seed(api: FakeApi, month: string): void {
  const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 100_000 });
  api.addFinanceAccount('Poupança', 'savings', { openingBalanceCents: 50_000, position: 1 });
  const card = api.addFinanceAccount('Visa', 'credit_card', {
    closingDay: 3,
    dueDay: 10,
    position: 2,
  });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const mercado = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
  const housing = api.addFinanceCategory('Moradia', 'expense');
  const rent = api.addFinanceCategory('Aluguel', 'expense', { parentId: housing.id });
  const salary = api.addFinanceCategory('Salário', 'income');

  // Mês corrente: tudo no dia 1º, que o recorte "até hoje" dos maiores gastos sempre pega.
  const firstDay = `${month}-01`;
  api.addFinanceTransaction('Salário de novembro', {
    accountId: checking.id,
    categoryId: salary.id,
    kind: 'income',
    amountCents: 300_000,
    day: firstDay,
  });
  api.addFinanceTransaction('Feira', {
    accountId: checking.id,
    categoryId: food.id,
    kind: 'expense',
    amountCents: 20_000,
    day: firstDay,
  });
  api.addFinanceTransaction('Mercado', {
    accountId: checking.id,
    categoryId: mercado.id,
    kind: 'expense',
    amountCents: 30_000,
    day: firstDay,
  });
  api.addFinanceTransaction('Aluguel', {
    accountId: checking.id,
    categoryId: rent.id,
    kind: 'expense',
    amountCents: 120_000,
    day: firstDay,
  });
  api.addFinanceTransaction('Mercado no cartão', {
    accountId: card.id,
    categoryId: mercado.id,
    kind: 'expense',
    amountCents: 10_000,
    day: firstDay,
  });

  // Dois meses anteriores: receita × despesa e evolução do patrimônio.
  for (const offset of [1, 2]) {
    const previous = shiftMonth(month, -offset);
    api.addFinanceTransaction('Salário', {
      accountId: checking.id,
      categoryId: salary.id,
      kind: 'income',
      amountCents: 200_000,
      day: `${previous}-05`,
    });
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: mercado.id,
      kind: 'expense',
      amountCents: 60_000,
      day: `${previous}-06`,
    });
  }

  // Previsto no fim do mês e recorrência no mês seguinte: projeção e fluxo de caixa.
  const lastDay = shiftDay(`${shiftMonth(month, 1)}-01`, -1);
  api.addFinanceTransaction('Luz', {
    accountId: checking.id,
    categoryId: food.id,
    kind: 'expense',
    amountCents: 8_000,
    day: lastDay,
    status: 'planned',
  });
  api.addFinanceRecurrence('Assinatura', {
    accountId: checking.id,
    categoryId: food.id,
    amountCents: 2_000,
    startDay: `${shiftMonth(month, 1)}-10`,
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=10',
  });
}

function renderPage(api: FakeApi) {
  const router = createMemoryRouter(
    [{ path: '/financas/relatorios', element: <FinanceReportsPage /> }],
    {
      initialEntries: ['/financas/relatorios'],
    },
  );
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

function region(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

/** Abre a tabela equivalente de um painel e devolve a tabela com a legenda pedida. */
async function openTable(panel: HTMLElement, caption: string): Promise<HTMLElement> {
  const user = userEvent.setup();
  const button = await within(panel).findByRole('button', { name: 'Ver como tabela' });
  await user.click(button);
  return within(panel).getByRole('table', { name: caption });
}

function rowText(row: HTMLElement | undefined): string {
  return row?.textContent ?? '';
}

describe('relatórios de finanças', () => {
  it('mostra os seis painéis com valores, tabelas equivalentes e subcategorias', async () => {
    const { api, month, today } = setup();
    renderPage(api);
    const label = monthLabel(month, t);

    await screen.findByRole('heading', { level: 1, name: 'Relatórios' });
    const categories = await waitFor(() => region('Gastos por categoria'));
    const categoriesSummary = `Gastos por categoria em ${label}: 2 categorias, R$ 1.800,00 no total.`;
    await within(categories).findByRole('img', { name: categoriesSummary });
    // O gráfico tem rolagem própria (ChartShell): em 360 px ele rola, a página não estoura.
    expect(within(categories).getByRole('region', { name: categoriesSummary })).toHaveClass(
      'scroll-area',
    );

    // Gastos por categoria: Moradia 1.200,00 e Alimentação 600,00, com detalhe por subcategoria.
    const categoriesTable = await openTable(categories, `Gastos por categoria em ${label}`);
    const categoriesRows = within(categoriesTable).getAllByRole('row');
    expect(rowText(categoriesRows[1])).toContain('Moradia');
    expect(rowText(categoriesRows[1])).toContain('R$ 1.200,00');
    expect(rowText(categoriesRows[2])).toContain('Alimentação');
    expect(rowText(categoriesRows[2])).toContain('R$ 600,00');

    const detail = within(categories).getByRole('table', {
      name: `Subcategorias dos gastos de ${label}`,
    });
    const detailRows = within(detail).getAllByRole('row');
    expect(rowText(detailRows[1])).toContain('Moradia');
    expect(rowText(detailRows[1])).toContain('Aluguel');
    expect(rowText(detailRows[1])).toContain('R$ 1.200,00');
    expect(
      detailRows.some(
        (row) => rowText(row).includes('Mercado') && rowText(row).includes('R$ 400,00'),
      ),
    ).toBe(true);

    // Receita × despesa: 3.000,00 de receita e 1.800,00 de despesa no mês corrente.
    const flow = await waitFor(() => region('Receita × despesa'));
    const flowTable = await openTable(flow, 'Receita e despesa por mês');
    const flowRows = within(flowTable).getAllByRole('row');
    const currentRow = flowRows.find((row) => rowText(row).includes(monthTick(month)));
    expect(rowText(currentRow)).toContain('R$ 3.000,00');
    expect(rowText(currentRow)).toContain('R$ 1.800,00');

    // Evolução do patrimônio: 5.500,00 no fim do mês corrente.
    const netWorth = await waitFor(() => region('Evolução do patrimônio'));
    expect(
      await within(netWorth).findByRole('img', {
        name: `Patrimônio líquido de ${monthLabel(shiftMonth(month, -11), t)} a ${label}.`,
      }),
    ).toBeVisible();
    const netWorthTable = await openTable(netWorth, 'Patrimônio líquido por mês');
    const netWorthRows = within(netWorthTable).getAllByRole('row');
    const netWorthCurrent = netWorthRows.find((row) => rowText(row).includes(monthTick(month)));
    expect(rowText(netWorthCurrent)).toContain('R$ 5.500,00');

    // Projeção: as três partes, o total e o saldo projetado.
    const projection = await waitFor(() => region('Projeção do mês'));
    expect(within(projection).getAllByText('Já gasta')[0]).toBeVisible();
    expect(within(projection).getAllByText('Prevista')[0]).toBeVisible();
    expect(within(projection).getAllByText('Estimada')[0]).toBeVisible();
    expect(within(projection).getByText('R$ 1.800,00')).toBeVisible();
    expect(within(projection).getByText('R$ 80,00')).toBeVisible();
    const projectionTable = await openTable(projection, `Projeção de despesa de ${label}`);
    const projectionRows = within(projectionTable).getAllByRole('row');
    expect(projectionRows).toHaveLength(4);
    expect(rowText(projectionRows[1])).toContain('Já gasta');
    expect(rowText(projectionRows[1])).toContain('R$ 1.800,00');
    expect(rowText(projectionRows[2])).toContain('Prevista');
    expect(rowText(projectionRows[2])).toContain('R$ 80,00');

    // Maiores gastos: o aluguel de 1.200,00 encabeça.
    const top = await waitFor(() => region('Maiores gastos'));
    const topTable = await openTable(top, 'Maiores gastos do período');
    const topRows = within(topTable).getAllByRole('row');
    expect(rowText(topRows[1])).toContain('Aluguel');
    expect(rowText(topRows[1])).toContain('R$ 1.200,00');

    // Fluxo de caixa: 90 dias de saldo, do saldo inicial ao fim.
    const cash = await waitFor(() => region('Fluxo de caixa futuro'));
    expect(within(cash).getByText('Saldo inicial')).toBeVisible();
    expect(within(cash).getByText('Saldo no fim do período')).toBeVisible();
    const cashTable = await openTable(cash, 'Saldo projetado por dia');
    const cashRows = within(cashTable).getAllByRole('row');
    expect(cashRows).toHaveLength(91);
    expect(rowText(cashRows[1])).toContain(dayTick(shiftDay(today, 1)));
    expect(rowText(cashRows[1])).toContain('R$');
  });

  it('muda o período de cada painel dentro dos tetos', async () => {
    const user = userEvent.setup();
    const { api, month, today } = setup();
    renderPage(api);

    const categories = await waitFor(() => region('Gastos por categoria'));
    const previous = shiftMonth(month, -1);
    // Setas de mês e "Ver como tabela" medem 44 px no celular (QA-5-04).
    expect(within(categories).getByRole('button', { name: 'Mês anterior' })).toHaveClass(
      'max-sm:min-h-11',
      'max-sm:min-w-11',
    );
    const tableButton = await within(categories).findByRole('button', {
      name: 'Ver como tabela',
    });
    expect(tableButton.parentElement?.parentElement?.className ?? '').toContain(
      'max-sm:[&_button]:min-h-11',
    );
    await user.click(within(categories).getByRole('button', { name: 'Mês anterior' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/finance/reports/categories').at(-1)?.query.get('month')).toBe(
        previous,
      );
    });

    const flow = await waitFor(() => region('Receita × despesa'));
    await user.selectOptions(within(flow).getByLabelText('Período do gráfico'), '6');
    await waitFor(() => {
      expect(
        api.callsTo('GET', '/finance/reports/income-expense').at(-1)?.query.get('months'),
      ).toBe('6');
    });

    const netWorth = await waitFor(() => region('Evolução do patrimônio'));
    await user.selectOptions(within(netWorth).getByLabelText('Período do gráfico'), '60');
    await waitFor(() => {
      const call = api.callsTo('GET', '/finance/reports/net-worth').at(-1);
      expect(call?.query.get('from')).toBe(shiftMonth(month, -59));
      expect(call?.query.get('to')).toBe(month);
    });

    const projection = await waitFor(() => region('Projeção do mês'));
    await user.click(within(projection).getByRole('button', { name: 'Mês anterior' }));
    await waitFor(() => {
      expect(
        api.callsTo('GET', '/finance/reports/month-projection').at(-1)?.query.get('month'),
      ).toBe(previous);
    });

    const top = await waitFor(() => region('Maiores gastos'));
    await user.selectOptions(within(top).getByLabelText('Período dos maiores gastos'), 'year');
    await waitFor(() => {
      const call = api.callsTo('GET', '/finance/reports/top-expenses').at(-1);
      expect(call?.query.get('from')).toBe(`${shiftMonth(month, -11)}-01`);
      expect(call?.query.get('to')).toBe(today);
    });

    const cash = await waitFor(() => region('Fluxo de caixa futuro'));
    await user.selectOptions(within(cash).getByLabelText('Horizonte do fluxo'), '30');
    await waitFor(() => {
      const call = api.callsTo('GET', '/finance/reports/cash-flow').at(-1);
      expect(call?.query.get('from')).toBe(shiftDay(today, 1));
      expect(call?.query.get('to')).toBe(shiftDay(today, 30));
    });
  });

  it('mostra o vazio do período nos gráficos quando não há dados (QA-5-07)', async () => {
    const api = new FakeApi();
    const year = Number(todayDay(TIME_ZONE).slice(0, 4));
    const month = Number(todayDay(TIME_ZONE).slice(5, 7));
    api.now = Date.UTC(year, month - 1, 15, 15, 0);
    api.install();
    renderPage(api);

    const panels = [
      'Gastos por categoria',
      'Receita × despesa',
      'Evolução do patrimônio',
      'Projeção do mês',
      'Maiores gastos',
      'Fluxo de caixa futuro',
    ] as const;
    for (const name of panels) {
      const panel = await waitFor(() => region(name));
      // O cartão inteiro ganha o texto do vazio, em vez do eixo "R$ 0,00 … R$ 0,01".
      expect(await within(panel).findByText('Sem dados no período.')).toBeVisible();
      expect(within(panel).queryByText('R$ 0,01')).toBeNull();
    }
  });

  it('opera os controles e a tabela equivalente pelo teclado', async () => {
    const user = userEvent.setup();
    const { api, month } = setup();
    renderPage(api);

    const categories = await waitFor(() => region('Gastos por categoria'));
    const previous = shiftMonth(month, -1);
    const previousButton = within(categories).getByRole('button', { name: 'Mês anterior' });
    previousButton.focus();
    expect(previousButton).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText(monthLabel(previous, t))).toBeVisible();

    const tableButton = within(categories).getByRole('button', { name: 'Ver como tabela' });
    tableButton.focus();
    await user.keyboard('{Enter}');
    expect(
      await within(categories).findByRole('table', {
        name: `Gastos por categoria em ${monthLabel(previous, t)}`,
      }),
    ).toBeVisible();
    expect(tableButton).toHaveAttribute('aria-pressed', 'true');
    expect(tableButton).toHaveTextContent('Ver como gráfico');
  });
});
