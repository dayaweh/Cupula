import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { zonedParts } from '@cupula/i18n';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { BirthdaysPage } from './birthdays-page.tsx';

function currentMonth(): number {
  return zonedParts(Date.now()).month;
}

function currentYear(): number {
  return zonedParts(Date.now()).year;
}

function renderBirthdays(api = new FakeApi()) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/pessoas/aniversarios']}>
        <BirthdaysPage />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

describe('visão Aniversários', () => {
  it('mostra dia, nome, idade e faltam N dias no mês corrente', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    const month = currentMonth();
    const day = zonedParts(Date.now()).day;
    const helena = api.addPerson('Helena Prado', {
      birthMonth: month,
      birthDay: day,
      birthYear: currentYear() - 34,
    });
    api.addPerson('Tomás Alves', { birthMonth: month, birthDay: day, birthYear: null });
    renderBirthdays(api);

    const section = await screen.findByRole('region', { name: 'Aniversários' });
    const link = await within(section).findByRole('link', { name: 'Helena Prado' });
    expect(link).toHaveAttribute('href', `/pessoas/${helena.id}?aba=datas`);
    expect(within(section).getByText('Faz 34 anos')).toBeVisible();
    expect(within(section).getByText('Sem ano')).toBeVisible();
    expect(within(section).getAllByText('É hoje').length).toBeGreaterThan(0);
    expect(within(section).getByText('2 aniversários')).toBeVisible();
  });

  it('troca o mês e mostra o vazio do mês', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    api.addPerson('Helena Prado', { birthMonth: 2, birthDay: 12, birthYear: 1992 });
    api.addPerson('Marina Costa', { birthMonth: 2, birthDay: 3, birthYear: null });
    renderBirthdays(api);

    await screen.findByRole('region', { name: 'Aniversários' });
    await user.selectOptions(screen.getByLabelText('Mês'), '2');

    expect(await screen.findByRole('link', { name: 'Helena Prado' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Marina Costa' })).toBeVisible();
    expect(screen.getByText('2 aniversários')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Mês'), '4');
    expect(await screen.findByText('Nenhum aniversário em abril.')).toBeVisible();
  });
});
