import { describe, expect, it } from 'vitest';
import type { TravelReservationType } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import type { ManualItineraryItem } from './itinerary.ts';
import {
  derivedReservationItem,
  groupByDay,
  mergeDay,
  moveWithin,
  undatedBox,
} from './itinerary.ts';

const FLIGHT = {
  id: 'res-1',
  type: 'flight' as TravelReservationType,
  title: 'Voo para Lisboa',
  startAt: Date.UTC(2027, 2, 3, 22, 40),
  endAt: Date.UTC(2027, 2, 4, 6, 5),
  timeZone: 'Europe/Lisbon',
  place: 'Lisboa',
  status: 'confirmed' as const,
};

function makeItem(patch: Partial<ManualItineraryItem> = {}): ManualItineraryItem {
  return {
    id: 'item-1',
    day: '2027-03-04',
    position: 0,
    title: 'Pastéis de Belém',
    time: null,
    place: null,
    note: null,
    link: null,
    derived: false,
    revision: 1,
    ...patch,
  };
}

describe('roteiro: derivedReservationItem', () => {
  it('deriva o item no dia e na hora locais da reserva', () => {
    expect(derivedReservationItem(FLIGHT)).toEqual({
      id: 'res-1:r',
      derived: true,
      reservationId: 'res-1',
      day: '2027-03-03',
      time: '22:40',
      title: 'Voo para Lisboa',
      type: 'flight',
      place: 'Lisboa',
      status: 'confirmed',
    });
  });

  it('o dia é o do lugar da reserva, não o de UTC', () => {
    const dinner = {
      ...FLIGHT,
      id: 'res-2',
      type: 'restaurant' as TravelReservationType,
      startAt: Date.UTC(2027, 2, 4, 0, 0),
      timeZone: 'America/Sao_Paulo',
    };
    expect(derivedReservationItem(dinner)).toMatchObject({
      id: 'res-2:r',
      day: '2027-03-03',
      time: '21:00',
    });
  });
});

describe('roteiro: groupByDay', () => {
  const days = ['2027-03-03', '2027-03-04', '2027-03-05'];

  it('agrupa os itens manuais por dia e mantém os dias vazios', () => {
    const item = makeItem();
    expect(groupByDay([item], [], days)).toEqual({
      days: [
        { day: '2027-03-03', items: [] },
        { day: '2027-03-04', items: [item] },
        { day: '2027-03-05', items: [] },
      ],
      undated: { day: null, items: [] },
    });
  });

  it('projeta a reserva viva no dia dela', () => {
    const groups = groupByDay([], [FLIGHT], days);
    expect(groups.days[0]).toEqual({
      day: '2027-03-03',
      items: [
        {
          id: 'res-1:r',
          derived: true,
          reservationId: 'res-1',
          day: '2027-03-03',
          time: '22:40',
          title: 'Voo para Lisboa',
          type: 'flight',
          place: 'Lisboa',
          status: 'confirmed',
        },
      ],
    });
    expect(groups.days[1]).toEqual({ day: '2027-03-04', items: [] });
  });

  it('reserva cancelada não aparece no roteiro', () => {
    const cancelled = { ...FLIGHT, id: 'res-9', status: 'cancelled' as const };
    expect(groupByDay([], [cancelled], days).days[0]).toEqual({ day: '2027-03-03', items: [] });
  });

  it('item sem dia ou fora do intervalo vai para Sem dia', () => {
    const undated = makeItem({ id: 'item-null', day: null, position: 0 });
    const outside = makeItem({ id: 'item-out', day: '2027-03-08', position: 1 });
    const groups = groupByDay([undated, outside], [], days);
    expect(groups.days.every((group) => group.items.length === 0)).toBe(true);
    expect(groups.undated).toEqual({ day: null, items: [undated, outside] });
  });

  it('reserva fora das datas efetivas fica em Sem dia, sem sumir', () => {
    const eve = {
      ...FLIGHT,
      id: 'res-eve',
      startAt: Date.UTC(2027, 2, 2, 23, 0),
      timeZone: 'Europe/Lisbon',
    };
    const groups = groupByDay([], [eve], days);
    expect(groups.days.every((group) => group.items.length === 0)).toBe(true);
    expect(groups.undated.items).toEqual([
      expect.objectContaining({ id: 'res-eve:r', derived: true, day: '2027-03-02' }),
    ]);
    const dream = groupByDay([], [FLIGHT], []);
    expect(dream.days).toEqual([]);
    expect(dream.undated.items.map((item) => item.id)).toEqual(['res-1:r']);
  });

  it('ordena por hora e depois por posição, sem hora no fim', () => {
    const late = makeItem({ id: 'item-late', day: '2027-03-03', position: 2, time: '18:00' });
    const early = makeItem({ id: 'item-early', day: '2027-03-03', position: 0, time: '09:00' });
    const untimed = makeItem({ id: 'item-untimed', day: '2027-03-03', position: 1, time: null });
    const sameTime = makeItem({ id: 'item-same', day: '2027-03-03', position: 3, time: '18:00' });
    const groups = groupByDay([late, early, untimed, sameTime], [FLIGHT], days);
    expect(groups.days[0]?.items.map((item) => item.id)).toEqual([
      'item-early',
      'item-late',
      'item-same',
      'res-1:r',
      'item-untimed',
    ]);
  });
});

describe('roteiro: mergeDay', () => {
  it('junta sem duplicar a mesma reserva', () => {
    const item = makeItem({ id: 'item-1', time: '09:00' });
    const derived = derivedReservationItem(FLIGHT);
    expect(mergeDay([item], [derived, derived]).map((entry) => entry.id)).toEqual([
      'item-1',
      'res-1:r',
    ]);
  });
});

describe('roteiro: moveWithin', () => {
  const list = [
    { id: 'a', day: '2027-03-04', position: 0 },
    { id: 'b', day: '2027-03-04', position: 1 },
    { id: 'c', day: '2027-03-04', position: 2 },
    { id: 'd', day: '2027-03-04', position: 3 },
  ];

  it('move antes do item indicado e reescreve as posições do dia', () => {
    expect(moveWithin(list, 'd', '2027-03-04', 'b')).toEqual({
      previous: [
        { id: 'b', day: '2027-03-04', position: 1 },
        { id: 'c', day: '2027-03-04', position: 2 },
        { id: 'd', day: '2027-03-04', position: 3 },
      ],
      next: [
        { id: 'd', day: '2027-03-04', position: 1 },
        { id: 'b', day: '2027-03-04', position: 2 },
        { id: 'c', day: '2027-03-04', position: 3 },
      ],
    });
  });

  it('mover para outro dia fecha o buraco do dia de origem', () => {
    const withOtherDay = [...list, { id: 'x', day: '2027-03-05', position: 0 }];
    expect(moveWithin(withOtherDay, 'b', '2027-03-05', null)).toEqual({
      previous: [
        { id: 'b', day: '2027-03-04', position: 1 },
        { id: 'c', day: '2027-03-04', position: 2 },
        { id: 'd', day: '2027-03-04', position: 3 },
      ],
      next: [
        { id: 'c', day: '2027-03-04', position: 1 },
        { id: 'd', day: '2027-03-04', position: 2 },
        { id: 'b', day: '2027-03-05', position: 1 },
      ],
    });
  });

  it('recusa referência de outro dia ou o próprio item', () => {
    expect(() => moveWithin(list, 'd', '2027-03-05', 'b')).toThrow(ValidationError);
    expect(() => moveWithin(list, 'd', '2027-03-04', 'd')).toThrow(ValidationError);
  });

  it('move para Sem dia no fim da caixa', () => {
    const withUndated = [...list, { id: 'u', day: null, position: 0 }];
    expect(moveWithin(withUndated, 'a', null, null)).toEqual({
      previous: [
        { id: 'a', day: '2027-03-04', position: 0 },
        { id: 'b', day: '2027-03-04', position: 1 },
        { id: 'c', day: '2027-03-04', position: 2 },
        { id: 'd', day: '2027-03-04', position: 3 },
      ],
      next: [
        { id: 'b', day: '2027-03-04', position: 0 },
        { id: 'c', day: '2027-03-04', position: 1 },
        { id: 'd', day: '2027-03-04', position: 2 },
        { id: 'a', day: null, position: 1 },
      ],
    });
  });
});

describe('roteiro: undatedBox', () => {
  it('junta os itens sem dia e os que saíram do intervalo, por posição', () => {
    const outside = makeItem({ id: 'item-out', day: '2027-03-09', position: 0 });
    const loose = makeItem({ id: 'item-loose', day: null, position: 2 });
    const inside = makeItem({ id: 'item-in', day: '2027-03-04', position: 1 });
    expect(undatedBox([loose, inside, outside], ['2027-03-03', '2027-03-04'])).toEqual([
      outside,
      loose,
    ]);
  });
});
