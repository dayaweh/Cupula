import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecurrenceEditor, ruleFromPreset } from './recurrence-editor.tsx';

/*
 * Editor de recorrência (seções 2.1, 2.10 e 6.1): presets, modo personalizado e a
 * forma canônica que sai daqui. O texto canônico é o mesmo que o domínio produz
 * (`FREQ`, `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTHDAY`, `BYMONTH`, `BYSETPOS`,
 * `WKST`), então o teste compara strings exatas em vez de "contém".
 */

const START_DAY = '2026-11-18'; // quarta-feira
const TIME_ZONE = 'America/Sao_Paulo';

function renderEditor(value: string | null, onChange = vi.fn()) {
  const view = render(
    <RecurrenceEditor
      value={value}
      startDay={START_DAY}
      timeZone={TIME_ZONE}
      onChange={onChange}
    />,
  );
  return { ...view, onChange };
}

describe('presets', () => {
  it('gera a RRULE canônica de cada preset', () => {
    expect(ruleFromPreset('none', START_DAY)).toBeNull();
    expect(ruleFromPreset('custom', START_DAY)).toBeNull();
    expect(ruleFromPreset('daily', START_DAY)).toBe('FREQ=DAILY');
    expect(ruleFromPreset('weekdays', START_DAY)).toBe('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(ruleFromPreset('weekly', START_DAY)).toBe('FREQ=WEEKLY;BYDAY=WE');
    expect(ruleFromPreset('monthly', START_DAY)).toBe('FREQ=MONTHLY;BYMONTHDAY=18');
    expect(ruleFromPreset('yearly', START_DAY)).toBe('FREQ=YEARLY;BYMONTHDAY=18;BYMONTH=11');
  });

  it('começa sem repetição e emite o preset escolhido', async () => {
    const user = userEvent.setup();
    const { onChange } = renderEditor(null);

    expect(screen.getByLabelText('Repetição')).toHaveValue('none');
    expect(screen.getByText('Não repete.')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Repetição'), 'weekly');
    expect(onChange).toHaveBeenLastCalledWith('FREQ=WEEKLY;BYDAY=WE');
    expect(screen.getByText('Regra: FREQ=WEEKLY;BYDAY=WE')).toBeInTheDocument();
  });

  it('desfaz a repetição ao escolher "Não repete"', async () => {
    const user = userEvent.setup();
    const { onChange } = renderEditor('FREQ=WEEKLY;BYDAY=WE');

    await user.selectOptions(screen.getByLabelText('Repetição'), 'none');
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByText('Não repete.')).toBeInTheDocument();
  });
});

describe('personalizado', () => {
  it('compõe frequência, intervalo, dias, contagem e data final', async () => {
    const user = userEvent.setup();
    const { onChange } = renderEditor('FREQ=WEEKLY;BYDAY=WE');

    await user.selectOptions(screen.getByLabelText('Repetição'), 'custom');
    expect(screen.getByRole('radio', { name: 'Semanal' })).toBeChecked();

    const interval = screen.getByLabelText('A cada');
    await user.clear(interval);
    await user.type(interval, '2');
    expect(onChange).toHaveBeenLastCalledWith('FREQ=WEEKLY;INTERVAL=2;BYDAY=WE');

    await user.click(screen.getByRole('checkbox', { name: 'terça-feira' }));
    expect(onChange).toHaveBeenLastCalledWith('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,WE');

    await user.click(screen.getByRole('checkbox', { name: 'quarta-feira' }));
    expect(onChange).toHaveBeenLastCalledWith('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU');

    await user.click(screen.getByRole('radio', { name: 'Mensal' }));
    expect(onChange).toHaveBeenLastCalledWith('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=18');

    const monthDay = screen.getByLabelText('Dia do mês');
    await user.clear(monthDay);
    await user.type(monthDay, '15');
    expect(onChange).toHaveBeenLastCalledWith('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=15');

    await user.click(screen.getByRole('radio', { name: 'Depois de' }));
    expect(onChange).toHaveBeenLastCalledWith('FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYMONTHDAY=15');

    const count = screen.getByLabelText('Número de ocorrências');
    await user.clear(count);
    await user.type(count, '5');
    expect(onChange).toHaveBeenLastCalledWith('FREQ=MONTHLY;INTERVAL=2;COUNT=5;BYMONTHDAY=15');

    await user.click(screen.getByRole('radio', { name: 'Em uma data' }));
    const until = screen.getByLabelText('Data final');
    await user.type(until, '2026-12-31');
    expect(onChange).toHaveBeenLastCalledWith(
      'FREQ=MONTHLY;INTERVAL=2;UNTIL=20270101T025959Z;BYMONTHDAY=15',
    );
  });

  it('monta a regra anual na ordem canônica e aceita mês e dia próprios', async () => {
    const user = userEvent.setup();
    const { onChange } = renderEditor(null);

    await user.selectOptions(screen.getByLabelText('Repetição'), 'custom');
    await user.click(screen.getByRole('radio', { name: 'Anual' }));

    const month = screen.getByLabelText('Mês');
    await user.selectOptions(month, '3');

    const monthDay = screen.getByLabelText('Dia do mês');
    await user.clear(monthDay);
    await user.type(monthDay, '8');

    expect(onChange).toHaveBeenLastCalledWith('FREQ=YEARLY;BYMONTHDAY=8;BYMONTH=3');
  });

  it('lê uma regra existente e a devolve canonizada', () => {
    renderEditor('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,WE;COUNT=5');

    expect(screen.getByLabelText('Repetição')).toHaveValue('custom');
    expect(screen.getByLabelText('A cada')).toHaveValue(2);
    expect(screen.getByLabelText('Número de ocorrências')).toHaveValue(5);
    expect(
      screen.getByText('Regra: FREQ=WEEKLY;INTERVAL=2;COUNT=5;BYDAY=TU,WE'),
    ).toBeInTheDocument();
  });

  it('recusa intervalo, contagem e data final inválidos sem emitir regra', async () => {
    const user = userEvent.setup();
    const { onChange } = renderEditor(null);

    await user.selectOptions(screen.getByLabelText('Repetição'), 'custom');
    await user.click(screen.getByRole('radio', { name: 'Semanal' }));

    const interval = screen.getByLabelText('A cada');
    await user.clear(interval);
    await user.type(interval, '0');
    expect(screen.getByText('Use um intervalo de 1 a 366.')).toBeInTheDocument();

    await user.clear(interval);
    await user.type(interval, '1');
    expect(onChange).toHaveBeenLastCalledWith('FREQ=WEEKLY;BYDAY=WE');

    await user.click(screen.getByRole('radio', { name: 'Depois de' }));
    const count = screen.getByLabelText('Número de ocorrências');
    await user.clear(count);
    await user.type(count, '0');
    expect(screen.getByText('Use um número de 1 a 500.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: 'Em uma data' }));
    expect(
      screen.getByText('A data final precisa ser a partir do início e caber em 50 anos.'),
    ).toBeInTheDocument();
  });

  it('desabilita a edição durante o salvamento', () => {
    render(
      <RecurrenceEditor
        value={null}
        startDay={START_DAY}
        timeZone={TIME_ZONE}
        disabled
        onChange={() => undefined}
      />,
    );
    expect(screen.getByLabelText('Repetição')).toBeDisabled();
  });
});
