import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { listRoutineDay, listRoutines } from '../../api/routines.ts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { RoutineCard, RoutineListRow } from './routine-card.tsx';

/*
 * Cartões de rotina (2.5, 7.2, 7.5–7.7 e 9.5/E4): o dia com os passos marcáveis, a
 * contagem, o anúncio em `aria-live` e a linha de "Todas as rotinas". Tudo contra a
 * fake-api, porque a marcação é uma escrita de verdade (`POST /routines/:id/check`).
 */

/** Sexta-feira, 13/11/2026: o "hoje" fixo da fake-api. */
const DAY = '2026-11-13';

function renderWithProviders(node: ReactNode, api: FakeApi) {
  return render(<AppProviders initialStatus={api.status()}>{node}</AppProviders>);
}

/** Estado do dia que o cartão recebe, vindo da rota que a tela usa. */
async function dayStatusAt(index: number) {
  const day = await listRoutineDay(DAY);
  const status = day.items[index];
  if (status === undefined) throw new Error('Faltou a rotina do dia no fake.');
  return status;
}

describe('cartão da rotina do dia', () => {
  it('isola o texto da rotina e dos passos com bdi (SEG-2-04)', async () => {
    const api = new FakeApi().install();
    const rlo = '\u202Egnp.exe';
    api.addRoutine(`Manhã ${rlo}`, { daysOfWeek: [5], steps: [`Água ${rlo}`] });

    const { container } = renderWithProviders(<RoutineCard status={await dayStatusAt(0)} />, api);

    const hidden = [...container.querySelectorAll('bdi')].map((element) => element.textContent);
    expect(hidden).toContain(`Manhã ${rlo}`);
    expect(hidden).toContain(`Água ${rlo}`);
  });

  it('mostra nome, faixa de horário, contagem e progresso dos passos', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Manhã', {
      daysOfWeek: [5],
      startTime: '07:00',
      durationMinutes: 60,
      icon: '🌅',
      steps: ['Água', 'Alongar'],
    });

    renderWithProviders(<RoutineCard status={await dayStatusAt(0)} />, api);

    expect(screen.getByRole('region', { name: 'Manhã' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Manhã' })).toBeInTheDocument();
    expect(screen.getByText('07:00–08:00')).toBeInTheDocument();
    expect(screen.getByText('0 de 2 passos')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Passos de Manhã' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Água' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Alongar' })).not.toBeChecked();
  });

  it('marca o passo no dia e anuncia a contagem em aria-live', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água', 'Alongar'] });

    renderWithProviders(<RoutineCard status={await dayStatusAt(0)} />, api);

    await user.click(screen.getByRole('checkbox', { name: 'Água' }));

    expect(await screen.findByText('Água marcado. 1 de 2 passos.')).toBeInTheDocument();
    expect(api.routineChecks).toHaveLength(1);
    expect(api.routineChecks[0]).toMatchObject({ day: DAY, checkedAt: api.now });
    expect(screen.getByText('Água marcado. 1 de 2 passos.').closest('[aria-live]')).not.toBeNull();
  });

  it('desmarca o passo e volta a contagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água', 'Alongar'] });
    const step = api.routineSteps[0];
    if (step === undefined) throw new Error('Faltou passo no fake.');
    api.checkStep(step.id, DAY);

    renderWithProviders(<RoutineCard status={await dayStatusAt(0)} />, api);
    expect(screen.getByRole('checkbox', { name: 'Água' })).toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'Água' }));

    expect(await screen.findByText('Água desmarcado. 0 de 2 passos.')).toBeInTheDocument();
    expect(api.routineChecks).toHaveLength(0);
  });

  it('sem passos, explica em vez de mostrar barra vazia', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Ritual', { daysOfWeek: [5] });

    renderWithProviders(<RoutineCard status={await dayStatusAt(0)} />, api);

    expect(
      screen.getByText('Sem passos ainda. Abra a rotina para montar a lista.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('oferece editar quando a tela passa a ação', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Manhã', { daysOfWeek: [5], steps: ['Água'] });
    const onEdit = vi.fn();

    renderWithProviders(<RoutineCard status={await dayStatusAt(0)} onEdit={onEdit} />, api);
    await user.click(screen.getByRole('button', { name: 'Editar' }));

    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe('linha de todas as rotinas', () => {
  it('resume horário, dias, passos e lembrete, e abre as ações', async () => {
    const user = userEvent.setup();
    const api = new FakeApi().install();
    api.addRoutine('Noite', {
      daysOfWeek: [0, 6],
      startTime: '21:30',
      durationMinutes: 45,
      reminderOffsetMinutes: 15,
      steps: ['Ler'],
    });

    const listed = await listRoutines();
    const routine = listed.items[0];
    if (routine === undefined) throw new Error('Faltou a rotina no fake.');

    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<RoutineListRow routine={routine} onEdit={onEdit} onDelete={onDelete} />);

    expect(screen.getByRole('heading', { name: 'Noite' })).toBeInTheDocument();
    expect(screen.getByText('21:30–22:15')).toBeInTheDocument();
    expect(screen.getByText('dom, sáb')).toBeInTheDocument();
    expect(screen.getByText('1 passo')).toBeInTheDocument();
    expect(screen.getByText('Lembrete: 15 minutos antes')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar Noite' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Excluir Noite' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('marca a rotina pausada e diz que não tem lembrete', async () => {
    const api = new FakeApi().install();
    api.addRoutine('Pausada', { daysOfWeek: [1], isActive: false });

    const listed = await listRoutines();
    const routine = listed.items[0];
    if (routine === undefined) throw new Error('Faltou a rotina no fake.');

    render(<RoutineListRow routine={routine} onEdit={vi.fn()} onDelete={vi.fn()} />);

    // O nome aparece no título e no selo "Pausada": os dois dizem a mesma coisa.
    expect(screen.getByRole('heading', { name: 'Pausada' })).toBeInTheDocument();
    expect(screen.getAllByText('Pausada')).toHaveLength(2);
    expect(screen.getByText('Sem lembrete')).toBeInTheDocument();
  });
});
