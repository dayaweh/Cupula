import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceRecurrencesPage } from './recurrences-page.tsx';

/*
 * Recorrências e Assinaturas (contrato da fase 5, seção 2.5).
 *
 * A regra é restrita a semanal, mensal e anual com intervalo; o dia vem do início (mensal dia
 * 31 vira o último dia dos meses curtos na expansão do servidor). Pausar, retomar e pular são
 * escritas do contrato; "é assinatura" só aparece em despesa; e o custo anual do painel vem
 * pronto de `GET /finance/subscriptions`, sem a tela recalcular.
 */

function renderPage(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/financas/recorrencias']}>
            <Routes>
              <Route path="/financas/recorrencias" element={<FinanceRecurrencesPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function seedBasics(api: FakeApi) {
  const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 500_000 });
  const housing = api.addFinanceCategory('Moradia', 'expense');
  return { account, housing };
}

describe('recorrências', () => {
  it('cria uma recorrência mensal no dia 31 com a RRULE canônica', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Aluguel');
    await user.type(within(dialog).getByLabelText('Valor'), '1.500,00');
    await user.selectOptions(within(dialog).getByLabelText('Conta'), account.id);
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), housing.id);
    fireEvent.change(within(dialog).getByLabelText('Início'), {
      target: { value: '2026-01-31' },
    });
    await user.selectOptions(within(dialog).getByLabelText('Repetição'), 'MONTHLY');
    expect(within(dialog).getByText(/Todo mês, no dia 31\./)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Criar recorrência' }));

    expect(await screen.findByText('Recorrência criada')).toBeInTheDocument();
    expect(await screen.findByText('Aluguel')).toBeVisible();
    expect(screen.getByText('Ativa')).toBeVisible();

    const posts = api.callsTo('POST', '/finance/recurrences');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toMatchObject({
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId: housing.id,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=31',
      startDay: '2026-01-31',
      remindDaysBefore: 2,
      autoClear: false,
      isSubscription: false,
    });
  });

  it('liga a recorrência a uma nota pelo formulário, como o lançamento (I4)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    const note = api.addPage('Viagem');
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Aluguel');
    await user.type(within(dialog).getByLabelText('Valor'), '1.500,00');
    await user.selectOptions(within(dialog).getByLabelText('Conta'), account.id);
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), housing.id);

    await user.click(within(dialog).getByRole('button', { name: 'Escolher nota' }));
    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Viagem');
    await user.click(await within(picker).findByRole('button', { name: 'Viagem' }));
    expect(within(dialog).getByText('Viagem')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Criar recorrência' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/finance/recurrences')[0]?.body).toMatchObject({
        pageId: note.id,
      });
    });
  });

  it('pausa e retoma pela lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    const recurrence = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 150_000,
    });
    renderPage(api);

    expect(await screen.findByText('Ativa')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Pausar Aluguel' }));
    expect(await screen.findByText('Recorrência pausada')).toBeInTheDocument();
    expect(await screen.findByText('Pausada')).toBeVisible();
    expect(api.callsTo('POST', `/finance/recurrences/${recurrence.id}/pause`)).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Retomar Aluguel' }));
    expect(await screen.findByText('Recorrência retomada')).toBeInTheDocument();
    expect(await screen.findByText('Ativa')).toBeVisible();
    expect(api.callsTo('POST', `/finance/recurrences/${recurrence.id}/resume`)).toHaveLength(1);
  });

  it('pula a próxima ocorrência com o dia que o servidor expandiu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    const recurrence = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 150_000,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    });
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Pular a próxima de Aluguel' }));
    expect(await screen.findByText('Próxima ocorrência pulada')).toBeInTheDocument();

    const skips = api.callsTo('POST', `/finance/recurrences/${recurrence.id}/skip`);
    expect(skips).toHaveLength(1);
    expect(skips[0]?.body).toMatchObject({ day: recurrence.nextOccurrences[0] });
  });

  it('"é assinatura" só aparece em despesa e só viaja como assinatura em despesa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    api.addFinanceCategory('Salário', 'income');
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Nova recorrência' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('É assinatura')).toBeVisible();

    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'income');
    expect(within(dialog).queryByLabelText('É assinatura')).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'transfer');
    expect(within(dialog).queryByLabelText('É assinatura')).toBeNull();

    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'expense');
    await user.type(within(dialog).getByLabelText('Descrição'), 'Netflix');
    await user.type(within(dialog).getByLabelText('Valor'), '39,90');
    await user.selectOptions(within(dialog).getByLabelText('Conta'), account.id);
    await user.selectOptions(within(dialog).getByLabelText('Categoria'), housing.id);
    await user.click(within(dialog).getByLabelText('É assinatura'));
    await user.click(within(dialog).getByRole('button', { name: 'Criar recorrência' }));

    expect(await screen.findByText('Recorrência criada')).toBeInTheDocument();
    const posts = api.callsTo('POST', '/finance/recurrences');
    expect(posts[0]?.body).toMatchObject({ isSubscription: true, kind: 'expense' });
  });

  it('a aba Assinaturas mostra o custo anual vindo do servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    api.addFinanceRecurrence('Netflix', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 2_000,
      isSubscription: true,
      rrule: 'FREQ=MONTHLY',
    });
    api.addFinanceRecurrence('Jornal', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 1_000,
      isSubscription: true,
      rrule: 'FREQ=WEEKLY',
    });
    renderPage(api);

    await user.click(await screen.findByRole('tab', { name: 'Assinaturas' }));
    // Mensal R$ 20,00 → anual R$ 240,00; semanal R$ 10,00 → anual R$ 520,00. Total R$ 760,00.
    expect(await screen.findByText('R$ 760,00')).toBeVisible();
    expect(screen.getByText('R$ 240,00')).toBeVisible();
    expect(screen.getByText('R$ 520,00')).toBeVisible();
    expect(screen.getByText('R$ 43,33')).toBeVisible();
    expect(screen.getByText('2 assinaturas ativas')).toBeVisible();
    expect(api.callsTo('GET', '/finance/subscriptions')).toHaveLength(1);
  });

  it('edita a recorrência mantendo a base de revisão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    const recurrence = api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 150_000,
      rrule: 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=5',
      startDay: '2026-01-05',
    });
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Aluguel' }));
    const dialog = await screen.findByRole('dialog');
    const amount = within(dialog).getByLabelText('Valor');
    await user.clear(amount);
    await user.type(amount, '1.800,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar recorrência' }));

    expect(await screen.findByText('Recorrência salva')).toBeInTheDocument();
    const patches = api.callsTo('PATCH', `/finance/recurrences/${recurrence.id}`);
    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toMatchObject({
      baseRevision: recurrence.revision,
      amountCents: 180_000,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    });
  });

  it('apaga com desfazer no aviso', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { account, housing } = seedBasics(api);
    api.addFinanceRecurrence('Aluguel', {
      accountId: account.id,
      categoryId: housing.id,
      amountCents: 150_000,
    });
    renderPage(api);

    await user.click(await screen.findByRole('button', { name: 'Apagar Aluguel' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar recorrência' }));

    expect(await screen.findByText('Recorrência apagada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Desfazer' })).toBeVisible();
    expect(await screen.findByText('Nenhuma recorrência ainda')).toBeVisible();
  });

  it('vazio, teclado e alvos de 44 px no celular', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedBasics(api);
    renderPage(api);

    expect(await screen.findByText('Nenhuma recorrência ainda')).toBeVisible();
    const create = screen.getByRole('button', { name: 'Nova recorrência' });
    expect(create).toHaveClass('max-sm:min-h-11');
    // As abas também são ação de página e medem 44 px no celular (QA-5-04).
    for (const name of ['Recorrências', 'Assinaturas']) {
      expect(screen.getByRole('tab', { name })).toHaveClass('max-sm:min-h-11');
    }

    create.focus();
    expect(create).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeVisible();
  });
});
