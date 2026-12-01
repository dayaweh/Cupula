import { describe, expect, it } from 'vitest';
import {
  isRealDayInYear,
  isRealMonthDay,
  LIMITS,
  PERSON_INTERACTION_KINDS,
  peopleListQuerySchema,
  peopleOverviewSchema,
  personBirthdayMonthSchema,
  personCadenceInputSchema,
  personCreateInputSchema,
  personDateInputSchema,
  personDateListSchema,
  personDateSchema,
  personDateUpdateInputSchema,
  personDeleteResultSchema,
  personDetailSchema,
  personEventsQueryInputSchema,
  personImpactSchema,
  personInteractionCreateInputSchema,
  personInteractionListSchema,
  personInteractionSchema,
  personInteractionUpdateInputSchema,
  personMentionListSchema,
  personMentionTargetsQuerySchema,
  personNoteInputSchema,
  personNotesListSchema,
  personSnoozeInputSchema,
  personSummarySchema,
  personTaskPageSchema,
  personTasksQuerySchema,
  personUpdateInputSchema,
} from './index.ts';
import { FIXED_NOW } from '../../../test-support/clock.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';

const minimal = { name: 'Helena Prado' };

describe('pessoa — dia real no calendário', () => {
  it('aceita 29/02 e recusa o dia que não existe naquele ano', () => {
    expect(isRealMonthDay(2, 29)).toBe(true);
    expect(isRealMonthDay(4, 31)).toBe(false);
    expect(isRealDayInYear(2024, 2, 29)).toBe(true);
    expect(isRealDayInYear(2025, 2, 29)).toBe(false);
    expect(isRealDayInYear(2026, 4, 31)).toBe(false);
  });
});

describe('pessoa — entrada (2.1 e 5.7)', () => {
  it('exige nome de uma linha de 1 a 120', () => {
    expect(personCreateInputSchema.safeParse(minimal).success).toBe(true);
    expect(personCreateInputSchema.safeParse({ name: '  Helena Prado  ' }).success).toBe(true);
    expect(personCreateInputSchema.safeParse({ name: '' }).success).toBe(false);
    expect(personCreateInputSchema.safeParse({ name: '    ' }).success).toBe(false);
    expect(personCreateInputSchema.safeParse({ name: 'a'.repeat(120) }).success).toBe(true);
    expect(personCreateInputSchema.safeParse({ name: 'a'.repeat(121) }).success).toBe(false);
    expect(personCreateInputSchema.safeParse({ name: 'Helena\nPrado' }).success).toBe(false);
  });

  it('apelido tem teto de 60 e é opcional', () => {
    expect(personCreateInputSchema.safeParse({ ...minimal, nickname: 'Hel' }).success).toBe(true);
    expect(personCreateInputSchema.safeParse({ ...minimal, nickname: null }).success).toBe(true);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, nickname: 'a'.repeat(61) }).success,
    ).toBe(false);
  });

  it('aniversário exige mês e dia juntos, mês 1–12 e dia 32 recusado', () => {
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 11, day: 12 } }).success,
    ).toBe(true);
    expect(personCreateInputSchema.safeParse({ ...minimal, birthday: null }).success).toBe(true);
    expect(personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 11 } }).success).toBe(
      false,
    );
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 13, day: 12 } }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 0, day: 12 } }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 11, day: 32 } }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 2, day: 30 } }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, birthday: { month: 2, day: 29 } }).success,
    ).toBe(true);
  });

  it('ano de nascimento fica em 1800–2100', () => {
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        birthday: { month: 11, day: 12, year: 1992 },
      }).success,
    ).toBe(true);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        birthday: { month: 11, day: 12, year: 1700 },
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        birthday: { month: 11, day: 12, year: 2101 },
      }).success,
    ).toBe(false);
  });

  it('aviso de aniversário aceita 0–30 dias antes', () => {
    expect(personCreateInputSchema.safeParse({ ...minimal, remindDaysBefore: 3 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, remindDaysBefore: 0 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, remindDaysBefore: 30 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, remindDaysBefore: 31 }).success).toBe(
      false,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, remindDaysBefore: -1 }).success).toBe(
      false,
    );
  });

  it('cadência é 1–3 650 dias ou nula (desligada)', () => {
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: 30 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: 1 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: 3_650 }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: null }).success).toBe(
      true,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: 0 }).success).toBe(
      false,
    );
    expect(personCreateInputSchema.safeParse({ ...minimal, contactEveryDays: 3_651 }).success).toBe(
      false,
    );
  });

  it('e-mail tem formato algo@algo.algo, teto de 254 e rótulo de 1 a 40', () => {
    const email = { label: 'Pessoal', address: 'helena@exemplo.com' };
    expect(personCreateInputSchema.safeParse({ ...minimal, emails: [email] }).success).toBe(true);
    for (const address of [
      'helena',
      'helena@',
      '@exemplo.com',
      'helena@exemplo',
      'a b@exemplo.com',
    ]) {
      expect(
        personCreateInputSchema.safeParse({ ...minimal, emails: [{ ...email, address }] }).success,
      ).toBe(false);
    }
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        emails: [{ ...email, address: `${'a'.repeat(250)}@exemplo.com` }],
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        emails: [{ label: '', address: email.address }],
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        emails: [{ label: 'a'.repeat(41), address: email.address }],
      }).success,
    ).toBe(false);
  });

  it('telefone precisa de 8 a 20 dígitos e o texto exibido tem teto de 40', () => {
    const ok = { label: 'Celular', number: '+55 (11) 98765-4321' };
    expect(personCreateInputSchema.safeParse({ ...minimal, phones: [ok] }).success).toBe(true);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, phones: [{ ...ok, number: '1234567' }] })
        .success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        phones: [{ ...ok, number: '123456789012345678901' }],
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({ ...minimal, phones: [{ ...ok, number: '98765-4321' }] })
        .success,
    ).toBe(true);
  });

  it('rede só aceita http(s), sem usuário nem senha na URL', () => {
    const link = { label: 'Instagram', url: 'https://instagram.com/helena' };
    expect(personCreateInputSchema.safeParse({ ...minimal, links: [link] }).success).toBe(true);
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'ftp://exemplo.com/x',
      'https://user:senha@instagram.com/helena',
      'https://usuario@instagram.com/helena',
      'https://',
    ]) {
      expect(
        personCreateInputSchema.safeParse({ ...minimal, links: [{ ...link, url }] }).success,
      ).toBe(false);
    }
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        links: [{ ...link, url: `https://exemplo.com/${'a'.repeat(2_040)}` }],
      }).success,
    ).toBe(false);
  });

  it('listas acima dos tetos são recusadas', () => {
    const email = (index: number) => ({ label: 'Pessoal', address: `helena${index}@exemplo.com` });
    const phone = (index: number) => ({
      label: 'Celular',
      number: `1198765${String(index).padStart(4, '0')}`,
    });
    const link = (index: number) => ({ label: 'Site', url: `https://exemplo.com/${index}` });
    const id = (index: number) =>
      `01938f3e-7b2a-7c41-9d3e-5a1b2c3d4${String(index).padStart(3, '0')}`;

    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        emails: Array.from({ length: LIMITS.personEmails + 1 }, (_, index) => email(index)),
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        phones: Array.from({ length: LIMITS.personPhones + 1 }, (_, index) => phone(index)),
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        links: Array.from({ length: LIMITS.personLinks + 1 }, (_, index) => link(index)),
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        circleIds: Array.from({ length: LIMITS.circlesPerPerson + 1 }, (_, index) => id(index)),
      }).success,
    ).toBe(false);
    expect(
      personCreateInputSchema.safeParse({
        ...minimal,
        tagIds: Array.from({ length: LIMITS.tagIdsPerEntity + 1 }, (_, index) => id(index)),
      }).success,
    ).toBe(false);
  });

  it('a edição exige baseRevision, ao menos um campo e não aceita a foto', () => {
    expect(personUpdateInputSchema.safeParse({ baseRevision: 1, nickname: 'Hel' }).success).toBe(
      true,
    );
    expect(personUpdateInputSchema.safeParse({ nickname: 'Hel' }).success).toBe(false);
    expect(personUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      personUpdateInputSchema.safeParse({ baseRevision: 1, photoFileId: OTHER_ID }).success,
    ).toBe(false);
    expect(personUpdateInputSchema.safeParse({ baseRevision: 1, name: '' }).success).toBe(false);
  });

  it('campo calculado na criação é recusado (5.7)', () => {
    for (const field of [
      { photoFileId: ID },
      { lastContactDay: '2026-11-01' },
      { nextDueDay: '2026-12-01' },
      { isDue: true },
      { revision: 1 },
      { circles: [] },
    ]) {
      expect(personCreateInputSchema.safeParse({ ...minimal, ...field }).success).toBe(false);
    }
  });
});

const summary = {
  id: ID,
  name: 'Helena Prado',
  nickname: 'Hel',
  photoFileId: OTHER_ID,
  company: 'Prado Arquitetura',
  role: 'Arquiteta',
  circles: [{ id: OTHER_ID, name: 'Família', palette: 'magenta' }],
  tagIds: [ID],
  lifeAreaId: null,
  birthday: { month: 11, day: 12, year: 1992 },
  nextBirthday: { day: '11-12', age: 34 },
  lastContactDay: '2026-11-10',
  contactEveryDays: 30,
  nextDueDay: '2026-12-10',
  isDue: false,
  revision: 1,
};

const task = {
  id: OTHER_ID,
  title: 'Ligar para a Helena',
  dueAt: null,
  dueDate: '2026-11-20',
  priority: 'medium',
  status: 'open',
  completedAt: null,
  rrule: null,
  estimateMinutes: null,
  parentId: null,
  position: 0,
  pageId: null,
  lifeAreaId: null,
  projectId: null,
  milestoneId: null,
  revision: 1,
  createdAt: 1,
  updatedAt: 1,
};

const event = {
  id: OTHER_ID,
  calendarId: ID,
  title: 'Almoço com a Helena',
  allDay: false,
  startAt: 1,
  endAt: 2,
  startDate: null,
  endDate: null,
  timeZone: 'America/Sao_Paulo',
  rrule: null,
  status: 'confirmed',
  revision: 1,
  origin: 'local',
  pageId: null,
  createdAt: 1,
  updatedAt: 1,
};

describe('pessoa — saída (5.6)', () => {
  it('o resumo traz listas, cadência e os campos calculados na leitura', () => {
    expect(personSummarySchema.safeParse(summary).success).toBe(true);
    expect(
      personSummarySchema.safeParse({
        ...summary,
        nickname: null,
        photoFileId: null,
        circles: [],
        tagIds: [],
        birthday: null,
        nextBirthday: null,
        lastContactDay: null,
        contactEveryDays: null,
        nextDueDay: null,
        isDue: true,
      }).success,
    ).toBe(true);
  });

  it('o dia do próximo aniversário é MM-DD e a idade pode faltar', () => {
    expect(
      personSummarySchema.safeParse({ ...summary, nextBirthday: { day: '02-29', age: null } })
        .success,
    ).toBe(true);
    expect(
      personSummarySchema.safeParse({ ...summary, nextBirthday: { day: '1992-11-12', age: 34 } })
        .success,
    ).toBe(false);
    expect(
      personSummarySchema.safeParse({ ...summary, nextBirthday: { day: '13-12', age: 34 } })
        .success,
    ).toBe(false);
  });

  it('o círculo do resumo usa a paleta do app', () => {
    expect(
      personSummarySchema.safeParse({
        ...summary,
        circles: [{ id: OTHER_ID, name: 'Amigos', palette: 'teal' }],
      }).success,
    ).toBe(true);
    expect(
      personSummarySchema.safeParse({
        ...summary,
        circles: [{ id: OTHER_ID, name: 'Amigos', palette: '#1f6feb' }],
      }).success,
    ).toBe(false);
  });

  it('o detalhe acrescenta contato, nota, datas, contadores e recentes', () => {
    const detail = {
      ...summary,
      metWhere: 'Na faculdade',
      emails: [{ id: ID, label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ id: ID, label: 'Celular', number: '+55 11 98765-4321' }],
      links: [{ id: ID, label: 'Instagram', url: 'https://instagram.com/helena' }],
      page: { id: OTHER_ID, title: 'Helena', deletedAt: null },
      dates: [
        {
          id: OTHER_ID,
          personId: ID,
          label: 'Casamento',
          month: 5,
          day: 3,
          year: 2018,
          yearly: true,
          revision: 1,
        },
      ],
      cadence: { startedDay: '2026-10-01', snoozedUntil: '2026-12-01' },
      remindDaysBefore: 3,
      counters: { interactions: 3, mentions: 1, notes: 1, events: 2, tasks: 1 },
      importBatchId: null,
      createdAt: 1,
      updatedAt: 2,
      recentTasks: [task],
      recentEvents: [event],
    };
    expect(personDetailSchema.safeParse(detail).success).toBe(true);
    expect(personDetailSchema.safeParse({ ...detail, page: null }).success).toBe(true);
    expect(
      personDetailSchema.safeParse({
        ...detail,
        cadence: { startedDay: null, snoozedUntil: null },
      }).success,
    ).toBe(true);
    expect(
      personDetailSchema.safeParse({ ...detail, emails: [{ label: 'Pessoal', address: 'x' }] })
        .success,
    ).toBe(false);
    expect(personDetailSchema.safeParse({ ...detail, counters: { interactions: 1 } }).success).toBe(
      false,
    );
    expect(personDetailSchema.safeParse({ ...detail, remindDaysBefore: 31 }).success).toBe(false);
    expect(personDetailSchema.safeParse({ ...detail, remindDaysBefore: 0 }).success).toBe(true);
  });
});

const today = new Date(FIXED_NOW).toISOString().slice(0, 10);
const tomorrow = new Date(FIXED_NOW + 86_400_000).toISOString().slice(0, 10);

describe('interação — entrada e saída (2.3)', () => {
  it('os tipos são a lista fixa do contrato', () => {
    expect(PERSON_INTERACTION_KINDS).toEqual(['call', 'message', 'meeting', 'email', 'other']);
    expect(
      personInteractionCreateInputSchema.safeParse({
        kind: 'call',
        occurredOn: today,
        summary: 'Liguei para combinar o almoço',
      }).success,
    ).toBe(true);
    expect(
      personInteractionCreateInputSchema.safeParse({
        kind: 'phone',
        occurredOn: today,
        summary: 'Liguei',
      }).success,
    ).toBe(false);
  });

  it('a data precisa existir; o futuro é decidido pelo serviço no fuso do usuário', () => {
    const base = { kind: 'message', occurredOn: today, summary: 'Oi' };
    expect(personInteractionCreateInputSchema.safeParse(base).success).toBe(true);
    expect(
      personInteractionCreateInputSchema.safeParse({ ...base, occurredOn: '2026-02-30' }).success,
    ).toBe(false);
    expect(
      personInteractionCreateInputSchema.safeParse({ ...base, occurredOn: tomorrow }).success,
    ).toBe(true);
    expect(
      personInteractionCreateInputSchema.safeParse({ ...base, occurredOn: '20/11/2026' }).success,
    ).toBe(false);
  });

  it('a nota curta vai de 1 a 280 caracteres', () => {
    const base = { kind: 'meeting', occurredOn: today };
    expect(
      personInteractionCreateInputSchema.safeParse({ ...base, summary: 'a'.repeat(280) }).success,
    ).toBe(true);
    expect(
      personInteractionCreateInputSchema.safeParse({ ...base, summary: 'a'.repeat(281) }).success,
    ).toBe(false);
    expect(personInteractionCreateInputSchema.safeParse({ ...base, summary: '' }).success).toBe(
      false,
    );
    expect(personInteractionCreateInputSchema.safeParse({ ...base, summary: '   ' }).success).toBe(
      false,
    );
  });

  it('a lista une manuais e encontros derivados do calendário', () => {
    const manual = {
      id: ID,
      personId: OTHER_ID,
      kind: 'call',
      occurredOn: '2026-11-10',
      summary: 'Liguei',
      derived: false,
      revision: 1,
    };
    const derived = {
      id: OTHER_ID,
      derived: true,
      eventId: OTHER_ID,
      kind: 'meeting',
      occurredOn: '2026-11-08',
      summary: 'Almoço',
    };
    expect(personInteractionSchema.safeParse(manual).success).toBe(true);
    expect(personInteractionSchema.safeParse(derived).success).toBe(true);
    expect(
      personInteractionListSchema.safeParse({ items: [manual, derived], nextCursor: null }).success,
    ).toBe(true);
    expect(personInteractionSchema.safeParse({ ...manual, kind: 'phone' }).success).toBe(false);
    expect(personInteractionSchema.safeParse({ ...manual, revision: 0 }).success).toBe(false);
    expect(personInteractionSchema.safeParse({ ...derived, kind: 'call' }).success).toBe(false);
    expect(personInteractionSchema.safeParse({ ...derived, revision: 1 }).success).toBe(false);
  });

  it('editar interação exige baseRevision e ao menos um campo', () => {
    expect(
      personInteractionUpdateInputSchema.safeParse({ baseRevision: 1, summary: 'Outra nota' })
        .success,
    ).toBe(true);
    expect(personInteractionUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      personInteractionUpdateInputSchema.safeParse({ baseRevision: 1, personId: OTHER_ID }).success,
    ).toBe(false);
    expect(
      personInteractionUpdateInputSchema.safeParse({
        baseRevision: 1,
        occurredOn: tomorrow,
      }).success,
    ).toBe(true);
  });

  it('a lista de interações pagina por cursor', () => {
    expect(personInteractionListSchema.safeParse({ items: [], nextCursor: null }).success).toBe(
      true,
    );
    expect(
      personInteractionListSchema.safeParse({
        items: Array.from({ length: LIMITS.personInteractions + 1 }, () => ({
          id: ID,
          personId: OTHER_ID,
          kind: 'other',
          occurredOn: '2026-11-10',
          summary: 'x',
          derived: false,
          revision: 1,
        })),
        nextCursor: null,
      }).success,
    ).toBe(false);
  });
});

describe('cadência, nota e exclusão — entrada e saída (2.4, 2.12)', () => {
  it('adiar aceita só 1, 3 ou 7 dias', () => {
    for (const days of [1, 3, 7]) {
      expect(personSnoozeInputSchema.safeParse({ days }).success).toBe(true);
    }
    for (const days of [0, 2, 5, 8]) {
      expect(personSnoozeInputSchema.safeParse({ days }).success).toBe(false);
    }
    expect(personSnoozeInputSchema.safeParse({ days: '3' }).success).toBe(false);
  });

  it('cadência liga de 1 a 3 650 dias ou desliga com nulo', () => {
    expect(personCadenceInputSchema.safeParse({ everyDays: 30, baseRevision: 1 }).success).toBe(
      true,
    );
    expect(personCadenceInputSchema.safeParse({ everyDays: null, baseRevision: 1 }).success).toBe(
      true,
    );
    expect(personCadenceInputSchema.safeParse({ everyDays: 0, baseRevision: 1 }).success).toBe(
      false,
    );
    expect(personCadenceInputSchema.safeParse({ everyDays: 3_651, baseRevision: 1 }).success).toBe(
      false,
    );
    expect(personCadenceInputSchema.safeParse({ everyDays: 30 }).success).toBe(false);
    expect(
      personCadenceInputSchema.safeParse({ everyDays: 30, baseRevision: 1, today: '2026-11-21' })
        .success,
    ).toBe(false);
  });

  it('a nota ligada recebe pageId ou nulo, com baseRevision', () => {
    expect(personNoteInputSchema.safeParse({ pageId: ID, baseRevision: 1 }).success).toBe(true);
    expect(personNoteInputSchema.safeParse({ pageId: null, baseRevision: 1 }).success).toBe(true);
    expect(personNoteInputSchema.safeParse({ pageId: 'Helena', baseRevision: 1 }).success).toBe(
      false,
    );
    expect(personNoteInputSchema.safeParse({ pageId: ID }).success).toBe(false);
  });

  it('o impacto conta menções, notas, eventos, tarefas e interações', () => {
    const impact = { mentions: 2, notes: 1, events: 3, tasks: 1, interactions: 4 };
    expect(personImpactSchema.safeParse(impact).success).toBe(true);
    expect(personImpactSchema.safeParse({ ...impact, mentions: -1 }).success).toBe(false);
    expect(
      personImpactSchema.safeParse({ mentions: 2, notes: 1, events: 3, tasks: 1 }).success,
    ).toBe(false);
    expect(personDeleteResultSchema.safeParse({ ok: true, impact }).success).toBe(true);
    expect(personDeleteResultSchema.safeParse({ ok: true }).success).toBe(false);
  });
});

describe('data personalizada — entrada e saída (2.5)', () => {
  it('rótulo vai de 1 a 60 e o dia precisa existir no mês', () => {
    const base = { label: 'Casamento', month: 5, day: 3, yearly: true };
    expect(personDateInputSchema.safeParse(base).success).toBe(true);
    expect(personDateInputSchema.safeParse({ ...base, label: '' }).success).toBe(false);
    expect(personDateInputSchema.safeParse({ ...base, label: 'a'.repeat(61) }).success).toBe(false);
    expect(personDateInputSchema.safeParse({ ...base, month: 4, day: 31 }).success).toBe(false);
    expect(personDateInputSchema.safeParse({ ...base, month: 2, day: 30 }).success).toBe(false);
    expect(personDateInputSchema.safeParse({ ...base, month: 13, day: 1 }).success).toBe(false);
  });

  it('data anual aceita 29/02 e ano opcional, mas o ano segue em 1800–2100', () => {
    expect(
      personDateInputSchema.safeParse({ label: 'Ano bissexto', month: 2, day: 29, yearly: true })
        .success,
    ).toBe(true);
    expect(
      personDateInputSchema.safeParse({
        label: 'Casamento',
        month: 5,
        day: 3,
        year: 2018,
        yearly: true,
      }).success,
    ).toBe(true);
    expect(
      personDateInputSchema.safeParse({
        label: 'Casamento',
        month: 5,
        day: 3,
        year: 1700,
        yearly: true,
      }).success,
    ).toBe(false);
  });

  it('data única exige ano e o dia válido naquele ano', () => {
    expect(
      personDateInputSchema.safeParse({ label: 'Formatura', month: 12, day: 15, yearly: false })
        .success,
    ).toBe(false);
    expect(
      personDateInputSchema.safeParse({
        label: 'Formatura',
        month: 12,
        day: 15,
        year: 2014,
        yearly: false,
      }).success,
    ).toBe(true);
    expect(
      personDateInputSchema.safeParse({
        label: 'Bissexto',
        month: 2,
        day: 29,
        year: 2023,
        yearly: false,
      }).success,
    ).toBe(false);
    expect(
      personDateInputSchema.safeParse({
        label: 'Bissexto',
        month: 2,
        day: 29,
        year: 2024,
        yearly: false,
      }).success,
    ).toBe(true);
  });

  it('a data de saída traz o dono, o ano nulo e a revisão', () => {
    const date = {
      id: ID,
      personId: OTHER_ID,
      label: 'Casamento',
      month: 5,
      day: 3,
      year: null,
      yearly: true,
      revision: 1,
    };
    expect(personDateSchema.safeParse(date).success).toBe(true);
    expect(personDateSchema.safeParse({ ...date, year: 2018 }).success).toBe(true);
    expect(personDateSchema.safeParse({ ...date, yearly: 1 }).success).toBe(false);
    expect(personDateListSchema.safeParse({ items: [date] }).success).toBe(true);
    expect(
      personDateListSchema.safeParse({
        items: Array.from({ length: LIMITS.personDates + 1 }, () => date),
      }).success,
    ).toBe(false);
  });

  it('editar data valida o que veio, inclusive o par anual/única', () => {
    expect(
      personDateUpdateInputSchema.safeParse({ baseRevision: 1, label: 'Casamento' }).success,
    ).toBe(true);
    expect(personDateUpdateInputSchema.safeParse({ baseRevision: 1 }).success).toBe(false);
    expect(
      personDateUpdateInputSchema.safeParse({ baseRevision: 1, month: 4, day: 31 }).success,
    ).toBe(false);
    expect(
      personDateUpdateInputSchema.safeParse({ baseRevision: 1, yearly: false, year: null }).success,
    ).toBe(false);
    expect(
      personDateUpdateInputSchema.safeParse({ baseRevision: 1, yearly: true, month: 2, day: 29 })
        .success,
    ).toBe(true);
    expect(
      personDateUpdateInputSchema.safeParse({
        baseRevision: 1,
        yearly: false,
        year: 2023,
        month: 2,
        day: 29,
      }).success,
    ).toBe(false);
    expect(
      personDateUpdateInputSchema.safeParse({
        baseRevision: 1,
        yearly: false,
        year: 2024,
        month: 2,
        day: 29,
      }).success,
    ).toBe(true);
    expect(personDateUpdateInputSchema.safeParse({ baseRevision: 1, personId: ID }).success).toBe(
      false,
    );
  });
});

describe('aniversários e cartão da Início (2.5)', () => {
  it('o mês traz os itens com dia MM-DD e idade nula quando não há ano', () => {
    const month = {
      month: 11,
      items: [
        { personId: ID, name: 'Helena Prado', photoFileId: null, day: '11-12', age: 34 },
        { personId: OTHER_ID, name: 'Tomás', photoFileId: ID, day: '11-30', age: null },
      ],
    };
    expect(personBirthdayMonthSchema.safeParse(month).success).toBe(true);
    expect(personBirthdayMonthSchema.safeParse({ ...month, month: 13 }).success).toBe(false);
    expect(
      personBirthdayMonthSchema.safeParse({
        ...month,
        items: [{ ...month.items[0], day: '11-32' }],
      }).success,
    ).toBe(false);
  });

  it('o cartão da Início tem até 3 aniversários e até 3 atrasados', () => {
    const overview = {
      birthdays: [
        {
          personId: ID,
          name: 'Helena Prado',
          photoFileId: null,
          day: '11-12',
          age: 34,
          daysUntil: 3,
        },
      ],
      toContact: [
        {
          personId: OTHER_ID,
          name: 'Tomás',
          photoFileId: ID,
          lastContactDay: null,
          nextDueDay: '2026-11-20',
          daysOverdue: 1,
        },
      ],
    };
    expect(peopleOverviewSchema.safeParse(overview).success).toBe(true);
    expect(
      peopleOverviewSchema.safeParse({
        ...overview,
        birthdays: Array.from({ length: 4 }, () => overview.birthdays[0]),
      }).success,
    ).toBe(false);
    expect(
      peopleOverviewSchema.safeParse({
        ...overview,
        toContact: Array.from({ length: 4 }, () => overview.toContact[0]),
      }).success,
    ).toBe(false);
    expect(
      peopleOverviewSchema.safeParse({
        ...overview,
        birthdays: [{ ...overview.birthdays[0], daysUntil: -1 }],
      }).success,
    ).toBe(false);
    expect(
      peopleOverviewSchema.safeParse({
        ...overview,
        toContact: [{ ...overview.toContact[0], nextDueDay: null }],
      }).success,
    ).toBe(false);
  });
});

describe('listas, busca e menções (2.7, 2.11)', () => {
  it('a lista filtra por círculo, tag, área e cadência e ordena pela lista', () => {
    expect(peopleListQuerySchema.parse({})).toMatchObject({ sort: 'name', limit: 50 });
    expect(
      peopleListQuerySchema.parse({
        q: 'Helena',
        circleId: ID,
        tagId: OTHER_ID,
        areaId: ID,
        cadence: 'due',
        sort: 'lastContact',
      }),
    ).toMatchObject({ cadence: 'due', sort: 'lastContact' });
    expect(peopleListQuerySchema.safeParse({ cadence: 'on' }).success).toBe(true);
    expect(peopleListQuerySchema.safeParse({ cadence: 'off' }).success).toBe(true);
    expect(peopleListQuerySchema.safeParse({ cadence: 'late' }).success).toBe(false);
    expect(peopleListQuerySchema.safeParse({ sort: 'age' }).success).toBe(false);
    expect(peopleListQuerySchema.safeParse({ sort: 'due' }).success).toBe(true);
    expect(peopleListQuerySchema.safeParse({ q: 'a'.repeat(LIMITS.searchQuery + 1) }).success).toBe(
      false,
    );
    expect(peopleListQuerySchema.safeParse({ circleId: 'familia' }).success).toBe(false);
  });

  it('o autocomplete da menção pede termo e devolve no máximo 8', () => {
    expect(personMentionTargetsQuerySchema.parse({ q: 'Hel' })).toMatchObject({ limit: 8 });
    expect(personMentionTargetsQuerySchema.safeParse({ q: '   ' }).success).toBe(false);
    expect(personMentionTargetsQuerySchema.safeParse({}).success).toBe(false);
    expect(personMentionTargetsQuerySchema.safeParse({ q: 'a', limit: 9 }).success).toBe(false);
  });

  it('as notas da aba trazem título, ícone, atualização e o id do link', () => {
    const note = {
      linkId: ID,
      pageId: OTHER_ID,
      title: 'Helena',
      icon: '🧡',
      updatedAt: 1,
    };
    expect(personNotesListSchema.safeParse({ items: [note], nextCursor: null }).success).toBe(true);
    expect(
      personNotesListSchema.safeParse({
        items: [{ linkId: ID, pageId: OTHER_ID, title: 'Helena', icon: null, updatedAt: 1 }],
        nextCursor: null,
      }).success,
    ).toBe(true);
    expect(
      personNotesListSchema.safeParse({
        items: [{ ...note, title: undefined }],
        nextCursor: null,
      }).success,
    ).toBe(false);
    expect(
      personNotesListSchema.safeParse({ items: [{ ...note, linkId: 'link' }], nextCursor: null })
        .success,
    ).toBe(false);
  });

  it('as tarefas filtram por abertas ou todas', () => {
    expect(personTasksQuerySchema.parse({})).toMatchObject({ status: 'all', limit: 50 });
    expect(personTasksQuerySchema.safeParse({ status: 'open' }).success).toBe(true);
    expect(personTasksQuerySchema.safeParse({ status: 'done' }).success).toBe(false);
  });

  it('a tarefa da pessoa traz o título do pai quando é subtarefa', () => {
    const item = { ...task, parentId: null, parentTitle: null };
    expect(personTaskPageSchema.safeParse({ items: [item], nextCursor: null }).success).toBe(true);
    expect(
      personTaskPageSchema.safeParse({
        items: [{ ...item, parentId: ID, parentTitle: 'Mudança' }],
        nextCursor: null,
      }).success,
    ).toBe(true);
    expect(
      personTaskPageSchema.safeParse({ items: [{ ...item, parentTitle: 2 }], nextCursor: null })
        .success,
    ).toBe(false);
  });

  it('os eventos da pessoa usam a mesma janela de 62 dias do feed', () => {
    const day = Date.UTC(2026, 10, 1);
    expect(
      personEventsQueryInputSchema.safeParse({
        from: String(day),
        to: String(day + 62 * 86_400_000),
      }).success,
    ).toBe(true);
    expect(
      personEventsQueryInputSchema.safeParse({
        from: String(day),
        to: String(day + 63 * 86_400_000),
      }).success,
    ).toBe(false);
    expect(personEventsQueryInputSchema.safeParse({ from: String(day) }).success).toBe(false);
  });

  it('a resolução da menção diz quem existe e quem foi apagada', () => {
    const alive = { personId: ID, name: 'Helena Prado', photoFileId: OTHER_ID, deleted: false };
    expect(personMentionListSchema.safeParse({ items: [alive] }).success).toBe(true);
    expect(
      personMentionListSchema.safeParse({
        items: [{ ...alive, photoFileId: null, deleted: true }],
      }).success,
    ).toBe(true);
    expect(
      personMentionListSchema.safeParse({ items: [{ ...alive, deleted: 'sim' }] }).success,
    ).toBe(false);
    expect(
      personMentionListSchema.safeParse({
        items: Array.from({ length: LIMITS.personMentionsPerPage + 1 }, () => alive),
      }).success,
    ).toBe(false);
  });
});
