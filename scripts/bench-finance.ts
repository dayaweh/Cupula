import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import {
  addDays,
  Core,
  createCupula,
  createRegistry,
  DEFAULT_TIME_ZONE,
  formatDay,
  userCtx,
} from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import type {
  FinanceCsvMapping,
  FinanceImportCommitRow,
  FinanceRecurrenceCreateInput,
  FinanceTransactionCreateInput,
  FinanceTransactionListQuery,
  GoalCreateInput,
} from '@cupula/contracts';
import { financeTransactions } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { createFinanceImportService } from '../packages/domain/src/services/finance-import.ts';
import type {
  FinanceImportCtx,
  FinanceImportService,
} from '../packages/domain/src/services/finance-import.ts';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, readJson, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4317;
const PASSWORD = 'senha mestra de medição de finanças';
const TIME_ZONE = DEFAULT_TIME_ZONE;

const HISTORY_YEARS = 5;
const IMPORT_BATCHES = 5;
const IMPORT_BATCH_ROWS = 9_500;
const INSTALLMENT_PURCHASES = 200;
const INSTALLMENT_COUNT = 10;
const TRANSFERS = 500;
const TOTAL_TRANSACTIONS =
  IMPORT_BATCHES * IMPORT_BATCH_ROWS + INSTALLMENT_PURCHASES * INSTALLMENT_COUNT + TRANSFERS;
const RECURRENCES = 20;
const FINANCE_GOALS = 20;
const BUDGET_CATEGORIES = 10;
const CHILDREN_PER_PARENT = 2;
const REPS = 200;
const WARMUP = 10;
const IMPORT_REPS = 10;
const IMPORT_WARMUP = 2;
const PAGE_SIZE = 50;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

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

/**
 * Instrumenta o `prepare` do driver para contar instruções. O drizzle chama `prepare` uma vez
 * por `.get()`/`.all()`/`.run()`, então o contador é o número de consultas SQL da chamada.
 */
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

function todayKey(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

function monthStartOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function monthOf(day: string): string {
  return day.slice(0, 7);
}

function addMonths(day: string, months: number): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const index = year * 12 + month - 1 + months;
  const targetYear = Math.floor(index / 12);
  const targetMonth = index - targetYear * 12 + 1;
  return `${String(targetYear).padStart(4, '0')}-${String(targetMonth).padStart(2, '0')}-01`;
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00.000Z`);
  const end = Date.parse(`${to}T00:00:00.000Z`);
  return Math.round((end - start) / 86_400_000);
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

async function openBench(): Promise<Bench> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-finance-'));
  const vault = createCupula({ dataDir, logger: captureLogger, testKdf: TEST_KDF });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dataDir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const login = await call(app, `${API}/auth/login`, { json: { password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login de medição falhou (${String(login.status)})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-finance', Date.now);

  return {
    vault,
    app,
    cookie,
    ctx,
    dataDir,
    close(): void {
      vault.close();
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

interface SeedAccess {
  readonly imports: FinanceImportService;
  countTransactions(): number;
  close(): void;
}

async function openSeedAccess(dataDir: string): Promise<SeedAccess> {
  const handle = await rawHandle(dataDir, PASSWORD);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir,
    fileStore: new DiskFileStore(path.join(dataDir, 'files-bench-finance')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: captureLogger,
    now: Date.now,
  });
  return {
    imports: createFinanceImportService(core),
    countTransactions(): number {
      const row = core.db
        .select({ n: sql<number>`count(*)` })
        .from(financeTransactions)
        .get();
      return row?.n ?? 0;
    },
    close(): void {
      handle.close();
    },
  };
}

interface Seed {
  readonly today: string;
  readonly startDay: string;
  readonly currentMonth: string;
  readonly checkingId: string;
  readonly cardId: string;
  readonly savingsId: string;
  readonly cashId: string;
  readonly investmentId: string;
  readonly expenseCategoryIds: readonly string[];
  readonly incomeCategoryIds: readonly string[];
  readonly expenseParentIds: readonly string[];
  readonly transactions: number;
}

function csvAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${String(Math.trunc(abs / 100))},${String(abs % 100).padStart(2, '0')}`;
}

const CSV_MAPPING: FinanceCsvMapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 1,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

const MERCHANTS = [
  'MERCADO CENTRAL',
  'PADARIA DO BAIRRO',
  'POSTO DE COMBUSTIVEL',
  'FARMACIA DA ESQUINA',
  'ALUGUEL DO IMOVEL',
  'ENERGIA ELETRICA',
  'INTERNET FIBRA',
  'ESCOLA DAS CRIANCAS',
  'CINEMA E LAZER',
  'LOJA DE ROUPAS',
] as const;

function csvOf(from: string, to: string, rows: number, batchIndex: number): string {
  const span = Math.max(1, daysBetween(from, to) + 1);
  const lines: string[] = ['Data;Descrição;Valor'];
  for (let index = 0; index < rows; index += 1) {
    const day = addDays(from, Math.min(span - 1, Math.floor((index * span) / rows)));
    const [year, month, dayOfMonth] = day.split('-');
    const sequence = String(batchIndex * rows + index).padStart(6, '0');
    const isIncome = dayOfMonth === '05' && index % 3 === 0;
    const amount = isIncome
      ? 250_000 + (index % 10) * 10_000
      : -(1_200 + ((index * 37 + batchIndex * 11) % 30_000));
    lines.push(
      `${dayOfMonth ?? '01'}/${month ?? '01'}/${year ?? '2026'};` +
        `${MERCHANTS[index % MERCHANTS.length] ?? 'MOVIMENTO'} ${sequence};${csvAmount(amount)}`,
    );
  }
  return lines.join('\n');
}

function importCsv(
  access: SeedAccess,
  ctx: FinanceImportCtx,
  accountId: string,
  csv: string,
  fileName: string,
  expenseIds: readonly string[],
  incomeIds: readonly string[],
): number {
  const preview = access.imports.preview(ctx, {
    accountId,
    format: 'csv',
    bytes: new TextEncoder().encode(csv),
    fileName,
    mapping: CSV_MAPPING,
  });
  if (preview.errorCount > 0) {
    throw new Error(`O CSV de semeadura tem ${String(preview.errorCount)} linhas com erro.`);
  }
  const rows: FinanceImportCommitRow[] = preview.rows.map((row) => {
    const income = row.amountCents !== null && row.amountCents > 0;
    const pool = income ? incomeIds : expenseIds;
    const categoryId = pool[row.line % pool.length] ?? pool[0] ?? '';
    return { line: row.line, include: true, categoryId };
  });
  const batch = access.imports.commit(ctx, { previewToken: preview.previewToken, rows });
  if (batch.importedCount !== preview.totalRows) {
    throw new Error(
      `A importação de semeadura gravou ${String(batch.importedCount)} de ` +
        `${String(preview.totalRows)} linhas.`,
    );
  }
  return batch.importedCount;
}

function seed(bench: Bench, access: SeedAccess): Seed {
  const services = bench.vault.services;
  const ctx = bench.ctx;
  const today = todayKey();
  const startDay = addDays(today, -HISTORY_YEARS * 365 - 1);
  const currentMonth = monthOf(today);
  const seedStart = performance.now();

  const checking = services.financeAccounts.create(ctx, {
    name: 'Conta corrente',
    kind: 'checking',
    openingBalanceCents: 250_000,
    openingDay: startDay,
  });
  const savings = services.financeAccounts.create(ctx, {
    name: 'Poupança',
    kind: 'savings',
    openingBalanceCents: 1_500_000,
    openingDay: startDay,
  });
  const cash = services.financeAccounts.create(ctx, {
    name: 'Carteira',
    kind: 'cash',
    openingBalanceCents: 20_000,
    openingDay: startDay,
  });
  const investment = services.financeAccounts.create(ctx, {
    name: 'Investimentos',
    kind: 'investment',
    openingBalanceCents: 3_000_000,
    openingDay: startDay,
  });
  const card = services.financeAccounts.create(ctx, {
    name: 'Cartão Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: startDay,
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 5_000_000,
  });

  const seeded = services.financeCategories.list(ctx);
  const expenseParents = seeded.items.filter((item) => item.kind === 'expense');
  for (const parent of expenseParents) {
    const missing = CHILDREN_PER_PARENT - parent.children.length;
    for (let index = 0; index < missing; index += 1) {
      services.financeCategories.create(ctx, {
        name: `${parent.name.slice(0, 20)} ${String(parent.children.length + index + 1)}`,
        kind: 'expense',
        parentId: parent.id,
      });
    }
  }
  const tree = services.financeCategories.list(ctx);
  const expenseCategories = tree.items.filter((item) => item.kind === 'expense');
  const incomeCategories = tree.items.filter((item) => item.kind === 'income');
  const expenseParentIds = expenseCategories.map((item) => item.id);
  const expenseCategoryIds = [
    ...expenseCategories.flatMap((item) => item.children.map((child) => child.id)),
    ...expenseParentIds,
  ];
  const incomeCategoryIds = incomeCategories.map((item) => item.id);

  const recurrenceStart = addDays(today, -365);
  for (let index = 0; index < RECURRENCES; index += 1) {
    const input: FinanceRecurrenceCreateInput = {
      kind: 'expense',
      amountCents: 20_000 + index * 5_000,
      accountId: checking.id,
      categoryId:
        expenseCategoryIds[index % expenseCategoryIds.length] ?? expenseParentIds[0] ?? '',
      description: `Recorrência ${String(index + 1).padStart(2, '0')}`,
      rrule: `FREQ=MONTHLY;BYMONTHDAY=${String((index % 28) + 1)}`,
      startDay: recurrenceStart,
      remindDaysBefore: 2,
      autoClear: index % 5 === 0,
      isSubscription: index < 8,
    };
    services.financeRecurrences.create(ctx, input);
  }

  const budgetStartMonth = monthOf(addMonths(monthStartOf(today), -12));
  for (const [index, categoryId] of expenseParentIds.slice(0, BUDGET_CATEGORIES).entries()) {
    services.financeBudgets.setDefault(ctx, categoryId, 100_000 + index * 20_000, budgetStartMonth);
  }

  for (let index = 0; index < FINANCE_GOALS; index += 1) {
    const accounts = index % 2 === 0 ? [savings.id] : [savings.id, investment.id];
    const goal: GoalCreateInput = {
      title: `Meta financeira ${String(index + 1).padStart(2, '0')}`,
      kind: 'numeric',
      source: 'finance',
      financeMetric: index % 3 === 0 ? 'saved' : 'balance',
      financeAccountIds: accounts,
      unit: 'R$',
      startValue: 0,
      targetValue: 10_000_000 + index * 100_000,
      startDay,
      dueDay: addDays(today, 365),
    };
    services.goals.create(ctx, goal);
  }

  for (let index = 0; index < INSTALLMENT_PURCHASES; index += 1) {
    const day = addDays(today, -(index % 200));
    const purchase: FinanceTransactionCreateInput = {
      kind: 'expense',
      day,
      amountCents: 50_000 + index * 100,
      accountId: card.id,
      categoryId: expenseCategoryIds[index % expenseCategoryIds.length] ?? '',
      description: `Compra parcelada ${String(index + 1).padStart(3, '0')}`,
      paymentMethod: 'credit',
      installmentCount: INSTALLMENT_COUNT,
    };
    services.financeTransactions.create(ctx, purchase);
  }

  const transferTargets = [savings.id, cash.id, investment.id];
  for (let index = 0; index < TRANSFERS; index += 1) {
    const transfer: FinanceTransactionCreateInput = {
      kind: 'transfer',
      day: addDays(startDay, (index * 7) % Math.max(1, daysBetween(startDay, today))),
      amountCents: 5_000 + (index % 40) * 1_000,
      accountId: checking.id,
      transferAccountId: transferTargets[index % transferTargets.length] ?? savings.id,
      description: `Transferência ${String(index + 1).padStart(3, '0')}`,
      status: 'cleared',
      paymentMethod: 'transfer',
    };
    services.financeTransactions.create(ctx, transfer);
  }

  const importCtx: FinanceImportCtx = { ...ctx, sessionId: 'bench-finance-import' };
  const bulkAccounts = [checking.id, checking.id, savings.id, cash.id, investment.id];
  const historyDays = daysBetween(startDay, today);
  for (let batchIndex = 0; batchIndex < IMPORT_BATCHES; batchIndex += 1) {
    const from = addDays(startDay, Math.floor((batchIndex * historyDays) / IMPORT_BATCHES));
    const to = addDays(startDay, Math.floor(((batchIndex + 1) * historyDays) / IMPORT_BATCHES) - 1);
    const accountId = bulkAccounts[batchIndex] ?? checking.id;
    const csv = csvOf(from, to, IMPORT_BATCH_ROWS, batchIndex);
    importCsv(
      access,
      importCtx,
      accountId,
      csv,
      `extrato-${String(batchIndex + 1)}.csv`,
      expenseCategoryIds,
      incomeCategoryIds,
    );
  }

  const transactions = access.countTransactions();
  say(
    `  semeadura: 5 contas, ${String(expenseCategories.length)} categorias de despesa ` +
      `(${String(expenseCategoryIds.length - expenseParentIds.length)} subcategorias), ` +
      `${String(RECURRENCES)} recorrências, ${String(BUDGET_CATEGORIES)} orçamentos e ` +
      `${String(FINANCE_GOALS)} metas em ${fixed(performance.now() - seedStart)} ms`,
  );
  say(
    `  ${integer(transactions)} lançamentos vivos em 5 anos (${integer(IMPORT_BATCHES * IMPORT_BATCH_ROWS)} ` +
      `por importação, ${integer(INSTALLMENT_PURCHASES * INSTALLMENT_COUNT)} de parcelas no cartão e ` +
      `${String(TRANSFERS)} transferências)`,
  );

  return {
    today,
    startDay,
    currentMonth,
    checkingId: checking.id,
    cardId: card.id,
    savingsId: savings.id,
    cashId: cash.id,
    investmentId: investment.id,
    expenseCategoryIds,
    incomeCategoryIds,
    expenseParentIds,
    transactions,
  };
}

interface RouteSample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

async function routeSample(bench: Bench, url: string): Promise<RouteSample> {
  const start = performance.now();
  const response = await call(bench.app, url, { cookie: bench.cookie });
  if (response.status !== 200) throw new Error(`GET ${url} => ${String(response.status)}`);
  const body = await readJson(response);
  return { elapsed: performance.now() - start, body };
}

function itemCount(body: Record<string, unknown>): number {
  const items = body['items'];
  return Array.isArray(items) ? items.length : 0;
}

async function collectSamples(
  run: () => Promise<RouteSample>,
  reps = REPS,
  warmup = WARMUP,
): Promise<{ samples: number[]; last: RouteSample }> {
  for (let index = 0; index < warmup; index += 1) await run();
  const samples: number[] = [];
  let last: RouteSample | undefined;
  for (let index = 0; index < reps; index += 1) {
    last = await run();
    samples.push(last.elapsed);
  }
  if (last === undefined) throw new Error('Nenhuma amostra foi coletada.');
  return { samples, last };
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
  url: string,
  service: () => unknown,
  meta?: number,
): Promise<Measurement> {
  const { samples, last } = await collectSamples(() => routeSample(bench, url));
  const stats = percentiles(samples);
  printStats(label, stats);
  say(`  itens devolvidos: ${String(itemCount(last.body))}`);

  service();
  counter.reset();
  service();
  const serviceQueries = counter.read();
  counter.reset();
  await routeSample(bench, url);
  const routeQueries = counter.read();
  say(
    `  consultas por chamada: serviço ${String(serviceQueries)} · rota inteira ` +
      `${String(routeQueries)} (sessão e cabeçalhos entram aqui)`,
  );
  if (meta !== undefined) printMeta(label, stats.p95, meta);
  return { label, stats, items: itemCount(last.body), serviceQueries, routeQueries };
}

function listUrl(query: FinanceTransactionListQuery): string {
  const parts = [
    `from=${encodeURIComponent(query.from)}`,
    `to=${encodeURIComponent(query.to)}`,
    `limit=${String(query.limit)}`,
  ];
  if (query.accountId !== undefined) parts.push(`accountId=${encodeURIComponent(query.accountId)}`);
  if (query.categoryId !== undefined) {
    parts.push(`categoryId=${encodeURIComponent(query.categoryId)}`);
  }
  if (query.status !== undefined) parts.push(`status=${query.status}`);
  if (query.q !== undefined) parts.push(`q=${encodeURIComponent(query.q)}`);
  if (query.cursor !== undefined) parts.push(`cursor=${encodeURIComponent(query.cursor)}`);
  return `${API}/finance/transactions?${parts.join('&')}`;
}

async function middleCursor(
  bench: Bench,
  from: string,
  to: string,
  accountId?: string,
): Promise<string> {
  const span = Math.max(1, daysBetween(from, to));
  const window = Math.min(60, Math.max(7, Math.floor(span / 4)));
  for (const fraction of [0.5, 0.2, 0.35, 0.65, 0.8, 0.1]) {
    const middle = addDays(from, Math.floor(span * fraction));
    const narrow = listUrl({
      from: middle,
      to: addDays(middle, window),
      limit: PAGE_SIZE,
      ...(accountId === undefined ? {} : { accountId }),
    });
    const sample = await routeSample(bench, narrow);
    const next = sample.body['nextCursor'];
    if (typeof next === 'string' && next.length > 0) return next;
  }
  throw new Error('A janela do meio não devolveu cursor; ajuste a janela da medição.');
}

async function benchList(bench: Bench, counter: QueryCounter, seed: Seed): Promise<Measurement[]> {
  say('Cenário 1 — GET /finance/transactions (meta p95 < 50 ms)');
  const month: FinanceTransactionListQuery = {
    from: monthStartOf(seed.today),
    to: seed.today,
    limit: PAGE_SIZE,
  };
  const full: FinanceTransactionListQuery = {
    from: seed.startDay,
    to: seed.today,
    limit: PAGE_SIZE,
  };
  const monthFiltered: FinanceTransactionListQuery = { ...month, accountId: seed.cardId };
  const fullFiltered: FinanceTransactionListQuery = { ...full, accountId: seed.checkingId };
  const monthMiddle = await middleCursor(bench, month.from, month.to);
  const monthMiddleFiltered = await middleCursor(
    bench,
    month.from,
    month.to,
    monthFiltered.accountId,
  );
  const fullMiddle = await middleCursor(bench, full.from, full.to);
  const fullMiddleFiltered = await middleCursor(bench, full.from, full.to, fullFiltered.accountId);

  say('  janela do mês corrente (o uso normal da tela):');
  const results: Measurement[] = [];
  results.push(
    await measure(
      bench,
      counter,
      'mês, 1ª página, sem filtro',
      listUrl(month),
      () => bench.vault.services.financeTransactions.list(bench.ctx, month),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      'mês, página do meio por cursor, sem filtro',
      listUrl({ ...month, cursor: monthMiddle }),
      () =>
        bench.vault.services.financeTransactions.list(bench.ctx, {
          ...month,
          cursor: monthMiddle,
        }),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      'mês, 1ª página, filtro pelo cartão',
      listUrl(monthFiltered),
      () => bench.vault.services.financeTransactions.list(bench.ctx, monthFiltered),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      'mês, página do meio por cursor, filtro cartão',
      listUrl({ ...monthFiltered, cursor: monthMiddleFiltered }),
      () =>
        bench.vault.services.financeTransactions.list(bench.ctx, {
          ...monthFiltered,
          cursor: monthMiddleFiltered,
        }),
      50,
    ),
  );

  say('');
  say('  janela de 5 anos (o maior intervalo que a API aceita sem filtro):');
  results.push(
    await measure(
      bench,
      counter,
      '5 anos, 1ª página, sem filtro',
      listUrl(full),
      () => bench.vault.services.financeTransactions.list(bench.ctx, full),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      '5 anos, página do meio por cursor, sem filtro',
      listUrl({ ...full, cursor: fullMiddle }),
      () =>
        bench.vault.services.financeTransactions.list(bench.ctx, {
          ...full,
          cursor: fullMiddle,
        }),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      '5 anos, 1ª página, filtro pela conta corrente',
      listUrl(fullFiltered),
      () => bench.vault.services.financeTransactions.list(bench.ctx, fullFiltered),
      50,
    ),
  );
  results.push(
    await measure(
      bench,
      counter,
      '5 anos, página do meio por cursor, filtro conta',
      listUrl({ ...fullFiltered, cursor: fullMiddleFiltered }),
      () =>
        bench.vault.services.financeTransactions.list(bench.ctx, {
          ...fullFiltered,
          cursor: fullMiddleFiltered,
        }),
      50,
    ),
  );
  const searched: FinanceTransactionListQuery = { ...full, q: 'MERCADO' };
  const search = await measure(
    bench,
    counter,
    'extra: 5 anos, 1ª página com busca `q=MERCADO`',
    listUrl(searched),
    () => bench.vault.services.financeTransactions.list(bench.ctx, searched),
  );
  say(`  (extra fora da meta: p95 ${fixed(search.stats.p95)} ms)`);
  return results;
}

interface DiagCase {
  readonly label: string;
  readonly query: FinanceTransactionListQuery;
}

function collectServiceSamples(run: () => void, reps = 50): number[] {
  for (let index = 0; index < WARMUP; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return samples;
}

async function benchDiagnostics(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Diagnóstico — de onde vem o custo da lista (50 repetições, fora das metas)');
  const full: FinanceTransactionListQuery = {
    from: seed.startDay,
    to: seed.today,
    limit: PAGE_SIZE,
  };
  const cases: readonly DiagCase[] = [
    {
      label: 'janela de 1 mês (mês corrente), página de 50',
      query: { from: monthStartOf(seed.today), to: seed.today, limit: PAGE_SIZE },
    },
    { label: 'janela de 5 anos, página de 1 linha', query: { ...full, limit: 1 } },
    { label: 'janela de 5 anos, busca sem resultado (`zzzzzz`)', query: { ...full, q: 'zzzzzz' } },
    {
      label: 'janela de 5 anos, filtro de uma categoria',
      query: { ...full, categoryId: seed.expenseParentIds[0] ?? '' },
    },
    { label: 'janela de 5 anos, sem filtro (referência)', query: full },
  ];
  for (const entry of cases) {
    const { samples } = await collectSamples(() => routeSample(bench, listUrl(entry.query)), 50);
    printStats(entry.label, percentiles(samples));
  }
  const service = collectServiceSamples(() => {
    bench.vault.services.financeTransactions.list(bench.ctx, full);
  });
  printStats('serviço list, janela de 5 anos, sem a rota', percentiles(service));

  printStats(
    'serviço net-worth (60 meses)',
    percentiles(
      collectServiceSamples(() => {
        bench.vault.services.financeReports.netWorth(bench.ctx, {
          from: addMonths(monthStartOf(seed.today), -59).slice(0, 7),
          to: monthOf(seed.today),
        });
      }),
    ),
  );
  printStats(
    'serviço cash-flow (90 dias)',
    percentiles(
      collectServiceSamples(() => {
        bench.vault.services.financeReports.cashFlow(bench.ctx, {
          from: seed.today,
          to: addDays(seed.today, 89),
        });
      }),
    ),
  );
  printStats(
    'serviço cash-flow (1 dia)',
    percentiles(
      collectServiceSamples(() => {
        bench.vault.services.financeReports.cashFlow(bench.ctx, {
          from: seed.today,
          to: seed.today,
        });
      }),
    ),
  );
  printStats(
    'serviço overview (mês corrente)',
    percentiles(
      collectServiceSamples(() => {
        bench.vault.services.financeReports.overview(bench.ctx, { month: seed.currentMonth });
      }),
    ),
  );

  counter.reset();
  const totalsOnly = bench.vault.services.financeTransactions.list(bench.ctx, {
    ...full,
    limit: 1,
  });
  say(
    `  consultas: ${String(counter.read())} · itens na página de 1 linha: ` +
      String(totalsOnly.items.length),
  );
}

async function benchOverview(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 2 — GET /finance/overview (meta p95 < 150 ms)');
  const url = `${API}/finance/overview?month=${seed.currentMonth}`;
  await measure(
    bench,
    counter,
    'visão geral do mês corrente',
    url,
    () => bench.vault.services.financeReports.overview(bench.ctx, { month: seed.currentMonth }),
    150,
  );
}

async function benchPanels(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 3 — painéis (meta p95 < 150 ms cada)');
  const { currentMonth, today, startDay } = seed;
  const netWorthFrom = addMonths(monthStartOf(today), -59);
  const cashFlow90To = addDays(today, 89);
  const cashFlow365To = addDays(today, 364);

  await measure(
    bench,
    counter,
    'painel categories (mês corrente)',
    `${API}/finance/reports/categories?month=${currentMonth}`,
    () => bench.vault.services.financeReports.categories(bench.ctx, currentMonth),
    150,
  );
  await measure(
    bench,
    counter,
    'painel income-expense (12 meses)',
    `${API}/finance/reports/income-expense?months=12`,
    () => bench.vault.services.financeReports.incomeExpense(bench.ctx, { months: 12 }),
    150,
  );
  await measure(
    bench,
    counter,
    'painel net-worth (60 meses)',
    `${API}/finance/reports/net-worth?from=${netWorthFrom.slice(0, 7)}&to=${currentMonth}`,
    () =>
      bench.vault.services.financeReports.netWorth(bench.ctx, {
        from: netWorthFrom.slice(0, 7),
        to: currentMonth,
      }),
    150,
  );
  await measure(
    bench,
    counter,
    'painel month-projection (mês corrente)',
    `${API}/finance/reports/month-projection?month=${currentMonth}`,
    () => bench.vault.services.financeReports.monthProjection(bench.ctx, { month: currentMonth }),
    150,
  );
  await measure(
    bench,
    counter,
    'painel top-expenses (5 anos, 10 itens)',
    `${API}/finance/reports/top-expenses?from=${startDay}&to=${today}&limit=10`,
    () =>
      bench.vault.services.financeReports.topExpenses(bench.ctx, {
        from: startDay,
        to: today,
        limit: 10,
      }),
    150,
  );
  await measure(
    bench,
    counter,
    'painel cash-flow (90 dias)',
    `${API}/finance/reports/cash-flow?from=${today}&to=${cashFlow90To}`,
    () =>
      bench.vault.services.financeReports.cashFlow(bench.ctx, { from: today, to: cashFlow90To }),
    150,
  );
  await measure(
    bench,
    counter,
    'painel cash-flow (365 dias)',
    `${API}/finance/reports/cash-flow?from=${today}&to=${cashFlow365To}`,
    () =>
      bench.vault.services.financeReports.cashFlow(bench.ctx, { from: today, to: cashFlow365To }),
    150,
  );
}

async function benchAccounts(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 4 — GET /finance/accounts/{id} (meta p95 < 20 ms)');
  await measure(
    bench,
    counter,
    'saldo da conta corrente (2 lotes de importação)',
    `${API}/finance/accounts/${seed.checkingId}`,
    () => bench.vault.services.financeAccounts.get(bench.ctx, seed.checkingId),
    20,
  );
  await measure(
    bench,
    counter,
    'saldo e dívida do cartão (2 000 parcelas)',
    `${API}/finance/accounts/${seed.cardId}`,
    () => bench.vault.services.financeAccounts.get(bench.ctx, seed.cardId),
    20,
  );
}

function benchImport(bench: Bench, counter: QueryCounter, seed: Seed, access: SeedAccess): void {
  say('Cenário 5 — prévia de importação de um CSV de 10 000 linhas (meta < 2 s)');
  const csv = csvOf(seed.startDay, seed.today, 10_000, 99);
  const bytes = new TextEncoder().encode(csv);
  const importCtx: FinanceImportCtx = { ...bench.ctx, sessionId: 'bench-finance-preview' };
  const run = (): number => {
    const start = performance.now();
    access.imports.preview(importCtx, {
      accountId: seed.cashId,
      format: 'csv',
      bytes,
      fileName: 'extrato-medicao.csv',
      mapping: CSV_MAPPING,
    });
    return performance.now() - start;
  };
  for (let index = 0; index < IMPORT_WARMUP; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < IMPORT_REPS; index += 1) {
    samples.push(run());
  }
  const stats = percentiles(samples);
  printStats(`prévia CSV de 10 000 linhas (${integer(bytes.length)} bytes)`, stats);

  counter.reset();
  const counted = access.imports.preview(importCtx, {
    accountId: seed.cashId,
    format: 'csv',
    bytes,
    fileName: 'extrato-medicao.csv',
    mapping: CSV_MAPPING,
  });
  const queries = counter.read();
  say(
    `  consultas por prévia: ${String(queries)} · linhas lidas ` +
      `${String(counted.totalRows)}, prováveis duplicadas ${String(counted.duplicateCount)}`,
  );
  say(
    `  rota multipart não medida: \`vault.services.financeImport\` ainda não está registrado ` +
      `nesta árvore; a prévia foi medida pelo \`createFinanceImportService\` (mesmo serviço).`,
  );
  printCheck(
    'prévia de importação de 10 000 linhas',
    stats.max < 2_000,
    `máx ${fixed(stats.max)} ms, meta < 2000 ms`,
  );
}

async function benchExtras(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 6 — extras: orçamento do mês, metas financeiras e materialização');
  const services = bench.vault.services;

  await measure(
    bench,
    counter,
    'GET /finance/budgets/{month} (10 categorias)',
    `${API}/finance/budgets/${seed.currentMonth}`,
    () => services.financeBudgets.month(bench.ctx, seed.currentMonth),
  );
  await measure(
    bench,
    counter,
    `GET /goals (${String(FINANCE_GOALS)} metas financeiras)`,
    `${API}/goals`,
    () => services.goals.list(bench.ctx, { archived: false }),
  );

  for (let round = 1; round <= 2; round += 1) {
    counter.reset();
    const start = performance.now();
    const result = services.financeRecurrences.materializeDue(bench.ctx, seed.today);
    const elapsed = performance.now() - start;
    const queries = counter.read();
    say(
      `  materializeDue — rodada ${String(round)}: ${fixed(elapsed)} ms · ` +
        `criados ${String(result.created)}, efetivados ${String(result.cleared)}, ` +
        `conflitos ${String(result.conflicts)}, candidatos ${String(result.iterations)}, ` +
        `mais=${String(result.more)} · consultas ${String(queries)}`,
    );
  }
  say(
    `  (o orçamento é de ${String(500)} candidatos por rodada; as ocorrências que passarem dele ` +
      `ficam para a rodada seguinte, pelo cursor do job)`,
  );
}

async function main(): Promise<void> {
  say('Cúpula — medições de Finanças (fase 5, 9.5 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  const counter = installQueryCounter();

  const only = process.argv[2] ?? 'todos';
  const bench = await openBench();
  const access = await openSeedAccess(bench.dataDir);
  try {
    const seedStart = performance.now();
    const seeded = seed(bench, access);
    say(`  total da semeadura: ${fixed(performance.now() - seedStart)} ms`);
    say('');
    printCheck(
      'conjunto semeado',
      seeded.transactions === TOTAL_TRANSACTIONS,
      `${integer(seeded.transactions)} lançamentos, esperado ${integer(TOTAL_TRANSACTIONS)}`,
    );
    say('');

    if (only === 'todos' || only === 'lista') {
      await benchList(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'visao') {
      await benchOverview(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'diagnostico') {
      await benchDiagnostics(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'paineis') {
      await benchPanels(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'contas') {
      await benchAccounts(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'importacao') {
      benchImport(bench, counter, seeded, access);
      say('');
    }
    if (only === 'todos' || only === 'extras') {
      await benchExtras(bench, counter, seeded);
      say('');
    }

    if (only === 'todos') {
      say('Metas do contrato (9.5 F3 e 6.4):');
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
