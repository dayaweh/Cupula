import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { BirthdaysPage } from './birthdays-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function currentMonth(now: number): number {
  return new Date(now).getUTCMonth() + 1;
}

function currentYear(now: number): number {
  return new Date(now).getUTCFullYear();
}

function currentDay(now: number): number {
  return new Date(now).getUTCDate();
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
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mostra dia, nome, idade e faltam N dias no mês corrente', async () => {
    const fixedNow = Date.UTC(2026, 10, 21, 15, 0);
    vi.spyOn(Date, 'now').mockReturnValue(fixedNow);
    const api = new FakeApi();
    api.now = fixedNow;
    const month = currentMonth(fixedNow);
    const day = currentDay(fixedNow);
    const helena = api.addPerson('Helena Prado', {
      birthMonth: month,
      birthDay: day,
      birthYear: currentYear(fixedNow) - 34,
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
    api.now = FIXED_NOW;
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
