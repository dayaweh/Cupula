import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import type { PersonBirthday, PersonDateInput } from './dates.ts';
import { ageOn, dateOccurrenceIn, nextBirthday, occurrencesInRange } from './dates.ts';

const HELENA: PersonBirthday = { month: 11, day: 12, year: 1992 };
const LEAP: PersonBirthday = { month: 2, day: 29, year: 2000 };

function makeDate(patch: Partial<PersonDateInput> = {}): PersonDateInput {
  return {
    id: 'date-1',
    label: 'Casamento',
    month: 5,
    day: 3,
    year: 2018,
    yearly: true,
    ...patch,
  };
}

describe('datas: nextBirthday', () => {
  it('devolve o aniversário do próprio ano quando ainda não chegou', () => {
    expect(nextBirthday(HELENA, '2026-11-01')).toBe('2026-11-12');
  });

  it('conta o próprio dia como o próximo aniversário', () => {
    expect(nextBirthday(HELENA, '2026-11-12')).toBe('2026-11-12');
  });

  it('passa para o ano seguinte depois do aniversário', () => {
    expect(nextBirthday(HELENA, '2026-11-13')).toBe('2027-11-12');
  });

  it('lembra 29/02 em 28/02 no ano não bissexto', () => {
    expect(nextBirthday(LEAP, '2027-02-01')).toBe('2027-02-28');
    expect(nextBirthday(LEAP, '2027-02-28')).toBe('2027-02-28');
    expect(nextBirthday(LEAP, '2027-03-01')).toBe('2028-02-29');
  });

  it('recusa mês e dia inexistentes', () => {
    expect(() => nextBirthday({ month: 13, day: 1, year: null }, '2026-01-01')).toThrow(
      ValidationError,
    );
    expect(() => nextBirthday({ month: 4, day: 31, year: null }, '2026-01-01')).toThrow(
      ValidationError,
    );
    expect(() => nextBirthday({ month: 2, day: 30, year: null }, '2026-01-01')).toThrow(
      ValidationError,
    );
  });
});

describe('datas: ageOn', () => {
  it('conta os anos completos na data da ocorrência', () => {
    expect(ageOn(HELENA, '2026-11-12')).toBe(34);
    expect(ageOn(HELENA, '2026-11-11')).toBe(33);
    expect(ageOn(HELENA, '2027-03-01')).toBe(34);
  });

  it('quem nasceu em 29/02 completa anos em 28/02 do ano não bissexto', () => {
    expect(ageOn(LEAP, '2027-02-28')).toBe(27);
    expect(ageOn(LEAP, '2027-02-27')).toBe(26);
    expect(ageOn(LEAP, '2028-02-29')).toBe(28);
  });

  it('sem ano não há idade', () => {
    expect(ageOn({ month: 11, day: 12, year: null }, '2026-11-12')).toBeNull();
  });
});

describe('datas: dateOccurrenceIn', () => {
  it('data anual acontece todo ano no mesmo mês e dia', () => {
    expect(dateOccurrenceIn(2026, makeDate())).toBe('2026-05-03');
    expect(dateOccurrenceIn(2030, makeDate())).toBe('2030-05-03');
  });

  it('data única só acontece no ano dela', () => {
    const unique = makeDate({ yearly: false, year: 2018 });
    expect(dateOccurrenceIn(2018, unique)).toBe('2018-05-03');
    expect(dateOccurrenceIn(2026, unique)).toBeNull();
  });

  it('data anual em 29/02 acontece em 28/02 no ano não bissexto', () => {
    const leapDate = makeDate({ month: 2, day: 29, year: 2020 });
    expect(dateOccurrenceIn(2027, leapDate)).toBe('2027-02-28');
    expect(dateOccurrenceIn(2028, leapDate)).toBe('2028-02-29');
  });

  it('data anual com ano não acontece antes do ano dela', () => {
    expect(dateOccurrenceIn(2017, makeDate())).toBeNull();
  });
});

describe('datas: occurrencesInRange', () => {
  const person = {
    birthday: HELENA,
    dates: [
      makeDate(),
      makeDate({ id: 'date-2', label: 'Mudança', month: 11, day: 20, yearly: true }),
    ],
  };

  it('devolve aniversário e datas anuais dentro da janela, em ordem', () => {
    expect(occurrencesInRange(person, '2026-11-01', '2026-11-30')).toEqual([
      { kind: 'birthday', day: '2026-11-12', age: 34, dateId: null, label: null },
      { kind: 'date', day: '2026-11-20', age: null, dateId: 'date-2', label: 'Mudança' },
    ]);
  });

  it('inclui a data uma vez só no dia dela e não repete a anual', () => {
    const withUnique = {
      birthday: null,
      dates: [makeDate({ id: 'date-9', label: 'Formatura', yearly: false, year: 2026 })],
    };
    expect(occurrencesInRange(withUnique, '2026-01-01', '2026-12-31')).toEqual([
      { kind: 'date', day: '2026-05-03', age: null, dateId: 'date-9', label: 'Formatura' },
    ]);
  });

  it('atravessa a virada do ano', () => {
    const birthday = { month: 1, day: 2, year: null };
    expect(occurrencesInRange({ birthday, dates: [] }, '2026-12-28', '2027-01-05')).toEqual([
      { kind: 'birthday', day: '2027-01-02', age: null, dateId: null, label: null },
    ]);
  });

  it('recusa janela invertida', () => {
    expect(() => occurrencesInRange(person, '2026-11-30', '2026-11-01')).toThrow(ValidationError);
  });
});
