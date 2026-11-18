import type { FinanceCsvMapping } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceImportPage } from './import-page.tsx';

/*
 * Importação de extrato pela tela (contrato da fase 5, seções 2.9, 6.3, 7.1 e 7.3).
 *
 * Os três passos contra a fake-api: envio com formato pela extensão, mapeamento do CSV que
 * refaz a prévia, prévia com duplicados e erros, confirmação e desfazer do lote. A prévia
 * expirada volta ao envio com a conta escolhida; o arquivo grande é recusado antes de sair
 * da tela; e a tabela de 360 px é a mesma, com `data-label` em cada célula.
 */

const CSV_WITH_HEADER = [
  'Data;Descrição;Valor',
  '05/11/2026;Padaria;-45,90',
  '07/11/2026;Feira;-20,00',
].join('\n');

const CSV_NO_HEADER = ['05/11/2026;Padaria;-45,90', '07/11/2026;Feira;-20,00'].join('\n');

const OFX_TEXT = [
  'OFXHEADER:100',
  '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-45.90<FITID>FIT-1<NAME>Padaria</STMTTRN>',
  '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261106<TRNAMT>1500.00<FITID>FIT-2<NAME>Salário</STMTTRN>',
  '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
].join('\n');

function csvFile(text: string, name = 'extrato.csv'): File {
  return new File([text], name, { type: 'text/csv' });
}

function ofxFile(text: string, name = 'extrato.ofx'): File {
  return new File([text], name, { type: 'application/x-ofx' });
}

function setup(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/financas/importar']}>
            <FinanceImportPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

async function chooseAccountAndFile(
  user: ReturnType<typeof userEvent.setup>,
  accountId: string,
  file: File,
): Promise<void> {
  await user.selectOptions(await screen.findByLabelText('Conta do extrato'), accountId);
  await user.upload(screen.getByLabelText('Arquivo do extrato'), file);
}

function stepper(): HTMLElement {
  return screen.getByRole('list', { name: 'Etapas da importação' });
}

describe('importação de extrato', () => {
  it('faz os três passos com CSV, refaz a prévia ao mudar o mapeamento e desfaz o lote', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    setup(api);

    await chooseAccountAndFile(user, account.id, csvFile(CSV_WITH_HEADER));
    expect(screen.getByText('Formato detectado pela extensão: CSV.')).toBeVisible();
    expect(within(stepper()).getByText('Envio').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );

    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));

    expect(await screen.findByRole('heading', { name: 'Mapeamento' })).toBeVisible();
    expect(within(stepper()).getByText('Mapeamento').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    // Sem mapeamento salvo, o formulário começa da proposta que o servidor guardou.
    expect(screen.getByText('Começou da proposta do servidor para este arquivo.')).toBeVisible();
    const previewCalls = () => api.callsTo('POST', '/finance/imports/preview');
    await waitFor(() => {
      expect(previewCalls()).toHaveLength(1);
    });

    // Trocar as linhas de cabeçalho refaz a prévia com o mapeamento novo.
    fireEvent.change(screen.getByLabelText('Linhas de cabeçalho a pular'), {
      target: { value: '1' },
    });
    await waitFor(() => {
      expect(previewCalls()).toHaveLength(2);
    });
    const sent = previewCalls()[1]?.form?.get('mapping');
    if (typeof sent !== 'string') throw new Error('O mapeamento não foi enviado na prévia.');
    expect(JSON.parse(sent)).toMatchObject({ headerRows: 1 });
    await waitFor(() => {
      expect(screen.queryByText('data inválida')).toBeNull();
    });

    await user.click(screen.getByRole('button', { name: 'Continuar para a prévia' }));

    const table = await screen.findByRole('table', {
      name: 'Linhas do extrato para importar',
    });
    expect(within(stepper()).getByText('Prévia').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(screen.getByText('2 de 2 linhas marcadas para importar.')).toBeVisible();
    expect(within(table).getByRole('checkbox', { name: 'Importar a linha 2' })).toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Importar a linha 3' })).toBeChecked();
    expect(screen.getByText('-R$ 45,90')).toBeVisible();
    expect(screen.getByText('-R$ 20,00')).toBeVisible();

    // Marcar e desmarcar tudo, com a contagem e o botão acompanhando.
    await user.click(screen.getByRole('checkbox', { name: 'Desmarcar todas as linhas' }));
    expect(screen.getByText('0 de 2 linhas marcadas para importar.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Importar 0 lançamentos' })).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Marcar todas as linhas' }));
    expect(screen.getByText('2 de 2 linhas marcadas para importar.')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Categoria da linha 2'), food.id);
    await user.selectOptions(screen.getByLabelText('Categoria da linha 3'), food.id);
    await user.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }));

    expect(await screen.findByRole('heading', { name: 'Importação concluída' })).toBeVisible();
    expect(screen.getByText('2 lançamentos importados de extrato.csv.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ver lançamentos da conta' })).toHaveAttribute(
      'href',
      `/financas/lancamentos?accountId=${account.id}`,
    );

    await user.click(screen.getByRole('button', { name: 'Desfazer importação' }));

    expect(await screen.findByRole('heading', { name: 'Importação desfeita' })).toBeVisible();
    expect(
      screen.getByText(
        'Os lançamentos deste lote foram apagados. A conta escolhida continua aqui.',
      ),
    ).toBeVisible();
    expect(api.financeImportBatches[0]?.deletedAt).not.toBeNull();
    expect(api.financeTransactions.every((item) => item.deletedAt !== null)).toBe(true);
  });

  it('começa do mapeamento que a prévia devolveu, não do csvMapping lido da conta', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    // O que está salvo na conta é diferente do que a prévia aplicou: a tela tem de seguir a
    // resposta, não o campo da conta (item 1 da rodada 2).
    const onAccount: FinanceCsvMapping = {
      separator: ',',
      decimal: 'dot',
      dateFormat: 'AAAA-MM-DD',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    };
    const fromPreview: FinanceCsvMapping = {
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    };
    const record = api.financeAccounts.find((item) => item.id === account.id);
    if (record === undefined) throw new Error('A conta do fake não foi criada.');
    record.csvMapping = onAccount;
    api.forced.set('POST /finance/imports/preview', {
      status: 200,
      body: {
        previewToken: 'preview_de_teste_0001', // scan-secrets: allow (token fictício de teste)
        accountId: account.id,
        format: 'csv',
        fileName: 'extrato.csv',
        mapping: fromPreview,
        rows: [],
        totalRows: 0,
        duplicateCount: 0,
        errorCount: 0,
      },
    });
    setup(api);

    await chooseAccountAndFile(user, account.id, csvFile(CSV_NO_HEADER));
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));

    expect(await screen.findByRole('heading', { name: 'Mapeamento' })).toBeVisible();
    expect(screen.getByText('Começou da proposta do servidor para este arquivo.')).toBeVisible();
    expect(screen.getByLabelText('Separador de colunas')).toHaveValue(';');
    expect(screen.getByLabelText('Separador decimal')).toHaveValue('comma');
    expect(screen.getByLabelText('Formato da data')).toHaveValue('DD/MM/AAAA');
    expect(screen.getByLabelText('Linhas de cabeçalho a pular')).toHaveValue(1);

    // A tela não manda o mapeamento salvo nem lê a conta para montar o formulário.
    const sent = api.callsTo('POST', '/finance/imports/preview')[0]?.form?.get('mapping');
    expect(sent).toBeNull();
    expect(api.callsTo('GET', `/finance/accounts/${account.id}`)).toHaveLength(0);
  });

  it('vai direto do envio para a prévia no OFX, sem mapeamento', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const salary = api.addFinanceCategory('Salário', 'income');
    setup(api);

    await chooseAccountAndFile(user, account.id, ofxFile(OFX_TEXT));
    expect(screen.getByText('Formato detectado pela extensão: OFX.')).toBeVisible();
    expect(within(stepper()).queryByText('Mapeamento')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));

    expect(await screen.findByRole('heading', { name: 'Prévia' })).toBeVisible();
    expect(within(stepper()).getByText('Prévia').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(await screen.findByText('2 de 2 linhas marcadas para importar.')).toBeVisible();
    // A descrição do arquivo chega na linha editável da prévia.
    expect(screen.getByLabelText('Descrição da linha 1')).toHaveValue('Padaria');
    expect(screen.getByLabelText('Descrição da linha 2')).toHaveValue('Salário');

    await user.selectOptions(screen.getByLabelText('Categoria da linha 1'), food.id);
    await user.selectOptions(screen.getByLabelText('Categoria da linha 2'), salary.id);
    await user.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }));
    expect(await screen.findByRole('heading', { name: 'Importação concluída' })).toBeVisible();
    expect(api.financeTransactions.map((item) => item.externalId)).toEqual(['FIT-1', 'FIT-2']);
  });

  it('valida a categoria na prévia antes de enviar e avisa por linha (QA-5-09)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const salary = api.addFinanceCategory('Salário', 'income');
    setup(api);

    await chooseAccountAndFile(user, account.id, ofxFile(OFX_TEXT));
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    expect(await screen.findByRole('heading', { name: 'Prévia' })).toBeVisible();

    // Sem categoria sugerida, a linha marcada já nasce barrada.
    expect(screen.getByLabelText('Categoria da linha 1')).toHaveValue('');
    expect(screen.getByText('Escolha a categoria da linha 1.')).toBeVisible();
    expect(screen.getByText('Escolha a categoria da linha 2.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Escolha a categoria de 2 linhas marcadas.',
    );
    const confirm = screen.getByRole('button', { name: 'Importar 2 lançamentos' });
    expect(confirm).toBeDisabled();
    expect(api.callsTo('POST', '/finance/imports/commit')).toHaveLength(0);

    // Escolher as duas categorias libera a confirmação, antes de qualquer requisição.
    await user.selectOptions(screen.getByLabelText('Categoria da linha 1'), food.id);
    await user.selectOptions(screen.getByLabelText('Categoria da linha 2'), salary.id);
    expect(screen.queryByText('Escolha a categoria da linha 1.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Importar 2 lançamentos' })).toBeEnabled();
    expect(api.callsTo('POST', '/finance/imports/commit')).toHaveLength(0);
  });

  it('deixa o provável duplicado desmarcado e usa a categoria sugerida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 4_590,
      day: '2026-11-05',
    });
    setup(api);

    await chooseAccountAndFile(
      user,
      account.id,
      csvFile(['05/11/2026;Mercado;-45,90', '07/11/2026;Feira;-20,00'].join('\n')),
    );
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar para a prévia' }));

    const probable = await screen.findByRole('checkbox', { name: 'Importar a linha 1' });
    expect(probable).not.toBeChecked();
    // Provável duplicado pode ser marcado; duplicado certo, não.
    expect(probable).toBeEnabled();
    expect(screen.getByText('1 de 2 linhas marcadas para importar.')).toBeVisible();
    expect(
      screen.getByText(
        'Mesmo dia, valor e descrição de um lançamento existente. Marque se for outra compra.',
      ),
    ).toBeVisible();
    expect(screen.getByLabelText('Categoria da linha 1')).toHaveValue(category.id);

    await user.click(probable);
    expect(screen.getByText('2 de 2 linhas marcadas para importar.')).toBeVisible();
  });

  it('trava o já importado pelo código do banco e não o marca em "marcar todas"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      amountCents: 4_590,
      day: '2026-11-05',
      externalId: 'FIT-DUP',
    });
    const ofx = [
      '<OFX><STMTTRN>',
      '<TRNTYPE>DEBIT<DTPOSTED>20261105<TRNAMT>-45.90<FITID>FIT-DUP<NAME>Mercado</STMTTRN>',
      '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261106<TRNAMT>10.00<FITID>FIT-NEW<NAME>Rendimento</STMTTRN>',
      '</OFX>',
    ].join('\n');
    setup(api);

    await chooseAccountAndFile(user, account.id, ofxFile(ofx));
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    const certain = await screen.findByRole('checkbox', { name: 'Importar a linha 1' });
    expect(certain).not.toBeChecked();
    expect(certain).toBeDisabled();
    expect(
      screen.getByText('Já importado nesta conta: o código do banco é o mesmo. Não entra de novo.'),
    ).toBeVisible();

    // Desmarca a linha nova e marca tudo de novo: a travada continua fora.
    const fresh = screen.getByRole('checkbox', { name: 'Importar a linha 2' });
    expect(fresh).toBeChecked();
    await user.click(fresh);
    expect(screen.getByText('0 de 2 linhas marcadas para importar.')).toBeVisible();

    await user.click(screen.getByRole('checkbox', { name: 'Marcar todas as linhas' }));
    expect(certain).not.toBeChecked();
    expect(fresh).toBeChecked();
    expect(screen.getByText('1 de 2 linhas marcadas para importar.')).toBeVisible();
  });

  it('aceita o arquivo arrastado e solto na área de envio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    setup(api);

    await user.selectOptions(await screen.findByLabelText('Conta do extrato'), account.id);
    const dropzone = screen.getByText('Arraste o arquivo aqui ou escolha no computador');
    fireEvent.drop(dropzone, {
      dataTransfer: { files: { item: () => csvFile(CSV_NO_HEADER) } },
    });

    expect(await screen.findByText(/extrato\.csv/)).toBeVisible();
    expect(screen.getByText('Formato detectado pela extensão: CSV.')).toBeVisible();
  });

  it('recusa arquivo acima de 5 MB na tela, sem chamar a prévia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    setup(api);

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'extrato.csv', {
      type: 'text/csv',
    });
    await chooseAccountAndFile(user, account.id, big);
    expect(screen.getByText(/passa do teto de 5 MB/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    expect(screen.getByText(/passa do teto de 5 MB/)).toBeVisible();
    expect(api.callsTo('POST', '/finance/imports/preview')).toHaveLength(0);
  });

  it('mostra erro por linha só com o número e o motivo, nunca o conteúdo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    setup(api);

    await chooseAccountAndFile(
      user,
      account.id,
      csvFile(['31/02/2026;Conteúdo-secreto;-10,00', '06/11/2026;Farmácia;-10,00'].join('\n')),
    );
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar para a prévia' }));

    expect(await screen.findByText('Linha 1: data inválida')).toBeVisible();
    expect(screen.queryByText('31/02/2026')).toBeNull();
    expect(screen.queryByText('Conteúdo-secreto')).toBeNull();
    expect(screen.getByText('1 linha com erro não será importada.')).toBeVisible();
    const locked = screen.getByRole('checkbox', { name: 'Importar a linha 1' });
    expect(locked).toBeDisabled();
    expect(locked).not.toBeChecked();
    expect(screen.getByText('1 de 2 linhas marcadas para importar.')).toBeVisible();
  });

  it('volta ao envio quando a prévia expira, mantendo a conta escolhida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    setup(api);

    await chooseAccountAndFile(user, account.id, csvFile(CSV_NO_HEADER));
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar para a prévia' }));
    await user.selectOptions(await screen.findByLabelText('Categoria da linha 1'), food.id);
    await user.selectOptions(screen.getByLabelText('Categoria da linha 2'), food.id);

    api.forced.set('POST /finance/imports/commit', {
      status: 409,
      body: { error: { code: 'invalid_state', message: 'A prévia expirou.' } },
    });
    await user.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }));

    expect(
      await screen.findByText(
        'A prévia expirou: ela vale por 15 minutos. Envie o arquivo de novo.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Envio' })).toBeVisible();
    expect(screen.getByLabelText('Conta do extrato')).toHaveValue(account.id);
    expect(screen.getByText(/extrato\.csv/)).toBeVisible();
  });

  it('navega pelas etapas e marca linhas por teclado, e a tabela vira cartões em 360 px', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking');
    setup(api);

    await chooseAccountAndFile(user, account.id, csvFile(CSV_NO_HEADER));
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar para a prévia' }));

    const first = await screen.findByRole('checkbox', { name: 'Importar a linha 1' });
    first.focus();
    await user.keyboard(' ');
    expect(first).not.toBeChecked();
    expect(screen.getByText('1 de 2 linhas marcadas para importar.')).toBeVisible();

    // A etapa anterior abre pelo teclado, sem perder a conta e o arquivo.
    const back = within(stepper()).getByRole('button', { name: 'Envio' });
    back.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Envio' })).toHaveFocus();

    // A tabela é a mesma em 360 px: cada célula tem o rótulo que vira cartão.
    await user.click(screen.getByRole('button', { name: 'Enviar extrato' }));
    await user.click(await screen.findByRole('button', { name: 'Continuar para a prévia' }));
    const table = await screen.findByRole('table', { name: 'Linhas do extrato para importar' });
    expect(table.className).toContain('max-sm:block');
    const firstCell = within(table).getAllByRole('cell')[0];
    expect(firstCell).toHaveAttribute('data-label', 'Importar');
    // Os botões das etapas têm alvo de 44 px no celular (REV-5-25).
    for (const label of ['Envio', 'Prévia']) {
      expect(within(stepper()).getByRole('button', { name: label }).className).toContain(
        'max-sm:min-h-11',
      );
    }
  });
});
