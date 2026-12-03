import { Tabs } from '@cupula/ui';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CalendarToolbar } from './calendar-toolbar.tsx';

const noop = () => undefined;

describe('barra do calendário no celular', () => {
  it('mostra o intervalo inteiro numa linha própria, sem truncar nem empurrar os botões', () => {
    render(
      <Tabs value="week">
        <CalendarToolbar
          periodLabel="15/03/2026 – 21/03/2026"
          onPrevious={noop}
          onToday={noop}
          onNext={noop}
          onCreateEvent={noop}
          onOpenSidebar={noop}
        />
      </Tabs>,
    );

    const period = screen.getByText('15/03/2026 – 21/03/2026');
    expect(period.textContent).toBe('15/03/2026 – 21/03/2026');
    expect(period.className).not.toContain('truncate');
    expect(period.className).toContain('max-sm:basis-full');
    expect(period.parentElement).toHaveClass('flex-wrap');
    expect(screen.getByRole('button', { name: 'Hoje' })).toBeVisible();
  });
});
