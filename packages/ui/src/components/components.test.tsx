import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button, IconButton } from './button.tsx';
import { CommandPalette, type CommandPaletteGroup } from './command-palette.tsx';
import { Field } from './field.tsx';
import { Input, Select, Textarea } from './input.tsx';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './overlays.tsx';
import { Progress, ProgressRing } from './progress.tsx';
import { ErrorState } from './states.tsx';
import { ToastProvider, TOAST_HOTKEY_LABEL, useToast } from './toast.tsx';

describe('Field', () => {
  it('liga rótulo, ajuda e erro ao controle por aria', () => {
    render(
      <Field
        label="E-mail"
        help="Usado só para o backup."
        error="Digite um e-mail válido."
        required
      >
        <Input type="email" />
      </Field>,
    );
    const input = screen.getByLabelText('E-mail');
    const help = screen.getByText('Usado só para o backup.');
    const error = screen.getByRole('alert');

    expect(error).toHaveTextContent('Digite um e-mail válido.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-required', 'true');
    expect(input).toHaveAttribute('aria-describedby', `${error.id} ${help.id}`);
    expect(input).toHaveAccessibleDescription('Digite um e-mail válido. Usado só para o backup.');
  });

  it('sem ajuda nem erro, não cria descrição nem marca inválido', () => {
    render(
      <Field label="Nome">
        <Input />
      </Field>,
    );
    const input = screen.getByLabelText('Nome');
    expect(input).not.toHaveAttribute('aria-describedby');
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('também liga Textarea e Select', () => {
    render(
      <>
        <Field label="Observações" help="Opcional.">
          <Textarea />
        </Field>
        <Field label="Área" error="Escolha uma área.">
          <Select>
            <option>Anotações</option>
          </Select>
        </Field>
      </>,
    );
    expect(screen.getByLabelText('Observações')).toHaveAccessibleDescription('Opcional.');
    expect(screen.getByLabelText('Área')).toHaveAttribute('aria-invalid', 'true');
  });

  it('campos diferentes não compartilham ids', () => {
    render(
      <>
        <Field label="Um" help="Ajuda um">
          <Input />
        </Field>
        <Field label="Dois" help="Ajuda dois">
          <Input />
        </Field>
      </>,
    );
    expect(screen.getByLabelText('Um').id).not.toBe(screen.getByLabelText('Dois').id);
    expect(screen.getByLabelText('Dois')).toHaveAccessibleDescription('Ajuda dois');
  });
});

describe('Button', () => {
  it('é type="button" por padrão e avisa quando está carregando', () => {
    render(<Button loading>Salvando</Button>);
    const button = screen.getByRole('button', { name: 'Salvando' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('aria-busy', 'true');
  });

  it('IconButton exige e expõe o nome acessível', () => {
    render(<IconButton label="Fechar">x</IconButton>);
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeInTheDocument();
  });
});

describe('Progress', () => {
  it('expõe valor e nome; limita o valor ao intervalo', () => {
    render(
      <>
        <Progress value={150} label="Leitura" />
        <ProgressRing value={25} label="Água" />
        <Progress value={null} label="Preparando" />
      </>,
    );
    expect(screen.getByRole('progressbar', { name: 'Leitura' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );
    expect(screen.getByRole('progressbar', { name: 'Água' })).toHaveAttribute(
      'aria-valuenow',
      '25',
    );
    expect(screen.getByRole('progressbar', { name: 'Preparando' })).not.toHaveAttribute(
      'aria-valuenow',
    );
  });
});

describe('Dialog', () => {
  it('abre, prende o foco, trava a rolagem sem injetar <style> e fecha com Esc', async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Abrir</DialogTrigger>
        <DialogContent closeLabel="Fechar" aria-describedby={undefined}>
          <DialogTitle>Renomear</DialogTitle>
          <Input aria-label="Nome" />
        </DialogContent>
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = screen.getByRole('dialog', { name: 'Renomear' });
    expect(document.documentElement.style.overflow).toBe('hidden');
    expect(dialog).toContainElement(
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
    );
    expect(document.querySelectorAll('style')).toHaveLength(0);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.documentElement.style.overflow).toBe('');
    expect(screen.getByRole('button', { name: 'Abrir' })).toHaveFocus();
  });
});

describe('Toast', () => {
  function Trigger() {
    const { toast } = useToast();
    return (
      <button
        onClick={() => {
          toast({ title: 'Backup concluído', description: 'Tudo salvo.', tone: 'success' });
        }}
      >
        Avisar
      </button>
    );
  }

  function DialogWithToast() {
    const [open, setOpen] = useState(false);
    const { toast } = useToast();
    return (
      <>
        <button
          onClick={() => {
            setOpen(true);
          }}
        >
          Abrir
        </button>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent closeLabel="Fechar" aria-describedby={undefined}>
            <DialogTitle>Renomear</DialogTitle>
            <button
              onClick={() => {
                toast({ title: 'Backup concluído' });
              }}
            >
              Avisar
            </button>
          </DialogContent>
        </Dialog>
      </>
    );
  }

  it('mostra o aviso em uma região nomeada com aria-live', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
        <Trigger />
      </ToastProvider>,
    );
    const region = screen.getByRole('region', { name: `Avisos (${TOAST_HOTKEY_LABEL})` });
    await user.click(screen.getByRole('button', { name: 'Avisar' }));

    const toast = within(region).getByRole('listitem');
    expect(toast).toHaveTextContent('Backup concluído');
    const announcement = await screen.findByRole('status');
    expect(announcement).toHaveAttribute('aria-live', 'polite');
    await waitFor(() => {
      expect(announcement).toHaveTextContent('Backup concluído');
    });
    expect(announcement).toHaveTextContent(`Avisos (${TOAST_HOTKEY_LABEL})`);
    expect(announcement).not.toHaveTextContent('{hotkey}');
    expect(toast).toHaveTextContent('Tudo salvo.');

    await user.click(within(toast).getByRole('button', { name: 'Fechar' }));
    expect(toast).toHaveAttribute('data-state', 'closed');
  });

  it('F8 leva o foco à região de avisos', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
        <Trigger />
      </ToastProvider>,
    );
    const region = screen.getByRole('region', { name: `Avisos (${TOAST_HOTKEY_LABEL})` });
    await user.click(screen.getByRole('button', { name: 'Avisar' }));

    fireEvent.keyDown(document, { key: 'F8', code: 'F8' });

    await waitFor(() => {
      expect(region.contains(document.activeElement)).toBe(true);
    });
  });

  it('Esc fecha o diálogo mesmo com um aviso visível', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider regionLabel="Avisos ({hotkey})" closeLabel="Fechar">
        <DialogWithToast />
      </ToastProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Abrir' }));
    const dialog = await screen.findByRole('dialog', { name: 'Renomear' });
    await user.click(within(dialog).getByRole('button', { name: 'Avisar' }));
    await screen.findByText('Backup concluído');

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ErrorState', () => {
  it('é anunciado como alerta e mostra o detalhe técnico', () => {
    render(<ErrorState title="Não deu para carregar" details="tempo esgotado" />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Não deu para carregar');
    expect(alert).toHaveTextContent('tempo esgotado');
  });
});

describe('CommandPalette', () => {
  function Harness({ onPick }: { onPick: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    const item = (id: string, label: string) => ({
      id,
      label,
      onSelect: () => {
        onPick(id);
      },
    });
    const groups: CommandPaletteGroup[] = [
      {
        id: 'go',
        heading: 'Ir para',
        items: [item('home', 'Início'), item('calendar', 'Calendário'), item('notes', 'Anotações')],
      },
      { id: 'look', heading: 'Aparência', items: [item('dark', 'Usar tema escuro')] },
    ];
    return (
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        groups={groups}
        label="Paleta de comandos"
        placeholder="Para onde vamos?"
        emptyText="Nada encontrado."
        closeKeyLabel="Esc"
      />
    );
  }

  it('abre com Ctrl+K, com foco na busca, e fecha com Ctrl+K de novo', async () => {
    const user = userEvent.setup();
    render(<Harness onPick={vi.fn()} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('dialog', { name: 'Paleta de comandos' })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Para onde vamos?')).toHaveFocus();
    expect(screen.getByText('Ir para')).toBeInTheDocument();
    expect(screen.getByText('Aparência')).toBeInTheDocument();

    await user.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('o que bate melhor vem primeiro, mesmo em outro grupo, e sem ligar para acentos', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('escuro');
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Usar tema escuro',
    ]);
    await user.clear(screen.getByPlaceholderText('Para onde vamos?'));
    await user.keyboard('calendario{Enter}');
    expect(onPick).toHaveBeenCalledWith('calendar');
  });

  it('também abre com Cmd+K', async () => {
    const user = userEvent.setup();
    render(<Harness onPick={vi.fn()} />);
    await user.keyboard('{Meta>}k{/Meta}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('navega por setas e escolhe com Enter', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await user.keyboard('{Control>}k{/Control}');

    expect(screen.getByRole('option', { name: 'Início' })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}{ArrowDown}');
    expect(screen.getByRole('option', { name: 'Anotações' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await user.keyboard('{ArrowUp}{Enter}');

    expect(onPick).toHaveBeenCalledExactlyOnceWith('calendar');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('filtra pelo que foi digitado e mostra o estado vazio', async () => {
    const user = userEvent.setup();
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    await user.keyboard('{Control>}k{/Control}');

    await user.keyboard('escuro');
    expect(screen.getAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Enter}');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('dark');

    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('zzzz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('Nada encontrado.')).toBeInTheDocument();
  });

  it('fecha com Esc', async () => {
    const user = userEvent.setup();
    render(<Harness onPick={vi.fn()} />);
    await user.keyboard('{Control>}k{/Control}');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
