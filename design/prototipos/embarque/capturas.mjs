import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = path.dirname(fileURLToPath(import.meta.url));
const url = 'file:///' + path.join(dir, 'index.html').replace(/\\/g, '/');
const saida = path.join(dir, 'capturas');

await mkdir(saida, { recursive: true });

const navegador = await chromium.launch({ channel: 'chrome' });
const externos = [];
const erros = [];

async function abrir(largura, esquema, movimento) {
  const pagina = await navegador.newPage({
    viewport: { width: largura, height: 900 },
    colorScheme: esquema,
    reducedMotion: movimento,
  });
  pagina.on('request', (pedido) => {
    if (!pedido.url().startsWith('file://')) externos.push(pedido.url());
  });
  pagina.on('console', (mensagem) => {
    if (mensagem.type() === 'error') erros.push(mensagem.text());
  });
  pagina.on('pageerror', (erro) => erros.push(erro.message));
  await pagina.goto(url, { waitUntil: 'load' });
  await pagina.waitForTimeout(1500);
  return pagina;
}

async function capturar(nome, largura, esquema) {
  const pagina = await abrir(largura, esquema, 'no-preference');
  await pagina.screenshot({ path: path.join(saida, nome), fullPage: true });
  const medida = await pagina.evaluate(() => ({
    altura: document.documentElement.scrollHeight,
    largura: document.documentElement.scrollWidth,
    figtree: document.fonts.check('16px "Figtree"'),
    fraunces: document.fonts.check('16px "Fraunces"'),
    virada: getComputedStyle(document.querySelector('.vira .peca__cima')).animationName,
    anel: getComputedStyle(document.querySelector('.anel__valor')).animationName,
    foco: document.querySelectorAll('a, button').length,
  }));
  await pagina.close();
  return medida;
}

const claro = await capturar('claro.png', 1280, 'light');
const escuro = await capturar('escuro.png', 1280, 'dark');
const estreito = await capturar('360.png', 360, 'light');

const reduzido = await abrir(1280, 'light', 'reduce');
const semMovimento = await reduzido.evaluate(() => ({
  virada: getComputedStyle(
    document.querySelector('.vira .peca__cima') || document.querySelector('.peca__cima'),
  ).animationName,
  anel: getComputedStyle(document.querySelector('.anel__valor')).animationName,
  botaoOculto: document.querySelector('[data-repetir]').hidden,
}));
await reduzido.close();

await navegador.close();

console.log(JSON.stringify({ claro, escuro, estreito, semMovimento, externos, erros }, null, 2));

if (externos.length > 0 || erros.length > 0) process.exit(1);
