import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamCardMenu } from './dream-card-menu.tsx';

function setup(api = new FakeApi()) {
  api.install();
  const dream = api.addDream('Casa de pedra', {
    horizon: { kind: 'year', year: 2027 },
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <DreamCardMenu dream={dream} label="Ações de Casa de pedra" />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, dream };
}

describe('menu único do cartão de sonho', () => {
  it('oferece abrir, transformar, ligar, pôr no quadro, copiar, realizar e apagar', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(screen.getByRole('button', { name: 'Ações de Casa de pedra' }));
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Abrir',
      'Transformar em…',
      'Ligar a…',
      'Pôr no quadro…',
      'Copiar para…',
      'Marcar como realizado',
      'Apagar',
    ]);
  });

  it('abre os diálogos de transformar, ligar, pôr no quadro, copiar e realizar', async () => {
    const user = userEvent.setup();
    setup();

    const open = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Ações de Casa de pedra' }));
      await user.click(await screen.findByRole('menuitem', { name }));
    };

    await open('Transformar em…');
    expect(await screen.findByRole('dialog', { name: 'Transformar em…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await open('Ligar a…');
    expect(await screen.findByRole('dialog', { name: 'Ligar a…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await open('Pôr no quadro…');
    expect(await screen.findByRole('dialog', { name: 'Pôr no quadro' })).toBeVisible();
    await user.keyboard('{Escape}');

    await open('Copiar para…');
    expect(await screen.findByRole('dialog', { name: 'Copiar para…' })).toBeVisible();
    await user.keyboard('{Escape}');

    await open('Marcar como realizado');
    expect(await screen.findByRole('dialog', { name: 'Marcar como realizado' })).toBeVisible();
    await user.keyboard('{Escape}');

    await open('Apagar');
    expect(await screen.findByRole('alertdialog')).toBeVisible();
  });

  it('abre o sonho pelo item Abrir', async () => {
    const user = userEvent.setup();
    const { dream } = setup();

    await user.click(screen.getByRole('button', { name: 'Ações de Casa de pedra' }));
    expect(await screen.findByRole('menuitem', { name: 'Abrir' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${dream.id}`,
    );
  });
});
