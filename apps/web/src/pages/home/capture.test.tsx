import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { todayClock } from './today-agenda.tsx';

/*
 * Captura rápida da Início (contrato da fase 2, seção 2.14 e teste de integração I7).
 *
 * O destino padrão continua sendo a Caixa de Entrada das Anotações; "Tarefa" cria a tarefa
 * pela rota própria (`POST /tasks`) e o prazo de hoje é escolha explícita. Nada de linguagem
 * natural nesta fase.
 */

const CLOCK = todayClock(Date.now(), 'America/Sao_Paulo');

function captureForm(): HTMLElement {
  return screen.getByRole('form', { name: 'Captura rápida' });
}

describe('captura rápida da Início', () => {
  it('destino tarefa cria a tarefa e ela aparece na lista (I7)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/', { api });

    const form = captureForm();
    await user.type(within(form).getByLabelText('Captura rápida'), 'Comprar café');
    await user.selectOptions(within(form).getByLabelText('Guardar em'), 'task');
    await user.click(within(form).getByLabelText('Para hoje'));
    await user.click(within(form).getByRole('button', { name: 'Guardar' }));

    const calls = api.callsTo('POST', '/tasks');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0]?.rawBody ?? '{}')).toEqual({
      title: 'Comprar café',
      dueDate: CLOCK.day,
    });

    const tasks = screen.getByRole('region', { name: 'Tarefas e rotinas do dia' });
    expect(await within(tasks).findByRole('button', { name: 'Comprar café' })).toBeInTheDocument();
  });

  it('sem escolher hoje, a tarefa nasce sem prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/', { api });

    const form = captureForm();
    await user.type(within(form).getByLabelText('Captura rápida'), 'Ideia solta');
    await user.selectOptions(within(form).getByLabelText('Guardar em'), 'task');
    await user.click(within(form).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks')).toHaveLength(1);
    });
    expect(JSON.parse(api.callsTo('POST', '/tasks')[0]?.rawBody ?? '{}')).toEqual({
      title: 'Ideia solta',
    });
  });

  it('o destino padrão guarda a nota na Caixa de Entrada (2.14)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/', { api });

    const form = captureForm();
    await user.type(within(form).getByLabelText('Captura rápida'), 'Ler depois');
    await user.click(within(form).getByRole('button', { name: 'Guardar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/pages')).toHaveLength(1);
    });
    expect(JSON.parse(api.callsTo('POST', '/pages')[0]?.rawBody ?? '{}')).toEqual({
      title: 'Ler depois',
      inbox: true,
    });
    expect(api.callsTo('POST', '/tasks')).toHaveLength(0);
  });

  it('texto vazio não envia nada', () => {
    const api = new FakeApi();
    renderApp('/', { api });

    const form = captureForm();
    expect(within(form).getByRole('button', { name: 'Guardar' })).toBeDisabled();
    expect(api.callsTo('POST', '/pages')).toHaveLength(0);
  });
});
