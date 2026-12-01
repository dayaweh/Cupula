import type { Tag, TaskSummary } from '@cupula/contracts';
import { parseLocalDateTime } from '@cupula/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TaskDialog, type TaskDialogProps, type TaskFormValues } from './task-dialog.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TODAY = '2026-11-18';

const TAG: Tag = {
  id: '00000000-0000-7000-8000-0000000000a1',
  name: 'Casa',
  color: null,
  createdAt: 0,
  updatedAt: 0,
};

const BASE: TaskFormValues = {
  title: '',
  notes: null,
  dueAt: null,
  dueDate: TODAY,
  priority: 'none',
  rrule: null,
  estimateMinutes: null,
  reminderOffsetMinutes: null,
  tagIds: [],
  people: [],
};

function summary(overrides: Partial<TaskSummary> & { title: string }): TaskSummary {
  return {
    id: '00000000-0000-7000-8000-0000000000b1',
    dueAt: null,
    dueDate: TODAY,
    priority: 'none',
    status: 'open',
    completedAt: null,
    rrule: null,
    estimateMinutes: null,
    parentId: null,
    position: 0,
    pageId: null,
    lifeAreaId: null,
    projectId: null,
    revision: 1,
    createdAt: 0,
    updatedAt: 0,
    ...overrides,
  };
}

const PASSAGENS = summary({ id: '00000000-0000-7000-8000-0000000000b2', title: 'Passagens' });
const HOTEL = summary({
  id: '00000000-0000-7000-8000-0000000000b3',
  title: 'Hotel',
  status: 'done',
  completedAt: 1,
});
const SUBTASKS: readonly TaskSummary[] = [PASSAGENS, HOTEL];

function renderDialog(overrides: Partial<TaskDialogProps> = {}, api = new FakeApi()) {
  api.now = FIXED_NOW;
  api.install();
  const onSubmit = vi.fn<(values: TaskFormValues) => void>();
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const onDelete = vi.fn();
  const onKeepMine = vi.fn();
  const onUseServer = vi.fn();
  const onAddSubtask = vi.fn<(title: string) => Promise<void>>(() => Promise.resolve());
  const onToggleSubtask = vi.fn<(subtask: TaskSummary) => void>();
  const onDeleteSubtask = vi.fn<(subtask: TaskSummary) => void>();
  const onOpenNote = vi.fn<(pageId: string) => void>();
  const onUnlinkNote = vi.fn();

  const props: TaskDialogProps = {
    open: true,
    mode: 'create',
    initial: BASE,
    pageId: null,
    tags: [TAG],
    subtasks: [],
    today: TODAY,
    pending: false,
    subtaskPending: false,
    conflict: null,
    conflictBusy: false,
    onOpenChange,
    onSubmit,
    onDelete,
    onKeepMine,
    onUseServer,
    onAddSubtask,
    onToggleSubtask,
    onDeleteSubtask,
    onOpenNote,
    onUnlinkNote,
    ...overrides,
  };

  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <TaskDialog {...props} />
      </MemoryRouter>
    </AppProviders>,
  );
  return {
    api,
    onSubmit,
    onOpenChange,
    onDelete,
    onKeepMine,
    onUseServer,
    onAddSubtask,
    onToggleSubtask,
    onDeleteSubtask,
    onOpenNote,
    onUnlinkNote,
  };
}

describe('diálogo de tarefa', () => {
  it('cria com data e hora, prioridade, tag, repetição e estimativa', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog();

    expect(screen.getByRole('dialog', { name: 'Nova tarefa' })).toBeInTheDocument();

    await user.type(screen.getByLabelText('Título'), 'Consulta médica');
    await user.selectOptions(screen.getByLabelText('Prazo'), 'time');
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: TODAY } });
    fireEvent.change(screen.getByLabelText('Hora'), { target: { value: '18:30' } });
    await user.selectOptions(screen.getByLabelText('Prioridade'), 'medium');
    await user.selectOptions(screen.getByLabelText('Repetição'), 'weekly');
    await user.type(screen.getByLabelText('Estimativa'), '45');
    await user.click(screen.getByRole('button', { name: 'Casa' }));
    await user.type(screen.getByLabelText('Notas'), 'Levar a carteirinha.');

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = callbacks.onSubmit.mock.calls.at(-1)?.[0];
    expect(saved).toMatchObject({
      title: 'Consulta médica',
      dueDate: null,
      dueAt: parseLocalDateTime(`${TODAY}T18:30`),
      priority: 'medium',
      rrule: 'FREQ=WEEKLY;BYDAY=WE',
      estimateMinutes: 45,
      tagIds: [TAG.id],
      notes: 'Levar a carteirinha.',
    });
  });

  it('escolhe o lembrete da tarefa e devolve reminderOffsetMinutes (QA-2-07)', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog();

    const reminder = screen.getByLabelText('Lembrete');
    expect(reminder).toHaveValue('none');
    await user.selectOptions(reminder, '10');
    await user.type(screen.getByLabelText('Título'), 'Ligar para o banco');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(callbacks.onSubmit.mock.calls.at(-1)?.[0]).toMatchObject({
      title: 'Ligar para o banco',
      reminderOffsetMinutes: 10,
    });
  });

  it('mostra o lembrete já salvo ao editar (QA-2-07)', () => {
    renderDialog({
      mode: 'edit',
      initial: { ...BASE, title: 'Revisar', reminderOffsetMinutes: 60 },
    });

    expect(screen.getByLabelText('Lembrete')).toHaveValue('60');
  });

  it('aceita prazo de um dia e recusa título vazio', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(callbacks.onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText('Dê um título à tarefa.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Título'), 'Pagar a conta');
    await user.selectOptions(screen.getByLabelText('Prazo'), 'day');
    fireEvent.change(screen.getByLabelText('Data'), { target: { value: '2026-11-20' } });
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(callbacks.onSubmit.mock.calls.at(-1)?.[0]).toMatchObject({
      title: 'Pagar a conta',
      dueAt: null,
      dueDate: '2026-11-20',
      priority: 'none',
      rrule: null,
    });
  });

  it('limpa o prazo e recusa estimativa fora da faixa', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog();

    await user.type(screen.getByLabelText('Título'), 'Sem prazo');
    await user.selectOptions(screen.getByLabelText('Prazo'), 'none');
    await user.type(screen.getByLabelText('Estimativa'), '0');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('Use de 1 a 10.080 minutos.')).toBeInTheDocument();
    expect(callbacks.onSubmit).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Estimativa'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(callbacks.onSubmit.mock.calls.at(-1)?.[0]).toMatchObject({
      title: 'Sem prazo',
      dueAt: null,
      dueDate: null,
      estimateMinutes: null,
    });
  });

  it('edita subtarefas, nota ligada e exclusão', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog({
      mode: 'edit',
      initial: { ...BASE, title: 'Preparar viagem', tagIds: [TAG.id] },
      pageId: '00000000-0000-7000-8000-0000000000c1',
      subtasks: SUBTASKS,
    });

    expect(screen.getByRole('dialog', { name: 'Editar tarefa' })).toBeInTheDocument();
    expect(screen.getByText('1 de 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Casa' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Abrir nota' }));
    expect(callbacks.onOpenNote).toHaveBeenCalledWith('00000000-0000-7000-8000-0000000000c1');

    await user.click(screen.getByRole('button', { name: 'Desvincular nota' }));
    expect(callbacks.onUnlinkNote).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('checkbox', { name: 'Concluir Passagens' }));
    expect(callbacks.onToggleSubtask).toHaveBeenCalledWith(PASSAGENS);

    await user.click(screen.getByRole('button', { name: 'Excluir a subtarefa Hotel' }));
    expect(callbacks.onDeleteSubtask).toHaveBeenCalledWith(HOTEL);

    await user.type(screen.getByLabelText('Nova subtarefa'), 'Seguro viagem');
    await user.click(screen.getByRole('button', { name: 'Adicionar subtarefa' }));
    expect(callbacks.onAddSubtask).toHaveBeenCalledWith('Seguro viagem');

    await user.click(screen.getByRole('button', { name: 'Excluir tarefa' }));
    expect(callbacks.onDelete).toHaveBeenCalledTimes(1);
  });

  it('mostra a barra do conflito com as duas saídas', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog({
      mode: 'edit',
      initial: { ...BASE, title: 'Revisar contrato' },
      conflict: { currentRevision: 4, updatedAt: Date.UTC(2026, 10, 18, 12, 0) },
    });

    const bar = screen.getByRole('alert', { name: 'A tarefa mudou em outra aba' });
    expect(bar).toHaveAttribute('data-current-revision', '4');
    expect(within(bar).getByText(/A última gravação foi em/)).toBeInTheDocument();

    await user.click(within(bar).getByRole('button', { name: 'Manter a minha' }));
    expect(callbacks.onKeepMine).toHaveBeenCalledTimes(1);

    await user.click(within(bar).getByRole('button', { name: 'Usar a do servidor' }));
    expect(callbacks.onUseServer).toHaveBeenCalledTimes(1);
  });

  it('espera o detalhe antes de montar o formulário', () => {
    renderDialog({ mode: 'edit', initial: null });

    expect(screen.getByRole('dialog', { name: 'Editar tarefa' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Carregando as tarefas');
    expect(screen.queryByLabelText('Título')).not.toBeInTheDocument();
  });

  it('escolhe pessoas para a tarefa e devolve os ids (9.5 E5)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    const callbacks = renderDialog({}, api);

    await user.type(screen.getByLabelText('Título'), 'Almoço com a Helena');
    await user.type(screen.getByLabelText('Buscar pessoas para adicionar'), 'hel');
    await user.click(await screen.findByRole('button', { name: /Helena Prado/ }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const saved = callbacks.onSubmit.mock.calls.at(-1)?.[0];
    expect(saved?.people?.map((person) => person.id)).toEqual([helena.id]);
  });

  it('mostra o chip com remover, o link da pessoa e o limite de 20', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    renderDialog(
      {
        mode: 'edit',
        initial: {
          ...BASE,
          title: 'Almoço com a Helena',
          people: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
        },
      },
      api,
    );

    const selected = screen.getByRole('list', { name: 'Pessoas escolhidas' });
    expect(within(selected).getByText('Helena Prado')).toBeVisible();
    expect(screen.getByText('Máximo de 20 pessoas.')).toBeVisible();

    expect(screen.getByRole('link', { name: 'Helena Prado' })).toHaveAttribute(
      'href',
      `/pessoas/${helena.id}`,
    );

    await user.click(screen.getByRole('button', { name: 'Remover Helena Prado' }));
    expect(screen.queryByText('Helena Prado')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Helena Prado' })).not.toBeInTheDocument();
  });

  it('esconde o campo quando o detalhe não traz pessoas (não é dono) e não envia personIds', async () => {
    const user = userEvent.setup();
    const callbacks = renderDialog({
      mode: 'edit',
      initial: { ...BASE, title: 'Tarefa da cúpula', people: null },
    });

    expect(screen.queryByLabelText('Buscar pessoas para adicionar')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Título'), 'Tarefa da cúpula!');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(callbacks.onSubmit.mock.calls.at(-1)?.[0].people).toBeNull();
  });

  it('não reenvia as pessoas quando o conjunto não mudou', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    const callbacks = renderDialog(
      {
        mode: 'edit',
        initial: {
          ...BASE,
          title: 'Almoço com a Helena',
          people: [{ id: helena.id, name: helena.name, nickname: null, photoFileId: null }],
        },
      },
      api,
    );

    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(callbacks.onSubmit.mock.calls.at(-1)?.[0].people).toBeNull();
  });
});
