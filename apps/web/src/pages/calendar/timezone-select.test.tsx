import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  TimezoneSelect,
  addDaysToDay,
  dayOfMonthOf,
  dayOfWeekOf,
  endOfDayInstant,
  isValidTimeZone,
  monthOfDay,
  parseZonedDateTimeInput,
  zoneOffsetLabel,
  zonedDateTimeInputValue,
} from './timezone-select.tsx';

/*
 * Fuso do evento (seções 2.2, 6.2 e 7.2): o seletor, as conversões de hora de parede
 * para instante UTC e o dia local dos presets de recorrência. Os casos de DST usam
 * Nova York porque o deslocamento muda em março e novembro.
 */

describe('conversões de fuso', () => {
  it('lê e escreve a hora de parede de São Paulo', () => {
    const instant = parseZonedDateTimeInput('2026-11-15T09:00', 'America/Sao_Paulo');
    expect(instant).toBe(Date.UTC(2026, 10, 15, 12, 0));
    expect(zonedDateTimeInputValue(Date.UTC(2026, 10, 15, 12, 0), 'America/Sao_Paulo')).toBe(
      '2026-11-15T09:00',
    );
  });

  it('trata o horário de verão de Nova York nos dois lados', () => {
    // 15/01 está em EST (UTC−5); 08/03 já está em EDT (UTC−4).
    expect(parseZonedDateTimeInput('2026-01-15T09:00', 'America/New_York')).toBe(
      Date.UTC(2026, 0, 15, 14, 0),
    );
    expect(parseZonedDateTimeInput('2026-03-08T09:00', 'America/New_York')).toBe(
      Date.UTC(2026, 2, 8, 13, 0),
    );
  });

  it('leva a hora inexistente para o primeiro instante válido depois do buraco', () => {
    const instant = parseZonedDateTimeInput('2026-03-08T02:30', 'America/New_York');
    expect(instant).not.toBeNull();
    if (instant === null) return;
    const wall = zonedDateTimeInputValue(instant, 'America/New_York');
    expect(wall > '2026-03-08T02:30').toBe(true);
    expect(wall < '2026-03-08T04:00').toBe(true);
  });

  it('recusa data ou hora inválida', () => {
    expect(parseZonedDateTimeInput('2026-02-30T09:00', 'America/Sao_Paulo')).toBeNull();
    expect(parseZonedDateTimeInput('2026-11-15T24:00', 'America/Sao_Paulo')).toBeNull();
    expect(parseZonedDateTimeInput('2026-11-15', 'America/Sao_Paulo')).toBeNull();
    expect(parseZonedDateTimeInput('', 'America/Sao_Paulo')).toBeNull();
  });

  it('acha o último instante do dia local', () => {
    expect(endOfDayInstant('2026-11-15', 'America/Sao_Paulo')).toBe(
      Date.UTC(2026, 10, 16, 2, 59, 59),
    );
    expect(endOfDayInstant('2026-02-30', 'America/Sao_Paulo')).toBeNull();
  });

  it('deriva dia da semana, dia do mês e mês de uma data de calendário', () => {
    expect(dayOfWeekOf('2026-11-15')).toBe('SU');
    expect(dayOfWeekOf('2026-11-16')).toBe('MO');
    expect(dayOfWeekOf('2026-11-18')).toBe('WE');
    expect(dayOfMonthOf('2026-11-18')).toBe(18);
    expect(monthOfDay('2026-11-18')).toBe(11);
  });

  it('soma dias corridos atravessando mês e ano', () => {
    expect(addDaysToDay('2026-11-30', 1)).toBe('2026-12-01');
    expect(addDaysToDay('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDay('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('reconhece a lista IANA e recusa nome fora dela', () => {
    expect(isValidTimeZone('America/Sao_Paulo')).toBe(true);
    expect(isValidTimeZone('Europe/Lisbon')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('../../etc/passwd')).toBe(false);
    expect(isValidTimeZone('Foo/Bar')).toBe(false);
  });

  it('mostra o deslocamento atual do fuso', () => {
    expect(zoneOffsetLabel('America/Sao_Paulo')).not.toBe('');
    expect(zoneOffsetLabel('Fuso/Inválido')).toBe('');
  });
});

describe('seletor de fuso', () => {
  it('oferece o fuso do sistema e troca o valor escolhido', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TimezoneSelect
        value="America/Sao_Paulo"
        systemTimeZone="America/Sao_Paulo"
        onChange={onChange}
      />,
    );

    const select = screen.getByLabelText('Fuso do evento');
    expect(select).toHaveValue('America/Sao_Paulo');
    expect(
      screen.getByRole('option', { name: 'Usar o fuso do sistema (America/Sao_Paulo)' }),
    ).toBeInTheDocument();

    await user.selectOptions(select, 'Europe/Lisbon');
    expect(onChange).toHaveBeenCalledWith('Europe/Lisbon');
  });

  it('mantém visível um fuso que não está na lista curta', () => {
    render(
      <TimezoneSelect
        value="Asia/Kathmandu"
        systemTimeZone="America/Sao_Paulo"
        onChange={() => undefined}
      />,
    );

    expect(screen.getByLabelText('Fuso do evento')).toHaveValue('Asia/Kathmandu');
    expect(screen.getByRole('option', { name: /fuso atual/ })).toHaveValue('Asia/Kathmandu');
  });

  it('desabilita o seletor durante o salvamento', () => {
    render(
      <TimezoneSelect
        value="America/Sao_Paulo"
        systemTimeZone="America/Sao_Paulo"
        onChange={() => undefined}
        disabled
      />,
    );
    expect(screen.getByLabelText('Fuso do evento')).toBeDisabled();
  });
});
