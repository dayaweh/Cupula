import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readdir, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = path.dirname(fileURLToPath(import.meta.url));
const saida = path.join(dir, 'capturas');
const base = 'file:///' + dir.replace(/\\/g, '/');

const telas = [
  ['index.html', '01-inicio-claro', '#amostra-01'],
  ['index.html', '01-inicio-escuro', '#amostra-01-escuro'],
  ['index.html', '01-inicio-360', '#amostra-01-360'],
  ['index.html', '02-editar-inicio-claro', '#amostra-02'],
  ['diario.html', '03-diario-dia-claro', '#amostra-03'],
  ['diario.html', '03-diario-dia-escuro', '#amostra-03-escuro'],
  ['diario.html', '03-diario-dia-360', '#amostra-03-360'],
  ['diario.html', '04-calendario-claro', '#amostra-04'],
  ['revisao.html', '05-revisao-claro', '#amostra-05'],
  ['revisao.html', '05-revisao-escuro', '#amostra-05-escuro'],
  ['revisao.html', '05-revisao-360', '#amostra-05-360'],
  ['meu-ano.html', '06-meu-ano-claro', '#amostra-06'],
  ['meu-ano.html', '06-meu-ano-escuro', '#amostra-06-escuro'],
  ['meu-ano.html', '07-exportadas', '#amostra-07'],
];

const paginas = [...new Set(telas.map(([arquivo]) => arquivo))];
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

await mkdir(saida, { recursive: true });
for (const arquivo of await readdir(saida)) {
  if (arquivo.endsWith('.png')) await unlink(path.join(saida, arquivo));
}

const navegador = await chromium.launch({ channel: 'chrome' });
const externos = [];
const erros = [];
const medidas = {};
const tamanhos = {};

async function abrir(arquivo, tema) {
  const pagina = await navegador.newPage({
    viewport: { width: 1500, height: 1000 },
    colorScheme: tema,
    reducedMotion: 'no-preference',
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
    content: '.pular, .amostra__nota { display: none !important; }',
  });
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.waitForTimeout(900);
  return pagina;
}

for (const arquivo of paginas) {
  const pagina = await abrir(arquivo, 'light');
  for (const [, nome, seletor] of telas.filter(([item]) => item === arquivo)) {
    const alvo = pagina.locator(seletor);
    await alvo.scrollIntoViewIfNeeded();
    const caixa = await alvo.boundingBox();
    const destino = path.join(saida, `${nome}.png`);
    await alvo.screenshot({ path: destino });
    if (ffmpeg) {
      const temporario = path.join(saida, `${nome}-tmp.png`);
      execFileSync('ffmpeg', [
        '-y',
        '-loglevel',
        'error',
        '-i',
        destino,
        '-vf',
        'split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a',
        temporario,
      ]);
      await rename(temporario, destino);
    }
    tamanhos[nome] = (await stat(destino)).size;
    medidas[nome] = {
      largura: caixa ? Math.round(caixa.width) : null,
      altura: caixa ? Math.round(caixa.height) : null,
      kb: Math.round(tamanhos[nome] / 1024),
    };
  }
  await pagina.close();
}

const conferencia = {};
for (const arquivo of paginas) {
  const pagina = await abrir(arquivo, 'light');
  const dados = await pagina.evaluate(() => {
    const telas = [...document.querySelectorAll('.tela')];
    return {
      figtree: document.fonts.check('16px "Figtree"'),
      fraunces: document.fonts.check('16px "Fraunces"'),
      frauncesItalico: document.fonts.check('italic 16px "Fraunces"'),
      telas: telas.length,
      estouros: telas
        .filter((tela) => tela.scrollWidth > tela.clientWidth + 2)
        .map((tela) => tela.getBoundingClientRect().width),
      larguraPagina: document.documentElement.scrollWidth,
    };
  });
  conferencia[arquivo] = dados;
  await pagina.close();
}

await navegador.close();

const total = Object.values(tamanhos).reduce((soma, atual) => soma + atual, 0);
const resumo = {
  capturas: Object.keys(tamanhos).length,
  totalMb: Number((total / 1024 / 1024).toFixed(2)),
  ffmpeg,
  medidas,
  conferencia,
  externos,
  erros,
};

console.log(JSON.stringify(resumo, null, 2));

if (
  externos.length > 0 ||
  erros.length > 0 ||
  Object.keys(tamanhos).length > 16 ||
  total > 5 * 1024 * 1024
) {
  process.exit(1);
}
