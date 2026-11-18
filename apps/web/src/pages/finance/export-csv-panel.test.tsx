import { TIME_ZONE } from '@cupula/i18n';
import { I18nProvider } from '@cupula/i18n/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ExportCsvPanel } from './export-csv-panel.tsx';
import { firstDayOfMonth, lastDayOfMonth, monthOf, todayDay } from './finance-format.ts';

/*
 * Exportação CSV (contrato da fase 5, seções 2.9, 6.5 e 7.1).
 *
 * O botão é um `<a download>` para o endereço do servidor, com os filtros escolhidos na URL:
 * nada de `blob:` no front, e a CSP não muda. Período inválido tira o link e explica.
 */

function renderPanel(api: FakeApi) {
  const account = api.addFinanceAccount('Nubank', 'checking');
  const parent = api.addFinanceCategory('Alimentação', 'expense');
  const child = api.addFinanceCategory('Mercado', 'expense', { parentId: parent.id });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ExportCsvPanel accounts={[account]} categories={[parent, child]} />
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, account, parent, child };
}

function exportUrl(): URL {
  const link = screen.getByRole('link', { name: 'Exportar CSV' });
  return new URL(link.getAttribute('href') ?? '', 'http://cupula.localhost');
}

describe('exportação CSV', () => {
  it('baixa por link, sem blob, com o período, a conta e a categoria na URL', async () => {
    const user = userEvent.setup();
    const { account, child } = renderPanel(new FakeApi());
    const month = monthOf(todayDay(TIME_ZONE));

    const link = screen.getByRole('link', { name: 'Exportar CSV' });
    expect(link).toHaveAttribute('download');
    expect(link.getAttribute('href')?.startsWith('blob:')).toBe(false);

    let url = exportUrl();
    expect(url.pathname).toBe('/api/v1/finance/transactions/export.csv');
    expect(url.searchParams.get('from')).toBe(firstDayOfMonth(month));
    expect(url.searchParams.get('to')).toBe(lastDayOfMonth(month));
    expect(url.searchParams.get('accountId')).toBeNull();
    expect(url.searchParams.get('categoryId')).toBeNull();

    await user.selectOptions(screen.getByLabelText('Conta'), account.id);
    await user.selectOptions(screen.getByLabelText('Categoria'), child.id);
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-10-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-10-31' } });

    url = exportUrl();
    expect(url.searchParams.get('from')).toBe('2026-10-01');
    expect(url.searchParams.get('to')).toBe('2026-10-31');
    expect(url.searchParams.get('accountId')).toBe(account.id);
    expect(url.searchParams.get('categoryId')).toBe(child.id);
  });

  it('tira o link quando o período está invertido', () => {
    renderPanel(new FakeApi());
    const month = monthOf(todayDay(TIME_ZONE));

    fireEvent.change(screen.getByLabelText('De'), {
      target: { value: lastDayOfMonth(month) },
    });
    fireEvent.change(screen.getByLabelText('Até'), {
      target: { value: firstDayOfMonth(month) },
    });

    expect(
      screen.getByText('A data inicial precisa ser anterior ou igual à data final.'),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Exportar CSV' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
  });
});
