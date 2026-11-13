import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
// O matchMedia controlável mora no setup compartilhado dos testes do front.
import { systemDark } from '../test/setup.ts';
import { DENSITY_STORAGE_KEY, DensityProvider, useDensity } from './density-provider.tsx';
import { THEME_STORAGE_KEY, ThemeProvider, useTheme } from './theme-provider.tsx';
import { ThemeToggle } from './theme-toggle.tsx';

const labels = { group: 'Tema', light: 'Claro', system: 'Seguir o sistema', dark: 'Escuro' };
const root = document.documentElement;

function Probe() {
  const { choice, resolved } = useTheme();
  return <output>{`${choice}/${resolved}`}</output>;
}

function renderTheme() {
  return render(
    <ThemeProvider>
      <ThemeToggle labels={labels} />
      <Probe />
    </ThemeProvider>,
  );
}

describe('ThemeProvider', () => {
  it('sem preferência salva, segue o sistema', () => {
    renderTheme();
    expect(screen.getByRole('status')).toHaveTextContent('system/light');
    expect(root).toHaveAttribute('data-theme', 'light');
    expect(screen.getByRole('radio', { name: 'Seguir o sistema' })).toBeChecked();
  });

  it('reage quando o sistema muda de claro para escuro', () => {
    renderTheme();
    act(() => {
      systemDark.set(true);
    });
    expect(screen.getByRole('status')).toHaveTextContent('system/dark');
    expect(root).toHaveAttribute('data-theme', 'dark');
    act(() => {
      systemDark.set(false);
    });
    expect(root).toHaveAttribute('data-theme', 'light');
  });

  it('salva a escolha e a escolha vence o sistema', async () => {
    const user = userEvent.setup();
    renderTheme();
    await user.click(screen.getByRole('radio', { name: 'Escuro' }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(root).toHaveAttribute('data-theme', 'dark');
    // Com escolha explícita, a mudança do sistema não altera o tema.
    act(() => {
      systemDark.set(false);
    });
    expect(root).toHaveAttribute('data-theme', 'dark');
  });

  it('restaura a escolha salva ao montar de novo', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderTheme();
    expect(screen.getByRole('status')).toHaveTextContent('dark/dark');
    expect(root).toHaveAttribute('data-theme', 'dark');
    expect(screen.getByRole('radio', { name: 'Escuro' })).toBeChecked();
  });

  it('ignora valor inválido no armazenamento', () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, 'roxo');
    renderTheme();
    expect(screen.getByRole('status')).toHaveTextContent('system/light');
  });

  it('não liga a transição na primeira pintura, só em trocas', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    renderTheme();
    expect(root).not.toHaveAttribute('data-theme-transition');
    await user.click(screen.getByRole('radio', { name: 'Claro' }));
    expect(root).toHaveAttribute('data-theme-transition');
    expect(root).toHaveAttribute('data-theme', 'light');
  });

  it('clicar na opção já ativa não deixa o tema sem escolha', async () => {
    const user = userEvent.setup();
    renderTheme();
    await user.click(screen.getByRole('radio', { name: 'Seguir o sistema' }));
    expect(screen.getByRole('status')).toHaveTextContent('system/light');
  });

  it('o alternador funciona por teclado', async () => {
    const user = userEvent.setup();
    renderTheme();
    screen.getByRole('radio', { name: 'Seguir o sistema' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Escuro' })).toHaveFocus();
    await user.keyboard(' ');
    expect(root).toHaveAttribute('data-theme', 'dark');
  });
});

function DensityProbe() {
  const { density, toggleDensity } = useDensity();
  return <button onClick={toggleDensity}>{density}</button>;
}

describe('DensityProvider', () => {
  it('alterna, marca o <html> e salva', async () => {
    const user = userEvent.setup();
    render(
      <DensityProvider>
        <DensityProbe />
      </DensityProvider>,
    );
    expect(root).toHaveAttribute('data-density', 'comfortable');
    await user.click(screen.getByRole('button', { name: 'comfortable' }));
    expect(root).toHaveAttribute('data-density', 'compact');
    expect(window.localStorage.getItem(DENSITY_STORAGE_KEY)).toBe('compact');
  });

  it('restaura a densidade salva', () => {
    window.localStorage.setItem(DENSITY_STORAGE_KEY, 'compact');
    render(
      <DensityProvider>
        <DensityProbe />
      </DensityProvider>,
    );
    expect(screen.getByRole('button', { name: 'compact' })).toBeInTheDocument();
  });
});
