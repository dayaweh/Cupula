import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { ChecklistTemplatesPage } from './checklist-templates-page.tsx';

function renderTemplates(api: FakeApi) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/viagens/modelos']}>
        <ChecklistTemplatesPage />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  const trip = api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    seedChecklists: true,
  });
  return trip;
}

describe('modelos de checklist', () => {
  it('lista os modelos semeados com os itens', async () => {
    const api = new FakeApi();
    seed(api);
    renderTemplates(api);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    expect(within(mala).getByText('5 itens')).toBeVisible();
    expect(within(mala).getByText('Documentos')).toBeVisible();
    expect(within(mala).getByText('Necessaire')).toBeVisible();

    const antes = screen.getByRole('region', { name: 'Antes de sair' });
    expect(within(antes).getByText('4 itens')).toBeVisible();
    expect(within(antes).getByText('Check-in feito')).toBeVisible();
  });

  it('cria um modelo com itens', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    renderTemplates(api);

    await user.click(await screen.findByRole('button', { name: 'Novo modelo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo modelo' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Praia');
    await user.type(within(dialog).getByLabelText('Itens'), 'Protetor solar\nCanga\nChinelo');
    await user.click(within(dialog).getByRole('button', { name: 'Novo modelo' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/travel/checklist-templates')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/travel/checklist-templates')[0]?.body).toMatchObject({
      name: 'Praia',
      items: [{ title: 'Protetor solar' }, { title: 'Canga' }, { title: 'Chinelo' }],
    });
  });

  it('edita, reordena e apaga um modelo com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seed(api);
    renderTemplates(api);

    const mala = await screen.findByRole('region', { name: 'Mala' });
    const template = api.travelChecklistTemplates.find((entry) => entry.name === 'Mala');
    if (template === undefined) throw new Error('Modelo ausente.');

    await user.click(within(mala).getByRole('button', { name: 'Ações de Mala' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Editar Mala' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar modelo' });
    const name = within(dialog).getByLabelText('Nome');
    await user.clear(name);
    await user.type(name, 'Mala de viagem');
    const items = within(dialog).getByLabelText('Itens');
    await user.clear(items);
    await user.type(items, 'Documentos\nRemédios\nRoupas');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar modelo' }));

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/travel/checklist-templates/${template.id}`)[0]?.body,
      ).toMatchObject({
        baseRevision: 1,
        name: 'Mala de viagem',
        items: [{ title: 'Documentos' }, { title: 'Remédios' }, { title: 'Roupas' }],
      });
    });

    const renamed = await screen.findByRole('region', { name: 'Mala de viagem' });
    await user.click(within(renamed).getByRole('button', { name: 'Ações de Mala de viagem' }));
    await user.click(
      await screen.findByRole('menuitem', { name: 'Mover Mala de viagem para baixo' }),
    );
    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) => call.method === 'PATCH' && call.path.startsWith('/travel/checklist-templates/'),
        ).length,
      ).toBeGreaterThanOrEqual(3);
    });

    await user.click(within(renamed).getByRole('button', { name: 'Ações de Mala de viagem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar Mala de viagem' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar Mala de viagem' }));
    await waitFor(() => {
      expect(
        api.travelChecklistTemplates.find((entry) => entry.name === 'Mala de viagem')?.deletedAt,
      ).not.toBeNull();
    });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });
});
