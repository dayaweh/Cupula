import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripChecklists } from './trip-checklists.tsx';

function renderChecklists(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=checklists`]}>
        <TripChecklists trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  return api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    seedChecklists: true,
  });
}

describe('checklists da viagem', () => {
  it('mostra o progresso e marca um item', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    expect(within(mala).getByText('0 de 5')).toBeVisible();
    await user.click(within(mala).getByRole('checkbox', { name: 'Marcar Documentos' }));

    await waitFor(() => {
      expect(within(mala).getByText('1 de 5')).toBeVisible();
    });
    const item = api.travelChecklistItems.find((entry) => entry.title === 'Documentos');
    expect(item?.checked).toBe(true);
  });

  it('cria uma checklist a partir do modelo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    await user.click(await screen.findByRole('button', { name: 'Nova checklist' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova checklist' });
    await user.selectOptions(within(dialog).getByLabelText('Modelo'), 'Mala');
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Mala');
    await user.click(within(dialog).getByRole('button', { name: 'Nova checklist' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/checklists`)).toHaveLength(1);
    });
    const template = api.travelChecklistTemplates.find((entry) => entry.name === 'Mala');
    expect(api.callsTo('POST', `/travel/trips/${trip.id}/checklists`)[0]?.body).toMatchObject({
      name: 'Mala',
      templateId: template?.id,
    });
  });

  it('adiciona item, renomeia, reordena e apaga com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    await user.type(within(mala).getByLabelText('Adicionar item'), 'Guarda-chuva');
    await user.click(within(mala).getByRole('button', { name: 'Adicionar item' }));
    await waitFor(() => {
      expect(api.travelChecklistItems.some((entry) => entry.title === 'Guarda-chuva')).toBe(true);
    });

    await user.click(within(mala).getByRole('button', { name: 'Ações de Mala' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Renomear Mala' }));
    const rename = await screen.findByRole('dialog', { name: 'Renomear checklist' });
    const nameInput = within(rename).getByLabelText('Nome');
    await user.clear(nameInput);
    await user.type(nameInput, 'Mala de mão');
    await user.click(within(rename).getByRole('button', { name: 'Salvar checklist' }));
    await waitFor(() => {
      expect(api.travelChecklists.some((entry) => entry.name === 'Mala de mão')).toBe(true);
    });

    const renamed = await screen.findByRole('region', { name: 'Mala de mão' });
    await user.click(within(renamed).getByRole('button', { name: 'Ações de Mala de mão' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover Mala de mão para baixo' }));
    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) =>
            call.method === 'PATCH' && call.path.startsWith(`/travel/trips/${trip.id}/checklists/`),
        ).length,
      ).toBeGreaterThanOrEqual(2);
    });

    await user.click(within(renamed).getByRole('button', { name: 'Ações de Mala de mão' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar Mala de mão' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar Mala de mão' }));
    await waitFor(() => {
      expect(
        api.travelChecklists.find((entry) => entry.name === 'Mala de mão')?.deletedAt,
      ).not.toBeNull();
    });
    const removed = api.travelChecklists.find((entry) => entry.name === 'Mala de mão');
    api.activity = api.activity.filter((entry) => entry.entityType !== 'travel_checklist');
    api.log('delete', 'travel_checklist_apply', String(removed?.id), 'Checklist excluída');
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });

  it('desfaz a exclusão de um item da checklist', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    await user.click(within(mala).getByRole('button', { name: 'Ações de Documentos' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar Documentos' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Apagar item?' });
    await user.click(within(confirm).getByRole('button', { name: 'Apagar Documentos' }));
    await waitFor(() => {
      expect(
        api.travelChecklistItems.find((entry) => entry.title === 'Documentos')?.deletedAt,
      ).not.toBeNull();
    });
    const checklist = api.travelChecklists.find((entry) => entry.name === 'Mala');
    api.activity = api.activity.filter((entry) => entry.entityType !== 'travel_checklist');
    api.log('update', 'travel_checklist_apply', String(checklist?.id), 'Item excluído');
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });

  it('arrasta um item antes de outro', async () => {
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    const source = within(mala).getByText('Necessaire').closest('[draggable="true"]');
    const target = within(mala).getByText('Documentos').closest('[draggable="true"]');
    if (source === null || target === null) throw new Error('Item não encontrado.');
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => {
        data.set(type, value);
      },
      getData: (type: string) => data.get(type) ?? '',
      effectAllowed: 'none',
      dropEffect: 'none',
    };
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    const necessaire = api.travelChecklistItems.find((entry) => entry.title === 'Necessaire');
    const documentos = api.travelChecklistItems.find((entry) => entry.title === 'Documentos');
    await waitFor(() => {
      expect(necessaire?.position).toBe(0);
      expect(documentos?.position).toBe(4);
    });
  });

  it('transforma um item em tarefa com link', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderChecklists(api, trip);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    await user.click(within(mala).getByRole('button', { name: 'Ações de Documentos' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Transformar em tarefa' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Transformar em tarefa' }));

    const link = await screen.findByRole('link', { name: 'Abrir a tarefa' });
    expect(link).toHaveAttribute('href', expect.stringContaining('/projetos/tarefas?tarefa='));
    expect(
      api.travelChecklistItems.find((entry) => entry.title === 'Documentos')?.taskId,
    ).not.toBeNull();
  });
});
