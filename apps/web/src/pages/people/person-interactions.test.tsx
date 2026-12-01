import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { shiftDay, todayDayKey } from './people-format.ts';
import { PersonPage } from './person-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderPerson(api: FakeApi, path: string) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/pessoas/:personId" element={<PersonPage />} />
        </Routes>
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

function setupInteractions() {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  const helena = api.addPerson('Helena Prado');
  api.addCalendar('Pessoal');
  const yesterday = FIXED_NOW - 86_400_000;
  const event = api.addEvent({
    title: 'Almoço no parque',
    startAt: yesterday,
    endAt: yesterday + 3_600_000,
    personIds: [helena.id],
  });
  const interaction = api.addPersonInteraction(helena.id, {
    kind: 'call',
    occurredOn: shiftDay(todayDayKey(), -2),
    summary: 'Ligação sobre a mudança',
  });
  return { api, helena, event, interaction };
}

describe('interações da pessoa', () => {
  it('lista manuais e o encontro derivado do calendário, somente leitura', async () => {
    const { api, helena, event } = setupInteractions();
    renderPerson(api, `/pessoas/${helena.id}?aba=interacoes`);

    const list = await screen.findByRole('region', { name: 'Interações' });
    expect(await within(list).findByText('Ligação sobre a mudança')).toBeVisible();
    expect(within(list).getByText('Almoço no parque')).toBeVisible();
    expect(within(list).getByText('Do calendário')).toBeVisible();
    expect(within(list).getByRole('link', { name: 'Abrir evento' })).toHaveAttribute(
      'href',
      `/calendario?evento=${event.id}`,
    );
    expect(within(list).getByRole('button', { name: /Editar interação/ })).toBeVisible();
    expect(within(list).getAllByRole('button', { name: /Editar interação/ })).toHaveLength(1);
    expect(within(list).queryByRole('button', { name: /Apagar interação.*Almoço/ })).toBeNull();
  });

  it('registra uma interação nova', async () => {
    const user = userEvent.setup();
    const { api, helena } = setupInteractions();
    renderPerson(api, `/pessoas/${helena.id}?aba=interacoes`);

    const form = await screen.findByRole('form', { name: 'Registrar interação' });
    await user.selectOptions(within(form).getByLabelText('Tipo'), 'message');
    await user.type(within(form).getByLabelText('Nota curta'), 'Mandei mensagem no aniversário');
    await user.click(within(form).getByRole('button', { name: 'Registrar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/people/${helena.id}/interactions`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/people/${helena.id}/interactions`)[0]?.body).toMatchObject({
      kind: 'message',
      occurredOn: todayDayKey(),
      summary: 'Mandei mensagem no aniversário',
    });
    expect((await screen.findAllByText('Interação registrada')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Mandei mensagem no aniversário')).toBeVisible();
  });

  it('recusa interação sem nota e não envia', async () => {
    const user = userEvent.setup();
    const { api, helena } = setupInteractions();
    renderPerson(api, `/pessoas/${helena.id}?aba=interacoes`);

    const form = await screen.findByRole('form', { name: 'Registrar interação' });
    await user.click(within(form).getByRole('button', { name: 'Registrar' }));

    expect(await screen.findByText('Campo obrigatório.')).toBeVisible();
    expect(api.callsTo('POST', `/people/${helena.id}/interactions`)).toHaveLength(0);
  });

  it('edita uma interação manual com revisão', async () => {
    const user = userEvent.setup();
    const { api, helena, interaction } = setupInteractions();
    renderPerson(api, `/pessoas/${helena.id}?aba=interacoes`);

    await user.click(await screen.findByRole('button', { name: /Editar interação/ }));
    const form = await screen.findByRole('form', { name: 'Editar' });
    const summary = within(form).getByLabelText('Nota curta');
    await user.clear(summary);
    await user.type(summary, 'Ligação sobre a festa');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/people/${helena.id}/interactions/${interaction.id}`),
      ).toHaveLength(1);
    });
    expect(
      api.callsTo('PATCH', `/people/${helena.id}/interactions/${interaction.id}`)[0]?.body,
    ).toMatchObject({ baseRevision: 1, summary: 'Ligação sobre a festa' });
    expect(await screen.findByText('Ligação sobre a festa')).toBeVisible();
  });

  it('apaga com desfazer e a interação volta', async () => {
    const user = userEvent.setup();
    const { api, helena, interaction } = setupInteractions();
    renderPerson(api, `/pessoas/${helena.id}?aba=interacoes`);

    await user.click(await screen.findByRole('button', { name: /Apagar interação/ }));
    await waitFor(() => {
      expect(
        api.callsTo('DELETE', `/people/${helena.id}/interactions/${interaction.id}`),
      ).toHaveLength(1);
    });
    expect(await screen.findByText('Interação apagada')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) => call.method === 'POST' && /\/activity\/.+\/undo$/.test(call.path),
        ),
      ).toHaveLength(1);
    });
    expect(await screen.findByText('Ligação sobre a mudança')).toBeVisible();
  });
});
