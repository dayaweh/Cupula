import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';

const RAIZ = resolve(import.meta.dirname, '..');
const DEMO = join(RAIZ, 'apps', 'web', 'dist-demo');
const SAIDA = join(RAIZ, 'docs', 'imagens');
const RELOGIO = '2026-03-16T13:30:00.000Z';
const AVISO = 56;
const ALTURA = 800;
const LIMITE_PNG = 300_000;
const FFMPEG = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;

const TIPOS: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
};

interface Captura {
  readonly arquivo: string;
  readonly rota: string;
  readonly tema: 'light' | 'dark';
  readonly largura: number;
  readonly antes?: (page: Page) => Promise<void>;
  readonly depois?: (page: Page) => Promise<void>;
}

const CAPTURAS: readonly Captura[] = [
  { arquivo: 'inicio.png', rota: '/', tema: 'light', largura: 1280 },
  {
    arquivo: 'calendario-semana.png',
    rota: '/calendario?view=week&data=2026-03-16',
    tema: 'light',
    largura: 1280,
    depois: async (page) => {
      await page.evaluate(() => {
        const grade = document.querySelector('.fc');
        let alvo = grade?.parentElement ?? null;
        while (alvo !== null && alvo.scrollHeight <= alvo.clientHeight + 4) {
          alvo = alvo.parentElement;
        }
        if (alvo !== null) alvo.scrollTop = 392;
      });
    },
  },
  { arquivo: 'financas.png', rota: '/financas', tema: 'light', largura: 1280 },
  { arquivo: 'projetos-quadro.png', rota: '/projetos', tema: 'light', largura: 1280 },
  { arquivo: 'metas-habitos.png', rota: '/metas', tema: 'light', largura: 1280 },
  {
    arquivo: 'anotacao.png',
    rota: '/anotacoes',
    tema: 'light',
    largura: 1280,
    antes: async (page) => {
      await page
        .getByRole('link', { name: /Ideias para a varanda/u })
        .first()
        .click();
      await page.getByRole('textbox', { name: 'Ideias para a varanda' }).waitFor();
    },
  },
  {
    arquivo: 'quadro-dos-sonhos.png',
    rota: '/sonhos',
    tema: 'light',
    largura: 1280,
    antes: async (page) => {
      await page.getByRole('button', { name: 'Mosaico', exact: true }).first().click();
      await page.getByRole('button', { name: 'Área livre', exact: true }).first().waitFor();
    },
  },
  { arquivo: 'inicio-escuro.png', rota: '/', tema: 'dark', largura: 1280 },
  { arquivo: 'inicio-celular.png', rota: '/', tema: 'light', largura: 360 },
  {
    arquivo: 'calendario-semana-celular.png',
    rota: '/calendario?view=week&data=2026-03-16',
    tema: 'light',
    largura: 360,
  },
];

function resposta(url: string): { arquivo: string; status: number } | null {
  const caminho = decodeURIComponent(url.split('?')[0] ?? '');
  if (!caminho.startsWith('/Cupula/')) return null;
  const relativo = caminho.slice('/Cupula/'.length) || 'index.html';
  const alvo = join(DEMO, relativo);
  const dentro = relative(DEMO, alvo);
  const contido = dentro !== '' && !dentro.startsWith('..') && !isAbsolute(dentro);
  if (contido && existsSync(alvo) && statSync(alvo).isFile()) {
    return { arquivo: alvo, status: 200 };
  }
  return { arquivo: join(DEMO, '404.html'), status: 404 };
}

async function esperarPronto(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForFunction(
    () => {
      const ocupado = document.querySelector(
        'main#conteudo .animate-shimmer, main#conteudo [aria-busy="true"]',
      );
      if (ocupado !== null) return false;
      return document
        .getAnimations()
        .filter((animacao) => animacao.effect?.getTiming().iterations !== Infinity)
        .every((animacao) => animacao.playState !== 'running');
    },
    undefined,
    { timeout: 15_000 },
  );
}

async function capturar(browser: Browser, base: string, captura: Captura): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: captura.largura, height: ALTURA + AVISO },
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    colorScheme: captura.tema,
    deviceScaleFactor: 1,
  });
  await context.addInitScript((tema: string) => {
    window.localStorage.setItem('cupula.theme', tema);
  }, captura.tema);
  const page = await context.newPage();
  await page.clock.setFixedTime(new Date(RELOGIO));
  await page.goto(`${base}/Cupula${captura.rota}`, { waitUntil: 'load' });
  await page.waitForFunction(
    (tema: string) => document.documentElement.getAttribute('data-theme') === tema,
    captura.tema,
    { timeout: 15_000 },
  );
  if (captura.antes !== undefined) await captura.antes(page);
  await esperarPronto(page);
  if (captura.depois !== undefined) await captura.depois(page);
  const arquivo = join(SAIDA, captura.arquivo);
  await page.screenshot({
    path: arquivo,
    clip: { x: 0, y: AVISO, width: captura.largura, height: ALTURA },
  });
  await context.close();
  compactar(arquivo);
}

function compactar(arquivo: string): void {
  if (statSync(arquivo).size <= LIMITE_PNG) return;
  if (!FFMPEG) {
    throw new Error(`${arquivo} passou de 300 kB e o ffmpeg não está disponível.`);
  }
  const temporario = `${arquivo}.tmp.png`;
  for (const cores of [64, 32, 24, 16]) {
    const filtro =
      `split[a][b];[a]palettegen=max_colors=${cores}:stats_mode=diff[p];` +
      '[b][p]paletteuse=dither=bayer:bayer_scale=5';
    const resultado = spawnSync(
      'ffmpeg',
      [
        '-y',
        '-loglevel',
        'error',
        '-i',
        arquivo,
        '-vf',
        filtro,
        '-compression_level',
        '100',
        temporario,
      ],
      { stdio: 'ignore' },
    );
    if (resultado.status === 0 && existsSync(temporario)) {
      renameSync(temporario, arquivo);
      if (statSync(arquivo).size <= LIMITE_PNG) return;
    }
  }
  throw new Error(`Não foi possível deixar ${arquivo} abaixo de 300 kB.`);
}

async function juntarCelular(browser: Browser): Promise<void> {
  const telas = ['inicio-celular.png', 'calendario-semana-celular.png'].map(
    (nome) => `data:image/png;base64,${readFileSync(join(SAIDA, nome)).toString('base64')}`,
  );
  const page = await browser.newPage({
    viewport: { width: 1280, height: ALTURA },
    deviceScaleFactor: 1,
  });
  await page.setContent(
    `<body style="margin:0;height:${ALTURA}px;display:flex;justify-content:center;align-items:center;gap:80px;background:#ece6da">` +
      telas.map((src) => `<img src="${src}" style="height:740px">`).join('') +
      '</body>',
  );
  await page.waitForFunction(() =>
    Array.from(document.images).every((imagem) => imagem.complete && imagem.naturalWidth > 0),
  );
  const arquivo = join(SAIDA, 'celular.png');
  await page.screenshot({ path: arquivo });
  await page.close();
  compactar(arquivo);
}

const servidor = createServer((pedido, respostaHttp) => {
  const alvo = resposta(pedido.url ?? '/');
  if (alvo === null) {
    respostaHttp.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    respostaHttp.end('fora de /Cupula/');
    return;
  }
  const tipo = TIPOS[extname(alvo.arquivo)] ?? 'application/octet-stream';
  respostaHttp.writeHead(alvo.status, { 'content-type': tipo });
  respostaHttp.end(readFileSync(alvo.arquivo));
});

await new Promise<void>((pronto, falhou) => {
  servidor.once('error', falhou);
  servidor.listen(0, '127.0.0.1', pronto);
});

const endereco = servidor.address();
if (endereco === null || typeof endereco === 'string') {
  throw new Error('O servidor das capturas não revelou a porta.');
}

mkdirSync(SAIDA, { recursive: true });
const browser = await chromium.launch();
try {
  for (const captura of CAPTURAS) {
    await capturar(browser, `http://127.0.0.1:${endereco.port}`, captura);
  }
  await juntarCelular(browser);
} finally {
  await browser.close();
  servidor.close();
}
