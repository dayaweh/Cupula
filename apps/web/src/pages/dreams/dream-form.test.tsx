import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { DreamForm } from './dream-form.tsx';

function renderForm(api = new FakeApi(), props: { dreamId?: string; boardId?: string } = {}) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={['/sonhos/todos']}>
        <DreamForm open onOpenChange={() => undefined} {...props} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seedOptions(api: FakeApi) {
  const lar = api.addLifeArea('Lar');
  const casa = api.addCupola('Casa');
  const tag = {
    id: api.id(),
    name: 'mar',
    color: null,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.tags.push(tag);
  return { lar, casa, tag };
}

describe('formulário de sonho', () => {
  it('cria o sonho com título, frase, horizonte de ano, área, tag e cúpula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const options = seedOptions(api);
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.type(within(dialog).getByLabelText('Título'), 'Casa de pedra com vista para o mar');
    await user.type(
      within(dialog).getByLabelText('Por que eu quero isso'),
      'Acordar com o mar ao fundo.',
    );
    await user.selectOptions(within(dialog).getByLabelText('Horizonte'), 'year');
    const year = within(dialog).getByLabelText('Ano');
    await user.clear(year);
    await user.type(year, '2027');
    await user.selectOptions(within(dialog).getByLabelText('Área da vida'), options.lar.id);
    await user.selectOptions(within(dialog).getByLabelText('Cúpula'), options.casa.id);
    await user.click(within(dialog).getByRole('checkbox', { name: 'mar' }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams').length).toBe(1);
    });
    const body = api.callsTo('POST', '/dreams')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo.',
      cupolaId: options.casa.id,
      lifeAreaId: options.lar.id,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [options.tag.id],
    });
    expect(await screen.findByText('Sonho criado')).toBeVisible();
  });

  it('criar sonho dentro de um quadro de cúpula usa e trava o escopo do quadro', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const cupola = api.addCupola('Casa');
    const board = api.addDreamBoard('Casa', { cupolaId: cupola.id });
    renderForm(api, { boardId: board.id });

    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    const scope = await within(dialog).findByLabelText('Cúpula');
    expect(scope).toBeDisabled();
    await waitFor(() => {
      expect(scope).toHaveValue(cupola.id);
    });

    await user.type(within(dialog).getByLabelText('Título'), 'Casa de pedra');
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/dreams').length).toBe(1);
    });
    const body = api.callsTo('POST', '/dreams')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ title: 'Casa de pedra', boardId: board.id, cupolaId: cupola.id });
  });

  it('exige o título e um ano válido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));
    expect(within(dialog).getByText('Escreva o título do sonho.')).toBeVisible();
    expect(api.callsTo('POST', '/dreams').length).toBe(0);

    await user.type(within(dialog).getByLabelText('Título'), 'Casa de pedra com vista para o mar');
    await user.selectOptions(within(dialog).getByLabelText('Horizonte'), 'year');
    const year = within(dialog).getByLabelText('Ano');
    await user.clear(year);
    await user.type(year, '1999');
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));
    expect(within(dialog).getByText('Informe um ano entre 2000 e 2200.')).toBeVisible();
    expect(api.callsTo('POST', '/dreams').length).toBe(0);
  });

  it('troca o horizonte para "algum dia" e para data', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.selectOptions(within(dialog).getByLabelText('Horizonte'), 'year');
    expect(within(dialog).getByLabelText('Ano')).toBeVisible();
    await user.selectOptions(within(dialog).getByLabelText('Horizonte'), 'someday');
    expect(within(dialog).queryByLabelText('Ano')).toBeNull();
    expect(within(dialog).queryByLabelText('Dia')).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText('Horizonte'), 'date');
    expect(within(dialog).getByLabelText('Dia')).toBeVisible();
  });

  it('edita o sonho carregado e manda a revisão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const options = seedOptions(api);
    const dream = api.addDream('Casa de pedra', {
      phrase: 'Acordar com o mar ao fundo.',
      lifeAreaId: options.lar.id,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [options.tag.id],
    });
    renderForm(api, { dreamId: dream.id });

    const dialog = await screen.findByRole('dialog', { name: 'Editar sonho' });
    const title = await within(dialog).findByLabelText('Título');
    expect(title).toHaveValue('Casa de pedra');
    await user.clear(title);
    await user.type(title, 'Casa de pedra com vista para o mar');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/dreams/${dream.id}`).length).toBe(1);
    });
    const body = api.callsTo('PATCH', `/dreams/${dream.id}`)[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      baseRevision: dream.revision,
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo.',
      horizon: { kind: 'year', year: 2027 },
      tagIds: [options.tag.id],
    });
    expect(await screen.findByText('Sonho salvo')).toBeVisible();
  });

  it('mostra erro ao salvar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('POST /dreams', 400, 'validation_error', 'Sonho inválido.');
    renderForm(api);

    const dialog = await screen.findByRole('dialog', { name: 'Novo sonho' });
    await user.type(within(dialog).getByLabelText('Título'), 'Casa de pedra com vista para o mar');
    await user.click(within(dialog).getByRole('button', { name: 'Criar sonho' }));

    expect(await screen.findByText('Não foi possível salvar o sonho')).toBeVisible();
  });
});
