import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { shiftDay, todayDayKey } from './people-format.ts';
import { PersonPage } from './person-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderPerson(api = new FakeApi(), path = '/pessoas/x') {
  api.install();
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/pessoas/:personId" element={<PersonPage />} />
        </Routes>
        <LocationProbe />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, ...view };
}

function mentionDoc(api: FakeApi, personId: string) {
  return {
    type: 'doc' as const,
    attrs: { version: 1 as const },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [{ type: 'personMention', attrs: { personId, name: 'Helena Prado' } }],
      },
    ],
  } as unknown as EditorDoc;
}

describe('detalhe da pessoa', () => {
  it('mostra cabeçalho, círculos, aniversário e cadência', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const familia = api.addCircle('Família', { palette: 'magenta' });
    const helena = api.addPerson('Helena Prado', {
      nickname: 'Lena',
      company: 'Ateliê Prado',
      role: 'Arquiteta',
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
      circleIds: [familia.id],
      contactEveryDays: 30,
      cadenceStartedDay: todayDayKey(),
    });
    renderPerson(api, `/pessoas/${helena.id}`);

    expect(await screen.findByRole('heading', { name: 'Helena Prado' })).toBeVisible();
    expect(screen.getByText('Lena')).toBeVisible();
    expect(screen.getByText('Ateliê Prado · Arquiteta')).toBeVisible();
    expect(screen.getByText('Família')).toBeVisible();
    expect(screen.getByText('Aniversário 12/11 de 1992')).toBeVisible();
    expect(screen.getByText('Falar a cada 30 dias')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Visão geral' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('troca de aba pela query ?aba= e grava a aba na URL', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', { birthMonth: 11, birthDay: 12 });
    api.addPersonInteraction(helena.id, {
      kind: 'call',
      occurredOn: shiftDay(todayDayKey(), -2),
      summary: 'Ligação sobre a mudança',
    });
    renderPerson(api, `/pessoas/${helena.id}`);

    await screen.findByRole('heading', { name: 'Helena Prado' });
    await user.click(screen.getByRole('tab', { name: 'Interações' }));

    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('aba=interacoes');
    });
    expect(await screen.findByText('Ligação sobre a mudança')).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Interações' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('abre direto na aba pedida pela URL', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', { birthMonth: 11, birthDay: 12 });
    renderPerson(api, `/pessoas/${helena.id}?aba=datas`);

    expect(await screen.findByRole('tab', { name: 'Datas' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(await screen.findByRole('heading', { name: 'Aniversário' })).toBeVisible();
  });

  it('registra “falei com ela” pela barra de ações', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPerson(api, `/pessoas/${helena.id}`);

    await screen.findByRole('heading', { name: 'Helena Prado' });
    await user.click(screen.getByRole('button', { name: 'Falei com ela, Helena Prado' }));

    expect((await screen.findAllByText('Falei com Helena Prado')).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', `/people/${helena.id}/contact`)).toHaveLength(1);
  });

  it('adia o contato por 3 dias pela barra de ações', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 7,
      cadenceStartedDay: shiftDay(todayDayKey(), -30),
    });
    renderPerson(api, `/pessoas/${helena.id}`);

    await screen.findByRole('heading', { name: 'Helena Prado' });
    await user.click(screen.getByRole('button', { name: 'Adiar contato com Helena Prado' }));
    await user.click(await screen.findByRole('menuitem', { name: '3 dias' }));

    expect((await screen.findAllByText('Contato com Helena Prado adiado')).length).toBeGreaterThan(
      0,
    );
    expect(api.callsTo('POST', `/people/${helena.id}/snooze`)[0]?.body).toEqual({ days: 3 });
  });

  it('abre o formulário de edição', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPerson(api, `/pessoas/${helena.id}`);

    await screen.findByRole('heading', { name: 'Helena Prado' });
    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect(await screen.findByRole('dialog', { name: 'Editar pessoa' })).toBeVisible();
    expect(within(screen.getByRole('dialog')).getByLabelText('Nome')).toHaveValue('Helena Prado');
  });

  it('abre a edição pelo endereço ?editar=1', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPerson(api, `/pessoas/${helena.id}?editar=1`);

    expect(await screen.findByRole('dialog', { name: 'Editar pessoa' })).toBeVisible();
    expect(await screen.findByLabelText('Nome')).toHaveValue('Helena Prado');
  });

  it('mostra o impacto antes de apagar a pessoa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    api.addPersonInteraction(helena.id, { summary: 'Conversa' });
    api.addCalendar('Pessoal');
    api.addEvent({ title: 'Almoço', personIds: [helena.id] });
    api.addTask('Levar bolo', { personIds: [helena.id] });
    api.addPage('Helena', { doc: mentionDoc(api, helena.id) });
    renderPerson(api, `/pessoas/${helena.id}`);

    await screen.findByRole('heading', { name: 'Helena Prado' });
    await user.click(screen.getByRole('button', { name: 'Apagar pessoa' }));

    const dialog = await screen.findByRole('alertdialog', { name: 'Apagar Helena Prado?' });
    expect(await within(dialog).findByText('1 menção em 1 nota vira texto simples.')).toBeVisible();
    expect(within(dialog).getByText('1 evento será desvinculado.')).toBeVisible();
    expect(within(dialog).getByText('1 tarefa será desvinculada.')).toBeVisible();
    expect(within(dialog).getByText('1 interação será apagada.')).toBeVisible();
    expect(within(dialog).getByText('A nota ligada continua, sem vínculo.')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Apagar pessoa' }));
    await waitFor(() => {
      expect(api.callsTo('DELETE', `/people/${helena.id}`)).toHaveLength(1);
    });

    await waitFor(() => {
      expect(document.body).not.toHaveStyle({ pointerEvents: 'none' });
    });
    await user.click(await screen.findByText('Desfazer'));
    await waitFor(() => {
      expect(api.people.find((item) => item.id === helena.id)?.deletedAt).toBeNull();
    });
  });
});
