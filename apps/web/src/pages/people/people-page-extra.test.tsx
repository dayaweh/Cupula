import { render, screen, within } from '@testing-library/react';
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

describe('lista de pessoas: círculos e formulário completo', () => {
  it('abre o diálogo de círculos pela barra da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.click(screen.getByRole('button', { name: 'Círculos' }));

    const dialog = await screen.findByRole('dialog', { name: 'Círculos' });
    expect(within(dialog).getByLabelText('Nome do círculo Família')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Criar círculo' })).toBeVisible();
  });

  it('chega ao formulário completo pela criação rápida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado');
    renderPeople(api);

    await screen.findByRole('link', { name: 'Helena Prado' });
    await user.keyboard('n');
    const quick = await screen.findByRole('dialog', { name: 'Nova pessoa' });
    await user.click(within(quick).getByRole('button', { name: 'Mais campos' }));

    expect(await screen.findByLabelText('Empresa')).toBeVisible();
    const full = screen.getByRole('dialog', { name: 'Nova pessoa' });
    expect(within(full).getByLabelText('Como nos conhecemos')).toBeVisible();
    expect(within(full).getByRole('button', { name: 'Criar pessoa' })).toBeVisible();
  });
});
