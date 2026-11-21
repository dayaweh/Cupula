import { describe, expect, it } from 'vitest';
import type { OverviewPerson } from './overview.ts';
import { nextBirthdays, toContactOrder } from './overview.ts';

const TODAY = '2026-11-21';

function person(patch: Partial<OverviewPerson> = {}): OverviewPerson {
  return {
    id: 'person-1',
    name: 'Helena Prado',
    photoFileId: null,
    birthday: { month: 11, day: 12, year: 1992 },
    contactEveryDays: null,
    cadenceStartedDay: null,
    contactSnoozedUntil: null,
    lastContactDay: null,
    ...patch,
  };
}

describe('overview: nextBirthdays', () => {
  it('devolve os aniversários dentro da janela, do mais próximo ao mais distante', () => {
    const people = [
      person({ id: 'a', name: 'Ana', birthday: { month: 12, day: 5, year: null } }),
      person({ id: 'b', name: 'Bia', birthday: { month: 11, day: 22, year: 1990 } }),
    ];
    expect(nextBirthdays(people, TODAY, 30)).toEqual([
      { personId: 'b', name: 'Bia', photoFileId: null, day: '11-22', age: 36, daysUntil: 1 },
      { personId: 'a', name: 'Ana', photoFileId: null, day: '12-05', age: null, daysUntil: 14 },
    ]);
  });

  it('conta o aniversário de hoje com zero dias', () => {
    const today = person({ birthday: { month: 11, day: 21, year: 2000 } });
    expect(nextBirthdays([today], TODAY, 30)).toEqual([
      {
        personId: 'person-1',
        name: 'Helena Prado',
        photoFileId: null,
        day: '11-21',
        age: 26,
        daysUntil: 0,
      },
    ]);
  });

  it('devolve no máximo três', () => {
    const people = [
      person({ id: 'a', name: 'Ana', birthday: { month: 11, day: 22, year: null } }),
      person({ id: 'b', name: 'Bia', birthday: { month: 11, day: 23, year: null } }),
      person({ id: 'c', name: 'Caio', birthday: { month: 11, day: 24, year: null } }),
      person({ id: 'd', name: 'Dora', birthday: { month: 11, day: 25, year: null } }),
    ];
    expect(nextBirthdays(people, TODAY, 30).map((item) => item.personId)).toEqual(['a', 'b', 'c']);
  });

  it('ignora quem está fora da janela ou não tem aniversário', () => {
    const people = [
      person({ id: 'late', birthday: { month: 12, day: 25, year: null } }),
      person({ id: 'none', birthday: null }),
    ];
    expect(nextBirthdays(people, TODAY, 30)).toEqual([]);
  });

  it('quem nasceu em 29/02 aparece em 28/02 no ano não bissexto', () => {
    const leap = person({ birthday: { month: 2, day: 29, year: 2000 } });
    expect(nextBirthdays([leap], '2027-02-21', 30)).toEqual([
      {
        personId: 'person-1',
        name: 'Helena Prado',
        photoFileId: null,
        day: '02-28',
        age: 27,
        daysUntil: 7,
      },
    ]);
  });

  it('desempata pelo nome', () => {
    const people = [
      person({ id: 'z', name: 'Zeca', birthday: { month: 11, day: 25, year: null } }),
      person({ id: 'a', name: 'Ana', birthday: { month: 11, day: 25, year: null } }),
    ];
    expect(nextBirthdays(people, TODAY, 30).map((item) => item.name)).toEqual(['Ana', 'Zeca']);
  });
});

describe('overview: toContactOrder', () => {
  it('lista só quem tem cadência ligada e venceu, da mais atrasada para a menos', () => {
    const people = [
      person({
        id: 'soon',
        name: 'Bia',
        contactEveryDays: 30,
        cadenceStartedDay: '2026-10-20',
        lastContactDay: '2026-10-22',
      }),
      person({
        id: 'overdue',
        name: 'Ana',
        contactEveryDays: 7,
        cadenceStartedDay: '2026-10-01',
        lastContactDay: '2026-10-10',
      }),
      person({ id: 'off', name: 'Caio', contactEveryDays: null }),
    ];
    expect(toContactOrder(people, TODAY)).toEqual([
      {
        personId: 'overdue',
        name: 'Ana',
        photoFileId: null,
        lastContactDay: '2026-10-10',
        nextDueDay: '2026-10-17',
        daysOverdue: 35,
      },
      {
        personId: 'soon',
        name: 'Bia',
        photoFileId: null,
        lastContactDay: '2026-10-22',
        nextDueDay: '2026-11-21',
        daysOverdue: 0,
      },
    ]);
  });

  it('quem nunca teve contato usa o dia em que a cadência foi ligada', () => {
    const never = person({
      contactEveryDays: 10,
      cadenceStartedDay: '2026-11-05',
      lastContactDay: null,
    });
    expect(toContactOrder([never], TODAY)).toEqual([
      {
        personId: 'person-1',
        name: 'Helena Prado',
        photoFileId: null,
        lastContactDay: null,
        nextDueDay: '2026-11-15',
        daysOverdue: 6,
      },
    ]);
  });

  it('o adiamento tira da lista até o novo prazo', () => {
    const snoozed = person({
      contactEveryDays: 10,
      cadenceStartedDay: '2026-11-05',
      contactSnoozedUntil: '2026-11-24',
    });
    expect(toContactOrder([snoozed], TODAY)).toEqual([]);
  });

  it('desempata pelo nome', () => {
    const people = [
      person({ id: 'z', name: 'Zeca', contactEveryDays: 1, cadenceStartedDay: '2026-11-01' }),
      person({ id: 'a', name: 'Ana', contactEveryDays: 1, cadenceStartedDay: '2026-11-01' }),
    ];
    expect(toContactOrder(people, TODAY).map((item) => item.name)).toEqual(['Ana', 'Zeca']);
  });
});
