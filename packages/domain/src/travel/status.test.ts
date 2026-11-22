import { describe, expect, it } from 'vitest';
import { statusOf } from './status.ts';

const RANGE = { startDay: '2027-03-03', endDay: '2027-03-09' };

describe('status: statusOf', () => {
  it('em andamento do dia da ida ao da volta', () => {
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-03',
      }),
    ).toBe('ongoing');
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-06',
      }),
    ).toBe('ongoing');
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-09',
      }),
    ).toBe('ongoing');
  });

  it('concluída depois do dia da volta', () => {
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: true,
        today: '2027-03-10',
      }),
    ).toBe('done');
  });

  it('reservada antes da ida quando há reserva confirmada', () => {
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: true,
        today: '2027-03-02',
      }),
    ).toBe('booked');
  });

  it('planejando antes da ida sem reserva confirmada', () => {
    expect(
      statusOf({
        stored: 'planning',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-02',
      }),
    ).toBe('planning');
  });

  it('cancelada vence datas e reservas', () => {
    expect(
      statusOf({
        stored: 'cancelled',
        range: RANGE,
        hasConfirmedReservation: true,
        today: '2027-03-05',
      }),
    ).toBe('cancelled');
    expect(
      statusOf({
        stored: 'cancelled',
        range: null,
        hasConfirmedReservation: false,
        today: '2027-03-05',
      }),
    ).toBe('cancelled');
  });

  it('sonho é a viagem sem datas, qualquer que seja o status guardado', () => {
    expect(
      statusOf({
        stored: 'planning',
        range: null,
        hasConfirmedReservation: false,
        today: '2027-03-05',
      }),
    ).toBe('dream');
  });

  it('guardado como sonho, com datas ganhas, segue o calendário', () => {
    expect(
      statusOf({
        stored: 'dream',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-01',
      }),
    ).toBe('planning');
    expect(
      statusOf({
        stored: 'dream',
        range: RANGE,
        hasConfirmedReservation: false,
        today: '2027-03-05',
      }),
    ).toBe('ongoing');
  });
});
