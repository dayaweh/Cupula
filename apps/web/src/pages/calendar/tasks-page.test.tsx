import type { Tag } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { dateKeyOf } from './task-dialog.tsx';
import { todayKey } from './task-item.tsx';
import { TasksPage } from './tasks-page.tsx';

/*
 * Tela de Tarefas (seções 2.4, 2.8, 2.13, 7.1, 7.2, 7.5 e 7.6) contra a fake-api:
 * as quatro listas, captura rápida, concluir e reabrir com anúncio, edição com
 * prioridade/tags/nota, subtarefas, ordenação, exclusão, o `409` de revisão e os estados
 * vazio e erro. O `today` é o mesmo do app (fuso de São Paulo), para os prazos baterem.
 */

const DAY = 86_400_000;
const TODAY = todayKey(Date.now());

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return dateKeyOf(Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, 12) + days * DAY);
}

const TOMORROW = shiftDay(TODAY, 1);
const YESTERDAY = shiftDay(TODAY, -1);

const TAG: Tag = {
  id: '00000000-0000-7000-8000-0000000000a1',
  name: 'Casa',
  color: null,
  createdAt: 0,
  updatedAt: 0,
};

function renderTasks(api: FakeApi, path = '/calendario/tarefas') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[path]}>
            <TasksPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function todayList(): HTMLElement {
  return screen.getByRole('region', { name: 'Hoje' });
}

describe('tela de tarefas', () => {
  it('mostra as quatro listas, cada uma com as suas tarefas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addTask('Tomar café', { dueDate: TODAY });
    api.addTask('Ligar amanhã', { dueDate: TOMORROW });
    api.addTask('Pagar ontem', { dueDate: YESTERDAY });
    api.addTask('Ideia solta');
    renderTasks(api);

    expect(await within(todayList()).findByRole('button', { name: 'Tomar café' })).toBeVisible();
    expect(within(todayList()).queryByRole('button', { name: 'Ideia solta' })).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Próximos' }));
    expect(
      await within(screen.getByRole('region', { name: 'Próximos' })).findByRole('button', {
        name: 'Ligar amanhã',
      }),
    ).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Atrasadas' }));
    expect(
      await within(screen.getByRole('region', { name: 'Atrasadas' })).findByRole('button', {
        name: 'Pagar ontem',
      }),
    ).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Sem data' }));
    expect(
      await within(screen.getByRole('region', { name: 'Sem data' })).findByRole('button', {
        name: 'Ideia solta',
      }),
    ).toBeVisible();
  });

  it('mostra o vazio curto de cada lista', async () => {
    renderTasks(new FakeApi());

    expect(await screen.findByText('Nada para hoje')).toBeInTheDocument();
    expect(screen.getByText('Aproveite o dia — ou crie uma tarefa acima.')).toBeInTheDocument();
  });

  it('cria pela captura rápida e anuncia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderTasks(api);

    const field = await screen.findByLabelText('Adicionar tarefa');
    await user.type(field, 'Comprar leite');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));

    expect(await within(todayList()).findByRole('button', { name: 'Comprar leite' })).toBeVisible();
    expect(screen.getByText('Tarefa criada: Comprar leite.')).toBeInTheDocument();
    expect(api.callsTo('POST', '/tasks')).toHaveLength(1);
    // O campo limpa depois de criar, pronto para a próxima.
    expect(field).toHaveValue('');
  });

  it('conclui e a tarefa sai de Hoje; reabre pela lista de Concluídas (QA-2-06)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Regar plantas', { dueDate: TODAY });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Regar plantas' }));
    expect(await screen.findByText('Tarefa concluída: Regar plantas.')).toBeInTheDocument();
    // A lista por data só traz abertas, como o servidor: a concluída sai de Hoje.
    await waitFor(() => {
      expect(within(todayList()).queryByRole('button', { name: 'Regar plantas' })).toBeNull();
    });

    await user.click(screen.getByRole('tab', { name: 'Concluídas' }));
    const doneList = await screen.findByRole('region', { name: 'Concluídas' });
    await user.click(
      await within(doneList).findByRole('checkbox', { name: 'Reabrir Regar plantas' }),
    );

    expect(await screen.findByText('Tarefa reaberta: Regar plantas.')).toBeInTheDocument();
    expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(1);
    expect(api.callsTo('POST', `/tasks/${task.id}/reopen`)).toHaveLength(1);
    // Reaberta, ela volta para a lista do dia.
    await user.click(screen.getByRole('tab', { name: 'Hoje' }));
    expect(await within(todayList()).findByRole('button', { name: 'Regar plantas' })).toBeVisible();
  });

  it('isola o título da tarefa com bdi contra spoofing bidi (SEG-2-04)', async () => {
    const rlo = '\u202Egnp.exe';
    const api = new FakeApi();
    api.addTask(rlo, { dueDate: TODAY });
    renderTasks(api);

    const item = await within(todayList()).findByRole('button', { name: rlo });
    expect(item.querySelector('bdi')?.textContent).toBe(rlo);
  });

  it('filtra por tag e por nota (contrato 5.3, QA-2-10)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.tags.push(TAG);
    const page = api.addPage('Casa');
    api.addTask('Comprar pão', { dueDate: TODAY, tagIds: [TAG.id], pageId: page.id });
    api.addTask('Lavar roupa', { dueDate: TODAY });
    renderTasks(api);

    expect(await within(todayList()).findByRole('button', { name: 'Comprar pão' })).toBeVisible();
    expect(within(todayList()).getByRole('button', { name: 'Lavar roupa' })).toBeVisible();

    // Por tag: só a tarefa com a tag fica na lista.
    await user.selectOptions(screen.getByLabelText('Filtrar por tag'), TAG.id);
    await waitFor(() => {
      expect(within(todayList()).queryByRole('button', { name: 'Lavar roupa' })).toBeNull();
    });
    expect(within(todayList()).getByRole('button', { name: 'Comprar pão' })).toBeVisible();

    // Por nota: o seletor busca a nota e o filtro vale junto com a tag.
    await user.click(screen.getByRole('button', { name: 'Todas as notas' }));
    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Casa');
    await user.click(await within(picker).findByRole('button', { name: 'Casa' }));
    expect(await screen.findByRole('button', { name: 'Casa' })).toBeInTheDocument();

    // Limpar filtros devolve a lista inteira.
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(await within(todayList()).findByRole('button', { name: 'Lavar roupa' })).toBeVisible();
    expect(screen.getByLabelText('Filtrar por tag')).toHaveValue('');
  });

  it('o menu da tarefa concluída oferece Reabrir (QA-2-06)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Feita ontem', { dueDate: YESTERDAY, status: 'done' });
    renderTasks(api);

    await user.click(screen.getByRole('tab', { name: 'Concluídas' }));
    const doneList = await screen.findByRole('region', { name: 'Concluídas' });
    await user.click(await within(doneList).findByRole('button', { name: 'Ações de Feita ontem' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Reabrir' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/reopen`)).toHaveLength(1);
    });
    expect(await screen.findByText('Tarefa reaberta: Feita ontem.')).toBeInTheDocument();
  });

  it('tarefa recorrente rola depois de concluir', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addTask('Revisar o caixa', { dueDate: TODAY, rrule: 'FREQ=DAILY' });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Revisar o caixa' }));
    expect(await screen.findByText(/Tarefa concluída: Revisar o caixa\. Próxima em/)).toBeVisible();
    // Continua aberta: o checkbox segue oferecendo concluir a próxima ocorrência.
    expect(screen.getByRole('checkbox', { name: 'Concluir Revisar o caixa' })).toBeVisible();
  });

  it('edita prioridade, tags e mostra a nota ligada', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.tags.push(TAG);
    const page = api.addPage('Lista de compras');
    const task = api.addTask('Comprar pão', {
      dueDate: TODAY,
      pageId: page.id,
      tagIds: [TAG.id],
      priority: 'low',
    });
    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Comprar pão' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    expect(await within(dialog).findByRole('button', { name: 'Casa' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(dialog).getByRole('button', { name: 'Abrir nota' })).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'high');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/tasks/${task.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/tasks/${task.id}`)[0]?.body).toMatchObject({
      baseRevision: 1,
      priority: 'high',
      tagIds: [TAG.id],
    });
    expect(await within(todayList()).findByText('Alta')).toBeInTheDocument();
    expect(
      await within(todayList()).findByRole('link', { name: 'Abrir nota' }),
    ).toBeInTheDocument();
  });

  it('abre a tarefa do link ?tarefa=<id> e fecha sem reabrir', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    // Tarefa de amanhã: não está na lista de Hoje, mas o link abre o diálogo mesmo assim.
    const task = api.addTask('Pagar conta', { dueDate: TOMORROW });
    renderTasks(api, `/calendario/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    expect(within(dialog).getByLabelText('Título')).toHaveValue('Pagar conta');

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar tarefa' })).not.toBeInTheDocument();
    });
  });

  it('lista, cria e conclui subtarefas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const parent = api.addTask('Preparar viagem', { dueDate: TODAY });
    api.addTask('Passagens', { dueDate: TODAY, parentId: parent.id });
    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Preparar viagem' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    expect(await within(dialog).findByText('Passagens')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Nova subtarefa'), 'Hotel');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar subtarefa' }));
    expect(await within(dialog).findByText('Hotel')).toBeInTheDocument();
    expect(api.callsTo('POST', '/tasks').at(-1)?.body).toMatchObject({
      title: 'Hotel',
      parentId: parent.id,
    });

    await user.click(within(dialog).getByRole('checkbox', { name: 'Concluir Passagens' }));
    expect(
      await within(dialog).findByRole('checkbox', { name: 'Reabrir Passagens' }),
    ).toBeInTheDocument();
  });

  it('ordena pelo menu do item, sem depender de arrastar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const first = api.addTask('Primeira tarefa', { dueDate: TODAY });
    const second = api.addTask('Segunda tarefa', { dueDate: TODAY });
    renderTasks(api);

    const list = todayList();
    expect(await within(list).findByRole('button', { name: 'Primeira tarefa' })).toBeVisible();

    await user.click(within(list).getByRole('button', { name: 'Ações de Segunda tarefa' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para cima' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${second.id}/move`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/tasks/${second.id}/move`)[0]?.body).toMatchObject({
      beforeId: first.id,
    });
    await waitFor(() => {
      const items = within(todayList()).getAllByRole('listitem');
      expect(items[0]).toHaveTextContent('Segunda tarefa');
    });
  });

  it('exclui com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Descartar caixa', { dueDate: TODAY });
    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Ações de Descartar caixa' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Excluir tarefa' }));

    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir esta tarefa?' });
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Descartar caixa' })).not.toBeInTheDocument();
    });
    expect(api.callsTo('DELETE', `/tasks/${task.id}`)).toHaveLength(1);
    expect(screen.getByText('Tarefa excluída: Descartar caixa.')).toBeInTheDocument();
  });

  it('resolve o 409 de revisão mantendo a minha versão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Revisar contrato', { dueDate: TODAY });
    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Revisar contrato' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await within(dialog).findByDisplayValue('Revisar contrato');

    // Outra aba salvou primeiro: a revisão do servidor sobe e o PATCH fica velho.
    const record = api.tasks.find((item) => item.id === task.id);
    if (record === undefined) throw new Error('Tarefa do teste não encontrada no fake.');
    record.revision += 1;

    await user.type(within(dialog).getByLabelText('Título'), ' 2');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const bar = await within(dialog).findByRole('alert', { name: 'A tarefa mudou em outra aba' });
    expect(bar).toHaveAttribute('data-current-revision', '2');

    await user.click(within(bar).getByRole('button', { name: 'Manter a minha' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar tarefa' })).not.toBeInTheDocument();
    });
    expect(api.tasks.find((item) => item.id === task.id)?.title).toBe('Revisar contrato 2');
    expect(await screen.findByText('Tarefa salva: Revisar contrato 2.')).toBeVisible();
  });

  it('resolve o 409 de revisão usando a versão do servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const task = api.addTask('Relatório', { dueDate: TODAY });
    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Relatório' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await within(dialog).findByDisplayValue('Relatório');

    const record = api.tasks.find((item) => item.id === task.id);
    if (record === undefined) throw new Error('Tarefa do teste não encontrada no fake.');
    record.revision += 1;
    record.title = 'Relatório do servidor';

    await user.type(within(dialog).getByLabelText('Título'), ' meu');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const bar = await within(dialog).findByRole('alert', { name: 'A tarefa mudou em outra aba' });
    await user.click(within(bar).getByRole('button', { name: 'Usar a do servidor' }));

    await waitFor(() => {
      expect(
        within(screen.getByRole('dialog', { name: 'Editar tarefa' })).getByLabelText('Título'),
      ).toHaveValue('Relatório do servidor');
    });
    expect(
      screen.queryByRole('alert', { name: 'A tarefa mudou em outra aba' }),
    ).not.toBeInTheDocument();
  });

  it('mostra o erro com "tentar de novo" e recarrega', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addTask('Depois do erro', { dueDate: TODAY });
    api.force('GET /tasks', 500, 'internal_error');
    renderTasks(api);

    expect(await screen.findByText('Não deu para carregar as tarefas')).toBeInTheDocument();

    api.forced.clear();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await within(todayList()).findByRole('button', { name: 'Depois do erro' }),
    ).toBeVisible();
  });
});
