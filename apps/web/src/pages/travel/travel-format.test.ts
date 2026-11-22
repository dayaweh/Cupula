import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';
import {
  formatTripRange,
  formatTravelAmount,
  formatZonedClock,
  reservationTypeLabel,
  travelAmountMinorFromText,
  travelAmountText,
  travelStatusLabel,
  travelYears,
  tripDestination,
} from './travel-format.ts';

describe('formato de viagens', () => {
  it('mostra o intervalo de datas no formato curto', () => {
    expect(formatTripRange('2027-03-03', '2027-03-09')).toBe('3–9 mar 2027');
    expect(formatTripRange('2027-03-03', '2027-03-03')).toBe('3 mar 2027');
    expect(formatTripRange('2027-02-28', '2027-03-03')).toBe('28 fev – 3 mar 2027');
    expect(formatTripRange('2026-12-30', '2027-01-02')).toBe('30 dez 2026 – 2 jan 2027');
    expect(formatTripRange(null, null)).toBeNull();
  });

  it('mostra o destino pela primeira parada', () => {
    expect(
      tripDestination([
        {
          id: 's1',
          tripId: 't1',
          city: 'Lisboa',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-03',
          endDay: '2027-03-06',
          timeZone: null,
          lat: null,
          lon: null,
          position: 0,
          revision: 1,
        },
      ]),
    ).toEqual({ city: 'Lisboa', country: 'Portugal' });
    expect(tripDestination([])).toBeNull();
  });

  it('traduz os seis status e os tipos de reserva', () => {
    expect(travelStatusLabel(t, 'dream')).toBe('Sonho');
    expect(travelStatusLabel(t, 'planning')).toBe('Planejando');
    expect(travelStatusLabel(t, 'booked')).toBe('Reservada');
    expect(travelStatusLabel(t, 'ongoing')).toBe('Em andamento');
    expect(travelStatusLabel(t, 'done')).toBe('Concluída');
    expect(travelStatusLabel(t, 'cancelled')).toBe('Arquivada');
    expect(reservationTypeLabel(t, 'flight')).toBe('Voo');
    expect(reservationTypeLabel(t, 'stay')).toBe('Hospedagem');
    expect(reservationTypeLabel(t, 'train')).toBe('Trem ou ônibus');
  });

  it('formata valores na moeda original', () => {
    expect(formatTravelAmount(42000, 'EUR')).toBe('€ 420,00');
    expect(formatTravelAmount(4500, 'BRL')).toBe('R$ 45,00');
    expect(formatTravelAmount(1200, 'JPY')).toBe('¥ 1.200');
  });

  it('converte o instante para o fuso do lugar e o do usuário', () => {
    const instant = Date.UTC(2027, 2, 3, 22, 40);
    expect(formatZonedClock(instant, 'Europe/Lisbon')).toBe('22:40');
    expect(formatZonedClock(instant, 'America/Sao_Paulo')).toBe('19:40');
  });

  it('lista os anos a partir do ano local, não do UTC', () => {
    const lastNight = new Date(2026, 11, 31, 23, 30);
    expect(travelYears(lastNight)[0]).toBe(2029);
    expect(travelYears(lastNight)).toHaveLength(8);
  });

  it('converte o valor digitado com as casas da moeda', () => {
    expect(travelAmountText(4500, 'EUR')).toBe('45,00');
    expect(travelAmountText(1200, 'JPY')).toBe('1.200');
    expect(travelAmountMinorFromText('45,00', 'EUR')).toBe(4500);
    expect(travelAmountMinorFromText('1.200', 'JPY')).toBe(1200);
    expect(travelAmountMinorFromText('1,5', 'JPY')).toBeNull();
  });
});
