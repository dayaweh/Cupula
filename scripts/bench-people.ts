import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { and, eq, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import {
  addDays,
  Core,
  createCupula,
  createRegistry,
  dayStartMs,
  DEFAULT_TIME_ZONE,
  formatDay,
  userCtx,
} from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import type {
  PersonCreateInput,
  PersonEmailInput,
  PersonDateInput,
  PersonLinkInput,
  PersonPhoneInput,
} from '@cupula/contracts';
import {
  circles as circlesTable,
  eventPeople,
  events,
  people as peopleTable,
  personCircles,
  personEmails,
  personInteractions as personInteractionsTable,
  personPhones,
  scoped,
  taggings,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { cadenceState } from '../packages/domain/src/people/cadence.ts';
import { ageOn, nextBirthday } from '../packages/domain/src/people/dates.ts';
import type { PersonImportCtx } from '../packages/domain/src/services/person-import.ts';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, readJson, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4317;
const PASSWORD = 'senha mestra de medição de pessoas';
const TIME_ZONE = DEFAULT_TIME_ZONE;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const PEOPLE = 5_000;
const INTERACTIONS = 50_000;
const DETAIL_INTERACTIONS = 1_000;
const EXTRA_CIRCLES = 4;
const TAGS = 12;
const EVENTS = 200;
const IMPORT_CONTACTS = 1_000;
const REMOVED_FOR_IMPORT = 1_000;
const PAGE_SIZE = 50;
const AGENDA_DAYS = 31;

const REPS = 100;
const WARMUP = 10;
const IMPORT_REPS = 3;
const IMPORT_WARMUP = 1;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

const FIRST_NAMES = [
  'Helena',
  'Tomás',
  'Alice',
  'Bruno',
  'Cecília',
  'Daniel',
  'Eduarda',
  'Felipe',
  'Gabriela',
  'Henrique',
  'Isabel',
  'João',
  'Karina',
  'Lucas',
  'Mariana',
  'Nicolas',
  'Olívia',
  'Paulo',
  'Raquel',
  'Sérgio',
  'Teresa',
  'Ubirajara',
  'Vitória',
  'Wagner',
  'Xênia',
  'Yara',
  'Zuleica',
  'Amanda',
  'Benício',
  'Camila',
  'Douglas',
  'Elisa',
  'Fernando',
  'Giovana',
  'Hugo',
  'Irene',
  'Júlio',
  'Larissa',
  'Miguel',
  'Natália',
  'Otávio',
  'Patrícia',
  'Quirino',
  'Renata',
  'Samuel',
  'Tainá',
  'Ursula',
  'Vicente',
  'Wesley',
  'Yasmin',
  'Zélia',
  'Augusto',
  'Beatriz',
  'Caio',
  'Débora',
  'Emílio',
  'Flávia',
  'Gustavo',
  'Heloísa',
  'Ícaro',
] as const;

const LAST_NAMES = [
  'Prado',
  'Almeida',
  'Barbosa',
  'Cardoso',
  'Duarte',
  'Esteves',
  'Ferreira',
  'Gomes',
  'Henriques',
  'Ibrahim',
  'Jardim',
  'Klein',
  'Lima',
  'Macedo',
  'Nogueira',
  'Oliveira',
  'Pereira',
  'Queiroz',
  'Ramos',
  'Siqueira',
  'Teixeira',
  'Uchoa',
  'Vasconcelos',
  'Weber',
  'Xavier',
  'Yamada',
  'Zanetti',
  'Abreu',
  'Bittencourt',
  'Coutinho',
  'Dantas',
  'Espósito',
  'Furtado',
  'Godoy',
  'Hoffmann',
  'Iglesias',
  'Junqueira',
  'Lacerda',
  'Moraes',
  'Neves',
  'Ourique',
  'Pinheiro',
  'Quintana',
  'Rezende',
  'Salgado',
  'Trindade',
  'Urbano',
  'Vilela',
  'Werneck',
  'Yunes',
  'Zapata',
  'Aguiar',
  'Barros',
  'Castro',
  'Dias',
  'Elias',
  'Freitas',
  'Guerra',
  'Horta',
  'Ilha',
  'Justo',
  'Lopes',
  'Medeiros',
  'Nunes',
  'Osório',
  'Pacheco',
  'Rocha',
  'Serrano',
  'Tavares',
  'Valente',
  'Wanderley',
  'Yoshida',
  'Zago',
  'Andrade',
  'Bastos',
  'Correia',
  'Dourado',
  'Estrela',
  'Falcão',
  'Guedes',
  'Hollanda',
] as const;

const IMPORT_FIRST_NAMES = [
  'Otávio',
  'Priscila',
  'Regina',
  'Sandro',
  'Talita',
  'Ulisses',
  'Vanessa',
  'Wilson',
  'Ximena',
  'Zoraide',
  'Adriano',
  'Bianca',
  'Cristiano',
  'Denise',
  'Emanuel',
  'Fabiana',
  'Gilberto',
  'Helder',
  'Inês',
  'Joaquim',
  'Kelly',
  'Leandro',
  'Mônica',
  'Norberto',
  'Orlando',
  'Pilar',
  'Reinaldo',
  'Sofia',
  'Tarcísio',
  'Valéria',
] as const;

const IMPORT_LAST_NAMES = [
  'Ávila',
  'Beltrão',
  'Bourbon',
  'Cordeiro',
  'Delgado',
  'Estevão',
  'Fagundes',
  'Gonçalves',
  'Goulart',
  'Haddad',
  'Hollmann',
  'Ivo',
  'Jordão',
  'Kauffmann',
  'Lorena',
  'Magalhães',
  'Nascimento',
  'Noronha',
  'Otto',
  'Pessoa',
  'Quaresma',
  'Ribeiro',
  'Simões',
  'Toledo',
  'Uzeda',
  'Vilar',
  'Yazbek',
  'Zin',
  'Amaral',
  'Cunha',
  'Dornelles',
  'Estrada',
  'Fonseca',
  'Inácio',
  'Jatobá',
  'Luz',
  'Mendes',
  'Ortega',
  'Portela',
  'Rangel',
  'Sampaio',
  'Torres',
  'Viegas',
  'Xisto',
] as const;

const NICKNAMES = [
  'Lena',
  'Tom',
  'Lili',
  'Bruninho',
  'Ceci',
  'Dani',
  'Duda',
  'Fefê',
  'Gabi',
  'Rique',
  'Bel',
  'Joca',
  'Kaka',
  'Lu',
  'Mari',
  'Nico',
  'Olí',
  'Paulão',
  'Quel',
  'Serginho',
] as const;

const COMPANIES = [
  'Banco Aurora',
  'Clínica Bem Viver',
  'Colégio Horizonte',
  'Estúdio Travessia',
  'Editora Ipê',
  'Hospital Santa Clara',
  'Instituto Raiz',
  'Laboratório Norte',
  'Mercado da Vila',
  'Padaria Central',
  'Prefeitura de Vila Nova',
  'Rádio Farol',
  'Restaurante Semente',
  'Software Cais',
  'Transportes Litoral',
  'Universidade do Vale',
] as const;

const ROLES = [
  'Analista de dados',
  'Professora',
  'Enfermeiro',
  'Engenheira civil',
  'Designer gráfico',
  'Advogada',
  'Motorista',
  'Médico',
  'Vendedora',
  'Jornalista',
  'Contadora',
  'Pedreiro',
] as const;

const MET_WHERE = [
  'Faculdade',
  'Aniversário da Alice',
  'Trabalho no banco',
  'Curso de cerâmica',
  'Vizinhança da rua das Flores',
  'Casamento do Tomás',
  'Igreja do bairro',
  'Grupo de corrida',
  'Viagem ao litoral',
  'Feira de domingo',
] as const;

const SUMMARIES = [
  'Conversamos sobre a mudança',
  'Almoço no centro',
  'Ligação rápida',
  'Mandei o livro emprestado',
  'Café depois da reunião',
  'Aniversário na casa dela',
  'Resolvemos o orçamento',
  'Caminhada no parque',
  'Mensagem de aniversário',
  'Encontro com a família',
] as const;

const SITES = ['Instagram', 'LinkedIn', 'Blog'] as const;
const EMAIL_DOMAINS = [
  'gmail.com',
  'outlook.com',
  'yahoo.com.br',
  'uol.com.br',
  'proton.me',
] as const;
const INTERACTION_KINDS = ['call', 'message', 'meeting', 'email', 'other'] as const;
const CADENCES = [7, 14, 30, 60, 90, 120, 180, 365] as const;

function say(line = ''): void {
  process.stdout.write(`${line}\n`);
}

function fixed(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function integer(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
}

interface TimingStats {
  readonly n: number;
  readonly min: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
}

function percentiles(samples: readonly number[]): TimingStats {
  const sorted = [...samples].sort((left, right) => left - right);
  const n = sorted.length;
  if (n === 0) throw new Error('Nenhuma amostra cronometrada.');
  const at = (p: number): number => {
    const index = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
    return sorted[index] ?? 0;
  };
  let total = 0;
  for (const value of sorted) total += value;
  return { n, min: at(0), p50: at(50), p95: at(95), p99: at(99), max: at(100), mean: total / n };
}

function printStats(label: string, stats: TimingStats): void {
  say(
    `${label.padEnd(58)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(8)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(8)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(8)} ms  ` +
      `média ${fixed(stats.mean).padStart(8)} ms  ` +
      `máx ${fixed(stats.max).padStart(8)} ms`,
  );
}

const metaResults: string[] = [];

function printCheck(label: string, passed: boolean, detail: string): void {
  const verdict = passed ? 'passou' : 'NÃO passou';
  say(`  contrato "${label}": ${detail} — ${verdict}`);
  metaResults.push(`${label}: ${detail} — ${verdict}`);
}

function printMeta(label: string, p95: number, meta: number): void {
  printCheck(label, p95 < meta, `p95 ${fixed(p95)} ms, meta < ${String(meta)} ms`);
}

const STATEMENT_PATTERN = /^\s*(?:select|insert|update|delete|with)\b/iu;

interface QueryCounter {
  reset(): void;
  read(): number;
}

function installQueryCounter(): QueryCounter {
  let count = 0;
  const prototype: object = Database.prototype;
  const original: unknown = Reflect.get(prototype, 'prepare');
  if (typeof original !== 'function') {
    throw new Error('O driver SQLite não expõe `prepare`; a contagem de consultas não funciona.');
  }
  const counted = function countedPrepare(this: unknown, source: string): unknown {
    if (STATEMENT_PATTERN.test(source)) {
      count += 1;
    }
    return Reflect.apply(original, this, [source]);
  };
  if (!Reflect.set(prototype, 'prepare', counted)) {
    throw new Error('Não foi possível instrumentar o `prepare` do driver SQLite.');
  }
  return {
    reset: () => {
      count = 0;
    },
    read: () => count,
  };
}

interface Bench {
  readonly vault: Vault;
  readonly app: App;
  readonly cookie: string;
  readonly ctx: Ctx;
  readonly dataDir: string;
  close(): void;
}

const warnings: string[] = [];

const captureLogger: Logger = {
  info: () => undefined,
  warn: (message, fields) => {
    warnings.push(`${message} ${JSON.stringify(fields ?? {})}`);
  },
  error: () => undefined,
};

async function openBench(dataDir?: string): Promise<Bench> {
  const dir = dataDir ?? mkdtempSync(path.join(tmpdir(), 'cupula-bench-people-'));
  const vault = createCupula({ dataDir: dir, logger: captureLogger, testKdf: TEST_KDF });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const login = await call(app, `${API}/auth/login`, { json: { password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login de medição falhou (${String(login.status)})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-people', Date.now);

  return {
    vault,
    app,
    cookie,
    ctx,
    dataDir: dir,
    close(): void {
      vault.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

interface SeedAccess {
  readonly core: Core;
  counts(): Record<string, number>;
  close(): void;
}

async function openSeedAccess(bench: Bench): Promise<SeedAccess> {
  const handle = await rawHandle(bench.dataDir, PASSWORD);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: bench.dataDir,
    fileStore: new DiskFileStore(path.join(bench.dataDir, 'files-bench-people')),
    filesKey: Buffer.alloc(32, 51),
    dbKey: Buffer.alloc(32, 52),
    logger: captureLogger,
    now: Date.now,
  });
  return {
    core,
    counts(): Record<string, number> {
      const count = (table: typeof peopleTable | typeof personInteractionsTable): number => {
        const row = core.db
          .select({ n: sql<number>`count(*)` })
          .from(table)
          .where(isNull(table.deletedAt))
          .get();
        return row?.n ?? 0;
      };
      const circleRow = core.db
        .select({ n: sql<number>`count(*)` })
        .from(circlesTable)
        .where(isNull(circlesTable.deletedAt))
        .get();
      return {
        people: count(peopleTable),
        interactions: count(personInteractionsTable),
        circles: circleRow?.n ?? 0,
      };
    },
    close(): void {
      handle.close();
    },
  };
}

interface Seed {
  readonly today: string;
  readonly from: number;
  readonly to: number;
  readonly month: number;
  readonly detailPersonId: string;
  readonly searchName: string;
  readonly searchDigits: string;
  readonly searchEmail: string;
  readonly searchCompany: string;
  readonly removedPersonIds: readonly string[];
}

function slug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function personNameOf(index: number): string {
  const first = FIRST_NAMES[index % FIRST_NAMES.length] ?? 'Helena';
  const last = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length] ?? 'Prado';
  const round = Math.floor(index / (FIRST_NAMES.length * LAST_NAMES.length));
  if (round === 0) {
    return `${first} ${last}`;
  }
  const middle = LAST_NAMES[(index * 7) % LAST_NAMES.length] ?? 'Lima';
  return `${first} ${middle} ${last}`;
}

function importNameOf(index: number): string {
  const first = IMPORT_FIRST_NAMES[index % IMPORT_FIRST_NAMES.length] ?? 'Otávio';
  const last =
    IMPORT_LAST_NAMES[Math.floor(index / IMPORT_FIRST_NAMES.length) % IMPORT_LAST_NAMES.length] ??
    'Beltrão';
  return `${first} ${last}`;
}

function phoneOf(index: number): string {
  const area = 11 + (index % 80);
  const body = String(90_000_000 + index * 37).padStart(8, '0');
  return `+55 (${String(area)}) ${body.slice(0, 5)}-${body.slice(5)}`;
}

function birthdayOf(index: number): { month: number; day: number; year: number | null } | null {
  if (index % 13 === 0) {
    return null;
  }
  if (index % 97 === 0) {
    return { month: 2, day: 29, year: index % 4 === 0 ? null : 1952 + (index % 55) };
  }
  const month = (index % 12) + 1;
  const limit = month === 2 ? 28 : 30;
  return {
    month,
    day: (index % limit) + 1,
    year: index % 4 === 0 ? null : 1940 + (index % 80),
  };
}

function emailsOf(index: number): PersonEmailInput[] {
  const name = personNameOf(index);
  const parts = name.split(' ');
  const first = slug(parts[0] ?? 'contato');
  const last = slug(parts[parts.length - 1] ?? 'prado');
  if (index % 3 === 2) {
    return [];
  }
  const personal: PersonEmailInput = {
    label: 'Pessoal',
    address: `${first}.${last}.${String(index)}@${EMAIL_DOMAINS[index % EMAIL_DOMAINS.length] ?? 'gmail.com'}`,
  };
  if (index % 3 === 0) {
    return [
      personal,
      {
        label: 'Trabalho',
        address: `${first}.${last}@${slug(COMPANIES[index % COMPANIES.length] ?? 'cais').replace(/\s+/gu, '')}.com.br`,
      },
    ];
  }
  return [personal];
}

function phonesOf(index: number): PersonPhoneInput[] {
  if (index % 4 === 0) {
    return [{ label: 'Celular', number: phoneOf(index) }];
  }
  if (index % 4 === 1) {
    return [
      { label: 'Celular', number: phoneOf(index) },
      { label: 'Casa', number: phoneOf(index + 10_000) },
    ];
  }
  if (index % 4 === 2) {
    return [{ label: 'Trabalho', number: phoneOf(index + 20_000) }];
  }
  return [];
}

function linksOf(index: number): PersonLinkInput[] {
  if (index % 6 !== 0) {
    return [];
  }
  const site = SITES[index % SITES.length] ?? 'Instagram';
  return [{ label: site, url: `https://${slug(site)}.com/pessoa-${String(index)}` }];
}

function datesOf(index: number): PersonDateInput[] {
  if (index % 3 !== 0) {
    return [];
  }
  const yearly: PersonDateInput = {
    label: 'Casamento',
    month: ((index * 7) % 12) + 1,
    day: ((index * 3) % 28) + 1,
    year: 1990 + (index % 35),
    yearly: true,
  };
  if (index % 11 !== 0) {
    return [yearly];
  }
  return [
    yearly,
    {
      label: 'Formatura',
      month: ((index * 5) % 12) + 1,
      day: ((index * 11) % 28) + 1,
      year: 2005 + (index % 20),
      yearly: false,
    },
  ];
}

function interactionCounts(): number[] {
  const counts = new Array<number>(PEOPLE).fill(0);
  counts[0] = DETAIL_INTERACTIONS;
  const rest = INTERACTIONS - DETAIL_INTERACTIONS;
  const share = PEOPLE - 1;
  const base = Math.floor(rest / share);
  const remainder = rest % share;
  for (let index = 1; index < PEOPLE; index += 1) {
    counts[index] = base + (index <= remainder ? 1 : 0);
  }
  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total !== INTERACTIONS) {
    throw new Error(`A distribuição de interações não fecha em ${String(INTERACTIONS)}.`);
  }
  return counts;
}

function seed(bench: Bench, access: SeedAccess): Seed {
  const services = bench.vault.services;
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const seedStart = performance.now();

  const seededCircles = services.circles.list(ctx).items;
  const extraNames = ['Vizinhança', 'Faculdade', 'Igreja', 'Academia'] as const;
  const extraPalettes = ['green', 'violet', 'red', 'orange'] as const;
  for (let index = 0; index < EXTRA_CIRCLES; index += 1) {
    const created = services.circles.create(ctx, {
      name: extraNames[index] ?? `Círculo ${String(index + 1)}`,
      palette: extraPalettes[index] ?? 'green',
    });
    seededCircles.push(created);
  }
  const circleIds = seededCircles.map((circle) => circle.id);

  const tagNames = [
    'Família',
    'Trabalho',
    'Faculdade',
    'Vizinhança',
    'Viagem',
    'Saúde',
    'Música',
    'Corrida',
    'Culinária',
    'Leitura',
    'Infância',
    'Igreja',
  ] as const;
  const tagIds: string[] = [];
  for (let index = 0; index < TAGS; index += 1) {
    const tag = services.tags.create(ctx, { name: tagNames[index] ?? `Tag ${String(index + 1)}` });
    tagIds.push(tag.id);
  }

  const calendar =
    services.calendars.list(ctx).items.find((item) => item.origin === 'local') ??
    services.calendars.create(ctx, { name: 'Pessoal', palette: 'blue', isDefault: true });

  const personIds: string[] = [];
  const counts = interactionCounts();
  const detailCount = counts[0] ?? 0;

  for (let index = 0; index < PEOPLE; index += 1) {
    const name = personNameOf(index);
    const birthday = birthdayOf(index);
    const personCircles = [circleIds[index % circleIds.length] ?? ''];
    if (index % 3 === 0) {
      personCircles.push(circleIds[(index + 3) % circleIds.length] ?? '');
    }
    const personTags = [tagIds[index % tagIds.length] ?? ''];
    if (index % 4 === 0) {
      personTags.push(tagIds[(index * 3) % tagIds.length] ?? '');
    }
    const input: PersonCreateInput = {
      name,
      nickname: index % 4 === 1 ? (NICKNAMES[index % NICKNAMES.length] ?? 'Lena') : null,
      company: index % 3 === 0 ? (COMPANIES[index % COMPANIES.length] ?? null) : null,
      role: index % 3 === 0 ? (ROLES[index % ROLES.length] ?? null) : null,
      metWhere: index % 2 === 0 ? (MET_WHERE[index % MET_WHERE.length] ?? null) : null,
      ...(birthday === null ? {} : { birthday }),
      emails: emailsOf(index),
      phones: phonesOf(index),
      links: linksOf(index),
      dates: datesOf(index),
      circleIds: [...new Set(personCircles.filter((id) => id !== ''))],
      tagIds: [...new Set(personTags.filter((id) => id !== ''))],
      ...(index % 5 === 0
        ? { contactEveryDays: CADENCES[(index / 5) % CADENCES.length] ?? 30 }
        : {}),
      remindDaysBefore: index % 7 === 0 ? 7 : 3,
    };
    personIds.push(services.people.create(ctx, input).id);
    if ((index + 1) % 500 === 0) {
      say(
        `  semeadura: ${String(index + 1)} pessoas em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  let interactionCount = 0;
  for (let person = 0; person < PEOPLE; person += 1) {
    const personId = personIds[person];
    if (personId === undefined) throw new Error('Faltou pessoa para a semeadura.');
    const total = counts[person] ?? 0;
    for (let step = 0; step < total; step += 1) {
      const day = addDays(today, -1 - ((person * 31 + step * 17) % 1_095));
      services.people.addInteraction(ctx, personId, {
        kind: INTERACTION_KINDS[step % INTERACTION_KINDS.length] ?? 'other',
        occurredOn: day,
        summary: SUMMARIES[(person + step) % SUMMARIES.length] ?? 'Contato',
      });
      interactionCount += 1;
    }
    if ((person + 1) % 500 === 0) {
      say(
        `  semeadura: ${integer(interactionCount)} interações em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  for (let index = 0; index < EVENTS; index += 1) {
    const first = personIds[(index * 7) % PEOPLE];
    const second = personIds[(index * 7 + 1) % PEOPLE];
    const day = addDays(today, -1 - (index % 90));
    const startAt = dayStartMs(day, TIME_ZONE) + 19 * HOUR_MS;
    services.events.create(ctx, {
      calendarId: calendar.id,
      title: `Encontro ${String(index + 1).padStart(3, '0')}`,
      allDay: false,
      startAt,
      endAt: startAt + 90 * MINUTE_MS,
      timeZone: TIME_ZONE,
      personIds: [...new Set([first, second].filter((id): id is string => id !== undefined))],
    });
  }

  const seeded = access.counts();
  say(
    `  semeadura: ${String(circleIds.length)} círculos, ${String(tagIds.length)} tags, ` +
      `${String(EVENTS)} eventos com pessoas em ${fixed(performance.now() - seedStart)} ms`,
  );
  say(
    `  ${integer(seeded['people'] ?? 0)} pessoas vivas (teto do contrato: ${integer(PEOPLE)}), ` +
      `${integer(seeded['interactions'] ?? 0)} interações ` +
      `(${String(detailCount)} na pessoa de detalhe)`,
  );

  const detailPersonId = personIds[0];
  if (detailPersonId === undefined) throw new Error('A pessoa de detalhe não foi semeada.');
  const searchName = personNameOf(1).split(' ')[0] ?? 'Helena';
  const searchDigits = phoneOf(42).replace(/\D/gu, '').slice(2, 15);
  const searchEmail = slug(personNameOf(7).split(' ')[0] ?? 'alice');
  const searchCompany = COMPANIES[3];
  const removedPersonIds = personIds.slice(PEOPLE - REMOVED_FOR_IMPORT);
  const from = dayStartMs(`${today.slice(0, 7)}-01`, TIME_ZONE);
  const to = dayStartMs(addDays(`${today.slice(0, 7)}-01`, AGENDA_DAYS), TIME_ZONE);

  return {
    today,
    from,
    to,
    month: Number(today.slice(5, 7)),
    detailPersonId,
    searchName,
    searchDigits,
    searchEmail,
    searchCompany,
    removedPersonIds,
  };
}

interface Sample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

async function callSample(bench: Bench, target: string): Promise<Sample> {
  const start = performance.now();
  const response = await call(bench.app, target, { cookie: bench.cookie });
  if (response.status !== 200) throw new Error(`GET ${target} => ${String(response.status)}`);
  const body = await readJson(response);
  return { elapsed: performance.now() - start, body };
}

async function collectSamples(
  run: () => Promise<Sample>,
  reps = REPS,
  warmup = WARMUP,
): Promise<{ samples: number[]; last: Sample }> {
  for (let index = 0; index < warmup; index += 1) await run();
  const samples: number[] = [];
  let last: Sample | undefined;
  for (let index = 0; index < reps; index += 1) {
    last = await run();
    samples.push(last.elapsed);
  }
  if (last === undefined) throw new Error('Nenhuma amostra foi coletada.');
  return { samples, last };
}

function itemCount(body: Record<string, unknown>): number {
  const items = body['items'];
  return Array.isArray(items) ? items.length : 0;
}

interface Measurement {
  readonly label: string;
  readonly stats: TimingStats;
  readonly items: number;
  readonly serviceQueries: number;
  readonly routeQueries: number;
}

async function measure(
  bench: Bench,
  counter: QueryCounter,
  label: string,
  target: string,
  service: () => unknown,
  meta?: number,
): Promise<Measurement> {
  const { samples, last } = await collectSamples(() => callSample(bench, target));
  const stats = percentiles(samples);
  printStats(label, stats);
  say(`  itens devolvidos: ${String(itemCount(last.body))}`);

  service();
  counter.reset();
  service();
  const serviceQueries = counter.read();
  counter.reset();
  await callSample(bench, target);
  const routeQueries = counter.read();
  say(
    `  consultas por chamada: serviço ${String(serviceQueries)} · rota inteira ` +
      `${String(routeQueries)} (sessão e cabeçalhos entram aqui)`,
  );
  if (meta !== undefined) printMeta(label, stats.p95, meta);
  return { label, stats, items: itemCount(last.body), serviceQueries, routeQueries };
}

async function benchList(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 1 — GET /people com busca (meta p95 < 100 ms)');
  const services = bench.vault.services;
  const base = `limit=${String(PAGE_SIZE)}`;
  await measure(
    bench,
    counter,
    'lista sem busca, ordem por nome (página de 50)',
    `${API}/people?${base}`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, sort: 'name' }),
    100,
  );
  await measure(
    bench,
    counter,
    `busca por nome \`${seed.searchName}\``,
    `${API}/people?${base}&q=${encodeURIComponent(seed.searchName)}`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, q: seed.searchName, sort: 'name' }),
    100,
  );
  await measure(
    bench,
    counter,
    `busca só pelos dígitos \`${seed.searchDigits}\``,
    `${API}/people?${base}&q=${encodeURIComponent(seed.searchDigits)}`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, q: seed.searchDigits, sort: 'name' }),
    100,
  );
  await measure(
    bench,
    counter,
    `busca por empresa \`${seed.searchCompany}\``,
    `${API}/people?${base}&q=${encodeURIComponent(seed.searchCompany)}`,
    () =>
      services.people.list(bench.ctx, { limit: PAGE_SIZE, q: seed.searchCompany, sort: 'name' }),
    100,
  );
  await measure(
    bench,
    counter,
    `busca por e-mail \`${seed.searchEmail}\``,
    `${API}/people?${base}&q=${encodeURIComponent(seed.searchEmail)}`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, q: seed.searchEmail, sort: 'name' }),
    100,
  );
  await measure(
    bench,
    counter,
    'extra: ordenação por último contato, sem busca (todos os candidatos)',
    `${API}/people?${base}&sort=lastContact`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, sort: 'lastContact' }),
  );
  await measure(
    bench,
    counter,
    'extra: ordenação por próximo prazo, sem busca (todos os candidatos)',
    `${API}/people?${base}&sort=due`,
    () => services.people.list(bench.ctx, { limit: PAGE_SIZE, sort: 'due' }),
  );
  say(
    '  nota de B2: as duas linhas acima carregam o último contato de todos os candidatos para ' +
      'ordenar; a busca (a meta do contrato) está nas linhas com veredito.',
  );
  await measure(
    bench,
    counter,
    'extra: filtro `cadence=due` com busca por nome',
    `${API}/people?${base}&cadence=due&q=${encodeURIComponent(seed.searchName)}`,
    () =>
      services.people.list(bench.ctx, {
        limit: PAGE_SIZE,
        q: seed.searchName,
        sort: 'name',
        cadence: 'due',
      }),
  );
  await measure(
    bench,
    counter,
    'extra: autocomplete da menção (8 alvos)',
    `${API}/people/mention-targets?q=${encodeURIComponent(seed.searchName)}&limit=8`,
    () => services.people.mentionTargets(bench.ctx, seed.searchName, 8),
  );
}

async function benchDetail(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say(`Cenário 2 — GET /people/{id} com ${String(DETAIL_INTERACTIONS)} interações (p95 < 100 ms)`);
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'detalhe com contadores, listas, recentes e cadência',
    `${API}/people/${seed.detailPersonId}`,
    () => services.people.get(bench.ctx, seed.detailPersonId),
    100,
  );
  await measure(
    bench,
    counter,
    'extra: cartão da Início (overview)',
    `${API}/people/overview`,
    () => services.people.overview(bench.ctx),
  );
  await measure(
    bench,
    counter,
    'extra: primeira página de interações (100)',
    `${API}/people/${seed.detailPersonId}/interactions?limit=100`,
    () => services.people.interactions(bench.ctx, seed.detailPersonId, { limit: 100 }),
  );
}

async function benchViews(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 3 — "A contatar" e aniversários do mês (meta p95 < 80 ms cada)');
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'GET /people/to-contact (só quem tem cadência e venceu)',
    `${API}/people/to-contact`,
    () => services.people.toContact(bench.ctx),
    80,
  );
  await measure(
    bench,
    counter,
    `GET /people/birthdays?month=${String(seed.month)} (mês corrente)`,
    `${API}/people/birthdays?month=${String(seed.month)}`,
    () => services.people.birthdays(bench.ctx, seed.month),
    80,
  );
}

async function benchAgenda(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 4 — feed do mês com a fonte Pessoas (sem meta própria no contrato)');
  const services = bench.vault.services;
  const range = `from=${String(seed.from)}&to=${String(seed.to)}&limit=100`;
  await measure(
    bench,
    counter,
    'GET /agenda/feed só com `people` (aniversários e datas do mês)',
    `${API}/agenda/feed?${range}&sources=people`,
    () =>
      services.agenda.feed(bench.ctx, {
        from: seed.from,
        to: seed.to,
        limit: 100,
        sources: ['people'],
      }),
  );
  await measure(
    bench,
    counter,
    'extra: GET /agenda/feed com todas as fontes do mês',
    `${API}/agenda/feed?${range}`,
    () => services.agenda.feed(bench.ctx, { from: seed.from, to: seed.to, limit: 100 }),
  );
}

function serviceSamples(run: () => void, reps = 30): TimingStats {
  for (let index = 0; index < 5; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return percentiles(samples);
}

function planOf(
  access: SeedAccess,
  query: { toSQL(): { sql: string; params: unknown[] } },
): string[] {
  const built = query.toSQL();
  const rows: unknown[] = access.core.handle.sqlite
    .prepare(`EXPLAIN QUERY PLAN ${built.sql}`)
    .all(...built.params);
  const details: string[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) {
      continue;
    }
    const detail: unknown = Reflect.get(row, 'detail');
    if (typeof detail === 'string') {
      details.push(detail);
    }
  }
  return details;
}

function benchDiagnostics(bench: Bench, access: SeedAccess, seed: Seed): void {
  say('Diagnóstico — de onde vem o custo da lista e de "A contatar" (fora das metas)');
  const db = access.core.db;
  const userId = bench.ctx.userId;
  const today = seed.today;
  const rows = db.select().from(peopleTable).where(scoped(peopleTable, userId)).all();
  const ids = rows.map((row) => row.id);
  const cadenceIds = rows.filter((row) => row.contactEveryDays !== null).map((row) => row.id);

  const interactionsOf = (personIds: readonly string[]) =>
    db
      .select({
        personId: personInteractionsTable.personId,
        day: sql<string>`max(${personInteractionsTable.occurredOn})`,
      })
      .from(personInteractionsTable)
      .where(
        and(
          scoped(personInteractionsTable, userId),
          inArray(personInteractionsTable.personId, personIds),
        ),
      )
      .groupBy(personInteractionsTable.personId);

  const allInteractions = db
    .select({
      personId: personInteractionsTable.personId,
      day: sql<string>`max(${personInteractionsTable.occurredOn})`,
    })
    .from(personInteractionsTable)
    .where(scoped(personInteractionsTable, userId))
    .groupBy(personInteractionsTable.personId);

  const eventsOf = (personIds: readonly string[]) =>
    db
      .select({ personId: eventPeople.personId, startedAt: sql<number>`max(${events.startAt})` })
      .from(eventPeople)
      .innerJoin(events, and(eq(events.id, eventPeople.eventId), isNull(events.deletedAt)))
      .where(
        and(
          scoped(eventPeople, userId),
          inArray(eventPeople.personId, personIds),
          eq(events.origin, 'local'),
          isNull(events.rrule),
          ne(events.status, 'cancelled'),
          lte(events.startAt, Date.now()),
        ),
      )
      .groupBy(eventPeople.personId);

  const circlesOf = (personIds: readonly string[]) =>
    db
      .select({ personId: personCircles.personId, id: circlesTable.id })
      .from(personCircles)
      .innerJoin(
        circlesTable,
        and(eq(circlesTable.id, personCircles.circleId), isNull(circlesTable.deletedAt)),
      )
      .where(and(scoped(personCircles, userId), inArray(personCircles.personId, personIds)));

  const tagsOf = (personIds: readonly string[]) =>
    db
      .select({ personId: taggings.entityId, tagId: taggings.tagId })
      .from(taggings)
      .where(
        and(
          scoped(taggings, userId),
          eq(taggings.entityType, 'person'),
          inArray(taggings.entityId, personIds),
        ),
      );

  const emailsOf = (personIds: readonly string[]) =>
    db
      .select({ personId: personEmails.personId, address: personEmails.address })
      .from(personEmails)
      .where(and(scoped(personEmails, userId), inArray(personEmails.personId, personIds)));

  const phonesOf = (personIds: readonly string[]) =>
    db
      .select({ personId: personPhones.personId, number: personPhones.number })
      .from(personPhones)
      .where(and(scoped(personPhones, userId), inArray(personPhones.personId, personIds)));

  const contacts = new Map<string, string | null>();
  for (const row of interactionsOf(ids).all()) contacts.set(row.personId, row.day);
  const birthdays = rows.map((row) =>
    row.birthMonth === null || row.birthDay === null
      ? null
      : { month: row.birthMonth, day: row.birthDay, year: row.birthYear },
  );

  printStats(
    `SQL: select das ${integer(rows.length)} pessoas`,
    serviceSamples(() => {
      db.select().from(peopleTable).where(scoped(peopleTable, userId)).all();
    }),
  );
  printStats(
    `SQL: último contato das ${integer(ids.length)} (IN, agrupado)`,
    serviceSamples(() => {
      interactionsOf(ids).all();
    }),
  );
  printStats(
    'SQL: último contato sem IN (todas as interações do dono)',
    serviceSamples(() => {
      allInteractions.all();
    }),
  );
  printStats(
    `SQL: último contato das ${integer(cadenceIds.length)} com cadência`,
    serviceSamples(() => {
      interactionsOf(cadenceIds).all();
    }),
  );
  printStats(
    'SQL: encontros derivados (eventos com pessoa)',
    serviceSamples(() => {
      eventsOf(ids).all();
    }),
  );
  printStats(
    'SQL: círculos das pessoas',
    serviceSamples(() => {
      circlesOf(ids).all();
    }),
  );
  printStats(
    'SQL: tags das pessoas',
    serviceSamples(() => {
      tagsOf(ids).all();
    }),
  );
  printStats(
    'SQL: e-mails das pessoas',
    serviceSamples(() => {
      emailsOf(ids).all();
    }),
  );
  printStats(
    'SQL: telefones das pessoas',
    serviceSamples(() => {
      phonesOf(ids).all();
    }),
  );
  printStats(
    `JS: ${integer(rows.length)} resumos (cadência, aniversário e idade)`,
    serviceSamples(() => {
      for (const [index, row] of rows.entries()) {
        const state = cadenceState(
          {
            everyDays: row.contactEveryDays,
            lastContactDay: contacts.get(row.id) ?? null,
            startedDay: row.cadenceStartedDay,
            snoozedUntil: row.contactSnoozedUntil,
          },
          today,
        );
        const birthday = birthdays[index] ?? null;
        if (birthday !== null) {
          ageOn(birthday, nextBirthday(birthday, today));
        }
        if (state.isDue) {
          continue;
        }
      }
    }),
  );
  printStats(
    'serviço list: ordem por nome, página de 50 (sem a rota)',
    serviceSamples(() => {
      bench.vault.services.people.list(bench.ctx, { sort: 'name', limit: PAGE_SIZE });
    }),
  );
  printStats(
    'serviço list: ordem por último contato (sem a rota)',
    serviceSamples(() => {
      bench.vault.services.people.list(bench.ctx, { sort: 'lastContact', limit: PAGE_SIZE });
    }),
  );
  printStats(
    `serviço list: busca por e-mail \`${seed.searchEmail}\` (sem a rota)`,
    serviceSamples(() => {
      bench.vault.services.people.list(bench.ctx, {
        sort: 'name',
        limit: PAGE_SIZE,
        q: seed.searchEmail,
      });
    }),
  );
  printStats(
    'serviço toContact (sem a rota)',
    serviceSamples(() => {
      bench.vault.services.people.toContact(bench.ctx);
    }),
  );
  printStats(
    'serviço birthdays do mês (sem a rota)',
    serviceSamples(() => {
      bench.vault.services.people.birthdays(bench.ctx, seed.month);
    }),
  );

  say('');
  say('Planos consultados (EXPLAIN QUERY PLAN):');
  for (const line of planOf(access, interactionsOf(ids))) {
    say(`  último contato (IN): ${line}`);
  }
  for (const line of planOf(access, eventsOf(ids))) {
    say(`  encontros derivados: ${line}`);
  }
  for (const line of planOf(access, tagsOf(ids))) {
    say(`  tags: ${line}`);
  }
  say('');
  say(
    `  ${integer(rows.filter((row) => row.contactEveryDays !== null).length)} pessoas com cadência ` +
      `ligada no conjunto`,
  );
}

function vCardOf(count: number): string {
  const lines: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const name = importNameOf(index);
    const day = String(((index * 3) % 28) + 1).padStart(2, '0');
    const month = String(((index * 5) % 12) + 1).padStart(2, '0');
    const year = 1940 + (index % 80);
    lines.push('BEGIN:VCARD');
    lines.push('VERSION:4.0');
    lines.push(`FN:${name}`);
    lines.push(`N:${name};${name};;;`);
    lines.push(`NICKNAME:${NICKNAMES[index % NICKNAMES.length] ?? 'Lena'}`);
    lines.push(`BDAY:${String(year)}-${month}-${day}`);
    lines.push(
      `EMAIL;TYPE=work:${slug(name.split(' ')[0] ?? 'contato')}.${String(index)}@exemplo.com.br`,
    );
    lines.push(`TEL;TYPE=cell:+55 21 9${String(8_000_000 + index * 17).padStart(8, '0')}`);
    lines.push(`ORG:${COMPANIES[index % COMPANIES.length] ?? 'Cais'}`);
    lines.push(`TITLE:${ROLES[index % ROLES.length] ?? 'Analista'}`);
    lines.push(`URL:https://exemplo.com.br/perfil/${String(index)}`);
    lines.push(`ANNIVERSARY:${String(2000 + (index % 25))}-${month}-${day}`);
    lines.push('END:VCARD');
  }
  return `${lines.join('\r\n')}\r\n`;
}

async function benchImport(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say(
    `Cenário 5 — vCard de ${integer(IMPORT_CONTACTS)} contatos com prévia e commit ` +
      '(meta p95 < 3 000 ms)',
  );
  const services = bench.vault.services;
  const personImport = services.personImport;
  const importCtx: PersonImportCtx = { ...bench.ctx, sessionId: 'bench-people-import' };
  const bytes = new TextEncoder().encode(vCardOf(IMPORT_CONTACTS));
  const removed = seed.removedPersonIds.slice(0, REMOVED_FOR_IMPORT);
  const removeStart = performance.now();
  for (const personId of removed) {
    services.people.remove(bench.ctx, personId);
  }
  say(
    `  ${integer(removed.length)} pessoas removidas com desfazer para abrir espaço ao lote ` +
      `(teto de ${integer(PEOPLE)}): ${fixed(performance.now() - removeStart)} ms`,
  );

  const previewTimes: number[] = [];
  const commitTimes: number[] = [];
  const totalTimes: number[] = [];
  let previewRows = 0;
  let imported = 0;

  const run = async (): Promise<void> => {
    const start = performance.now();
    const preview = personImport.preview(importCtx, {
      bytes,
      fileName: 'contatos-medicao.vcf',
    });
    const previewElapsed = performance.now() - start;
    if (preview.errorCount > 0) {
      throw new Error(`O vCard de medição tem ${String(preview.errorCount)} linhas com erro.`);
    }
    const rows = preview.rows.map((row) => ({ line: row.line, include: true }));
    const commitStart = performance.now();
    const batch = await personImport.commit(importCtx, {
      previewToken: preview.previewToken,
      rows,
    });
    const commitElapsed = performance.now() - commitStart;
    previewTimes.push(previewElapsed);
    commitTimes.push(commitElapsed);
    totalTimes.push(performance.now() - start);
    previewRows = preview.rows.length;
    imported = batch.importedCount;
    await personImport.undoBatch(bench.ctx, batch.id);
  };

  for (let index = 0; index < IMPORT_WARMUP; index += 1) await run();
  previewTimes.length = 0;
  commitTimes.length = 0;
  totalTimes.length = 0;
  for (let index = 0; index < IMPORT_REPS; index += 1) await run();

  const previewStats = percentiles(previewTimes);
  const commitStats = percentiles(commitTimes);
  const totalStats = percentiles(totalTimes);
  printStats(
    `prévia de ${integer(IMPORT_CONTACTS)} contatos (${integer(bytes.length)} bytes)`,
    previewStats,
  );
  printStats(`commit de ${integer(imported)} pessoas`, commitStats);
  printStats('prévia + commit (o número da meta)', totalStats);
  say(
    `  linhas lidas na prévia: ${String(previewRows)} · importadas no commit: ${String(imported)}`,
  );

  counter.reset();
  const counted = personImport.preview(importCtx, { bytes, fileName: 'contatos-medicao.vcf' });
  const queries = counter.read();
  say(
    `  consultas por prévia: ${String(queries)} · duplicados marcados ` +
      `${String(counted.duplicateCount)} · fotos ignoradas ${String(counted.ignoredPhotoCount)}`,
  );
  printMeta('importação de 1 000 contatos (prévia + commit)', totalStats.p95, 3_000);
}

async function main(): Promise<void> {
  say('Cúpula — medições de Pessoas (fase 7, 9.6 e decisão 12)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  const counter = installQueryCounter();

  const only = process.argv[2] ?? 'todos';
  const bench = await openBench();
  const access = await openSeedAccess(bench);
  try {
    const seeded = seed(bench, access);
    const counts = access.counts();
    printCheck(
      'conjunto semeado',
      counts['people'] === PEOPLE && counts['interactions'] === INTERACTIONS,
      `${integer(counts['people'] ?? 0)} pessoas e ${integer(counts['interactions'] ?? 0)} ` +
        `interações, esperado ${integer(PEOPLE)} e ${integer(INTERACTIONS)}`,
    );
    say('');

    if (only === 'todos' || only === 'lista') {
      await benchList(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'detalhe') {
      await benchDetail(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'visoes') {
      await benchViews(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'agenda') {
      await benchAgenda(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'diagnostico') {
      benchDiagnostics(bench, access, seeded);
      say('');
    }
    if (only === 'todos' || only === 'importacao') {
      await benchImport(bench, counter, seeded);
      say('');
    }

    if (only === 'todos') {
      say('Metas do contrato (9.6 e decisão 12):');
      for (const result of metaResults) say(`  ${result}`);
      if (warnings.length > 0) {
        say('');
        say(`Avisos do cofre durante a medição: ${String(warnings.length)}`);
        for (const warning of warnings.slice(-5)) say(`  ${warning}`);
      }
      say('');
      say('Tudo em cofre temporário com os serviços reais: nenhuma rede, nada em `data/`.');
    }
  } finally {
    access.close();
    bench.close();
  }
}

await main();
