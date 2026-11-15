import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import RoutinesPage from './routines-page.tsx';

/*
 * Tela de rotinas (2.5, 7.1, 7.2 e 7.5–7.7, E4): a lista do dia com os passos marcáveis,
 * a contagem do dia em `aria-live`, a lista completa com editar e excluir, os estados de
 * vazio, carregando e erro, o diálogo aberto por `?rotina=` e o teclado. Tudo contra a
 * fake-api, pelo mesmo caminho que o app usa.
 */

function renderPage(api: FakeApi, path = '/calendario/rotinas') {
  const router = createMemoryRouter([{ path: '/calendario/rotinas', element: <RoutinesPage /> }], {
    initialEntries: [path],
  });
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, ...view };
}

describe('tela de rotinas: lista', () => {
  it('mostra o dia com a contagem e todas as rotinas com o resumo', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], startTime: '07:00', steps: ['Água', 'Alongar'] });
    api.addRoutine('Só domingo', { daysOfWeek: [0], steps: ['Planejar'] });
    api.addRoutine('Pausada', { daysOfWeek: [5], isActive: false, steps: ['Nada'] });

    renderPage(api);

    expect(await screen.findByRole('heading', { name: 'Hoje' })).toBeInTheDocument();
    expect(screen.getByText('0 de 2 passos hoje')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Todas as rotinas' })).toBeInTheDocument();
    // Manhã aparece no cartão do dia e na lista completa; a pausada, só na lista.
    expect(await screen.findAllByRole('heading', { name: 'Manhã' })).toHaveLength(2);
    expect(screen.getAllByRole('heading', { name: 'Só domingo' })).toHaveLength(1);
    expect(screen.getAllByRole('heading', { name: 'Pausada' })).toHaveLength(1);
    expect(screen.getByText('Pausada', { selector: 'span' })).toBeInTheDocument();
  });

  it('marca um passo no dia e anuncia em aria-live, atualizando a contagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água', 'Alongar'] });

    renderPage(api);

    const step = await screen.findByRole('checkbox', { name: 'Água' });
    await user.click(step);

    expect(await screen.findByText('Água marcado. 1 de 2 passos.')).toBeInTheDocument();
    expect(await screen.findByText('1 de 2 passos hoje')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('checkbox', { name: 'Água' })).toBeChecked();
    });

    await user.click(screen.getByRole('checkbox', { name: 'Água' }));

    expect(await screen.findByText('Água desmarcado. 0 de 2 passos.')).toBeInTheDocument();
    expect(await screen.findByText('0 de 2 passos hoje')).toBeInTheDocument();
  });

  it('sem rotina no dia, diz que nada há hoje e mantém a lista completa', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Só domingo', { daysOfWeek: [0], steps: ['Planejar'] });

    renderPage(api);

    expect(await screen.findByText('Nada por hoje')).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Só domingo' })).toHaveLength(1);
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

describe('tela de rotinas: vazio e criação', () => {
  it('sem rotina, convida a criar e a rotina criada aparece no dia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderPage(api);

    expect(
      await screen.findByRole('heading', { name: 'Nenhuma rotina ainda' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Criar a primeira rotina' }));

    const dialog = await screen.findByRole('dialog', { name: 'Nova rotina' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Manhã');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar passo' }));
    await user.type(within(dialog).getByLabelText('Passo 1'), 'Água');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findAllByRole('heading', { name: 'Manhã' })).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: 'Água' })).toBeInTheDocument();
    expect(screen.getByText('0 de 1 passo hoje')).toBeInTheDocument();
  });

  it('o diálogo do editor fecha com Escape', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();

    renderPage(api);
    await user.click(await screen.findByRole('button', { name: 'Criar a primeira rotina' }));
    expect(await screen.findByRole('dialog', { name: 'Nova rotina' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});

describe('tela de rotinas: erro e exclusão', () => {
  it('falha de rede vira ErrorState com "tentar de novo"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.offline = true;
    api.install();

    renderPage(api);

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Não deu para carregar as rotinas' },
        {
          timeout: 5_000,
        },
      ),
    ).toBeInTheDocument();

    api.offline = false;
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(
      await screen.findAllByRole('heading', { name: 'Manhã' }, { timeout: 5_000 }),
    ).toHaveLength(2);
  });

  it('exclui a rotina depois da confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });

    renderPage(api);
    await screen.findAllByRole('heading', { name: 'Manhã' });

    await user.click(screen.getByRole('button', { name: 'Excluir Manhã' }));
    const confirmation = await screen.findByRole('alertdialog', { name: 'Excluir esta rotina?' });
    await user.click(within(confirmation).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(screen.queryAllByRole('heading', { name: 'Manhã' })).toHaveLength(0);
    });
    expect(
      await screen.findByRole('heading', { name: 'Nenhuma rotina ainda' }),
    ).toBeInTheDocument();
    expect(api.routines[0]?.deletedAt).not.toBeNull();
  });
});

describe('tela de rotinas: chegada por link', () => {
  it('abre o editor da rotina pedida em ?rotina=', async () => {
    const api = new FakeApi().install();
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });

    renderPage(api, `/calendario/rotinas?rotina=${routine.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar rotina' });
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Manhã');
    expect(within(dialog).getByLabelText('Passo 1')).toHaveValue('Água');
  });

  it('mostra o bloco do dia pedido em ?rotina=<id>&dia= e destaca a rotina', async () => {
    const api = new FakeApi().install();
    // O fake nasce em 13/11/2026 (sexta); o link pede esse dia explicitamente.
    const routine = api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    api.addRoutine('Outra', { daysOfWeek: [5], steps: ['Nada'] });

    renderPage(api, `/calendario/rotinas?rotina=${routine.id}&dia=2026-11-13`);

    // O editor abre a rotina do link (2.14) e o bloco do dia é o do dia pedido.
    const dialog = await screen.findByRole('dialog', { name: 'Editar rotina' });
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Manhã');

    expect(screen.getByText('Rotinas de sexta-feira, 13 de novembro de 2026')).toBeInTheDocument();
    expect(api.callsTo('GET', '/routines/today')[0]?.query.get('date')).toBe('2026-11-13');

    // A rotina do link fica destacada no bloco do dia.
    const [linkedCard] = document.querySelectorAll<HTMLLIElement>('li[data-linked="true"]');
    expect(linkedCard).toBeDefined();
    if (linkedCard === undefined) return;
    expect(within(linkedCard).getByText('Manhã')).toBeInTheDocument();
  });
});
