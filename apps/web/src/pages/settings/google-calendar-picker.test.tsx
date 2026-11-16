import type { GoogleCalendar, GoogleCalendarChoice } from '@cupula/contracts';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { GoogleCalendarPicker } from './google-calendar-picker.tsx';

/*
 * Escolha de calendários do Google (contrato da fase 3, seções 2.1, 2.9, 7.2 e 7.5).
 *
 * A lista aparece inteira; calendário compartilhado fica desabilitado com o motivo escrito;
 * a paleta é a da Cúpula (nunca `#RRGGBB`); salvar manda a lista completa e mantém o diálogo
 * aberto quando o servidor recusa. O diálogo vira folha inferior no celular e fecha com Esc.
 */

function calendar(overrides: Partial<GoogleCalendar> = {}): GoogleCalendar {
  return {
    googleCalendarId: 'cal-1',
    summary: 'Pessoal',
    accessRole: 'owner',
    isPrimary: true,
    selectable: true,
    isSelected: true,
    palette: 'blue',
    localCalendarId: null,
    ...overrides,
  };
}

const CALENDARS: readonly GoogleCalendar[] = [
  calendar(),
  calendar({
    googleCalendarId: 'cal-2',
    summary: 'Trabalho',
    accessRole: 'writer',
    selectable: false,
    isSelected: false,
    palette: 'green',
  }),
  calendar({
    googleCalendarId: 'cal-3',
    summary: 'Família',
    isPrimary: false,
    isSelected: false,
    palette: 'red',
  }),
];

function Props() {
  return {
    calendars: CALENDARS,
    loading: false,
    error: null,
    onRetry: vi.fn(),
  };
}

/** Diálogo controlado de verdade: Esc e o botão de salvar fecham de fato. */
function Harness({
  onSave,
  calendars = CALENDARS,
}: {
  onSave: (items: GoogleCalendarChoice[]) => Promise<void>;
  calendars?: readonly GoogleCalendar[];
}) {
  const [open, setOpen] = useState(true);
  return (
    <GoogleCalendarPicker
      {...Props()}
      calendars={calendars}
      open={open}
      onOpenChange={setOpen}
      onSave={onSave}
    />
  );
}

describe('escolha de calendários do Google (2.9 e 7.5)', () => {
  it('lista todos, desabilita o compartilhado com o motivo e vira folha inferior no celular', () => {
    render(<Harness onSave={vi.fn(() => Promise.resolve())} />);

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Pessoal')).toBeInTheDocument();
    expect(within(dialog).getByText('Trabalho')).toBeInTheDocument();
    expect(within(dialog).getByText('Compartilhado')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Compartilhado: o escopo mínimo não dá acesso.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('checkbox', { name: 'Trabalho' })).toBeDisabled();
    expect(within(dialog).getByLabelText('Cor de Trabalho')).toBeDisabled();
    // A paleta é a da Cúpula: a lista tem nome, não hexadecimal do Google.
    expect(within(dialog).getByLabelText('Cor de Pessoal')).toHaveValue('blue');
    // 360 px: o painel encosta embaixo e ocupa a largura toda.
    expect(document.querySelector('[class*="max-sm:self-end"]')).not.toBeNull();
  });

  it('salva a lista inteira, com paleta só nos escolhidos, e fecha ao concluir', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<(items: GoogleCalendarChoice[]) => Promise<void>>(() => Promise.resolve());
    const onOpenChange = vi.fn();
    render(<GoogleCalendarPicker {...Props()} open onOpenChange={onOpenChange} onSave={onSave} />);

    // Troca a cor do Pessoal, desmarca e marca a Família.
    await user.selectOptions(screen.getByLabelText('Cor de Pessoal'), 'teal');
    await user.click(screen.getByRole('checkbox', { name: 'Pessoal' }));
    await user.click(screen.getByRole('checkbox', { name: 'Família' }));
    await user.selectOptions(screen.getByLabelText('Cor de Família'), 'amber');

    await user.click(screen.getByRole('button', { name: 'Salvar escolha' }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith([
        { googleCalendarId: 'cal-1', isSelected: false },
        { googleCalendarId: 'cal-2', isSelected: false },
        { googleCalendarId: 'cal-3', isSelected: true, palette: 'amber' },
      ]);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('mantém o diálogo aberto e explica a recusa do servidor', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn(() => Promise.reject(new Error('o servidor recusou')));
    render(<Harness onSave={onSave} />);

    await user.click(screen.getByRole('button', { name: 'Salvar escolha' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Algo não saiu como esperado.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('fecha com Esc e mostra o vazio quando a conta não tem calendário', async () => {
    const user = userEvent.setup();
    render(<Harness onSave={vi.fn(() => Promise.resolve())} />);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    render(
      <GoogleCalendarPicker
        {...Props()}
        calendars={[]}
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn(() => Promise.resolve())}
      />,
    );
    expect(screen.getByText(/Nenhum calendário encontrado no Google/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Salvar escolha' })).toBeDisabled();
  });

  it('mostra o erro de carregamento com "tentar de novo"', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    render(
      <GoogleCalendarPicker
        {...Props()}
        onRetry={onRetry}
        error={new Error('sem rede')}
        open
        onOpenChange={vi.fn()}
        onSave={vi.fn(() => Promise.resolve())}
      />,
    );

    expect(screen.getByText('Não deu para carregar os calendários do Google')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
