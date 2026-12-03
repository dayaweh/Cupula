import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { shiftDay, todayDayKey } from './people-format.ts';
import { ToContactPage } from './to-contact-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function renderToContact(api = new FakeApi()) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/pessoas/a-contatar']}>
        <ToContactPage />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

describe('visão A contatar', () => {
  it('lista só quem venceu, com o tempo sem contato e o atraso', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(today, -30),
    });
    api.addPersonInteraction(helena.id, { occurredOn: shiftDay(today, -12) });
    api.addPerson('Tomás Alves', { contactEveryDays: 30, cadenceStartedDay: today });
    renderToContact(api);

    const list = await screen.findByRole('region', { name: 'Pessoas a contatar' });
    expect(await within(list).findByRole('link', { name: 'Helena Prado' })).toBeVisible();
    expect(within(list).getByText('Sem contato há 12 dias')).toBeVisible();
    expect(within(list).getByText('Atrasada há 5 dias')).toBeVisible();
    expect(within(list).queryByRole('link', { name: 'Tomás Alves' })).toBeNull();
    expect(within(list).getByRole('link', { name: 'Ligar cadência em alguém' })).toHaveAttribute(
      'href',
      '/pessoas',
    );
  });

  it('registra “falei com ela” e tira a pessoa da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(today, -30),
    });
    renderToContact(api);

    const list = await screen.findByRole('region', { name: 'Pessoas a contatar' });
    await within(list).findByRole('link', { name: 'Helena Prado' });
    await user.click(within(list).getByRole('button', { name: 'Falei com ela, Helena Prado' }));

    expect(await screen.findByText('Falei com Helena Prado')).toBeVisible();
    expect(await screen.findByText('Ninguém para contatar agora')).toBeVisible();
    expect(api.callsTo('POST', `/people/${helena.id}/contact`)).toHaveLength(1);
  });

  it('adia o contato por 1, 3 ou 7 dias', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(today, -30),
    });
    renderToContact(api);

    const list = await screen.findByRole('region', { name: 'Pessoas a contatar' });
    await within(list).findByRole('link', { name: 'Helena Prado' });
    await user.click(within(list).getByRole('button', { name: 'Adiar contato com Helena Prado' }));
    await user.click(await screen.findByRole('menuitem', { name: '3 dias' }));

    expect(await screen.findByText('Contato com Helena Prado adiado')).toBeVisible();
    expect(await screen.findByText('Ninguém para contatar agora')).toBeVisible();
    expect(api.callsTo('POST', `/people/${helena.id}/snooze`)[0]?.body).toEqual({ days: 3 });
  });

  it('desfaz o contato pelo aviso e devolve a pessoa à lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(today, -30),
    });
    renderToContact(api);

    const list = await screen.findByRole('region', { name: 'Pessoas a contatar' });
    await within(list).findByRole('link', { name: 'Helena Prado' });
    await user.click(within(list).getByRole('button', { name: 'Falei com ela, Helena Prado' }));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    expect(await screen.findByText('Ação desfeita')).toBeVisible();
    expect(await within(list).findByRole('link', { name: 'Helena Prado' })).toBeVisible();
  });

  it('desfaz o adiamento pelo aviso e devolve a pessoa à lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const today = todayDayKey();
    api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(today, -30),
    });
    renderToContact(api);

    const list = await screen.findByRole('region', { name: 'Pessoas a contatar' });
    await within(list).findByRole('link', { name: 'Helena Prado' });
    await user.click(within(list).getByRole('button', { name: 'Adiar contato com Helena Prado' }));
    await user.click(await screen.findByRole('menuitem', { name: '3 dias' }));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));

    expect(await screen.findByText('Ação desfeita')).toBeVisible();
    expect(await within(list).findByRole('link', { name: 'Helena Prado' })).toBeVisible();
  });

  it('mostra o vazio e o atalho para ligar a cadência', async () => {
    renderToContact();

    expect(await screen.findByText('Ninguém para contatar agora')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Ligar cadência em alguém' })).toHaveAttribute(
      'href',
      '/pessoas',
    );
  });
});
