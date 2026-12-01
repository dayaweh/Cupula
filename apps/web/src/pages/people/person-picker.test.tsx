import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { PersonRef } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PersonPicker, type PersonPickerProps } from './person-picker.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function Harness(props: Partial<PersonPickerProps>) {
  const [value, setValue] = useState<readonly PersonRef[]>(props.value ?? []);
  return (
    <PersonPicker
      value={value}
      onChange={setValue}
      max={props.max ?? 20}
      {...(props.error === undefined ? {} : { error: props.error })}
      {...(props.help === undefined ? {} : { help: props.help })}
      {...(props.disabled === undefined ? {} : { disabled: props.disabled })}
    />
  );
}

function renderPicker(api: FakeApi, props: Partial<PersonPickerProps> = {}) {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <Harness {...props} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

describe('seletor de pessoas', () => {
  it('busca por nome, escolhe e mostra o chip', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addPerson('Helena Prado', { nickname: 'Lena' });
    api.addPerson('Tomás Alves');
    renderPicker(api);

    expect(screen.getByText('Nenhuma pessoa escolhida.')).toBeVisible();
    await user.type(screen.getByLabelText('Buscar pessoas para adicionar'), 'hel');
    await user.click(await screen.findByRole('button', { name: /Helena Prado/ }));

    const selected = screen.getByRole('list', { name: 'Pessoas escolhidas' });
    expect(within(selected).getByText('Helena Prado')).toBeVisible();
    expect(screen.getByLabelText('Buscar pessoas para adicionar')).toHaveValue('');
  });

  it('remove o chip pelo botão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPicker(api, {
      value: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
    });

    await user.click(screen.getByRole('button', { name: 'Remover Helena Prado' }));
    expect(screen.getByText('Nenhuma pessoa escolhida.')).toBeVisible();
  });

  it('respeita o limite e desabilita a busca', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPicker(api, {
      max: 1,
      value: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
    });

    expect(screen.getByLabelText('Buscar pessoas para adicionar')).toBeDisabled();
    expect(screen.getByText('Limite de 1 pessoas atingido.')).toBeVisible();
  });

  it('não repete quem já foi escolhido e mostra o vazio', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPicker(api, {
      value: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
    });

    await user.type(screen.getByLabelText('Buscar pessoas para adicionar'), 'helena');
    expect(await screen.findByText('Nenhuma pessoa encontrada.')).toBeVisible();
  });

  it('mostra o erro e a ajuda passados pelo formulário', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderPicker(api, { error: 'Escolha uma pessoa.', help: 'Até 20.' });

    expect(screen.getByText('Escolha uma pessoa.')).toBeVisible();
    expect(screen.getByText('Até 20.')).toBeVisible();
  });

  it('abre a pessoa pelo link do chip, mantendo o botão de remover', () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPicker(api, {
      value: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
    });

    expect(screen.getByRole('link', { name: 'Helena Prado' })).toHaveAttribute(
      'href',
      `/pessoas/${helena.id}`,
    );
    expect(screen.getByRole('button', { name: 'Remover Helena Prado' })).toBeVisible();
  });
});
