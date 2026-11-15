import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RoutineDetail } from '@cupula/contracts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { updateRoutine } from '../../api/routines.ts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { RoutineEditor } from './routine-editor.tsx';

/*
 * Editor de rotina (2.5, 2.8, 7.2 e 7.5–7.7): criar e editar com passos, dias, horário,
 * lembrete e ativa/pausada; validação sem escrever; e o `409` de revisão com as duas
 * saídas de 2.8. Os testes vão contra a fake-api, então o que se confere é o mesmo
 * caminho que a tela usa.
 */

let api: FakeApi;

beforeEach(() => {
  api = new FakeApi().install();
});

function renderEditor(routine: RoutineDetail | null = null) {
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <RoutineEditor open routine={routine} onOpenChange={onOpenChange} onSaved={onSaved} />
    </AppProviders>,
  );
  return { onOpenChange, onSaved };
}

function stepTitles(): string[] {
  return api.routineSteps
    .filter((step) => step.deletedAt === null)
    .sort((left, right) => left.position - right.position)
    .map((step) => step.title);
}

describe('editor de rotina: criar', () => {
  it('cria a rotina com os passos, na ordem digitada', async () => {
    const user = userEvent.setup();
    const { onOpenChange, onSaved } = renderEditor();

    await user.type(screen.getByLabelText('Nome'), 'Rotina da manhã');
    await user.click(screen.getByRole('button', { name: 'Adicionar passo' }));
    await user.type(screen.getByLabelText('Passo 1'), 'Água');
    await user.click(screen.getByRole('button', { name: 'Adicionar passo' }));
    await user.type(screen.getByLabelText('Passo 2'), 'Alongar');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.routines).toHaveLength(1);
    });
    const created = api.routines[0];
    expect(created?.title).toBe('Rotina da manhã');
    expect(created?.startTime).toBe('07:00');
    expect(created?.durationMinutes).toBe(60);
    expect(created?.daysOfWeek).toEqual([1, 2, 3, 4, 5]);
    expect(created?.reminderOffsetMinutes).toBeNull();
    expect(created?.isActive).toBe(true);
    expect(stepTitles()).toEqual(['Água', 'Alongar']);

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('guarda horário, lembrete e os dias escolhidos', async () => {
    const user = userEvent.setup();
    renderEditor();

    await user.type(screen.getByLabelText('Nome'), 'Semana enxuta');
    fireEvent.change(screen.getByLabelText('Horário de início'), {
      target: { value: '06:30' },
    });
    fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '30' } });
    await user.selectOptions(screen.getByLabelText('Lembrete'), '10');
    await user.click(screen.getByRole('checkbox', { name: 'seg' }));
    await user.click(screen.getByRole('checkbox', { name: 'sáb' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.routines).toHaveLength(1);
    });
    const created = api.routines[0];
    expect(created?.startTime).toBe('06:30');
    expect(created?.durationMinutes).toBe(30);
    expect(created?.reminderOffsetMinutes).toBe(10);
    expect(created?.daysOfWeek).toEqual([2, 3, 4, 5, 6]);
  });

  it('não escreve nada quando a rotina é inválida', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderEditor();

    for (const day of ['seg', 'ter', 'qua', 'qui', 'sex']) {
      await user.click(screen.getByRole('checkbox', { name: day }));
    }
    fireEvent.change(screen.getByLabelText('Duração'), { target: { value: '2' } });
    await user.click(screen.getByRole('button', { name: 'Adicionar passo' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(screen.getByText('Dê um nome à rotina.')).toBeInTheDocument();
    expect(screen.getByText('Use de 5 a 720 minutos.')).toBeInTheDocument();
    expect(screen.getByText('Escolha ao menos um dia.')).toBeInTheDocument();
    expect(screen.getByText('Escreva o passo ou remova.')).toBeInTheDocument();
    expect(api.routines).toHaveLength(0);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('salva pelo teclado e fecha com Escape', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderEditor();

    await user.type(screen.getByLabelText('Nome'), 'Pelo teclado');
    screen.getByRole('button', { name: 'Salvar' }).focus();
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(api.routines).toHaveLength(1);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('Escape fecha o diálogo', async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderEditor();

    await user.keyboard('{Escape}');

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe('editor de rotina: editar', () => {
  it('altera metadados, reordena e remove passos, subindo a revisão', async () => {
    const user = userEvent.setup();
    const routine = api.addRoutine('Manhã', {
      startTime: '07:00',
      steps: ['Água', 'Alongar', 'Café'],
    });
    const { onSaved } = renderEditor(routine);

    const title = screen.getByLabelText('Nome');
    await user.clear(title);
    await user.type(title, 'Manhã calma');
    fireEvent.change(screen.getByLabelText('Horário de início'), {
      target: { value: '06:30' },
    });
    await user.click(screen.getByRole('button', { name: 'Mover o passo Alongar para cima' }));
    await user.click(screen.getByRole('button', { name: 'Remover o passo Café' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.routines[0]?.title).toBe('Manhã calma');
    });
    expect(api.routines[0]?.startTime).toBe('06:30');
    expect(api.routines[0]?.revision).toBe(3);
    expect(stepTitles()).toEqual(['Alongar', 'Água']);
    expect(api.routineSteps.find((step) => step.title === 'Café')?.deletedAt).not.toBeNull();
    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
  });

  it('pausa a rotina pelo interruptor de ativa', async () => {
    const user = userEvent.setup();
    const routine = api.addRoutine('Manhã', { steps: ['Água'] });
    renderEditor(routine);

    await user.click(screen.getByRole('switch', { name: 'Rotina ativa' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(api.routines[0]?.isActive).toBe(false);
    });
  });
});

describe('editor de rotina: conflito de revisão (2.8)', () => {
  it('avisa o 409 e "manter a minha" reenvia com a revisão nova', async () => {
    const user = userEvent.setup();
    const routine = api.addRoutine('Manhã', { steps: ['Água'] });
    renderEditor(routine);
    // Outra aba salva primeiro: a revisão do formulário fica velha.
    await updateRoutine(routine.id, { baseRevision: 1, title: 'Manhã da outra aba' });

    const title = screen.getByLabelText('Nome');
    await user.clear(title);
    await user.type(title, 'Minha manhã');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const bar = await screen.findByRole('alert', { name: 'A rotina mudou em outra aba' });
    expect(bar).toHaveAttribute('data-current-revision', '2');

    await user.click(within(bar).getByRole('button', { name: 'Manter a minha' }));

    await waitFor(() => {
      expect(api.routines[0]?.title).toBe('Minha manhã');
    });
    expect(api.routines[0]?.revision).toBe(3);
  });

  it('"usar a do servidor" recarrega o formulário sem fechar o diálogo', async () => {
    const user = userEvent.setup();
    const routine = api.addRoutine('Manhã', { steps: ['Água'] });
    const { onOpenChange } = renderEditor(routine);
    await updateRoutine(routine.id, { baseRevision: 1, title: 'Manhã da outra aba' });

    const title = screen.getByLabelText('Nome');
    await user.clear(title);
    await user.type(title, 'Minha manhã');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    const bar = await screen.findByRole('alert', { name: 'A rotina mudou em outra aba' });
    await user.click(within(bar).getByRole('button', { name: 'Usar a do servidor' }));

    await waitFor(() => {
      expect(screen.getByLabelText('Nome')).toHaveValue('Manhã da outra aba');
    });
    expect(screen.queryByRole('alert', { name: 'A rotina mudou em outra aba' })).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
