import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PeoplePage } from './people-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderPeople(api: FakeApi) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/pessoas']}>
        <PeoplePage />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

async function openCircles(api: FakeApi) {
  const user = userEvent.setup();
  renderPeople(api);
  await screen.findByRole('link', { name: 'Helena Prado' });
  await user.click(screen.getByRole('button', { name: 'Círculos' }));
  const dialog = await screen.findByRole('dialog', { name: 'Círculos' });
  return { user, dialog };
}

describe('diálogo de círculos', () => {
  it('cria um círculo com nome e cor', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    const { user, dialog } = await openCircles(api);

    const form = within(dialog).getByRole('form', { name: 'Criar círculo' });
    await user.type(within(form).getByLabelText('Novo círculo'), 'Vizinhança');
    await user.selectOptions(within(form).getByLabelText('Cor'), 'green');
    await user.click(within(form).getByRole('button', { name: 'Criar círculo' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/circles')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/circles')[0]?.body).toEqual({
      name: 'Vizinhança',
      palette: 'green',
    });
    expect(await within(dialog).findByLabelText('Nome do círculo Vizinhança')).toBeVisible();
    expect(await screen.findByText('Círculo criado')).toBeVisible();
  });

  it('renomeia e recoloriza pela linha', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    const { dialog } = await openCircles(api);

    const name = within(dialog).getByLabelText('Nome do círculo Amigos');
    await user.clear(name);
    await user.type(name, 'Amigos próximos{Enter}');
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/circles/${api.circles[1]?.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/circles/${api.circles[1]?.id}`)[0]?.body).toMatchObject({
      name: 'Amigos próximos',
      baseRevision: 1,
    });

    await user.selectOptions(within(dialog).getByLabelText('Cor de Trabalho'), 'green');
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/circles/${api.circles[2]?.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/circles/${api.circles[2]?.id}`)[0]?.body).toMatchObject({
      palette: 'green',
    });
  });

  it('reordena com os botões de mover', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    const { dialog } = await openCircles(api);

    await user.click(within(dialog).getByRole('button', { name: 'Mover Trabalho para cima' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', '/circles/order')).toHaveLength(1);
    });
    expect(api.callsTo('PUT', '/circles/order')[0]?.body).toEqual({
      ids: [api.circles[0]?.id, api.circles[2]?.id, api.circles[1]?.id, api.circles[3]?.id],
    });
  });

  it('apaga o círculo avisando quantas pessoas saem e desfaz', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const conhecidos = api.circles[3];
    if (conhecidos === undefined) throw new Error('Sem círculo semeado.');
    api.addPerson('Helena Prado', { circleIds: [conhecidos.id] });
    const { dialog } = await openCircles(api);

    await user.click(within(dialog).getByRole('button', { name: 'Apagar Conhecidos' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Apagar Conhecidos?' });
    expect(
      within(confirm).getByText('1 pessoa sairá deste círculo; ela não será apagada.'),
    ).toBeVisible();
    await user.click(within(confirm).getByRole('button', { name: 'Apagar círculo' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/circles/${conhecidos.id}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Círculo apagado')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Círculos' })).toBeNull();
    });
    await user.click(await screen.findByText('Desfazer'));

    await waitFor(() => {
      expect(api.circles[3]?.deletedAt).toBeNull();
    });
    await user.click(screen.getByRole('button', { name: 'Círculos' }));
    const reopened = await screen.findByRole('dialog', { name: 'Círculos' });
    expect(await within(reopened).findByLabelText('Nome do círculo Conhecidos')).toBeVisible();
  });

  it('mostra a contagem atualizada ao abrir depois de criar uma pessoa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const conhecidos = api.circles[3];
    if (conhecidos === undefined) throw new Error('Sem círculo semeado.');
    renderPeople(api);

    await screen.findByText('Nenhuma pessoa ainda');
    await user.click(screen.getByRole('button', { name: 'Nova pessoa' }));
    const create = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.type(within(create).getByLabelText('Nome'), 'Tomás Vieira');
    await user.selectOptions(within(create).getByLabelText('Círculo'), conhecidos.id);
    await user.click(within(create).getByRole('button', { name: 'Criar pessoa' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/people')).toHaveLength(1);
    });

    await user.click(screen.getByRole('button', { name: 'Círculos' }));
    const dialog = await screen.findByRole('dialog', { name: 'Círculos' });
    expect(await within(dialog).findByText('1 pessoa')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Apagar Conhecidos' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Apagar Conhecidos?' });
    await user.click(within(confirm).getByRole('button', { name: 'Apagar círculo' }));
    expect(await screen.findByText('Círculo apagado')).toBeVisible();
  });
});
