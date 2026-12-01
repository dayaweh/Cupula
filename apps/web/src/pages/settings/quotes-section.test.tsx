import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

function addQuote(api: FakeApi, text: string, author: string | null) {
  const id = api.id();
  api.quotes.push({ id, text, author, position: api.quotes.length, deletedAt: null });
  return id;
}

describe('Ajustes: frases (2.14)', () => {
  it('liga e desliga as frases embutidas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    const toggle = within(card).getByRole('switch', { name: 'Frases embutidas' });
    expect(toggle).toBeChecked();
    await user.click(toggle);

    await waitFor(() => {
      expect(api.settings.quotes.builtIn).toBe(false);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({ quotes: { builtIn: false } });
  });

  it('prende o texto da frase na largura do cartão', async () => {
    const api = new FakeApi();
    addQuote(api, 'Uma frase longa o bastante para não caber em 360 px de largura.', 'Ana');
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    const text = await within(card).findByText(
      'Uma frase longa o bastante para não caber em 360 px de largura.',
    );
    const cell = text.parentElement;
    if (cell === null) throw new Error('sem a célula do texto da frase');
    expect(cell.classList.contains('w-0')).toBe(true);
    expect(cell.classList.contains('min-w-0')).toBe(true);
  });

  it('cria uma frase própria com autor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    await user.type(within(card).getByLabelText('Frase'), 'Tudo vale a pena.');
    await user.type(within(card).getByLabelText('Autor'), 'Fernando Pessoa');
    await user.click(within(card).getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => {
      expect(api.quotes).toHaveLength(1);
    });
    expect(api.quotes[0]).toMatchObject({
      text: 'Tudo vale a pena.',
      author: 'Fernando Pessoa',
      position: 0,
    });
    expect(await within(card).findByText('Tudo vale a pena.')).toBeInTheDocument();
    expect(await screen.findByText('Frase adicionada')).toBeInTheDocument();
  });

  it('edita uma frase própria', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const id = addQuote(api, 'Frase antiga', null);
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    await user.click(await within(card).findByRole('button', { name: 'Editar a frase 1' }));
    const text = within(card).getByLabelText('Frase');
    await user.clear(text);
    await user.type(text, 'Frase nova');
    await user.click(within(card).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/quotes/${id}`)).toHaveLength(1);
    });
    expect(api.quotes[0]?.text).toBe('Frase nova');
  });

  it('exclui uma frase própria', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const id = addQuote(api, 'Frase para apagar', 'Alguém');
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    await user.click(await within(card).findByRole('button', { name: 'Excluir a frase 1' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/quotes/${id}`)).toHaveLength(1);
    });
    expect(api.quotes[0]?.deletedAt).not.toBeNull();
  });

  it('reordena as frases próprias', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const first = addQuote(api, 'Primeira', null);
    const second = addQuote(api, 'Segunda', null);
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    await user.click(
      await within(card).findByRole('button', { name: 'Mover a frase 2 para cima' }),
    );

    await waitFor(() => {
      expect(api.callsTo('PUT', '/quotes/order')).toHaveLength(1);
    });
    expect(api.callsTo('PUT', '/quotes/order')[0]?.body).toEqual({ ids: [second, first] });
    expect(api.quotes.find((item) => item.id === second)?.position).toBe(0);
  });

  it('mostra o vazio quando não há frase própria', async () => {
    const api = new FakeApi();
    renderApp('/configuracoes/frases', { api });

    const card = await screen.findByRole('group', { name: 'Frases' });
    expect(within(card).getByText('Nenhuma frase sua ainda')).toBeInTheDocument();
  });
});
