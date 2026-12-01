import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PersonPage } from './person-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderDates(api: FakeApi, personId: string) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/pessoas/${personId}?aba=datas`]}>
        <Routes>
          <Route path="/pessoas/:personId" element={<PersonPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

describe('datas da pessoa', () => {
  it('edita o aniversário com ano opcional e não calcula idade sem ano', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', { birthMonth: 11, birthDay: 12 });
    renderDates(api, helena.id);

    const birthday = await screen.findByRole('form', { name: 'Aniversário' });
    expect(screen.getByText('Sem ano')).toBeVisible();
    const year = within(birthday).getByLabelText('Ano (opcional)');
    await user.clear(year);
    await user.type(year, '1992');
    await user.click(within(birthday).getByRole('button', { name: 'Salvar aniversário' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/people/${helena.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/people/${helena.id}`)[0]?.body).toMatchObject({
      birthday: { month: 11, day: 12, year: 1992 },
    });
  });

  it('mostra a regra do 29 de fevereiro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderDates(api, helena.id);

    const birthday = await screen.findByRole('form', { name: 'Aniversário' });
    await user.selectOptions(within(birthday).getByLabelText('Mês'), '2');
    await user.selectOptions(within(birthday).getByLabelText('Dia'), '29');

    expect(
      screen.getByText('29 de fevereiro é lembrado em 28 de fevereiro nos anos não bissextos.'),
    ).toBeVisible();
  });

  it('cria uma data anual com ano e recusa única sem ano', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderDates(api, helena.id);

    const form = await screen.findByRole('form', { name: 'Nova data' });
    await user.type(within(form).getByLabelText('Rótulo'), 'Casamento');
    await user.selectOptions(within(form).getByLabelText('Mês'), '5');
    await user.type(within(form).getByLabelText('Dia'), '3');
    await user.type(within(form).getByLabelText('Ano (opcional)'), '2018');
    await user.click(within(form).getByRole('button', { name: 'Adicionar data' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/people/${helena.id}/dates`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/people/${helena.id}/dates`)[0]?.body).toEqual({
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
    expect(await screen.findByText('Casamento')).toBeVisible();
    expect(screen.getByText('03/05/2018 · todo ano')).toBeVisible();

    await user.type(within(form).getByLabelText('Rótulo'), 'Formatura');
    await user.selectOptions(within(form).getByLabelText('Mês'), '12');
    await user.type(within(form).getByLabelText('Dia'), '10');
    await user.click(within(form).getByLabelText('Todo ano'));
    await user.click(within(form).getByRole('button', { name: 'Adicionar data' }));

    expect(await screen.findByText('Data única exige o ano.')).toBeVisible();
    expect(api.callsTo('POST', `/people/${helena.id}/dates`)).toHaveLength(1);
  });

  it('edita e apaga uma data com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    const date = api.addPersonDate(helena.id, {
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
    });
    renderDates(api, helena.id);

    await user.click(await screen.findByRole('button', { name: 'Editar Casamento' }));
    const edit = await screen.findByRole('form', { name: 'Editar data' });
    const label = within(edit).getByLabelText('Rótulo');
    await user.clear(label);
    await user.type(label, 'Aniversário de casamento');
    await user.click(within(edit).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/people/${helena.id}/dates/${date.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/people/${helena.id}/dates/${date.id}`)[0]?.body).toMatchObject({
      baseRevision: 1,
      label: 'Aniversário de casamento',
    });
    expect(await screen.findByText('Aniversário de casamento')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Apagar Aniversário de casamento' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/people/${helena.id}/dates/${date.id}`)).toHaveLength(1);
    });
    expect(await screen.findByText('Data apagada')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByText('Aniversário de casamento')).toBeVisible();
  });

  it('mostra e salva quantos dias antes o sino avisa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', { remindDaysBefore: 4 });
    renderDates(api, helena.id);

    const reminder = await screen.findByRole('form', { name: 'Aviso' });
    const days = within(reminder).getByLabelText('Avisar quantos dias antes');
    expect(days).toHaveValue(4);
    await user.clear(days);
    await user.type(days, '5');
    await user.click(within(reminder).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/people/${helena.id}`)[0]?.body).toMatchObject({
        remindDaysBefore: 5,
      });
    });
    expect(await screen.findByText('Aviso salvo')).toBeVisible();
  });
});
