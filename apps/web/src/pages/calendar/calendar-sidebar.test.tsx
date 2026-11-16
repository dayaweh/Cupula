import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CalendarSidebar } from './calendar-sidebar.tsx';

/*
 * Barra lateral do calendário (contrato da fase 2, seções 7.2 e REV-2-02).
 *
 * O servidor garante "Pessoal" na primeira leitura (`ensureDefault`), mas a lista pode chegar
 * vazia (resposta antiga, cofre restaurado). O estado vazio precisa **guiar** o primeiro uso,
 * não só dizer que não há nada: é esta a diferença que o REV-2-02 apontou.
 */

function renderSidebar(overrides: Partial<Parameters<typeof CalendarSidebar>[0]> = {}) {
  const onCreateCalendar = vi.fn();
  const onEditCalendar = vi.fn();
  const onDeleteCalendar = vi.fn();
  const view = render(
    <CalendarSidebar
      calendars={[]}
      calendarsLoading={false}
      calendarsError={false}
      onRetryCalendars={vi.fn()}
      onCreateCalendar={onCreateCalendar}
      onEditCalendar={onEditCalendar}
      onDeleteCalendar={onDeleteCalendar}
      busyCalendarId={null}
      onToggleCalendar={vi.fn()}
      onChangePalette={vi.fn()}
      hiddenSources={[]}
      sourcesBusy={false}
      onToggleSource={vi.fn()}
      {...overrides}
    />,
  );
  return { view, onCreateCalendar, onEditCalendar, onDeleteCalendar };
}

describe('barra lateral: estado vazio do calendário (REV-2-02)', () => {
  it('isola o nome do calendário com bdi (SEG-2-04)', () => {
    const rlo = '\u202Egnp.exe';
    const { view } = renderSidebar({
      calendars: [
        {
          id: '0199c0de-0000-7000-8000-0000000000aa',
          name: rlo,
          palette: 'blue',
          position: 0,
          isVisible: true,
          isDefault: true,
          origin: 'local',
          googleCalendarId: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });

    const hidden = [...view.container.querySelectorAll('bdi')].map(
      (element) => element.textContent,
    );
    expect(hidden).toContain(rlo);
  });

  it('explica o que fazer e leva ao formulário de criação', async () => {
    const user = userEvent.setup();
    const { onCreateCalendar } = renderSidebar();

    expect(screen.getByText('Nenhum calendário ainda.')).toBeInTheDocument();
    expect(screen.getByText('Crie o primeiro para começar a marcar eventos.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Criar calendário' }));
    expect(onCreateCalendar).toHaveBeenCalledTimes(1);
  });

  it('o botão do cabeçalho cria calendário com a lista cheia também', async () => {
    const user = userEvent.setup();
    const { onCreateCalendar } = renderSidebar({
      calendars: [
        {
          id: '0199c0de-0000-7000-8000-0000000000aa',
          name: 'Pessoal',
          palette: 'blue',
          position: 0,
          isVisible: true,
          isDefault: true,
          origin: 'local',
          googleCalendarId: null,
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    });

    await user.click(screen.getByRole('button', { name: 'Novo calendário' }));
    expect(onCreateCalendar).toHaveBeenCalledTimes(1);
  });
});
