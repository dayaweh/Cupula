import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { StatusEditorDialog } from './status-dialog.tsx';

/*
 * Editor de status da cúpula (contrato da fase 6, seções 2.3 e 7.8), contra a fake-api.
 *
 * O tipo é fixo e aparece como rótulo ("Em andamento — ativo"); criar, renomear, recolorir,
 * reordenar e apagar com `moveTo` funcionam pelo teclado, sem arrastar.
 */

function renderEditor(api: FakeApi, cupolaId: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter>
            <StatusEditorDialog open cupolaId={cupolaId} onOpenChange={() => {}} />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

describe('editor de status', () => {
  it('mostra o tipo fixo de cada status e cria um novo no fim', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    renderEditor(api, casa.id);

    const list = await screen.findByRole('region', { name: 'Status da cúpula' });
    expect(within(list).getByText('Ideia — não iniciado')).toBeVisible();
    expect(within(list).getByText('Em andamento — ativo')).toBeVisible();
    expect(within(list).getByText('Cancelado — cancelado')).toBeVisible();

    await user.type(within(list).getByLabelText('Nome do novo status'), 'Em revisão');
    await user.selectOptions(within(list).getByLabelText('Tipo do novo status'), 'active');
    await user.selectOptions(within(list).getByLabelText('Cor do novo status'), 'teal');
    await user.click(within(list).getByRole('button', { name: 'Criar status' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/projects/statuses')[0]?.body).toMatchObject({
        cupolaId: casa.id,
        name: 'Em revisão',
        kind: 'active',
        palette: 'teal',
      });
    });
    expect((await screen.findAllByText('Status criado')).length).toBeGreaterThan(0);
    expect(await within(list).findByText('Em revisão — ativo')).toBeVisible();
  });

  it('renomeia e recolore sem mudar o tipo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const idea = statuses.find((item) => item.name === 'Ideia');
    const active = statuses.find((item) => item.name === 'Em andamento');
    if (idea === undefined || active === undefined) throw new Error('Status ausente.');
    renderEditor(api, casa.id);

    await user.click(await screen.findByRole('button', { name: 'Renomear Ideia' }));
    const name = screen.getByLabelText('Nome do status Ideia');
    await user.clear(name);
    await user.type(name, 'Centelha');
    await user.click(screen.getByRole('button', { name: 'Salvar nome' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/statuses/${idea.id}`)[0]?.body).toMatchObject({
        baseRevision: 1,
        name: 'Centelha',
      });
    });
    expect((await screen.findAllByText('Status renomeado')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Centelha — não iniciado')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Cor de Em andamento'), 'teal');
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/projects/statuses/${active.id}`)[0]?.body).toMatchObject({
        palette: 'teal',
      });
    });
    expect((await screen.findAllByText('Cor do status atualizada')).length).toBeGreaterThan(0);
  });

  it('reordena a lista inteira numa escrita só', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const idea = statuses.find((item) => item.name === 'Ideia');
    const planned = statuses.find((item) => item.name === 'Planejado');
    if (idea === undefined || planned === undefined) throw new Error('Status ausente.');
    renderEditor(api, casa.id);

    await user.click(await screen.findByRole('button', { name: 'Descer Ideia' }));
    await waitFor(() => {
      const body = api.callsTo('PUT', '/projects/statuses/order')[0]?.body as
        { cupolaId?: string; ids: string[] } | undefined;
      expect(body?.cupolaId).toBe(casa.id);
      expect(body?.ids.slice(0, 2)).toEqual([planned.id, idea.id]);
      expect(body?.ids).toHaveLength(statuses.length);
    });
    expect((await screen.findAllByText('Ordem dos status atualizada')).length).toBeGreaterThan(0);
  });

  it('apaga com moveTo quando o status tem projetos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const casa = api.addCupola('Casa');
    const statuses = api.projectStatuses.filter((item) => item.cupolaId === casa.id);
    const active = statuses.find((item) => item.kind === 'active');
    const paused = statuses.find((item) => item.kind === 'paused');
    if (active === undefined || paused === undefined) throw new Error('Status ausente.');
    const project = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    renderEditor(api, casa.id);

    await user.click(await screen.findByRole('button', { name: 'Apagar Em andamento' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar status?' });
    expect(
      within(dialog).getByText('Os projetos de "Em andamento" vão para o status escolhido.'),
    ).toBeVisible();
    await user.selectOptions(
      within(dialog).getByLabelText('Mover os projetos para'),
      within(dialog).getByRole('option', { name: 'Pausado' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Apagar status' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/projects/statuses/${active.id}`)).toHaveLength(1);
      expect(api.callsTo('DELETE', `/projects/statuses/${active.id}`)[0]?.query.get('moveTo')).toBe(
        paused.id,
      );
    });
    expect((await screen.findAllByText('Status apagado')).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(api.projects.find((item) => item.id === project.id)?.statusId).toBe(paused.id);
    });
  });
});
