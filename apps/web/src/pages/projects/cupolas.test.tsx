import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { CupolasPage } from './cupolas.tsx';

/*
 * Cúpulas (contrato da fase 6, seções 2.1 e 7.8), contra a fake-api.
 *
 * Lista com papel, membros e projetos; criar, renomear e apagar; a pessoal não se apaga e a
 * cúpula com projeto vivo é recusada pelo servidor; membros em leitura com o aviso da fase.
 */

function renderCupolas(api: FakeApi, entry = '/projetos/cupulas') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <CupolasPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

describe('tela de cúpulas', () => {
  it('lista as cúpulas com papel, membros e projetos e cria uma nova', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    api.addCupola('Casa');
    renderCupolas(api);

    const list = await screen.findByRole('region', { name: 'Cúpulas' });
    const casa = within(list).getByRole('article', { name: 'Casa' });
    expect(within(casa).getByText('Dono')).toBeVisible();
    expect(within(casa).getByText('1 membro · 0 projeto')).toBeVisible();
    const pessoal = within(list).getByRole('article', { name: 'Pessoal' });
    expect(within(pessoal).getAllByText('Pessoal').length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Nova cúpula' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova cúpula' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Trabalho');
    await user.click(within(dialog).getByRole('button', { name: 'Criar cúpula' }));

    expect(await screen.findByText('Cúpula criada')).toBeVisible();
    expect(await screen.findByRole('article', { name: 'Trabalho' })).toBeVisible();
  });

  it('renomeia e apaga uma cúpula sem projetos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderCupolas(api);

    await user.click(await screen.findByRole('button', { name: 'Renomear Casa' }));
    const rename = await screen.findByRole('dialog', { name: 'Renomear cúpula' });
    const name = within(rename).getByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Casa nova');
    await user.click(within(rename).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/cupolas/${casa.id}`)[0]?.body).toMatchObject({
        name: 'Casa nova',
      });
    });
    expect(await screen.findByText('Cúpula renomeada')).toBeVisible();
    expect(await screen.findByRole('article', { name: 'Casa nova' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Apagar Casa nova' }));
    const remove = await screen.findByRole('alertdialog', { name: 'Apagar cúpula?' });
    expect(
      within(remove).getByText(
        'Apagar "Casa nova" é definitivo. A cúpula só pode ser apagada sem projetos vivos.',
      ),
    ).toBeVisible();
    await user.click(within(remove).getByRole('button', { name: 'Apagar cúpula' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/cupolas/${casa.id}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Cúpula apagada')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('article', { name: 'Casa nova' })).toBeNull();
    });
  });

  it('avisa quando a cúpula ainda tem projetos e não apaga a pessoal', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    renderCupolas(api);

    const list = await screen.findByRole('region', { name: 'Cúpulas' });
    const personal = within(list).getByRole('article', { name: 'Pessoal' });
    expect(within(personal).queryByRole('button', { name: 'Apagar Pessoal' })).toBeNull();

    await user.click(within(list).getByRole('button', { name: 'Apagar Casa' }));
    const remove = await screen.findByRole('alertdialog', { name: 'Apagar cúpula?' });
    await user.click(within(remove).getByRole('button', { name: 'Apagar cúpula' }));

    expect(await within(remove).findByText('A cúpula ainda tem projetos.')).toBeVisible();
    expect(await screen.findByRole('alertdialog', { name: 'Apagar cúpula?' })).toBeVisible();
  });

  it('mostra os membros em leitura com o aviso da fase', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    api.addCupola('Casa');
    renderCupolas(api);

    await user.click(await screen.findByRole('button', { name: 'Membros de Casa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Membros de Casa' });
    expect(await within(dialog).findByText('Você')).toBeVisible();
    expect(within(dialog).getByText('Dono')).toBeVisible();
    expect(
      within(dialog).getByText(
        'O compartilhamento real chega na fase de multiusuário. Por enquanto, os membros aparecem em leitura.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /remover/i })).toBeNull();
  });
});
