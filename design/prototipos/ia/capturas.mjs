import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = path.dirname(fileURLToPath(import.meta.url));
const saida = path.join(dir, 'capturas');
const base = 'file:///' + dir.replace(/\\/g, '/');

const telas = ['index.html', 'configuracoes.html', 'pedidos.html', 'atividade.html'];
const medidas = [
  { nome: '1280', largura: 1280, altura: 900 },
  { nome: '360', largura: 360, altura: 800 },
];
const temas = ['claro', 'escuro'];
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

await mkdir(saida, { recursive: true });
for (const arquivo of await readdir(saida)) {
  if (arquivo.endsWith('.png')) await unlink(path.join(saida, arquivo));
}

const navegador = await chromium.launch({ channel: 'chrome' });
const externos = [];
const erros = [];
const capturas = {};
const conferencia = {};

async function abrir(arquivo, largura, altura, tema) {
  const pagina = await navegador.newPage({
    viewport: { width: largura, height: altura },
    colorScheme: tema === 'escuro' ? 'dark' : 'light',
    reducedMotion: 'reduce',
  });
  pagina.on('request', (pedido) => {
    if (!pedido.url().startsWith('file://')) externos.push(pedido.url());
  });
  pagina.on('console', (mensagem) => {
    if (mensagem.type() === 'error') erros.push(`${arquivo}: ${mensagem.text()}`);
  });
  pagina.on('pageerror', (erro) => erros.push(`${arquivo}: ${erro.message}`));
  await pagina.goto(`${base}/${arquivo}`, { waitUntil: 'load' });
  await pagina.addStyleTag({
    content:
      '.lateral{position:static;height:auto}.lateral__pe{margin-top:16px}.barra{position:static}',
  });
  await pagina.evaluate((valor) => {
    document.documentElement.dataset.tema = valor;
  }, tema);
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.waitForTimeout(250);
  return pagina;
}

async function medirAltura(pagina) {
  return pagina.evaluate(() =>
    Math.ceil(
      Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        document.querySelector('.tela')?.scrollHeight ?? 0,
      ),
    ),
  );
}

async function mover(temporario, destino) {
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    try {
      await unlink(destino).catch(() => {});
      await rename(temporario, destino);
      return;
    } catch (erro) {
      if (tentativa === 2) throw erro;
      await new Promise((concluir) => setTimeout(concluir, 150));
    }
  }
}

async function salvarCaptura(pagina, nome, largura, altura) {
  const destino = path.join(saida, `${nome}.png`);
  await pagina.screenshot({ path: destino });
  if (ffmpeg) {
    const temporario = path.join(saida, `${nome}-tmp.png`);
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      destino,
      '-vf',
      'split[a][b];[a]palettegen=max_colors=160:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a',
      temporario,
    ]);
    await mover(temporario, destino);
  }
  const tamanho = (await stat(destino)).size;
  capturas[nome] = {
    largura,
    altura,
    kb: Math.round(tamanho / 1024),
  };
}

async function capturarTelaCheia(arquivo, medida, tema) {
  const pagina = await abrir(arquivo, medida.largura, medida.altura, tema);
  const alturaConteudo = await medirAltura(pagina);
  const alturaFinal = Math.min(Math.max(alturaConteudo, medida.altura), 6400);
  await pagina.setViewportSize({ width: medida.largura, height: alturaFinal });
  await pagina.waitForTimeout(120);
  return { pagina, alturaFinal };
}

for (const arquivo of telas) {
  const nomeTela = path.basename(arquivo, '.html');
  for (const medida of medidas) {
    for (const tema of temas) {
      const { pagina, alturaFinal } = await capturarTelaCheia(arquivo, medida, tema);
      const nome = `${nomeTela}-${medida.nome}-${tema}`;
      await salvarCaptura(pagina, nome, medida.largura, alturaFinal);
      if (medida.nome === '360') {
        conferencia[nomeTela] = await pagina.evaluate(() => {
          const larguraPagina = document.documentElement.clientWidth;
          const estouros = [...document.querySelectorAll('body *')]
            .filter((elemento) => !elemento.closest('.config-nav, .codigo, .token, .abas'))
            .map((elemento) => {
              const caixa = elemento.getBoundingClientRect();
              return {
                tag: elemento.tagName.toLowerCase(),
                classe: elemento.className?.baseVal ?? elemento.className ?? '',
                esquerda: Math.round(caixa.left),
                direita: Math.round(caixa.right),
                largura: Math.round(caixa.width),
              };
            })
            .filter(
              (caixa) =>
                caixa.largura > 0 && (caixa.direita > larguraPagina + 1 || caixa.esquerda < -1),
            )
            .slice(0, 12);
          return {
            larguraPagina,
            larguraConteudo: document.documentElement.scrollWidth,
            rolagemLateral: document.documentElement.scrollWidth > larguraPagina + 1,
            estouros,
          };
        });
      }
      await pagina.close();
    }
  }
}

for (const medida of medidas) {
  for (const tema of temas) {
    const pagina = await abrir('pedidos.html', medida.largura, medida.altura, tema);
    await pagina.locator('#aba-historico').click();
    const alturaConteudo = await medirAltura(pagina);
    const alturaFinal = Math.min(Math.max(alturaConteudo, medida.altura), 6400);
    await pagina.setViewportSize({ width: medida.largura, height: alturaFinal });
    await pagina.waitForTimeout(120);
    await salvarCaptura(
      pagina,
      `pedidos-historico-${medida.nome}-${tema}`,
      medida.largura,
      alturaFinal,
    );
    await pagina.close();
  }
}

for (const medida of medidas) {
  const pagina = await abrir('configuracoes.html', medida.largura, medida.altura, 'claro');
  await pagina.locator('#chave-geral').click();
  await pagina.locator('#chave-geral').click();
  await pagina.waitForTimeout(200);
  await salvarCaptura(
    pagina,
    `configuracoes-senha-${medida.nome}-claro`,
    medida.largura,
    medida.altura,
  );
  await pagina.close();
}

await navegador.close();

const total = Object.values(capturas).reduce((soma, atual) => soma + atual.kb, 0);
const resumo = {
  capturas: Object.keys(capturas).length,
  totalMb: Number((total / 1024).toFixed(2)),
  ffmpeg,
  medidas: capturas,
  conferencia360: conferencia,
  externos,
  erros,
};

console.log(JSON.stringify(resumo, null, 2));

if (
  externos.length > 0 ||
  erros.length > 0 ||
  Object.values(conferencia).some((item) => item.rolagemLateral)
) {
  process.exit(1);
}
