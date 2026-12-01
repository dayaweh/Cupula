import type { LifeArea } from '@cupula/contracts';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { ProjectsTasksPage } from './tasks.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function todayDay(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}

function renderTasks(api: FakeApi, entry = '/projetos/tarefas') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <ProjectsTasksPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function lifeArea(api: FakeApi, name: string): LifeArea {
  const area: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position: api.lifeAreas.length,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(area);
  return area;
}

function statusOf(api: FakeApi, cupolaId: string, kind: string) {
  const status = api.projectStatuses.find(
    (item) => item.cupolaId === cupolaId && item.kind === kind,
  );
  if (status === undefined) throw new Error(`Status ${kind} ausente no fake.`);
  return status;
}

describe('visão de tarefas', () => {
  it('agrupa por projeto com "Avulsas" no fim, sem tabela', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Lavar a louça');

    renderTasks(api);

    const reformaGroup = await screen.findByRole('region', { name: 'Reforma da cozinha' });
    expect(within(reformaGroup).getByText('Comprar piso')).toBeVisible();

    const avulsas = screen.getByRole('region', { name: 'Avulsas' });
    expect(within(avulsas).getByText('Lavar a louça')).toBeVisible();
    expect(within(avulsas).queryByText('Comprar piso')).toBeNull();

    expect(screen.queryByRole('table')).toBeNull();
    expect(document.querySelector('[data-area="projects"]')).not.toBeNull();
  });

  it('filtra pelo tipo do status do projeto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const active = statusOf(api, casa.id, 'active');
    const done = statusOf(api, casa.id, 'done');
    const emAndamento = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      statusId: active.id,
    });
    const concluido = api.addProject('Mudança feita', {
      cupolaId: casa.id,
      statusId: done.id,
    });
    api.addTask('Comprar piso', { projectId: emAndamento.id });
    api.addTask('Guardar caixas', { projectId: concluido.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    await user.selectOptions(await screen.findByLabelText('Tipo de status'), 'done');

    expect(await screen.findByRole('region', { name: 'Mudança feita' })).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Reforma da cozinha' })).toBeNull();
    });
  });

  it('filtra pela área da vida de quem vê e pelo prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const casaArea = lifeArea(api, 'Casa');
    const trabalho = lifeArea(api, 'Trabalho');
    const reforma = api.addProject('Reforma da cozinha', {
      cupolaId: casa.id,
      lifeAreaId: casaArea.id,
    });
    const curso = api.addProject('Curso de desenho', {
      cupolaId: casa.id,
      lifeAreaId: trabalho.id,
      dueDay: shiftDay(todayDay(api.now), -2),
    });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Fazer exercício', {
      projectId: curso.id,
      dueDate: shiftDay(todayDay(api.now), -1),
    });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Curso de desenho' });
    await user.selectOptions(
      await screen.findByLabelText('Área'),
      screen.getByRole('option', { name: 'Trabalho' }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Reforma da cozinha' })).toBeNull();
    });
    expect(screen.getByRole('region', { name: 'Curso de desenho' })).toBeVisible();

    await user.click(await screen.findByRole('button', { name: 'Limpar filtros' }));
    await user.selectOptions(await screen.findByLabelText('Prazo'), 'overdue');
    expect(await screen.findByText('Fazer exercício')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Comprar piso')).toBeNull();
    });
  });

  it('filtra por projeto', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const viagem = api.addProject('Viagem de férias', { cupolaId: casa.id });
    api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Reservar hotel', { projectId: viagem.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    const filters = screen.getByRole('form', { name: 'Filtros de tarefas' });
    await user.selectOptions(
      within(filters).getByLabelText('Projeto'),
      within(filters).getByRole('option', { name: 'Viagem de férias' }),
    );

    expect(await screen.findByText('Reservar hotel')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByText('Comprar piso')).toBeNull();
    });
  });

  it('carrega a próxima página por cursor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    for (let index = 1; index <= 55; index += 1) {
      api.addTask(`Tarefa ${String(index).padStart(2, '0')}`, { projectId: reforma.id });
    }

    renderTasks(api);

    expect(await screen.findByText('Tarefa 01')).toBeVisible();
    expect(screen.queryByText('Tarefa 55')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('Tarefa 55')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull();
    });
  });

  it('conclui a tarefa ali mesmo e mantém o grupo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });

    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Comprar piso' }));
    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(api.tasks.find((item) => item.id === task.id)?.status).toBe('done');
    });
    expect(await screen.findByRole('checkbox', { name: 'Reabrir Comprar piso' })).toBeChecked();
    expect(screen.getByRole('region', { name: 'Reforma da cozinha' })).toBeVisible();
  });

  it('cria tarefa inline no projeto escolhido', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });

    renderTasks(api);

    const quick = await screen.findByRole('form', { name: 'Nova tarefa' });
    await user.type(within(quick).getByLabelText('Nova tarefa'), 'Comprar piso');
    await user.selectOptions(
      within(quick).getByLabelText('Projeto da tarefa'),
      within(quick).getByRole('option', { name: 'Reforma da cozinha' }),
    );
    await user.click(within(quick).getByRole('button', { name: 'Adicionar tarefa' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks')[0]?.body).toMatchObject({
        title: 'Comprar piso',
        projectId: reforma.id,
      });
    });
    expect(await screen.findByRole('region', { name: 'Reforma da cozinha' })).toBeVisible();
    expect(await screen.findByText('Comprar piso')).toBeVisible();
    expect(await screen.findByText('Tarefa criada: Comprar piso.')).toBeVisible();
    expect(within(quick).getByLabelText('Nova tarefa')).toHaveValue('');
  });

  it('destaca a tarefa do link ?tarefa=<id>', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });

    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const item = await screen.findByRole('listitem', { name: 'Comprar piso', hidden: true });
    expect(item).toHaveAttribute('data-highlight', 'true');
  });

  it('abre o diálogo da tarefa do link ?tarefa=<id>', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });

    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Comprar piso');
    });

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Editar tarefa' })).not.toBeInTheDocument();
    });
  });

  it('cria tarefa recorrente pelo diálogo "Nova tarefa"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    api.addProject('Reforma da cozinha', { cupolaId: casa.id });

    renderTasks(api);

    await user.click(await screen.findByRole('button', { name: 'Nova tarefa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova tarefa' });
    await user.type(within(dialog).getByLabelText('Título'), 'Tomar o remédio');
    await user.selectOptions(within(dialog).getByLabelText('Prazo'), 'day');
    fireEvent.change(within(dialog).getByLabelText('Data'), {
      target: { value: '2026-11-19' },
    });
    await user.selectOptions(within(dialog).getByLabelText('Repetição'), 'daily');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/tasks')[0]?.body).toMatchObject({
        title: 'Tomar o remédio',
        dueDate: '2026-11-19',
        rrule: 'FREQ=DAILY',
      });
    });
    expect(await screen.findByText('Tomar o remédio')).toBeVisible();
  });

  it('mostra o vazio quando não há tarefas', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    renderTasks(api);

    expect(await screen.findByText('Nenhuma tarefa ainda')).toBeVisible();
    expect(
      screen.getByText('As tarefas dos seus projetos e as avulsas aparecem aqui.'),
    ).toBeVisible();
  });

  it('conclui e reabre a tarefa pelo checkbox', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const task = api.addTask('Regar plantas');
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Regar plantas' }));
    expect(await screen.findByText('Tarefa concluída: Regar plantas')).toBeVisible();
    const reopen = await screen.findByRole('checkbox', { name: 'Reabrir Regar plantas' });
    expect(reopen).toBeChecked();

    await user.click(reopen);
    expect(await screen.findByText('Tarefa reaberta: Regar plantas')).toBeVisible();
    expect(
      await screen.findByRole('checkbox', { name: 'Concluir Regar plantas' }),
    ).not.toBeChecked();
    expect(api.callsTo('POST', `/tasks/${task.id}/complete`)).toHaveLength(1);
    expect(api.callsTo('POST', `/tasks/${task.id}/reopen`)).toHaveLength(1);
  });

  it('isola o título da tarefa com bdi contra spoofing bidi', async () => {
    const rlo = '\u202Egnp.exe';
    const api = new FakeApi();
    api.now = FIXED_NOW;
    api.addTask(rlo);
    renderTasks(api);

    const item = await screen.findByRole('listitem', { name: rlo });
    expect(item.querySelector('bdi')?.textContent).toBe(rlo);
  });

  it('tarefa recorrente continua na lista depois de concluir', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const task = api.addTask('Revisar o caixa', {
      dueDate: todayDay(api.now),
      rrule: 'FREQ=DAILY',
    });
    renderTasks(api);

    await user.click(await screen.findByRole('checkbox', { name: 'Concluir Revisar o caixa' }));
    expect(await screen.findByText('Tarefa concluída: Revisar o caixa')).toBeVisible();
    await waitFor(() => {
      expect(api.tasks.find((item) => item.id === task.id)?.dueDate).not.toBe(todayDay(api.now));
    });
    expect(await screen.findByRole('checkbox', { name: 'Concluir Revisar o caixa' })).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: 'Reabrir Revisar o caixa' })).toBeNull();
  });

  it('edita a prioridade e mantém a nota ligada pelo diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const page = api.addPage('Lista de compras');
    const task = api.addTask('Comprar pão', { pageId: page.id, priority: 'low' });
    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Comprar pão');
    });
    expect(within(dialog).getByRole('button', { name: 'Abrir nota' })).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText('Prioridade'), 'high');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', `/tasks/${task.id}`)).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', `/tasks/${task.id}`)[0]?.body).toMatchObject({
      baseRevision: 1,
      priority: 'high',
    });
    expect(await screen.findByText('Alta')).toBeVisible();
  });

  it('lista, cria e conclui subtarefas pelo diálogo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const parent = api.addTask('Preparar viagem');
    api.addTask('Passagens', { parentId: parent.id });
    renderTasks(api, `/projetos/tarefas?tarefa=${parent.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    expect(await within(dialog).findByText('Passagens')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Nova subtarefa'), 'Hotel');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar subtarefa' }));
    expect(await within(dialog).findByText('Hotel')).toBeInTheDocument();
    expect(api.callsTo('POST', '/tasks').at(-1)?.body).toMatchObject({
      title: 'Hotel',
      parentId: parent.id,
    });
    expect(api.callsTo('POST', '/tasks').at(-1)?.body).toMatchObject({
      title: 'Hotel',
      parentId: parent.id,
    });

    await user.click(within(dialog).getByRole('checkbox', { name: 'Concluir Passagens' }));
    expect(
      await within(dialog).findByRole('checkbox', { name: 'Reabrir Passagens' }),
    ).toBeInTheDocument();
  });

  it('reordena a tarefa pelo menu, anuncia e desfaz', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const first = api.addTask('Comprar piso', { projectId: reforma.id });
    const second = api.addTask('Lavar a louça', { projectId: reforma.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    await user.click(screen.getByRole('button', { name: 'Ações de Lavar a louça' }));
    await user.click(screen.getByRole('menuitem', { name: 'Mover Lavar a louça para cima' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${second.id}/move`)[0]?.body).toMatchObject({
        baseRevision: 1,
        beforeId: first.id,
      });
    });
    expect(await screen.findByText('Tarefa movida para cima: Lavar a louça.')).toBeVisible();
    await waitFor(() => {
      expect(api.tasks.find((item) => item.id === second.id)?.position).toBe(0);
    });

    await user.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      expect(api.tasks.find((item) => item.id === second.id)?.position).toBe(1);
    });
    expect(api.tasks.find((item) => item.id === first.id)?.position).toBe(0);
    expect(await screen.findByText('Ordem desfeita')).toBeVisible();
  });

  it('leva a tarefa ao topo e ao fim do grupo pelo menu', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const first = api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Lavar a louça', { projectId: reforma.id });
    const third = api.addTask('Pintar a parede', { projectId: reforma.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    await user.click(screen.getByRole('button', { name: 'Ações de Comprar piso' }));
    expect(screen.getByRole('menuitem', { name: 'Mover Comprar piso para cima' })).toHaveAttribute(
      'data-disabled',
    );
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'Ações de Pintar a parede' }));
    await user.click(screen.getByRole('menuitem', { name: 'Mover Pintar a parede para o topo' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${third.id}/move`)[0]?.body).toMatchObject({
        beforeId: first.id,
      });
    });
    expect(await screen.findByText('Tarefa movida para o topo: Pintar a parede.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ações de Pintar a parede' }));
    await user.click(screen.getByRole('menuitem', { name: 'Mover Pintar a parede para o fim' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${third.id}/move`)[1]?.body).toMatchObject({
        beforeId: null,
      });
    });
    expect(await screen.findByText('Tarefa movida para o fim: Pintar a parede.')).toBeVisible();
  });

  it('reordena dentro do grupo de ordem do contrato, sem atravessar o marco', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const milestone = api.addProjectMilestone(reforma.id, 'Demolição', '2026-11-20');
    const first = api.addTask('Comprar piso', { projectId: reforma.id });
    api.addTask('Escolher a bancada', { projectId: reforma.id, milestoneId: milestone.id });
    const third = api.addTask('Pintar a parede', { projectId: reforma.id });

    renderTasks(api);

    await screen.findByRole('region', { name: 'Reforma da cozinha' });
    await user.click(screen.getByRole('button', { name: 'Ações de Pintar a parede' }));
    await user.click(screen.getByRole('menuitem', { name: 'Mover Pintar a parede para cima' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/tasks/${third.id}/move`)[0]?.body).toMatchObject({
        beforeId: first.id,
      });
    });
  });

  it('exclui a tarefa com confirmação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const task = api.addTask('Descartar caixa');
    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await waitFor(() => {
      expect(within(dialog).getByLabelText('Título')).toHaveValue('Descartar caixa');
    });
    await user.click(within(dialog).getByRole('button', { name: 'Excluir tarefa' }));

    const confirm = await screen.findByRole('alertdialog', { name: 'Excluir esta tarefa?' });
    await user.click(within(confirm).getByRole('button', { name: 'Excluir' }));

    await waitFor(() => {
      expect(api.callsTo('DELETE', `/tasks/${task.id}`)).toHaveLength(1);
    });
    expect(screen.getByText('Tarefa excluída: Descartar caixa.')).toBeVisible();
  });

  it('resolve o 409 de revisão mantendo a minha versão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const task = api.addTask('Revisar contrato');
    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await within(dialog).findByDisplayValue('Revisar contrato');

    const record = api.tasks.find((item) => item.id === task.id);
    if (record === undefined) throw new Error('Tarefa do teste não encontrada no fake.');
    record.revision += 1;

    await user.type(within(dialog).getByLabelText('Título'), ' 2');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const bar = await within(dialog).findByRole('alert', {
      name: 'A tarefa mudou em outra aba',
    });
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
    api.now = FIXED_NOW;
    const task = api.addTask('Relatório');
    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await within(dialog).findByDisplayValue('Relatório');

    const record = api.tasks.find((item) => item.id === task.id);
    if (record === undefined) throw new Error('Tarefa do teste não encontrada no fake.');
    record.revision += 1;
    record.title = 'Relatório do servidor';

    await user.type(within(dialog).getByLabelText('Título'), ' meu');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const bar = await within(dialog).findByRole('alert', {
      name: 'A tarefa mudou em outra aba',
    });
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
    api.now = FIXED_NOW;
    api.addTask('Depois do erro');
    api.force('GET /projects/tasks', 500, 'internal_error');
    renderTasks(api);

    expect(await screen.findByText('As tarefas não carregaram')).toBeVisible();

    api.forced.clear();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Depois do erro')).toBeVisible();
  });

  it('esconde o campo Pessoas na tarefa de outro dono (2.13)', async () => {
    const api = new FakeApi();
    api.now = FIXED_NOW;
    const casa = api.addCupola('Casa');
    const reforma = api.addProject('Reforma da cozinha', { cupolaId: casa.id });
    const task = api.addTask('Comprar piso', { projectId: reforma.id });
    const record = api.tasks.find((item) => item.id === task.id);
    if (record === undefined) throw new Error('Tarefa ausente.');
    record.userId = '00000000-0000-7000-8000-fffffffffff2';

    renderTasks(api, `/projetos/tarefas?tarefa=${task.id}`);

    const dialog = await screen.findByRole('dialog', { name: 'Editar tarefa' });
    await within(dialog).findByDisplayValue('Comprar piso');
    expect(
      within(dialog).queryByLabelText('Buscar pessoas para adicionar'),
    ).not.toBeInTheDocument();
  });
});
