import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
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

function mentionDoc(api: FakeApi, personId: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [{ type: 'personMention', attrs: { personId, name: 'Helena Prado' } }],
      },
    ],
  } as unknown as EditorDoc;
}

describe('visão geral da pessoa', () => {
  it('mostra e-mails, telefones e redes com rótulo e link seguro', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', {
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '+55 11 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      metWhere: 'Faculdade de arquitetura',
    });
    renderPerson(api, `/pessoas/${helena.id}`);

    expect(await screen.findByText('helena@exemplo.com')).toBeVisible();
    expect(screen.getByText('+55 11 98765-4321')).toBeVisible();
    const link = screen.getByRole('link', { name: 'https://instagram.com/helena' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(screen.getByText('Faculdade de arquitetura')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copiar helena@exemplo.com' })).toBeVisible();
  });

  it('mostra o prazo futuro da cadência sem dizer que vence hoje', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 30,
      cadenceStartedDay: todayDayKey(),
    });
    renderPerson(api, `/pessoas/${helena.id}`);

    const dueLabels = await screen.findAllByText('Vence em 30 dias');
    expect(dueLabels.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('Vence hoje')).toBeNull();
  });

  it('mostra tarefas e eventos ligados com destino e contadores', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addCalendar('Pessoal');
    const helena = api.addPerson('Helena Prado');
    const task = api.addTask('Levar bolo', { personIds: [helena.id] });
    const event = api.addEvent({
      title: 'Almoço de domingo',
      startAt: FIXED_NOW + 86_400_000,
      endAt: FIXED_NOW + 90_000_000,
      personIds: [helena.id],
    });
    renderPerson(api, `/pessoas/${helena.id}?aba=visao`);

    const taskLink = await screen.findByRole('link', { name: 'Levar bolo' });
    expect(taskLink).toHaveAttribute('href', `/calendario/tarefas?tarefa=${task.id}`);
    const eventLink = await screen.findByRole('link', { name: 'Almoço de domingo' });
    expect(eventLink).toHaveAttribute('href', `/calendario?evento=${event.id}`);
    expect(
      screen.getByText('0 interações · 0 menções · 0 notas · 1 evento · 1 tarefa'),
    ).toBeVisible();
  });

  it('abre a nota ligada e desvincula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const page = api.addPage('Helena');
    const helena = api.addPerson('Helena Prado', { pageId: page.id });
    renderPerson(api, `/pessoas/${helena.id}`);

    const open = await screen.findByRole('link', { name: 'Abrir nota' });
    expect(open).toHaveAttribute('href', `/anotacoes/${page.id}`);
    await user.click(screen.getByRole('button', { name: 'Desvincular' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/people/${helena.id}/note`)[0]?.body).toEqual({
        pageId: null,
        baseRevision: 1,
      });
    });
    expect(await screen.findByText('Nenhuma nota ligada ainda.')).toBeVisible();
  });

  it('cria a nota e liga à pessoa', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    renderPerson(api, `/pessoas/${helena.id}`);

    await user.click(await screen.findByRole('button', { name: 'Criar nota' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/pages')).toHaveLength(1);
      expect(api.callsTo('PUT', `/people/${helena.id}/note`)).toHaveLength(1);
    });
    expect(await screen.findByRole('link', { name: 'Abrir nota' })).toBeVisible();
  });

  it('lista as menções e a nota ligada na aba Notas e menções', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const helena = api.addPerson('Helena Prado');
    const page = api.addPage('Diário de Helena', { doc: mentionDoc(api, helena.id) });
    api.addPersonInteraction(helena.id, {
      occurredOn: shiftDay(todayDayKey(), -1),
      summary: 'Conversa',
    });
    renderPerson(api, `/pessoas/${helena.id}?aba=notas`);

    expect(await screen.findByRole('link', { name: 'Abrir Diário de Helena' })).toHaveAttribute(
      'href',
      `/anotacoes/${page.id}`,
    );
    expect(screen.getByText('Nenhuma nota ligada ainda.')).toBeVisible();
  });
});
