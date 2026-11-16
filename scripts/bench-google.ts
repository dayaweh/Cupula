// Medições de desempenho da integração com o Google Calendar — contrato da fase 3, seção 9.6 F3.
// Uso: node scripts/bench-google.ts
//
// Tudo contra o servidor falso (`test-support/google-fake-server.ts`) em loopback: nenhuma conta
// real e nenhuma rede externa. Cada cenário abre um cofre novo em `os.tmpdir()` (nunca a pasta
// `data/`), aplicação montada com `createApp` e chamada por `app.request` (sem abrir porta): a
// medição do feed passa pela pilha real (sessão, validação Zod, serviço de domínio, SQLite e
// expansão de RRULE). A rodada de sincronização chama o motor de verdade
// (`services.googleSync.runOnce`), que fala com o falso por HTTP.
//
// Cenários (os números vão para `docs/medicoes/fase-3.md`):
// 1. p95 de `GET /agenda/feed` com 50 séries importadas do Google (meta < 80 ms, a da fase 2);
// 2. rodada de sincronização com 1.000 eventos já importados: a primeira completa e as
//    incrementais;
// 3. custo da primeira sincronização completa com 5.000 itens (paginação e retomada);
// 4. "sincronizar agora" sem mudança: tempo e requisições de escrita (deve ser ~0).
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { createCupula, userCtx } from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../test-support/google-fake-server.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, readJson, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4317;
const REDIRECT_URI = `http://127.0.0.1:${String(PORT)}/api/v1/integrations/google/callback`;
const PASSWORD = 'senha mestra de medição do google';
const TIME_ZONE = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;

/** Janela do feed: 42 dias, o teto de uma visão de mês (contrato da fase 2, 6.4). */
const WINDOW_DAYS = 42;
/** Séries importadas do Google no cenário do feed (9.6 F3). */
const FEED_SERIES = 50;
/** Leituras cronometradas da primeira página do feed e aquecimento. */
const FEED_READS = 60;
const WARMUP = 10;
/** Eventos no cenário da rodada de sincronização. */
const ROUND_EVENTS = 1_000;
/** Rodadas incrementais cronometradas (cada uma traz 10 eventos novos). */
const INCREMENTAL_ROUNDS = 5;
const CHANGES_PER_ROUND = 10;
/** Itens da primeira sincronização completa medida. */
const FULL_SYNC_ITEMS = 5_000;
/** Rodadas máximas para concluir a completa (cada uma tem orçamento de relógio). */
const MAX_FULL_ROUNDS = 12;

/** KDF mínimo só para o setup/login não pesarem nas medições (o servidor nunca usa isto). */
const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

/* ------------------------------------------------------------------------------------------------
 * Saída
 * ---------------------------------------------------------------------------------------------- */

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

/** Percentil por posto mais próximo: `ceil(p/100 * n) - 1`. */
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
  return {
    n,
    min: at(0),
    p50: at(50),
    p95: at(95),
    p99: at(99),
    max: at(100),
    mean: total / n,
  };
}

function printStats(label: string, stats: TimingStats): void {
  say(
    `${label.padEnd(52)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(8)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(8)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(8)} ms  ` +
      `média ${fixed(stats.mean).padStart(8)} ms  ` +
      `máx ${fixed(stats.max).padStart(8)} ms`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Datas
 * ---------------------------------------------------------------------------------------------- */

function dayKeyOf(instant: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  );
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Instante UTC de um dia e hora de parede em São Paulo (sem horário de verão: −03:00). */
function instantOf(day: string, hour: number, minute = 0): number {
  const parts = day.split('-');
  const wallClock = Date.UTC(
    Number(parts[0] ?? '0'),
    Number(parts[1] ?? '1') - 1,
    Number(parts[2] ?? '1'),
    hour,
    minute,
  );
  return wallClock + 3 * 60 * 60_000;
}

function isoAt(day: string, hour: number, minute = 0): string {
  return new Date(instantOf(day, hour, minute)).toISOString();
}

const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

function weekdayCode(day: string): string {
  const parts = day.split('-');
  const weekday = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
  return RRULE_DAYS[weekday] ?? 'MO';
}

/* ------------------------------------------------------------------------------------------------
 * Cofre + aplicação + conta conectada ao falso
 * ---------------------------------------------------------------------------------------------- */

interface Bench {
  readonly vault: Vault;
  readonly app: App;
  readonly cookie: string;
  readonly ctx: Ctx;
  readonly fake: GoogleFakeServer;
  close(): Promise<void>;
}

/** Log de avisos do cofre: só para diagnóstico de medição (nunca sai no fluxo normal). */
const warnings: string[] = [];

const captureLogger: Logger = {
  info: () => undefined,
  warn: (message, fields) => {
    warnings.push(`${message} ${JSON.stringify(fields ?? {})}`);
  },
  error: () => undefined,
};

/**
 * Um cofre novo, a aplicação por cima e a conta conectada ao falso por dentro (sem navegador):
 * `beginConnect` devolve a URL do authorize, o falso responde o `302` com `code` + `state` e o
 * `completeConnect` troca o código pelo token — o mesmo caminho do callback, só que sem HTTP
 * entre processos.
 */
async function openBench(): Promise<Bench> {
  const fake = await startGoogleFakeServer();
  // O motor resolve os endpoints do processo na criação do cofre (contrato 6.9).
  process.env.CUPULA_E2E = '1';
  process.env.CUPULA_GOOGLE_TEST_ENDPOINTS = fake.url;

  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-google-'));
  const vault = createCupula({
    dataDir,
    logger: captureLogger,
    testKdf: TEST_KDF,
    google: {
      clientId: FAKE_GOOGLE_CLIENT_ID,
      clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (valor fictício do falso)
      redirectUri: REDIRECT_URI,
    },
  });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dataDir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const login = await call(app, `${API}/auth/login`, { json: { password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login de medição falhou (${login.status})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-google', Date.now);

  const started = vault.services.googleAccounts.beginConnect(ctx);
  const authorizationUrl = new URL(started.authorizationUrl);
  const state = authorizationUrl.searchParams.get('state');
  if (state === null) throw new Error('O authorize do falso sem `state`.');
  const navigation = await fetch(authorizationUrl, { redirect: 'manual' });
  const location = navigation.headers.get('location');
  if (location === null) throw new Error('O authorize do falso não redirecionou.');
  const code = new URL(location).searchParams.get('code');
  if (code === null) throw new Error('O authorize do falso não devolveu `code`.');
  const outcome = await vault.services.googleAccounts.completeConnect({ code, state });
  if (outcome !== 'conectado') throw new Error(`A conexão de medição terminou em "${outcome}".`);

  return {
    vault,
    app,
    cookie,
    ctx,
    fake,
    async close(): Promise<void> {
      vault.close();
      await fake.close();
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

/** Escolhe só o calendário do cenário (os outros ficam desmarcados, como na tela). */
async function selectOnly(bench: Bench, googleCalendarId: string): Promise<void> {
  const list = await bench.vault.services.googleAccounts.listCalendars(bench.ctx);
  bench.vault.services.googleAccounts.setSelection(bench.ctx, {
    items: list.items.map((calendar) =>
      calendar.googleCalendarId === googleCalendarId
        ? { googleCalendarId: calendar.googleCalendarId, isSelected: true, palette: 'blue' }
        : { googleCalendarId: calendar.googleCalendarId, isSelected: false },
    ),
  });
}

/** Requisições de escrita no Calendar (POST/PATCH/DELETE) registradas pelo falso. */
function calendarWrites(fake: GoogleFakeServer): number {
  return fake.requests.filter(
    (request) =>
      request.path.includes('/calendar/v3/') &&
      (request.method === 'POST' || request.method === 'PATCH' || request.method === 'DELETE'),
  ).length;
}

/**
 * `fetch` do instrumento com **uma** repetição quando a conexão ociosa cai.
 *
 * Aplicar uma página de 2.500 eventos leva vários segundos; entre uma página e a seguinte a
 * conexão keep-alive fica ociosa e o servidor falso (e o undici) fecham em ~5 s, então a
 * requisição seguinte pode receber `ECONNRESET`. O Google real mantém a conexão por minutos; a
 * repetição existe só para medir uma rodada contínua e não muda o que se mede (mapeamento, banco
 * e motor) — o tempo da repetição entra no total e fica registrado no documento.
 */
function installFetchRetry(): void {
  const realFetch = globalThis.fetch;
  const wrapped: typeof fetch = async (input, init) => {
    try {
      return await realFetch(input, init);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      await new Promise((resolve) => {
        setTimeout(resolve, 25);
      });
      return await realFetch(input, init);
    }
  };
  globalThis.fetch = wrapped;
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 1: feed com 50 séries importadas
 * ---------------------------------------------------------------------------------------------- */

interface FeedPage {
  readonly items: number;
  readonly nextCursor: string | null;
  readonly elapsed: number;
}

async function feedPage(bench: Bench, from: number, to: number): Promise<FeedPage> {
  return feedPageAt(bench, from, to, null);
}

async function feedPageAt(
  bench: Bench,
  from: number,
  to: number,
  cursor: string | null,
): Promise<FeedPage> {
  const query = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
  const start = performance.now();
  const response = await call(
    bench.app,
    `${API}/agenda/feed?from=${String(from)}&to=${String(to)}&limit=100${query}`,
    { cookie: bench.cookie },
  );
  if (response.status !== 200) throw new Error(`GET /agenda/feed => ${response.status}`);
  const body = await readJson(response);
  const items = body['items'];
  const count = Array.isArray(items) ? items.length : 0;
  const next = body['nextCursor'];
  return {
    items: count,
    nextCursor: typeof next === 'string' && next.length > 0 ? next : null,
    elapsed: performance.now() - start,
  };
}

/** Itens da janela inteira (todas as páginas), só para registrar o volume do cenário. */
async function feedTotal(bench: Bench, from: number, to: number): Promise<number> {
  let cursor: string | null = null;
  let total = 0;
  for (let guard = 0; guard < 50; guard += 1) {
    const page = await feedPageAt(bench, from, to, cursor);
    total += page.items;
    if (page.nextCursor === null) break;
    cursor = page.nextCursor;
  }
  return total;
}

async function benchFeed(): Promise<void> {
  say('Cenário 1 — feed com 50 séries importadas do Google');
  const bench = await openBench();
  try {
    const calendar = bench.fake.addCalendar({ id: 'feed@bench', summary: 'Feed do Google' });
    const today = dayKeyOf(Date.now());

    for (let index = 0; index < FEED_SERIES; index += 1) {
      const day = addDays(today, index % 7);
      bench.fake.addSeries(calendar.id, {
        summary: `Série importada ${String(index + 1)}`,
        start: { dateTime: isoAt(day, 7 + (index % 10), index % 60), timeZone: TIME_ZONE },
        end: { dateTime: isoAt(day, 8 + (index % 10), index % 60), timeZone: TIME_ZONE },
        recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${weekdayCode(day)};COUNT=12`],
      });
    }

    await selectOnly(bench, calendar.id);
    const importStart = performance.now();
    const result = await bench.vault.services.googleSync.runOnce(bench.ctx, { trigger: 'manual' });
    const importMs = performance.now() - importStart;
    say(
      `  importação das ${String(FEED_SERIES)} séries: ${fixed(importMs)} ms ` +
        `(pulled=${String(result.pulled)})`,
    );

    const from = Date.now();
    const to = from + WINDOW_DAYS * DAY_MS;
    const total = await feedTotal(bench, from, to);
    const first = await feedPage(bench, from, to);
    for (let index = 0; index < WARMUP; index += 1) await feedPage(bench, from, to);

    const samples: number[] = [];
    for (let index = 0; index < FEED_READS; index += 1) {
      samples.push((await feedPage(bench, from, to)).elapsed);
    }
    printStats('GET /agenda/feed — 1ª página (100 itens)', percentiles(samples));
    say(
      `  janela de ${String(WINDOW_DAYS)} dias: ${integer(total)} ocorrências · ` +
        `1ª página com ${integer(first.items)} itens`,
    );
  } finally {
    await bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 2: rodada de sync com 1.000 eventos (completa e incrementais)
 * ---------------------------------------------------------------------------------------------- */

async function benchRound(): Promise<void> {
  say('Cenário 2 — rodada de sincronização com 1.000 eventos');
  const bench = await openBench();
  try {
    const calendar = bench.fake.addCalendar({ id: 'round@bench', summary: 'Rodada do Google' });
    const today = dayKeyOf(Date.now());
    for (let index = 0; index < ROUND_EVENTS; index += 1) {
      const day = addDays(today, index % 30);
      bench.fake.addEvent(calendar.id, {
        summary: `Evento importado ${String(index + 1)}`,
        start: { dateTime: isoAt(day, 8 + (index % 12), index % 60), timeZone: TIME_ZONE },
        end: { dateTime: isoAt(day, 9 + (index % 12), index % 60), timeZone: TIME_ZONE },
      });
    }

    await selectOnly(bench, calendar.id);
    const firstStart = performance.now();
    const first = await bench.vault.services.googleSync.runOnce(bench.ctx, { trigger: 'manual' });
    const firstMs = performance.now() - firstStart;
    say(
      `  primeira rodada (importa ${integer(ROUND_EVENTS)}): ${fixed(firstMs)} ms ` +
        `(pulled=${String(first.pulled)}, erros=${String(first.errors)})`,
    );

    const incremental: number[] = [];
    let getsPerRound = 0;
    let writesPerRound = 0;
    for (let round = 0; round < INCREMENTAL_ROUNDS; round += 1) {
      for (let change = 0; change < CHANGES_PER_ROUND; change += 1) {
        const day = addDays(today, (round + change) % 30);
        bench.fake.addEvent(calendar.id, {
          summary: `Mudança ${String(round + 1)}.${String(change + 1)}`,
          start: { dateTime: isoAt(day, 13, change % 60), timeZone: TIME_ZONE },
          end: { dateTime: isoAt(day, 14, change % 60), timeZone: TIME_ZONE },
        });
      }
      bench.fake.clearRequests();
      const start = performance.now();
      const result = await bench.vault.services.googleSync.runOnce(bench.ctx, { trigger: 'poll' });
      incremental.push(performance.now() - start);
      getsPerRound = bench.fake.countRequests({ method: 'GET' });
      writesPerRound = calendarWrites(bench.fake);
      if (round === 0) {
        say(
          `  incremental com ${String(CHANGES_PER_ROUND)} eventos novos: ` +
            `pulled=${String(result.pulled)} · GETs=${String(getsPerRound)} · ` +
            `escritas=${String(writesPerRound)}`,
        );
      }
    }
    printStats('rodada incremental (1.000 já importados)', percentiles(incremental));

    // 4) "Sincronizar agora" sem mudança: nenhuma escrita no Calendar.
    bench.fake.clearRequests();
    const idleStart = performance.now();
    await bench.vault.services.googleAccounts.syncNow(bench.ctx);
    const idleMs = performance.now() - idleStart;
    say(
      `  "sincronizar agora" sem mudança: ${fixed(idleMs)} ms · ` +
        `GETs=${String(bench.fake.countRequests({ method: 'GET' }))} · ` +
        `escritas=${String(calendarWrites(bench.fake))}`,
    );
  } finally {
    await bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 3: primeira sincronização completa com 5.000 itens
 * ---------------------------------------------------------------------------------------------- */

async function benchFullSync(): Promise<void> {
  say('Cenário 3 — primeira sincronização completa com 5.000 itens');
  const bench = await openBench();
  try {
    const calendar = bench.fake.addCalendar({ id: 'full@bench', summary: 'Completa do Google' });
    const today = dayKeyOf(Date.now());
    for (let index = 0; index < FULL_SYNC_ITEMS; index += 1) {
      const day = addDays(today, index % 365);
      // Eventos de dia inteiro e título curto: o falso devolve a página exata de 2.500 recursos
      // (o Google real recorta por tamanho), e o cliente recusa corpo acima de 1 MiB (2.4/S21).
      // Com hora, `start`/`end`/`timeZone` fariam a página passar do teto.
      bench.fake.addEvent(calendar.id, {
        summary: `H${String(index + 1)}`,
        start: { date: day },
        end: { date: addDays(day, 1) },
      });
    }

    await selectOnly(bench, calendar.id);
    const rounds: number[] = [];
    let pulled = 0;
    let complete = false;
    for (let round = 0; round < MAX_FULL_ROUNDS; round += 1) {
      const start = performance.now();
      const result = await bench.vault.services.googleSync.runOnce(bench.ctx, { trigger: 'poll' });
      rounds.push(performance.now() - start);
      pulled += result.pulled;
      const status = bench.vault.services.googleAccounts.status(bench.ctx);
      const code = status.error?.code ?? 'nenhum';
      say(
        `  rodada ${String(round + 1)}: ${fixed(rounds[rounds.length - 1] ?? 0)} ms · ` +
          `pulled=${String(result.pulled)} · erros=${String(result.errors)} · ` +
          `resultado=${String(status.lastSyncResult)} · código=${code}`,
      );
      // `full_sync_incomplete` é a pausa de orçamento com retomada (2.5), não uma falha.
      if (status.lastSyncResult === 'error' && code !== 'full_sync_incomplete') {
        say(`  avisos: ${warnings.slice(-4).join(' | ')}`);
        throw new Error(`A sincronização completa terminou em erro (${code}).`);
      }
      if (status.lastSyncResult !== 'partial' && code !== 'full_sync_incomplete') {
        complete = true;
        break;
      }
    }
    const total = rounds.reduce((sum, value) => sum + value, 0);
    const requests = bench.fake.countRequests({ method: 'GET', pathIncludes: '/events' });
    say(
      `  ${String(rounds.length)} rodada(s) até concluir: ${fixed(total)} ms no total · ` +
        `pulled=${integer(pulled)} · requisições de listagem=${String(requests)} · ` +
        `completa=${complete ? 'sim' : 'NÃO'}`,
    );
    printStats('rodada da completa de 5.000 itens', percentiles(rounds));
    say(`  por item: ${fixed(total / Math.max(1, pulled))} ms (inclui a paginação de 2.500)`);
  } finally {
    await bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Execução
 * ---------------------------------------------------------------------------------------------- */

async function main(): Promise<void> {
  say('Cúpula — medições da integração com o Google Calendar (fase 3, 9.6 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  installFetchRetry();

  // `node scripts/bench-google.ts <cenário>` roda um só, para ajustar sem repetir tudo.
  const only = process.argv[2] ?? 'todos';
  if (only === 'todos' || only === 'feed') await benchFeed();
  if (only === 'feed') return;
  say('');
  if (only === 'todos' || only === 'rodada') await benchRound();
  if (only === 'rodada') return;
  say('');
  if (only === 'todos' || only === 'completa') await benchFullSync();
  if (only === 'completa') return;
  say('');
  say('Tudo contra o servidor falso do Google em 127.0.0.1: nenhuma conta real, nenhuma rede.');
}

await main();
