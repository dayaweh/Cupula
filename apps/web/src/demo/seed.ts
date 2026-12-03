import type { EditorDoc } from '@cupula/contracts';
import { zonedParts } from '@cupula/i18n';
import type { FakeApi } from '../test/fake-api.ts';

const DAY_MS = 86_400_000;
const LOCAL_OFFSET = '-03:00';

export interface DemoSeed {
  readonly today: string;
  readonly weekStart: string;
  readonly tripStart: string;
  readonly dueBillDay: string;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function dayOf(instant: number): string {
  const { year, month, day } = zonedParts(instant);
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

function shift(day: string, days: number): string {
  const instant = Date.parse(`${day}T12:00:00Z`);
  return new Date(instant + days * DAY_MS).toISOString().slice(0, 10);
}

function instantOf(day: string, time: string): number {
  return Date.parse(`${day}T${time}:00${LOCAL_OFFSET}`);
}

function weekdayOf(day: string): number {
  return new Date(`${day}T12:00:00Z`).getUTCDay();
}

function mondayOf(day: string): string {
  const weekday = (weekdayOf(day) + 6) % 7;
  return shift(day, -weekday);
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

function monthDay(day: string): { month: number; day: number } {
  return { month: Number(day.slice(5, 7)), day: Number(day.slice(8, 10)) };
}

function shiftMonthLabel(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${pad((index % 12) + 1)}`;
}

function zonedInstant(day: string, time: string, timeZone: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  const guess = Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, hours ?? 0, minutes ?? 0);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(guess));
  const value = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const local = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return guess - (local - guess);
}

function noteDoc(
  api: FakeApi,
  paragraphs: readonly string[],
  checklist: readonly string[] = [],
): EditorDoc {
  const content: Record<string, unknown>[] = paragraphs.map((text) => ({
    type: 'paragraph',
    attrs: { blockId: api.id() },
    ...(text.length === 0 ? {} : { content: [{ type: 'text', text }] }),
  }));
  if (checklist.length > 0) {
    content.push({
      type: 'taskList',
      attrs: { blockId: api.id() },
      content: checklist.map((text, index) => ({
        type: 'taskItem',
        attrs: { checked: index === 0 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: api.id() },
            content: [{ type: 'text', text }],
          },
        ],
      })),
    });
  }
  return { type: 'doc', attrs: { version: 1 }, content } as unknown as EditorDoc;
}

export function seedDemo(api: FakeApi, clock: () => number): DemoSeed {
  const instant = clock();
  const today = dayOf(instant);
  const [year, month, dayNumber] = today.split('-').map(Number);
  api.now = Date.UTC(year ?? 0, (month ?? 1) - 1, dayNumber ?? 1, 15);
  api.state = 'open';
  api.authenticated = true;
  api.locked = false;
  api.settings = {
    ...api.settings,
    online: { enabled: false },
    weather: { city: null },
    calendar: { ...api.settings.calendar, timeZone: 'America/Sao_Paulo' },
  };

  const day = (delta: number): string => shift(today, delta);
  const currentMonth = monthOf(today);
  const currentYear = Number(today.slice(0, 4));
  const weekStart = mondayOf(today);

  const health = api.addLifeArea('Saúde');
  const work = api.addLifeArea('Trabalho');
  const home = api.addLifeArea('Casa');
  const peopleArea = api.addLifeArea('Pessoas');
  const moneyArea = api.addLifeArea('Dinheiro');
  const leisure = api.addLifeArea('Lazer');
  const areas = [health, work, home, peopleArea, moneyArea, leisure];

  const personalCalendar = api.addCalendar('Pessoal', { palette: 'blue', isDefault: true });
  const workCalendar = api.addCalendar('Trabalho', { palette: 'amber' });
  const familyCalendar = api.addCalendar('Família', { palette: 'magenta' });

  const checking = api.addFinanceAccount('Conta do dia a dia', 'checking', {
    openingBalanceCents: 486_500,
    openingDay: shift(today, -120),
    position: 0,
  });
  const savings = api.addFinanceAccount('Reserva', 'savings', {
    openingBalanceCents: 1_850_000,
    openingDay: shift(today, -240),
    position: 1,
  });
  const card = api.addFinanceAccount('Cartão Aurora', 'credit_card', {
    closingDay: 20,
    dueDay: 28,
    creditLimitCents: 800_000,
    position: 2,
  });
  const wallet = api.addFinanceAccount('Carteira', 'cash', {
    openingBalanceCents: 24_000,
    position: 3,
  });

  const market = api.addFinanceCategory('Mercado', 'expense', { icon: '🛒' });
  const rent = api.addFinanceCategory('Moradia', 'expense', { icon: '🏠' });
  const bills = api.addFinanceCategory('Contas de casa', 'expense', { icon: '⚡' });
  const fun = api.addFinanceCategory('Lazer', 'expense', { icon: '🎟️' });
  const care = api.addFinanceCategory('Saúde', 'expense', { icon: '💚' });
  const transport = api.addFinanceCategory('Transporte', 'expense', { icon: '🚌' });
  const salary = api.addFinanceCategory('Salário', 'income', { icon: '💼' });

  const budgetStart = shiftMonthLabel(currentMonth, -5);
  api.addFinanceBudget(market.id, 90_000, { startMonth: budgetStart });
  api.addFinanceBudget(rent.id, 260_000, { startMonth: budgetStart });
  api.addFinanceBudget(fun.id, 30_000, { startMonth: budgetStart });
  api.addFinanceBudget(care.id, 20_000, { startMonth: budgetStart });
  api.addFinanceBudget(transport.id, 40_000, { startMonth: budgetStart });
  api.addFinanceBudget(bills.id, 45_000, { startMonth: budgetStart });

  const currentDay = (wanted: number): string =>
    `${currentMonth}-${pad(Math.min(wanted, dayNumber ?? 1))}`;

  for (let back = 5; back >= 1; back -= 1) {
    const month = shiftMonthLabel(currentMonth, -back);
    api.addFinanceTransaction('Salário', {
      kind: 'income',
      amountCents: 720_000,
      accountId: checking.id,
      categoryId: salary.id,
      day: `${month}-05`,
    });
    api.addFinanceTransaction('Aluguel', {
      kind: 'expense',
      amountCents: 240_000,
      accountId: checking.id,
      categoryId: rent.id,
      day: `${month}-06`,
    });
    api.addFinanceTransaction('Feira do mês', {
      kind: 'expense',
      amountCents: 18_400 + back * 700,
      accountId: checking.id,
      categoryId: market.id,
      day: `${month}-08`,
    });
    api.addFinanceTransaction('Mercado do mês', {
      kind: 'expense',
      amountCents: 21_200 - back * 500,
      accountId: checking.id,
      categoryId: market.id,
      day: `${month}-21`,
    });
    api.addFinanceTransaction('Internet', {
      kind: 'expense',
      amountCents: 12_900,
      accountId: checking.id,
      categoryId: bills.id,
      day: `${month}-12`,
    });
    api.addFinanceTransaction('Cinema', {
      kind: 'expense',
      amountCents: 6_200,
      accountId: checking.id,
      categoryId: fun.id,
      day: `${month}-16`,
    });
    api.addFinanceTransaction('Ônibus e metrô', {
      kind: 'expense',
      amountCents: 4_600,
      accountId: checking.id,
      categoryId: transport.id,
      day: `${month}-03`,
    });
    api.addFinanceTransaction('Farmácia', {
      kind: 'expense',
      amountCents: 5_000 + back * 300,
      accountId: checking.id,
      categoryId: care.id,
      day: `${month}-18`,
    });
  }

  api.addFinanceTransaction('Salário', {
    kind: 'income',
    amountCents: 720_000,
    accountId: checking.id,
    categoryId: salary.id,
    day: currentDay(5),
  });
  api.addFinanceTransaction('Aluguel', {
    kind: 'expense',
    amountCents: 240_000,
    accountId: checking.id,
    categoryId: rent.id,
    day: currentDay(6),
  });
  api.addFinanceTransaction('Feira da semana', {
    kind: 'expense',
    amountCents: 21_400,
    accountId: checking.id,
    categoryId: market.id,
    day: currentDay(8),
  });
  api.addFinanceTransaction('Mercado do mês', {
    kind: 'expense',
    amountCents: 18_900,
    accountId: checking.id,
    categoryId: market.id,
    day: currentDay(21),
  });
  api.addFinanceTransaction('Internet', {
    kind: 'expense',
    amountCents: 12_900,
    accountId: checking.id,
    categoryId: bills.id,
    day: currentDay(12),
  });
  api.addFinanceTransaction('Cinema', {
    kind: 'expense',
    amountCents: 5_200,
    accountId: card.id,
    categoryId: fun.id,
    day: currentDay(16),
  });
  api.addFinanceTransaction('Farmácia', {
    kind: 'expense',
    amountCents: 6_890,
    accountId: checking.id,
    categoryId: care.id,
    day: currentDay(18),
  });
  api.addFinanceTransaction('Ônibus e metrô', {
    kind: 'expense',
    amountCents: 4_600,
    accountId: checking.id,
    categoryId: transport.id,
    day: currentDay(3),
  });
  api.addFinanceTransaction('Café da manhã', {
    kind: 'expense',
    amountCents: 1_800,
    accountId: wallet.id,
    categoryId: market.id,
    day: today,
  });
  api.addFinanceTransaction('Livros usados', {
    kind: 'expense',
    amountCents: 8_900,
    accountId: card.id,
    categoryId: fun.id,
    day: day(2),
    status: 'planned',
  });
  api.addFinanceTransaction('Conta de luz', {
    kind: 'expense',
    amountCents: 18_900,
    accountId: checking.id,
    categoryId: bills.id,
    day: day(3),
    status: 'planned',
  });
  api.addFinanceTransaction('Reserva do mês', {
    kind: 'transfer',
    amountCents: 50_000,
    accountId: checking.id,
    transferAccountId: savings.id,
    day: currentDay(7),
  });
  api.addFinanceRecurrence('Aluguel', {
    amountCents: 240_000,
    accountId: checking.id,
    categoryId: rent.id,
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    startDay: `${shiftMonthLabel(currentMonth, 1)}-05`,
    remindDaysBefore: 3,
  });
  api.addFinanceRecurrence('Internet', {
    amountCents: 12_900,
    accountId: checking.id,
    categoryId: bills.id,
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=12',
    startDay: `${shiftMonthLabel(currentMonth, 1)}-12`,
    remindDaysBefore: 2,
  });

  const family = api.circles.find((item) => item.name === 'Família')?.id ?? null;
  const friends = api.circles.find((item) => item.name === 'Amigos')?.id ?? null;
  const workCircle = api.circles.find((item) => item.name === 'Trabalho')?.id ?? null;
  const acquaintances = api.circles.find((item) => item.name === 'Conhecidos')?.id ?? null;
  const circleIds = (id: string | null): string[] => (id === null ? [] : [id]);

  const helenaBirthday = monthDay(day(18));
  const helena = api.addPerson('Helena Prado', {
    nickname: 'Lena',
    company: 'Ateliê Aurora',
    role: 'ceramista',
    metWhere: 'Curso de cerâmica',
    birthMonth: helenaBirthday.month,
    birthDay: helenaBirthday.day,
    birthYear: currentYear - 34,
    emails: [{ label: 'Pessoal', address: 'helena.prado@exemplo.com' }],
    phones: [{ label: 'Celular', number: '(11) 90000-0101' }],
    circleIds: circleIds(friends),
    lifeAreaId: peopleArea.id,
    contactEveryDays: 21,
    cadenceStartedDay: day(-30),
  });
  const tomasBirthday = monthDay(day(4));
  const tomas = api.addPerson('Tomás Alves', {
    company: 'Estúdio Travessia',
    role: 'arquiteto',
    birthMonth: tomasBirthday.month,
    birthDay: tomasBirthday.day,
    birthYear: currentYear - 41,
    emails: [{ label: 'Pessoal', address: 'tomas.alves@exemplo.com' }],
    circleIds: circleIds(family),
    lifeAreaId: peopleArea.id,
    contactEveryDays: 14,
    cadenceStartedDay: day(-20),
  });
  const rosaBirthday = monthDay(day(12));
  api.addPerson('Rosa Lima', {
    role: 'aposentada',
    birthMonth: rosaBirthday.month,
    birthDay: rosaBirthday.day,
    birthYear: currentYear - 66,
    phones: [{ label: 'Casa', number: '(11) 3000-0202' }],
    circleIds: circleIds(family),
    lifeAreaId: peopleArea.id,
    contactEveryDays: 7,
    cadenceStartedDay: day(-9),
  });
  const caioBirthday = monthDay(day(25));
  api.addPerson('Caio Ferreira', {
    company: 'Estúdio Travessia',
    role: 'designer',
    birthMonth: caioBirthday.month,
    birthDay: caioBirthday.day,
    birthYear: currentYear - 29,
    emails: [{ label: 'Trabalho', address: 'caio.ferreira@exemplo.com' }],
    circleIds: circleIds(workCircle),
  });
  const ninaBirthday = monthDay(day(8));
  const nina = api.addPerson('Nina Duarte', {
    role: 'professora',
    birthMonth: ninaBirthday.month,
    birthDay: ninaBirthday.day,
    birthYear: currentYear - 37,
    circleIds: circleIds(acquaintances),
  });

  api.addPersonInteraction(helena.id, {
    kind: 'meeting',
    occurredOn: day(-5),
    summary: 'Café no ateliê e conversa sobre a exposição de outono.',
  });
  api.addPersonInteraction(tomas.id, {
    kind: 'call',
    occurredOn: day(-9),
    summary: 'Ligação sobre o projeto da varanda.',
  });
  api.addPersonInteraction(nina.id, {
    kind: 'message',
    occurredOn: day(-3),
    summary: 'Combinamos de dividir a encomenda de plantas.',
  });
  const friendshipDay = monthDay(day(30));
  api.addPersonDate(helena.id, {
    label: 'Aniversário de amizade',
    month: friendshipDay.month,
    day: friendshipDay.day,
    year: currentYear - 8,
  });

  api.addEvent({
    calendarId: personalCalendar.id,
    title: 'Café com a Helena',
    startAt: instantOf(today, '09:30'),
    endAt: instantOf(today, '10:30'),
    location: 'Padaria da esquina',
    personIds: [helena.id],
  });
  api.addEvent({
    calendarId: personalCalendar.id,
    title: 'Aula de cerâmica',
    startAt: instantOf(day(1), '19:00'),
    endAt: instantOf(day(1), '21:00'),
    location: 'Ateliê Aurora',
  });
  api.addEvent({
    calendarId: workCalendar.id,
    title: 'Reunião de equipe',
    startAt: instantOf(day(5), '10:00'),
    endAt: instantOf(day(5), '11:00'),
    rrule: 'FREQ=WEEKLY',
  });
  const nextSunday = shift(today, (7 - weekdayOf(today)) % 7);
  api.addEvent({
    calendarId: familyCalendar.id,
    title: 'Almoço de domingo',
    startAt: instantOf(nextSunday, '12:30'),
    endAt: instantOf(nextSunday, '15:00'),
    location: 'Casa da Rosa',
  });

  const tripStart = day(21);
  const tripEnd = day(28);
  api.addEvent({
    calendarId: personalCalendar.id,
    title: 'Check-in do voo para Lisboa',
    startAt: instantOf(shift(tripStart, -1), '08:00'),
    endAt: instantOf(shift(tripStart, -1), '08:45'),
  });

  const morningRoutine = api.addRoutine('Manhã tranquila', {
    icon: '🌅',
    startTime: '07:00',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    steps: ['Beber água', 'Alongar', 'Café da manhã'],
  });
  const firstStep = api.routineSteps.find(
    (item) => item.routineId === morningRoutine.id && item.position === 0,
  );
  if (firstStep !== undefined) api.checkStep(firstStep.id, today);

  const water = api.addHabit('Beber 2 L de água', {
    kind: 'quantity',
    target: 8,
    unit: 'copos',
    step: 1,
    lifeAreaId: health.id,
    icon: '💧',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  });
  const reading = api.addHabit('Ler 20 páginas', {
    kind: 'quantity',
    target: 20,
    unit: 'páginas',
    lifeAreaId: leisure.id,
    icon: '📖',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  });
  const walking = api.addHabit('Caminhar no parque', {
    frequency: 'weekly',
    timesPerWeek: 3,
    lifeAreaId: health.id,
    icon: '🚶',
  });
  for (const [offset, value] of [
    [-6, 7],
    [-5, 8],
    [-4, 6],
    [-3, 8],
    [-2, 5],
    [-1, 7],
    [0, 6],
  ] as const) {
    api.addHabitLog(water.id, day(offset), value);
  }
  for (const [offset, value] of [
    [-5, 24],
    [-4, 18],
    [-3, 30],
    [-2, 12],
    [-1, 22],
    [0, 16],
  ] as const) {
    api.addHabitLog(reading.id, day(offset), value);
  }
  for (const offset of [-9, -5, -2, -1]) {
    api.addHabitLog(walking.id, day(offset), 1);
  }

  const books = api.addGoal('Ler 24 livros no ano', {
    kind: 'numeric',
    unit: 'livros',
    startValue: 0,
    targetValue: 24,
    startDay: `${currentYear}-01-01`,
    dueDay: `${currentYear}-12-31`,
    lifeAreaId: leisure.id,
  });
  const yearStart = `${currentYear}-01-01`;
  const checkinDay = (delta: number): string => {
    const target = day(delta);
    return target < yearStart ? yearStart : target;
  };
  api.addGoalCheckin(books.id, checkinDay(-40), 5);
  api.addGoalCheckin(books.id, checkinDay(-12), 8);
  api.addGoalCheckin(books.id, checkinDay(-1), 9, 'Terminei o livro da Helena.');
  api.addGoalMilestone(books.id, 'Chegar a 12 livros', { dueDay: day(45) });
  api.addGoalMilestone(books.id, 'Relido um favorito', { done: true });

  const reserve = api.addGoal('Reserva para Lisboa', {
    source: 'finance',
    financeMetric: 'balance',
    financeAccountIds: [savings.id],
    targetValue: 2_500_000,
    startDay: day(-90),
    dueDay: day(180),
    lifeAreaId: moneyArea.id,
  });
  api.addGoalMilestone(reserve.id, 'Primeira metade', { dueDay: day(90) });

  api.addGoal('Fazer pão de fermentação natural', {
    kind: 'numeric',
    unit: 'pães',
    startValue: 0,
    targetValue: 10,
    startDay: day(-30),
    dueDay: day(120),
    lifeAreaId: leisure.id,
  });

  for (const [index, area] of areas.entries()) {
    const score = [7, 8, 6, 9, 7, 8][index] ?? 7;
    api.addLifeWheelScore(currentMonth, area.id, score);
    api.addLifeWheelScore(shiftMonthLabel(currentMonth, -1), area.id, score - 1);
  }

  const personalCupola = api.addCupola('Pessoal', { isPersonal: true });
  const sharedCupola = api.addCupola('Casa compartilhada');
  const statusOf = (cupolaId: string, kind: string): string => {
    const found = api.projectStatuses.find(
      (item) => item.cupolaId === cupolaId && item.kind === kind && item.deletedAt === null,
    );
    if (found === undefined) throw new Error('Status padrão ausente no fake.');
    return found.id;
  };

  const activePersonal = statusOf(personalCupola.id, 'active');
  const ideaPersonal = statusOf(personalCupola.id, 'not_started');
  const activeShared = statusOf(sharedCupola.id, 'active');

  const balcony = api.addProject('Reforma da varanda', {
    cupolaId: personalCupola.id,
    statusId: activePersonal,
    description: 'Piso novo, bancada de madeira e muitas plantas.',
    icon: '🔨',
    palette: 'teal',
    priority: 'high',
    startDay: day(-14),
    dueDay: day(45),
    lifeAreaId: home.id,
  });
  const studio = api.addProject('Estúdio de cerâmica', {
    cupolaId: personalCupola.id,
    statusId: activePersonal,
    description: 'Um canto para o torno e as prateleiras de secagem.',
    icon: '🏺',
    palette: 'violet',
    priority: 'medium',
    startDay: day(-40),
    dueDay: day(90),
    lifeAreaId: work.id,
  });
  const album = api.addProject('Álbum de Lisboa', {
    cupolaId: personalCupola.id,
    statusId: activePersonal,
    description: 'Escolher fotos, escrever as legendas e montar o livro.',
    icon: '🖼️',
    palette: 'amber',
    startDay: day(-5),
    dueDay: day(60),
    lifeAreaId: leisure.id,
  });
  api.addProject('Curso de fotografia', {
    cupolaId: personalCupola.id,
    statusId: ideaPersonal,
    description: 'Procurar uma turma curta para o começo do ano.',
    icon: '📷',
    palette: 'blue',
    dueDay: day(150),
    lifeAreaId: leisure.id,
  });
  const garden = api.addProject('Horta comunitária', {
    cupolaId: sharedCupola.id,
    statusId: activeShared,
    description: 'Canteiros de temperos no quintal do prédio.',
    icon: '🌱',
    palette: 'green',
    priority: 'medium',
    startDay: day(-20),
    dueDay: day(120),
    lifeAreaId: home.id,
  });

  const measure = api.addProjectMilestone(balcony.id, 'Medidas e orçamento', day(10));
  api.addProjectMilestone(balcony.id, 'Piso instalado', day(35));
  const shelf = api.addProjectMilestone(studio.id, 'Prateleiras prontas', day(30));
  const albumMilestone = api.addProjectMilestone(album.id, 'Fotos escolhidas', day(25));
  api.addProjectMilestone(garden.id, 'Primeira colheita', day(80));

  const measureTask = api.addTask('Medir a varanda', {
    projectId: balcony.id,
    milestoneId: measure.id,
    dueDate: day(2),
    priority: 'high',
    estimateMinutes: 30,
  });
  api.addTask('Pedir orçamento do piso', {
    projectId: balcony.id,
    milestoneId: measure.id,
    dueDate: day(7),
    priority: 'medium',
  });
  api.addTask('Lixar as prateleiras', {
    projectId: studio.id,
    milestoneId: shelf.id,
    dueDate: day(9),
    priority: 'low',
  });
  api.addTask('Separar as fotos impressas', {
    projectId: album.id,
    dueDate: day(-1),
    status: 'done',
  });
  api.addTask('Escrever as legendas', {
    projectId: album.id,
    dueDate: day(15),
    priority: 'medium',
  });
  api.addTask('Montar o livro', {
    projectId: album.id,
    milestoneId: albumMilestone.id,
    dueDate: day(45),
    priority: 'low',
  });
  api.addTask('Comprar sementes de manjericão', {
    projectId: garden.id,
    dueDate: day(4),
    priority: 'low',
  });

  const proposal = api.addTask('Revisar proposta do estúdio', {
    dueDate: day(1),
    priority: 'high',
    estimateMinutes: 45,
    notes: 'Conferir prazos e o valor da hora.',
  });
  api.addTask('Pagar a conta de luz', { dueDate: day(3), priority: 'medium' });
  api.addTask('Comprar presente da Rosa', { dueDate: day(6), priority: 'low' });
  api.addTask('Marcar consulta no dentista', { dueDate: day(-1), priority: 'medium' });
  api.addTask('Devolver o livro da biblioteca', { dueDate: day(-3), status: 'done' });
  api.addTask('Responder a mensagem do Caio', { dueDate: today });

  api.taskFocus.push({ id: api.id(), taskId: proposal.id, weekStart });
  api.taskFocus.push({ id: api.id(), taskId: measureTask.id, weekStart });

  const notebooks = api.addPage('Cadernos', { icon: '📓' });
  const balconyIdeas = api.addPage('Ideias para a varanda', {
    parentId: notebooks.id,
    icon: '💡',
    favorite: true,
    doc: noteDoc(api, [
      'A varanda cabe uma mesa pequena, duas cadeiras e uma estante baixa.',
      'Quero um canto de leitura de manhã e luz suave à noite.',
    ]),
  });
  const recipes = api.addPage('Receitas da semana', {
    parentId: notebooks.id,
    icon: '🍲',
    doc: noteDoc(api, [
      'Segunda: sopa de legumes e pão de fermentação natural.',
      'Quarta: massa com tomate assado e manjericão da horta.',
      'Sexta: jantar na casa da Rosa com a torta de maçã.',
    ]),
  });
  const packing = api.addPage('Bagagem de Lisboa', {
    icon: '🧳',
    doc: noteDoc(
      api,
      ['Leve o casaco leve e o tênis de caminhada.', 'Guardar os ingressos no bolso do casaco.'],
      ['Passaporte na pasta', 'Carregador do celular', 'Casaco leve', 'Caderno de viagem'],
    ),
  });
  api.addPage('Ligar para o ateliê', {
    inbox: true,
    icon: '📞',
    doc: noteDoc(api, ['Perguntar sobre a vaga na turma de sexta à noite.']),
  });
  api.addOwnTemplate('Reunião semanal', noteDoc(api, ['Pauta', 'Decisões', 'Próximos passos']));
  api.addBacklink(balconyIdeas.id, packing.id);
  api.addPendingLink(recipes.id, 'Lista de compras');

  const todayJournalPage = api.addPage(`Diário: ${today}`, {
    doc: noteDoc(api, [
      'Comecei o dia com café na varanda e a lista de compras da semana.',
      'À tarde, separei as caixas de ferramentas para a reforma.',
    ]),
  });
  const yesterdayJournalPage = api.addPage(`Diário: ${day(-1)}`, {
    doc: noteDoc(api, ['Caminhei no parque antes do almoço e li vinte páginas.']),
  });
  const beforeJournalPage = api.addPage(`Diário: ${day(-2)}`, {
    doc: noteDoc(api, ['Fui à feira cedo e comprei flores para a mesa.']),
  });
  const journalEntries: readonly {
    day: string;
    pageId: string;
    mood: number;
    starred: boolean;
    highlight: string | null;
  }[] = [
    {
      day: today,
      pageId: todayJournalPage.id,
      mood: 4,
      starred: true,
      highlight: 'Café com a Helena na padaria.',
    },
    {
      day: day(-1),
      pageId: yesterdayJournalPage.id,
      mood: 5,
      starred: false,
      highlight: 'Vinte páginas e uma caminhada no parque.',
    },
    {
      day: day(-2),
      pageId: beforeJournalPage.id,
      mood: 3,
      starred: false,
      highlight: 'Flores novas na mesa.',
    },
  ];
  for (const entry of journalEntries) {
    api.journalDays.push({
      id: api.id(),
      day: entry.day,
      pageId: entry.pageId,
      mood: entry.mood,
      starred: entry.starred,
      highlight: entry.highlight,
      createdAt: instantOf(entry.day, '21:00'),
      updatedAt: instantOf(entry.day, '21:30'),
    });
  }

  const reviewPage = api.addPage('Revisão da semana passada', {
    doc: noteDoc(api, ['Uma semana de trabalho tranquilo, com café e caderno.']),
  });
  api.weeklyReviews.push({
    id: api.id(),
    weekStart: shift(weekStart, -7),
    status: 'done',
    pageId: reviewPage.id,
    answers: {
      good: 'Avancei no projeto do estúdio e voltei a caminhar.',
      stuck: 'A planilha de gastos ficou para depois.',
      learning: 'Menos reuniões, mais tempo de oficina.',
      highlight: 'Café com a Helena no ateliê.',
    },
    highlight: 'Café com a Helena no ateliê.',
    completedAt: instantOf(shift(weekStart, -1), '18:00'),
    revision: 1,
  });

  api.addReminder('Regar as plantas da varanda', instantOf(day(1), '18:00'));
  api.addReminder('Confirmar a reserva do hotel', instantOf(day(12), '09:00'));
  api.addNotification('Três tarefas concluídas hoje.');
  api.addNotification('A revisão da semana passada está pronta.', true);

  const lisbon = api.addTravelTrip('Lisboa e Sintra', {
    status: 'planning',
    startDay: tripStart,
    endDay: tripEnd,
    timeZone: 'Europe/Lisbon',
    defaultAccountId: card.id,
    budgetTotalCents: 950_000,
    lifeAreaId: leisure.id,
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: tripStart,
        endDay: day(24),
        timeZone: 'Europe/Lisbon',
        lat: 38.7223,
        lon: -9.1393,
      },
      {
        city: 'Sintra',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: day(25),
        endDay: tripEnd,
        timeZone: 'Europe/Lisbon',
        lat: 38.8029,
        lon: -9.3817,
      },
    ],
    createNote: true,
    seedChecklists: true,
  });
  api.addTravelItineraryItem(lisbon.id, {
    day: tripStart,
    title: 'Voo de ida',
    time: '09:10',
    place: 'Aeroporto de Guarulhos',
    note: 'Chegar duas horas antes.',
  });
  api.addTravelItineraryItem(lisbon.id, {
    day: day(23),
    title: 'Passeio pelo Alfama',
    time: '10:00',
    place: 'Miradouro de Santa Luzia',
  });
  api.addTravelItineraryItem(lisbon.id, {
    day: day(26),
    title: 'Palácio da Pena',
    time: '09:30',
    place: 'Sintra',
  });
  api.addTravelReservation(lisbon.id, {
    type: 'flight',
    title: 'Voo de ida',
    startAt: zonedInstant(tripStart, '09:10', 'Europe/Lisbon'),
    endAt: zonedInstant(tripStart, '21:40', 'Europe/Lisbon'),
    timeZone: 'Europe/Lisbon',
    place: 'GRU → LIS',
    confirmationCode: 'AURORA214',
    amountMinor: 148_000,
    currency: 'BRL',
    status: 'confirmed',
    paid: true,
    flight: {
      airline: 'Aurora Air',
      number: 'AU 214',
      origin: 'GRU',
      destination: 'LIS',
    },
  });
  api.addTravelReservation(lisbon.id, {
    type: 'stay',
    title: 'Casa no Bairro Alto',
    startAt: zonedInstant(tripStart, '15:00', 'Europe/Lisbon'),
    endAt: zonedInstant(day(24), '11:00', 'Europe/Lisbon'),
    timeZone: 'Europe/Lisbon',
    place: 'Rua da Rosa, 120',
    confirmationCode: 'CASA-120',
    amountMinor: 24_000,
    currency: 'EUR',
    status: 'confirmed',
    paid: false,
    stay: {
      address: 'Rua da Rosa, 120',
      checkIn: '15:00',
      checkOut: '11:00',
    },
  });
  api.addTravelExpense(lisbon.id, {
    category: 'stay',
    description: 'Sinal da hospedagem',
    day: day(-12),
    amountMinor: 12_000,
    currency: 'EUR',
    accountId: card.id,
  });
  api.addTravelPlace('Buenos Aires', {
    city: 'Buenos Aires',
    country: 'Argentina',
    countryCode: 'AR',
    kind: 'wish',
    lat: -34.6037,
    lon: -58.3816,
    note: 'Livrarias, cafés e uma tarde na Recoleta.',
  });
  api.addTravelPlace('Porto', {
    city: 'Porto',
    country: 'Portugal',
    countryCode: 'PT',
    kind: 'wish',
    lat: 41.1579,
    lon: -8.6291,
  });

  const mainBoard = api.ensureMainDreamBoard();
  const houseDream = api.addDream('Casa de pedra com vista para o mar', {
    phrase: 'Uma janela grande, um banco de madeira e o som das ondas.',
    lifeAreaId: home.id,
    horizon: { kind: 'year', year: currentYear + 2 },
    status: 'dreaming',
  });
  const breadDream = api.addDream('Pão de fermentação natural', {
    phrase: 'Aprender a manter o fermento vivo e assar no fim de semana.',
    lifeAreaId: leisure.id,
    horizon: { kind: 'someday' },
    status: 'on_the_way',
  });
  const trainDream = api.addDream('Viagem de trem pela Patagônia', {
    phrase: 'Janela aberta, caderno no colo e uma semana sem pressa.',
    lifeAreaId: leisure.id,
    horizon: { kind: 'date', day: day(200) },
    status: 'dreaming',
  });
  api.addDream('Primeiro mergulho de mar', {
    phrase: 'Respirar devagar e ver o cardume passar.',
    lifeAreaId: health.id,
    status: 'realized',
    realized: { day: day(-60), note: 'Na praia do meio, com a escola do bairro.' },
  });
  api.addDreamBoard('Casa e mar', { background: 'mist' });
  api.addDreamBoardItem(mainBoard.id, {
    kind: 'dream',
    dreamId: houseDream.id,
    geometry: { x: 40, y: 40, width: 260, height: 340, rotation: -3, z: 1 },
  });
  api.addDreamBoardItem(mainBoard.id, {
    kind: 'dream',
    dreamId: breadDream.id,
    geometry: { x: 330, y: 80, width: 240, height: 320, rotation: 2, z: 2 },
  });
  api.addDreamBoardItem(mainBoard.id, {
    kind: 'dream',
    dreamId: trainDream.id,
    geometry: { x: 610, y: 120, width: 240, height: 320, rotation: -1, z: 3 },
  });
  api.addDreamBoardItem(mainBoard.id, {
    kind: 'text',
    text: 'Um ano de casa, mar e caderno.',
    textStyle: 'title',
    geometry: { x: 90, y: 410, width: 380, height: 140, rotation: 0, z: 4 },
  });
  api.addDreamMention(balconyIdeas.id, houseDream.id);

  return { today, weekStart, tripStart, dueBillDay: day(3) };
}
