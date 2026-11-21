import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { createEvent, getEvent } from './calendar.ts';
import { completeTask, createTask, updateTask } from './tasks.ts';
import {
  addPersonDate,
  addPersonInteraction,
  createPerson,
  deletePerson,
  deletePersonPhoto,
  exportPeopleVCard,
  getPerson,
  getPersonImpact,
  getPeopleOverview,
  isPersonConflict,
  linkPersonNote,
  listBirthdays,
  listMentionTargets,
  listPeople,
  listPersonDates,
  listPersonEvents,
  listPersonInteractions,
  listPersonNotes,
  listPersonTasks,
  listToContact,
  markPersonContacted,
  previewPeopleImport,
  commitPeopleImport,
  undoPeopleImport,
  removePersonDate,
  removePersonInteraction,
  setPersonCadence,
  snoozePerson,
  updatePerson,
  updatePersonDate,
  updatePersonInteraction,
  uploadPersonPhoto,
} from './people.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente de Pessoas: lista', () => {
  it('lista por nome, filtra por círculo, área e busca, e pagina por cursor', async () => {
    const api = setup();
    const family = api.circles.find((circle) => circle.name === 'Família');
    const work = api.circles.find((circle) => circle.name === 'Trabalho');
    if (family === undefined || work === undefined) throw new Error('Semente ausente no fake.');
    const area = api.addLifeArea('Casa');
    api.addPerson('Tomás Alves', { circleIds: [work.id] });
    api.addPerson('Helena Prado', {
      nickname: 'Lena',
      company: 'Prado Arquitetura',
      birthMonth: 11,
      birthDay: 15,
      birthYear: 1992,
      circleIds: [family.id],
      lifeAreaId: area.id,
      emails: [{ label: 'Pessoal', address: 'helena@prado.dev' }],
      phones: [{ label: 'Celular', number: '+55 (11) 98765-4321' }],
      tagIds: [],
    });
    api.addPerson('Ana Beatriz');

    const all = await listPeople();
    expect(all.items.map((person) => person.name)).toEqual([
      'Ana Beatriz',
      'Helena Prado',
      'Tomás Alves',
    ]);
    expect(all.items[1]?.nickname).toBe('Lena');
    expect(all.items[1]?.birthday).toEqual({ month: 11, day: 15, year: 1992 });
    expect(all.items[1]?.nextBirthday).toEqual({ day: '11-15', age: 34 });
    expect(all.items[1]?.circles.map((circle) => circle.name)).toEqual(['Família']);

    const inCircle = await listPeople({ circleId: family.id });
    expect(inCircle.items.map((person) => person.name)).toEqual(['Helena Prado']);

    const inArea = await listPeople({ areaId: area.id });
    expect(inArea.items.map((person) => person.name)).toEqual(['Helena Prado']);

    expect((await listPeople({ q: 'hel' })).items.map((person) => person.name)).toEqual([
      'Helena Prado',
    ]);
    expect((await listPeople({ q: '98765' })).items.map((person) => person.name)).toEqual([
      'Helena Prado',
    ]);
    expect((await listPeople({ q: 'arquitetura' })).items.map((person) => person.name)).toEqual([
      'Helena Prado',
    ]);

    const page = await listPeople({ limit: 2 });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBe('2');
    const next = await listPeople({
      limit: 2,
      ...(page.nextCursor === null ? {} : { cursor: page.nextCursor }),
    });
    expect(next.items.map((person) => person.name)).toEqual(['Tomás Alves']);
    expect(next.nextCursor).toBeNull();
    expect(api.callsTo('GET', '/people')[0]?.query.get('limit')).toBe('50');
  });

  it('calcula último contato, prazo e vencimento pela cadência (2.3/2.4)', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado', { contactEveryDays: 30 });
    api.addPersonInteraction(helena.id, {
      kind: 'call',
      occurredOn: '2026-10-01',
      summary: 'Ligação rápida',
    });
    const tomas = api.addPerson('Tomás Alves');

    const helenaSummary = (await listPeople()).items.find((item) => item.id === helena.id);
    expect(helenaSummary?.lastContactDay).toBe('2026-10-01');
    expect(helenaSummary?.contactEveryDays).toBe(30);
    expect(helenaSummary?.nextDueDay).toBe('2026-10-31');
    expect(helenaSummary?.isDue).toBe(true);

    const tomasSummary = (await listPeople()).items.find((item) => item.id === tomas.id);
    expect(tomasSummary?.lastContactDay).toBeNull();
    expect(tomasSummary?.nextDueDay).toBeNull();
    expect(tomasSummary?.isDue).toBe(false);

    const due = await listToContact();
    expect(due.items.map((item) => item.name)).toEqual(['Helena Prado']);
    expect(due.items[0]?.lastContactDay).toBe('2026-10-01');

    const overview = await getPeopleOverview();
    expect(overview.toContact.map((item) => item.personId)).toEqual([helena.id]);
    expect(overview.toContact[0]?.daysOverdue).toBe(13);
  });
});

describe('cliente de Pessoas: aniversários', () => {
  it('devolve o mês pedido com dia e idade, e a Início com os próximos 30 dias', async () => {
    const api = setup();
    api.addPerson('Helena Prado', { birthMonth: 11, birthDay: 15, birthYear: 1992 });
    api.addPerson('Tomás Alves', { birthMonth: 11, birthDay: 20 });
    api.addPerson('Ana Beatriz', { birthMonth: 2, birthDay: 3, birthYear: 1990 });

    const month = await listBirthdays(11);
    expect(month.month).toBe(11);
    expect(month.items.map((item) => [item.name, item.day, item.age])).toEqual([
      ['Helena Prado', '11-15', 34],
      ['Tomás Alves', '11-20', null],
    ]);

    const overview = await getPeopleOverview();
    expect(
      overview.birthdays.map((item) => [item.name, item.day, item.age, item.daysUntil]),
    ).toEqual([
      ['Helena Prado', '11-15', 34, 2],
      ['Tomás Alves', '11-20', null, 7],
    ]);
  });

  it('lembra 29/02 em 28/02 no ano não bissexto (2.5)', async () => {
    const api = setup();
    api.addPerson('Bento', { birthMonth: 2, birthDay: 29, birthYear: 2000 });
    const month = await listBirthdays(2);
    expect(month.items[0]).toMatchObject({ day: '02-28', age: 27 });
  });
});

describe('cliente de Pessoas: detalhe e autocomplete', () => {
  it('lê o detalhe com listas, datas, nota ligada e contadores', async () => {
    const api = setup();
    const circle = api.circles.find((item) => item.name === 'Família');
    if (circle === undefined) throw new Error('Semente ausente no fake.');
    const page = api.addPage('Helena');
    const person = api.addPerson('Helena Prado', {
      nickname: 'Lena',
      company: 'Prado Arquitetura',
      role: 'Arquiteta',
      metWhere: 'Faculdade',
      circleIds: [circle.id],
      emails: [{ label: 'Pessoal', address: 'helena@prado.dev' }],
      phones: [{ label: 'Celular', number: '11 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      pageId: page.id,
    });
    api.addPersonDate(person.id, {
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });

    const detail = await getPerson(person.id);
    expect(detail.metWhere).toBe('Faculdade');
    expect(detail.emails.map((email) => email.label)).toEqual(['Pessoal']);
    expect(detail.phones[0]?.number).toBe('11 98765-4321');
    expect(detail.links[0]?.url).toBe('https://instagram.com/helena');
    expect(detail.page).toMatchObject({ id: page.id, title: 'Helena', deletedAt: null });
    expect(detail.dates.map((date) => [date.label, date.month, date.day, date.yearly])).toEqual([
      ['Casamento', 5, 3, true],
    ]);
    expect(detail.counters).toEqual({
      interactions: 0,
      mentions: 0,
      notes: 0,
      events: 0,
      tasks: 0,
    });
    expect(detail.importBatchId).toBeNull();

    const impact = await getPersonImpact(person.id);
    expect(impact).toEqual({ mentions: 0, notes: 0, events: 0, tasks: 0, interactions: 0 });
  });

  it('devolve 404 para id desconhecido', async () => {
    setup();
    const error = await getPerson('00000000-0000-7000-8000-000000000999').then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).not.toBeNull();
  });

  it('autocomplete da menção filtra por nome ou apelido com teto de 8 (2.11)', async () => {
    const api = setup();
    api.addPerson('Helena Prado', { nickname: 'Lena' });
    api.addPerson('Heloísa Dias');

    const targets = await listMentionTargets('hel');
    expect(targets.items.map((item) => item.name)).toEqual(['Helena Prado', 'Heloísa Dias']);
    expect(targets.items[0]).toMatchObject({ nickname: 'Lena', photoFileId: null });

    const byNickname = await listMentionTargets('len');
    expect(byNickname.items.map((item) => item.name)).toEqual(['Helena Prado']);
    expect(api.callsTo('GET', '/people/mention-targets')[0]?.query.get('limit')).toBe('8');
  });
});

describe('cliente de Pessoas: coleções do detalhe', () => {
  it('lê interações manuais e encontros derivados em ordem decrescente', async () => {
    const api = setup();
    const person = api.addPerson('Helena Prado');
    const calendar = api.addCalendar('Pessoal');
    api.addPersonInteraction(person.id, {
      kind: 'call',
      occurredOn: '2026-11-01',
      summary: 'Ligação',
    });
    api.addEvent({
      calendarId: calendar.id,
      title: 'Almoço com Helena',
      startAt: Date.UTC(2026, 10, 10, 12, 0),
      endAt: Date.UTC(2026, 10, 10, 13, 0),
      personIds: [person.id],
    });

    const list = await listPersonInteractions(person.id);
    expect(list.items).toHaveLength(2);
    expect(list.items[0]).toMatchObject({
      derived: true,
      kind: 'meeting',
      occurredOn: '2026-11-10',
    });
    expect(list.items[1]).toMatchObject({ derived: false, kind: 'call', occurredOn: '2026-11-01' });

    const dates = await listPersonDates(person.id);
    expect(dates.items).toEqual([]);

    const tasks = await listPersonTasks(person.id);
    expect(tasks.items).toEqual([]);

    const events = await listPersonEvents(person.id, {
      from: Date.UTC(2026, 10, 1),
      to: Date.UTC(2026, 11, 1),
    });
    expect(events.items.map((event) => event.title)).toEqual(['Almoço com Helena']);

    const notes = await listPersonNotes(person.id);
    expect(notes).toEqual({ items: [], nextCursor: null });
  });

  it('lista as notas que mencionam a pessoa, sem a nota só ligada (2.7)', async () => {
    const api = setup();
    const linkedOnly = api.addPage('Helena');
    const helena = api.addPerson('Helena Prado', { pageId: linkedOnly.id });
    const mentioned = api.addPage('Almoço de domingo', {
      icon: '🍲',
      doc: {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: api.id() },
            content: [
              { type: 'text', text: 'Almocei com ' },
              { type: 'personMention', attrs: { personId: helena.id, name: 'Helena Prado' } },
            ],
          },
        ],
      },
    });

    const notes = await listPersonNotes(helena.id);
    expect(notes.items.map((item) => [item.pageId, item.title, item.icon])).toEqual([
      [mentioned.id, 'Almoço de domingo', '🍲'],
    ]);
    expect(notes.nextCursor).toBeNull();
    expect((await getPerson(helena.id)).counters).toEqual({
      interactions: 0,
      mentions: 1,
      notes: 1,
      events: 0,
      tasks: 0,
    });
  });
});

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Pessoas: escrita', () => {
  it('cria com listas, atualiza substituindo o conjunto e sobe o 409 de revisão', async () => {
    const api = setup();
    const familyCircle = api.circles.find((circle) => circle.name === 'Família');
    if (familyCircle === undefined) throw new Error('Semente ausente no fake.');
    const page = api.addPage('Helena');
    const created = await createPerson({
      name: 'Helena Prado',
      nickname: 'Lena',
      birthday: { month: 11, day: 12, year: 1992 },
      emails: [
        { label: 'Pessoal', address: 'helena@prado.dev' },
        { label: 'Trabalho', address: 'helena@arquitetura.com' },
      ],
      phones: [{ label: 'Celular', number: '+55 11 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      dates: [{ label: 'Casamento', month: 5, day: 3, year: 2018, yearly: true }],
      circleIds: [familyCircle.id],
      pageId: page.id,
      remindDaysBefore: 5,
    });

    expect(created.name).toBe('Helena Prado');
    expect(created.emails).toHaveLength(2);
    expect(created.birthday).toEqual({ month: 11, day: 12, year: 1992 });
    expect(created.page).toMatchObject({ id: page.id });
    expect(created.dates.map((date) => date.label)).toEqual(['Casamento']);
    expect(created.circles.map((circle) => circle.name)).toEqual(['Família']);
    expect(created.revision).toBe(1);

    const updated = await updatePerson(created.id, {
      baseRevision: 1,
      name: 'Helena P.',
      company: 'Prado Arquitetura',
      emails: [{ label: 'Pessoal', address: 'helena@prado.dev' }],
      phones: [],
    });
    expect(updated.name).toBe('Helena P.');
    expect(updated.revision).toBe(2);
    expect(updated.emails.map((email) => email.label)).toEqual(['Pessoal']);
    expect(updated.phones).toEqual([]);
    expect(updated.birthday).toEqual({ month: 11, day: 12, year: 1992 });

    const conflict = await failureOf(
      updatePerson(created.id, { baseRevision: 1, name: 'Outra aba' }),
    );
    expect(isPersonConflict(conflict)).toBe(true);
    if (!isPersonConflict(conflict)) throw new Error('Era conflito de pessoa.');
    expect(conflict.personId).toBe(created.id);
    expect(conflict.currentRevision).toBe(2);
  });

  it('apaga com desfazer, devolve o impacto e desliga tarefas e eventos', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado');
    api.addPersonInteraction(helena.id, {
      kind: 'call',
      occurredOn: '2026-11-01',
      summary: 'Ligação',
    });
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Almoço',
      startAt: Date.UTC(2026, 10, 10, 12, 0),
      endAt: Date.UTC(2026, 10, 10, 13, 0),
      personIds: [helena.id],
    });
    const task = api.addTask('Ligar de volta', { personIds: [helena.id] });

    const impact = await getPersonImpact(helena.id);
    expect(impact).toEqual({ mentions: 0, notes: 0, events: 1, tasks: 1, interactions: 1 });

    const result = await deletePerson(helena.id);
    expect(result).toEqual({ ok: true, impact });

    const gone = await failureOf(getPerson(helena.id));
    expect(gone).not.toBeNull();

    const eventAfter = await getEvent(event.id);
    expect(eventAfter.people ?? []).toEqual([]);
    expect(api.tasks.find((item) => item.id === task.id)?.deletedAt).toBeNull();
  });

  it('"falei com ela" cria interação de hoje e zera o prazo; adiar move o vencimento', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado', {
      contactEveryDays: 30,
      cadenceStartedDay: '2026-09-01',
    });
    expect((await getPerson(helena.id)).isDue).toBe(true);

    const contacted = await markPersonContacted(helena.id);
    expect(contacted.lastContactDay).toBe('2026-11-13');
    expect(contacted.nextDueDay).toBe('2026-12-13');
    expect(contacted.isDue).toBe(false);
    expect(contacted.counters.interactions).toBe(1);
    const interactions = await listPersonInteractions(helena.id);
    expect(interactions.items[0]).toMatchObject({
      kind: 'other',
      occurredOn: '2026-11-13',
      summary: 'Falei com ela',
      derived: false,
    });

    const tomas = api.addPerson('Tomás Alves', {
      contactEveryDays: 30,
      cadenceStartedDay: '2026-08-01',
    });
    const snoozed = await snoozePerson(tomas.id, { days: 3 });
    expect(snoozed.nextDueDay).toBe('2026-11-16');
    expect(snoozed.isDue).toBe(false);
    expect((await listToContact()).items.map((item) => item.id)).toEqual([]);
  });

  it('liga, desliga e troca a cadência sem apagar interação (2.4)', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado');
    api.addPersonInteraction(helena.id, {
      kind: 'call',
      occurredOn: '2026-11-10',
      summary: 'Ligação',
    });
    const current = await getPerson(helena.id);

    const on = await setPersonCadence(helena.id, {
      everyDays: 7,
      baseRevision: current.revision,
    });
    expect(on.cadence.startedDay).toBe('2026-11-13');
    expect(on.nextDueDay).toBe('2026-11-17');
    expect(on.contactEveryDays).toBe(7);

    const off = await setPersonCadence(helena.id, {
      everyDays: null,
      baseRevision: on.revision,
    });
    expect(off.cadence.startedDay).toBeNull();
    expect(off.contactEveryDays).toBeNull();
    expect(off.nextDueDay).toBeNull();
    expect(off.lastContactDay).toBe('2026-11-10');
  });

  it('cria, edita e apaga datas com revisão', async () => {
    const api = setup();
    const person = api.addPerson('Helena Prado');
    const created = await addPersonDate(person.id, {
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
    expect(created).toMatchObject({ label: 'Casamento', month: 5, day: 3, yearly: true });

    const updated = await updatePersonDate(person.id, created.id, {
      baseRevision: 1,
      label: 'Casamento na praia',
    });
    expect(updated.revision).toBe(2);
    expect(updated.label).toBe('Casamento na praia');

    const removed = await removePersonDate(person.id, created.id);
    expect(removed).toEqual({ ok: true });
    expect((await listPersonDates(person.id)).items).toEqual([]);
  });

  it('edita e apaga interações, recusando data futura e id de outra pessoa', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado');
    const tomas = api.addPerson('Tomás Alves');

    const future = await failureOf(
      addPersonInteraction(helena.id, {
        kind: 'call',
        occurredOn: '2099-01-01',
        summary: 'Ainda não aconteceu',
      }),
    );
    expect(future).not.toBeNull();

    const created = await addPersonInteraction(helena.id, {
      kind: 'meeting',
      occurredOn: '2026-11-10',
      summary: 'Almoço',
    });
    if (created.derived) throw new Error('A interação manual voltou como derivada.');
    const updated = await updatePersonInteraction(helena.id, created.id, {
      baseRevision: created.revision,
      summary: 'Almoço longo',
    });
    expect(updated.summary).toBe('Almoço longo');
    if (updated.derived) throw new Error('A interação editada voltou como derivada.');
    expect(updated.revision).toBe(2);

    const wrongPerson = await failureOf(removePersonInteraction(tomas.id, created.id));
    expect(wrongPerson).not.toBeNull();

    const removed = await removePersonInteraction(helena.id, created.id);
    expect(removed).toEqual({ ok: true });
    expect((await listPersonInteractions(helena.id)).items).toEqual([]);
  });

  it('sobe, troca e apaga a foto com revisão (2.10)', async () => {
    const api = setup();
    const person = api.addPerson('Helena Prado');
    const png = new File([new Uint8Array(64)], 'helena.png', { type: 'image/png' });

    const uploaded = await uploadPersonPhoto(person.id, png, person.revision);
    expect(uploaded.photoFileId).not.toBeNull();
    expect(uploaded.revision).toBe(2);
    expect(api.callsTo('PUT', `/people/${person.id}/photo`)).toHaveLength(1);

    const other = new File([new Uint8Array(64)], 'helena2.png', { type: 'image/png' });
    const replaced = await uploadPersonPhoto(person.id, other, uploaded.revision);
    expect(replaced.photoFileId).not.toBe(uploaded.photoFileId);
    expect(replaced.revision).toBe(3);

    const notImage = new File(['texto'], 'helena.txt', { type: 'text/plain' });
    const refused = await failureOf(uploadPersonPhoto(person.id, notImage, replaced.revision));
    expect(refused).not.toBeNull();

    const removed = await deletePersonPhoto(person.id, replaced.revision);
    expect(removed.photoFileId).toBeNull();
    expect(removed.revision).toBe(4);
  });

  it('liga e desliga a nota pessoal sem apagar a página', async () => {
    const api = setup();
    const person = api.addPerson('Helena Prado');
    const page = api.addPage('Helena');

    const linked = await linkPersonNote(person.id, {
      pageId: page.id,
      baseRevision: person.revision,
    });
    expect(linked.page).toMatchObject({ id: page.id, deletedAt: null });

    const unlinked = await linkPersonNote(person.id, {
      pageId: null,
      baseRevision: linked.revision,
    });
    expect(unlinked.page).toBeNull();
    expect(api.pages.find((item) => item.id === page.id)?.deletedAt).toBeNull();

    const other = api.addPerson('Tomás Alves');
    const taken = await failureOf(
      linkPersonNote(other.id, { pageId: page.id, baseRevision: other.revision }),
    );
    expect(taken).toBeNull();
    const otherDetail = await getPerson(other.id);
    const relinked = await failureOf(
      linkPersonNote(person.id, {
        pageId: page.id,
        baseRevision: unlinked.revision,
      }),
    );
    expect(relinked).not.toBeNull();
    expect(otherDetail.page).toMatchObject({ id: page.id });
  });
});

describe('pessoas em tarefas e eventos (2.8)', () => {
  it('aceita personIds na escrita e devolve people no detalhe', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado', { nickname: 'Lena' });
    const tomas = api.addPerson('Tomás Alves');
    const calendar = api.addCalendar('Pessoal');

    const task = await createTask({
      title: 'Ligar para Helena',
      personIds: [helena.id, tomas.id],
    });
    expect(task.people?.map((person) => [person.name, person.nickname])).toEqual([
      ['Helena Prado', 'Lena'],
      ['Tomás Alves', null],
    ]);
    expect(api.callsTo('POST', '/tasks')).toHaveLength(1);

    const updated = await updateTask(task.id, {
      baseRevision: task.revision,
      personIds: [helena.id],
    });
    expect(updated.people?.map((person) => person.name)).toEqual(['Helena Prado']);

    const event = await createEvent({
      calendarId: calendar.id,
      title: 'Almoço',
      allDay: false,
      startAt: Date.UTC(2026, 10, 10, 12, 0),
      endAt: Date.UTC(2026, 10, 10, 13, 0),
      timeZone: 'America/Sao_Paulo',
      personIds: [helena.id, tomas.id],
    });
    expect(event.people?.map((person) => person.name)).toEqual(['Helena Prado', 'Tomás Alves']);

    const fetched = await getEvent(event.id);
    expect(fetched.people?.map((person) => person.id)).toEqual([helena.id, tomas.id]);

    const tasks = await listPersonTasks(helena.id);
    expect(tasks.items.map((item) => item.title)).toEqual(['Ligar para Helena']);

    const parent = await createTask({ title: 'Planejar a semana', personIds: [helena.id] });
    await createTask({
      title: 'Comprar flores',
      parentId: parent.id,
      personIds: [helena.id],
    });
    const open = await listPersonTasks(helena.id, { status: 'open' });
    const subtask = open.items.find((item) => item.title === 'Comprar flores');
    expect(subtask?.parentTitle).toBe('Planejar a semana');

    const events = await listPersonEvents(helena.id, {
      from: Date.UTC(2026, 10, 1),
      to: Date.UTC(2026, 11, 1),
    });
    expect(events.items.map((item) => item.title)).toEqual(['Almoço']);

    const tooWide = await failureOf(
      listPersonEvents(helena.id, { from: Date.UTC(2026, 0, 1), to: Date.UTC(2026, 3, 1) }),
    );
    expect(tooWide).not.toBeNull();
  });

  it('só evento local, passado e único vira encontro; concluir tarefa não é contato', async () => {
    const api = setup();
    const calendar = api.addCalendar('Pessoal');
    const helena = api.addPerson('Helena Prado', { contactEveryDays: 30 });

    api.addEvent({
      calendarId: calendar.id,
      title: 'Almoço',
      startAt: Date.UTC(2026, 10, 10, 12, 0),
      endAt: Date.UTC(2026, 10, 10, 13, 0),
      personIds: [helena.id],
    });
    api.addEvent({
      calendarId: calendar.id,
      title: 'Evento do Google',
      origin: 'google',
      startAt: Date.UTC(2026, 10, 11, 12, 0),
      endAt: Date.UTC(2026, 10, 11, 13, 0),
      personIds: [helena.id],
    });
    api.addEvent({
      calendarId: calendar.id,
      title: 'Semanal',
      rrule: 'FREQ=WEEKLY',
      startAt: Date.UTC(2026, 10, 12, 12, 0),
      endAt: Date.UTC(2026, 10, 12, 13, 0),
      personIds: [helena.id],
    });
    api.addEvent({
      calendarId: calendar.id,
      title: 'Futuro',
      startAt: Date.UTC(2026, 11, 1, 12, 0),
      endAt: Date.UTC(2026, 11, 1, 13, 0),
      personIds: [helena.id],
    });

    const interactions = await listPersonInteractions(helena.id);
    expect(interactions.items).toHaveLength(1);
    expect(interactions.items[0]).toMatchObject({
      derived: true,
      kind: 'meeting',
      occurredOn: '2026-11-10',
      summary: 'Almoço',
    });
    const before = await getPerson(helena.id);
    expect(before.lastContactDay).toBe('2026-11-10');
    expect(before.nextDueDay).toBe('2026-12-10');

    const task = await createTask({ title: 'Ligar de volta', personIds: [helena.id] });
    await completeTask(task.id, { baseRevision: task.revision });

    const after = await getPerson(helena.id);
    expect(after.lastContactDay).toBe('2026-11-10');
    expect(after.nextDueDay).toBe('2026-12-10');
    expect(after.counters.interactions).toBe(0);
  });
});

const VCARD = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Helena Prado',
  'N:Prado;Helena;;;',
  'NICKNAME:Lena',
  'EMAIL;TYPE=Pessoal:helena@prado.dev',
  'TEL;TYPE=Cell:+55 11 98765-4321',
  'BDAY:1992-11-12',
  'ORG:Prado Arquitetura',
  'TITLE:Arquiteta',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Tomás Alves',
  'EMAIL;TYPE=Trabalho:tomas@alves.dev',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Tomás Alves',
  'TEL:11 91234-5678',
  'END:VCARD',
].join('\r\n');

describe('vCard de pessoas (2.9)', () => {
  it('prévia marca duplicado existente e no arquivo como pular, e o commit cria só o escolhido', async () => {
    const api = setup();
    const helena = api.addPerson('Helena Prado', {
      emails: [{ label: 'Pessoal', address: 'helena@prado.dev' }],
    });

    const file = new File([VCARD], 'contatos.vcf', { type: 'text/vcard' });
    const preview = await previewPeopleImport(file);
    expect(preview.fileName).toBe('contatos.vcf');
    expect(preview.totalCards).toBe(3);
    expect(preview.duplicateCount).toBe(2);
    expect(preview.errorCount).toBe(0);
    expect(preview.rows.map((row) => [row.name, row.duplicate, row.include])).toEqual([
      ['Helena Prado', 'email', false],
      ['Tomás Alves', 'none', true],
      ['Tomás Alves', 'name', false],
    ]);
    expect(preview.rows[0]?.duplicateOf).toEqual({ personId: helena.id, name: 'Helena Prado' });
    expect(preview.rows[2]?.duplicateOf).toEqual({ line: 2 });
    expect(preview.rows[1]?.birthday).toBeNull();
    expect(preview.rows[0]?.birthday).toEqual({ month: 11, day: 12, year: 1992 });
    expect(preview.rows[0]?.emails).toEqual(['helena@prado.dev']);

    const batch = await commitPeopleImport({
      previewToken: preview.previewToken,
      rows: [
        { line: 1, include: true },
        { line: 2, include: true },
        { line: 3, include: false },
      ],
    });
    expect(batch).toMatchObject({
      fileName: 'contatos.vcf',
      contactCount: 3,
      importedCount: 2,
      duplicateCount: 2,
      skippedCount: 1,
    });

    const names = (await listPeople()).items.map((person) => person.name);
    expect(names.filter((name) => name === 'Helena Prado')).toHaveLength(2);
    expect(names.filter((name) => name === 'Tomás Alves')).toHaveLength(1);

    const undone = await undoPeopleImport(batch.id);
    expect(undone).toEqual({ ok: true });
    const afterUndo = await listPeople();
    expect(afterUndo.items.map((person) => person.name)).toEqual(['Helena Prado']);
    expect(afterUndo.items[0]?.id).toBe(helena.id);

    const expired = await failureOf(
      commitPeopleImport({
        previewToken: preview.previewToken,
        rows: [{ line: 1, include: true }],
      }),
    );
    expect(expired).not.toBeNull();
  });

  it('exporta .vcf 3.0 com FN, e-mail e telefone, respeitando o filtro de círculo', async () => {
    const api = setup();
    const family = api.circles.find((circle) => circle.name === 'Família');
    if (family === undefined) throw new Error('Semente ausente no fake.');
    api.addPerson('Helena Prado', {
      circleIds: [family.id],
      emails: [{ label: 'Pessoal', address: 'helena@prado.dev' }],
      phones: [{ label: 'Celular', number: '11 98765-4321' }],
    });
    api.addPerson('Tomás Alves');

    const exported = await exportPeopleVCard({ photos: false, circleId: family.id });
    expect(exported.fileName.endsWith('.vcf')).toBe(true);
    expect(exported.text).toContain('BEGIN:VCARD');
    expect(exported.text).toContain('VERSION:3.0');
    expect(exported.text).toContain('FN:Helena Prado');
    expect(exported.text).toContain('EMAIL;TYPE=Pessoal:helena@prado.dev');
    expect(exported.text).toContain('TEL;TYPE=Celular:11 98765-4321');
    expect(exported.text).not.toContain('Tomás Alves');
    expect(api.callsTo('GET', '/people/export.vcf')[0]?.query.get('photos')).toBe('0');
    expect(api.callsTo('GET', '/people/export.vcf')[0]?.query.get('circleId')).toBe(family.id);
  });
});
