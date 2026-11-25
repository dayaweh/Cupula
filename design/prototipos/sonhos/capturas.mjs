import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dir = path.dirname(fileURLToPath(import.meta.url));
const url = 'file:///' + path.join(dir, 'index.html').replace(/\\/g, '/');
const saida = path.join(dir, 'capturas');

const telas = [
  ['01-area-livre-claro', '#amostra-01'],
  ['02-area-livre-escuro', '#amostra-02'],
  ['03-fundos', '#amostra-03'],
  ['04-mosaico-1280', '#amostra-04'],
  ['05-mosaico-escuro', '#amostra-05'],
  ['06-mosaico-360', '#amostra-06'],
  ['07-detalhe-claro', '#amostra-07'],
  ['08-detalhe-escuro', '#amostra-08'],
  ['09-realizados', '#amostra-09'],
  ['10-seletor', '#amostra-10'],
  ['11-inicio-claro', '#amostra-11'],
  ['12-inicio-escuro', '#amostra-12'],
  ['13-inicio-360', '#amostra-13'],
  ['14-exportar', '#amostra-14'],
];

await mkdir(saida, { recursive: true });

const navegador = await chromium.launch({ channel: 'chrome' });
const externos = [];
const erros = [];

const pagina = await navegador.newPage({
  viewport: { width: 1500, height: 1000 },
  colorScheme: 'light',
  reducedMotion: 'no-preference',
});
pagina.on('request', (pedido) => {
  if (!pedido.url().startsWith('file://')) externos.push(pedido.url());
});
pagina.on('console', (mensagem) => {
  if (mensagem.type() === 'error') erros.push(mensagem.text());
});
pagina.on('pageerror', (erro) => erros.push(erro.message));

await pagina.goto(url, { waitUntil: 'load' });
await pagina.addStyleTag({ content: '.pular { display: none !important; }' });
await pagina.evaluate(() => document.fonts.ready);
await pagina.waitForTimeout(600);

const medidas = {};
for (const [nome, seletor] of telas) {
  const alvo = pagina.locator(seletor);
  await alvo.scrollIntoViewIfNeeded();
  const caixa = await alvo.boundingBox();
  medidas[nome] = caixa
    ? { largura: Math.round(caixa.width), altura: Math.round(caixa.height) }
    : null;
  await alvo.screenshot({ path: path.join(saida, `${nome}.png`) });
}

const conferencia = await pagina.evaluate(() => {
  const estouros = [];
  document.querySelectorAll('.tela, .mosaico, .fundos, .detalhe, .realizados').forEach((tela) => {
    if (tela.scrollHeight > tela.clientHeight + 2) {
      estouros.push({
        tela: tela.className,
        conteudo: tela.scrollHeight,
        caixa: tela.clientHeight,
      });
    }
  });
  return {
    figtree: document.fonts.check('16px "Figtree"'),
    fraunces: document.fonts.check('16px "Fraunces"'),
    frauncesItalico: document.fonts.check('italic 16px "Fraunces"'),
    foco: document.querySelectorAll('a, button, [tabindex="0"], input').length,
    telas: document.querySelectorAll('.tela').length,
    estouros,
    larguraPagina: document.documentElement.scrollWidth,
  };
});

await navegador.close();

console.log(JSON.stringify({ medidas, conferencia, externos, erros }, null, 2));

if (externos.length > 0 || erros.length > 0) process.exit(1);
