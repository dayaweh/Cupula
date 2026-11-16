// Primeira renderização do bloco `/calendario/*` — contrato da fase 2, seção 9.6 F3.
// Uso: npm run build && node scripts/bench-calendar-render.ts
//
// Sobe a aplicação de verdade (`apps/server/src/main.ts`, com o front de `apps/web/dist`) num
// cofre temporário (`os.tmpdir()`) e abre a rota no Chrome do sistema. Mede, em cinco navegações
// frias (contexto novo, sem cache):
//   - o instante da primeira renderização do bloco, em `performance.now()` da página (0 = início
//     da navegação) quando o título "Calendário" já está na tela;
//   - os kilobytes de JavaScript que o navegador baixa para a rota;
//   - o tamanho de cada chunk do bloco (por prefixo de arquivo em `apps/web/dist/assets`).
// Nada aqui toca a pasta `data/` do repositório.
import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(REPO_ROOT, 'apps', 'web', 'dist');
const PORT = 4460;
const BASE_URL = `http://cupula.localhost:${PORT}`;
const PASSWORD = 'senha de medição da renderização';
const RUNS = 5;

/** Chunks do bloco `/calendario/*` que a rota carrega (prefixo do arquivo no `dist`). */
const CALENDAR_CHUNKS = [
  'calendar-shell-',
  'agenda-view-',
  'month-view-',
  'week-view-',
  'day-view-',
  'tasks-page-',
  'routines-page-',
] as const;

function say(line = ''): void {
  process.stdout.write(`${line}\n`);
}

function fixed(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

function kilobytes(bytes: number): string {
  return `${(bytes / 1024).toFixed(1).replace('.', ',')} kB`;
}

async function waitForServer(): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/v1/status`);
      if (response.ok) return;
    } catch {
      // Servidor ainda subindo.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('O servidor não respondeu em 60 s.');
}

interface RouteAsset {
  readonly name: string;
  readonly bytes: number;
}

function assetsOfRoute(): RouteAsset[] {
  const dir = path.join(DIST, 'assets');
  const files = readdirSync(dir);
  const chosen: RouteAsset[] = [];
  for (const prefix of CALENDAR_CHUNKS) {
    const match = files.find((file) => file.startsWith(prefix) && file.endsWith('.js'));
    if (match === undefined) continue;
    chosen.push({ name: match, bytes: statSync(path.join(dir, match)).size });
  }
  return chosen;
}

interface Sample {
  readonly ttfrMs: number;
  readonly jsBytes: number;
}

function percentiles(samples: readonly number[]): { p50: number; p95: number } {
  const sorted = [...samples].sort((left, right) => left - right);
  const at = (p: number): number => {
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * samples.length) - 1),
    );
    return sorted[index] ?? 0;
  };
  return { p50: at(50), p95: at(95) };
}

async function measure(): Promise<Sample[]> {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const samples: Sample[] = [];
    // Primeira navegação cria o cofre e semeia o que a grade mostra (não entra na amostra).
    const setup = await browser.newContext({
      baseURL: BASE_URL,
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      viewport: { width: 1280, height: 800 },
    });
    const request = await setup.request.post('/api/v1/auth/setup', {
      headers: { Origin: BASE_URL, 'X-Cupula-Request': '1' },
      data: { password: PASSWORD },
    });
    if (!request.ok()) throw new Error(`O setup falhou: ${String(request.status())}`);

    const calendarsResponse = await setup.request.get('/api/v1/calendars');
    const calendars: unknown = await calendarsResponse.json();
    const items =
      typeof calendars === 'object' && calendars !== null && 'items' in calendars
        ? calendars.items
        : undefined;
    const firstItem = Array.isArray(items) && items.length > 0 ? (items[0] as unknown) : undefined;
    const calendarId =
      typeof firstItem === 'object' && firstItem !== null && 'id' in firstItem
        ? firstItem.id
        : undefined;
    if (typeof calendarId !== 'string') throw new Error('Sem calendário padrão.');
    const now = Date.now();
    for (let day = 0; day < 20; day += 1) {
      const startAt = now + day * 86_400_000 + 10 * 3_600_000;
      await setup.request.post('/api/v1/events', {
        headers: { Origin: BASE_URL, 'X-Cupula-Request': '1' },
        data: {
          calendarId,
          title: `Compromisso ${String(day + 1)}`,
          startAt,
          endAt: startAt + 3_600_000,
          timeZone: 'America/Sao_Paulo',
        },
      });
    }
    await setup.close();

    for (let run = 0; run < RUNS; run += 1) {
      const context = await browser.newContext({
        baseURL: BASE_URL,
        locale: 'pt-BR',
        timezoneId: 'America/Sao_Paulo',
        viewport: { width: 1280, height: 800 },
      });
      const page = await context.newPage();
      const login = await context.request.post('/api/v1/auth/login', {
        headers: { Origin: BASE_URL, 'X-Cupula-Request': '1' },
        data: { password: PASSWORD },
      });
      if (!login.ok()) throw new Error(`O login falhou: ${String(login.status())}`);

      await page.goto(`${BASE_URL}/`);
      await page.getByRole('heading', { level: 1 }).waitFor();
      // Navegação fria para a rota medida, com o cache do contexto ainda vazio para ela.
      await page.goto(`${BASE_URL}/calendario?view=month`);
      await page.getByRole('heading', { level: 1, name: 'Calendário' }).waitFor();
      await page
        .getByRole('button', { name: /Compromisso 1, evento/ })
        .first()
        .waitFor();

      const measured = await page.evaluate(() => {
        const ttfr = performance.now();
        let jsBytes = 0;
        for (const entry of performance.getEntriesByType('resource')) {
          if (!entry.name.endsWith('.js')) continue;
          const size = (entry as PerformanceResourceTiming).decodedBodySize;
          jsBytes += typeof size === 'number' ? size : 0;
        }
        return { ttfr, jsBytes };
      });
      samples.push({ ttfrMs: measured.ttfr, jsBytes: measured.jsBytes });
      await context.close();
    }
    return samples;
  } finally {
    await browser.close();
  }
}

async function main(): Promise<void> {
  say('Cúpula — primeira renderização do bloco /calendario/* (fase 2, 9.6 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  try {
    statSync(path.join(DIST, 'index.html'));
  } catch {
    say('apps/web/dist não existe: rode `npm run build` antes desta medição.');
    process.exitCode = 1;
    return;
  }

  say('Chunks do bloco (build atual, sem compressão):');
  for (const asset of assetsOfRoute()) {
    say(`  ${asset.name.padEnd(34)} ${kilobytes(asset.bytes)}`);
  }
  say('');

  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-render-'));
  const server = spawn(process.execPath, [path.join('apps', 'server', 'src', 'main.ts')], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    env: { ...process.env, CUPULA_PORT: String(PORT), CUPULA_DATA_DIR: dataDir },
  });
  try {
    await waitForServer();
    const samples = await measure();
    const ttfr = percentiles(samples.map((sample) => sample.ttfrMs));
    const js = percentiles(samples.map((sample) => sample.jsBytes));
    say(`Primeira renderização de /calendario/* (${String(RUNS)} navegações frias):`);
    say(
      `  até o título "Calendário" na tela: p50 ${fixed(ttfr.p50)} ms, p95 ${fixed(ttfr.p95)} ms`,
    );
    say(`  JavaScript baixado para a rota:    p50 ${kilobytes(js.p50)}, p95 ${kilobytes(js.p95)}`);
  } finally {
    server.kill();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

await main();
