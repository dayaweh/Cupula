import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const PASTA_DO_MANIFESTO = ['.vite', 'manifest.json'];
const GRUPO_BASE = 'inicial';
const EXTENSAO_CONTADA = /\.(?:m?js|css)$/;
const NIVEL_DO_GZIP = 9;

function chavesDaAncora(manifesto, ancora) {
  return Object.entries(manifesto)
    .filter(
      ([chave, entrada]) => chave === ancora || entrada.name === ancora || entrada.file === ancora,
    )
    .map(([chave]) => chave);
}

function fecharArquivos(manifesto, chavesIniciais, seguirDinamicos, chavesProntas) {
  const visitadas = new Set();
  const arquivos = new Set();
  const visitar = (chave) => {
    if (visitadas.has(chave)) return;
    visitadas.add(chave);
    const entrada = manifesto[chave];
    if (entrada === undefined) return;
    arquivos.add(entrada.file);
    if (chavesProntas.has(chave) && entrada.isEntry === true) return;
    for (const dependencia of entrada.imports ?? []) visitar(dependencia);
    if (seguirDinamicos) {
      for (const dependencia of entrada.dynamicImports ?? []) visitar(dependencia);
    }
    for (const estilo of entrada.css ?? []) arquivos.add(estilo);
    for (const bem of entrada.assets ?? []) {
      if (EXTENSAO_CONTADA.test(bem)) arquivos.add(bem);
    }
  };
  for (const chave of chavesIniciais) visitar(chave);
  return { arquivos, chaves: visitadas };
}

function chavesDasAncoras(manifesto, ancoras) {
  return ancoras.flatMap((ancora) => chavesDaAncora(manifesto, ancora));
}

export function formatarKb(valor) {
  return valor.toFixed(1).replace('.', ',');
}

function mensagemEstouro(medida) {
  return (
    `O grupo "${medida.nome}" mede ${formatarKb(medida.gzipKb)} kB em gzip e o limite é ` +
    `${formatarKb(medida.limiteGzipKb)} kB. Aumentar o limite exige um PR que explique o motivo; ` +
    'se o crescimento não é intencional, tire o peso da área.'
  );
}

function mensagemAusente(grupo, faltando) {
  const lista = faltando.map((ancora) => `"${ancora}"`).join(', ');
  return (
    `O grupo "${grupo.nome}" não foi encontrado no manifesto do build: nenhum bloco chamado ` +
    `${lista}. Se a área deixou de carregar sob demanda, desfaça a mudança; se o bloco só mudou ` +
    'de nome, atualize apps/web/bundle-budget.json.'
  );
}

function mensagemSemAcrescimo(grupo) {
  return (
    `O grupo "${grupo.nome}" não acrescenta nada à carga inicial: os blocos dele já entram na ` +
    'primeira página. Área pesada precisa carregar sob demanda.'
  );
}

function medirArquivos(nome, arquivos, limiteGzipKb, tamanhos) {
  let bytes = 0;
  for (const arquivo of arquivos) bytes += tamanhos[arquivo] ?? 0;
  return { nome, arquivos, gzipKb: bytes / 1000, limiteGzipKb };
}

function avaliarGrupo(manifesto, grupo, tamanhos, base) {
  const encontradas = grupo.ancoras.map((ancora) => ({
    ancora,
    chaves: chavesDaAncora(manifesto, ancora),
  }));
  const faltando = encontradas
    .filter((item) => item.chaves.length === 0)
    .map((item) => item.ancora);
  if (faltando.length > 0) {
    return { medida: null, problemas: [mensagemAusente(grupo, faltando)], fechamento: null };
  }

  const fechamento = fecharArquivos(
    manifesto,
    encontradas.flatMap((item) => item.chaves),
    grupo.seguirDinamicos === true,
    base === null ? new Set() : base.chaves,
  );
  const acrescimo =
    base === null
      ? new Set(fechamento.arquivos)
      : new Set([...fechamento.arquivos].filter((arquivo) => !base.arquivos.has(arquivo)));
  const medida = medirArquivos(grupo.nome, [...acrescimo].sort(), grupo.limiteGzipKb, tamanhos);
  const problemas = [];
  if (acrescimo.size === 0) {
    problemas.push(mensagemSemAcrescimo(grupo));
  } else if (medida.gzipKb > grupo.limiteGzipKb) {
    problemas.push(mensagemEstouro(medida));
  }
  return { medida, problemas, fechamento };
}

export function avaliarOrcamento(manifesto, orcamento, tamanhos) {
  const grupoBase = orcamento.grupos.find((grupo) => grupo.nome === GRUPO_BASE);
  if (grupoBase === undefined) {
    return {
      problemas: [`O orçamento precisa de um grupo chamado "${GRUPO_BASE}".`],
      medidas: [],
    };
  }

  const problemas = [];
  const medidas = [];
  const resultadoBase = avaliarGrupo(manifesto, grupoBase, tamanhos, null);
  problemas.push(...resultadoBase.problemas);
  const base =
    resultadoBase.fechamento === null
      ? null
      : {
          arquivos: resultadoBase.fechamento.arquivos,
          chaves: resultadoBase.fechamento.chaves,
        };
  if (resultadoBase.medida !== null) medidas.push(resultadoBase.medida);

  for (const grupo of orcamento.grupos) {
    if (grupo === grupoBase) continue;
    const resultado = avaliarGrupo(manifesto, grupo, tamanhos, base);
    problemas.push(...resultado.problemas);
    if (resultado.medida !== null) medidas.push(resultado.medida);
  }

  return { problemas, medidas };
}

export function arquivosNecessarios(manifesto, orcamento) {
  const grupoBase = orcamento.grupos.find((grupo) => grupo.nome === GRUPO_BASE);
  const base =
    grupoBase === undefined
      ? { arquivos: new Set(), chaves: new Set() }
      : fecharArquivos(
          manifesto,
          chavesDasAncoras(manifesto, grupoBase.ancoras),
          grupoBase.seguirDinamicos === true,
          new Set(),
        );

  const arquivos = new Set(base.arquivos);
  for (const grupo of orcamento.grupos) {
    if (grupo === grupoBase) continue;
    const fechamento = fecharArquivos(
      manifesto,
      chavesDasAncoras(manifesto, grupo.ancoras),
      grupo.seguirDinamicos === true,
      base.chaves,
    );
    for (const arquivo of fechamento.arquivos) arquivos.add(arquivo);
  }
  return [...arquivos].sort();
}

function argumentos(argv) {
  const opcoes = { dist: 'dist', orcamento: 'bundle-budget.json' };
  for (let indice = 0; indice < argv.length; indice += 1) {
    const nome = argv[indice];
    const valor = argv[indice + 1];
    if (valor === undefined) continue;
    if (nome === '--dist') {
      opcoes.dist = valor;
      indice += 1;
    } else if (nome === '--orcamento') {
      opcoes.orcamento = valor;
      indice += 1;
    }
  }
  return opcoes;
}

function lerJson(caminho) {
  return JSON.parse(readFileSync(caminho, 'utf8'));
}

function tamanhosDoBuild(raiz, arquivos) {
  const tamanhos = {};
  const ausentes = [];
  for (const arquivo of arquivos) {
    const caminho = join(raiz, arquivo);
    if (!existsSync(caminho)) {
      ausentes.push(arquivo);
      continue;
    }
    tamanhos[arquivo] = gzipSync(readFileSync(caminho), { level: NIVEL_DO_GZIP }).length;
  }
  return { tamanhos, ausentes };
}

function main() {
  const opcoes = argumentos(process.argv.slice(2));
  const dist = resolve(opcoes.dist);
  const caminhoDoManifesto = join(dist, ...PASTA_DO_MANIFESTO);
  if (!existsSync(caminhoDoManifesto)) {
    console.error(
      `O manifesto do build não foi encontrado em ${caminhoDoManifesto}. O build de apps/web ` +
        'precisa gerar o manifesto (build.manifest no vite.config.ts).',
    );
    process.exitCode = 1;
    return;
  }

  let manifesto;
  let orcamento;
  try {
    manifesto = lerJson(caminhoDoManifesto);
    orcamento = lerJson(resolve(opcoes.orcamento));
  } catch (erro) {
    console.error(`Não deu para ler o manifesto ou o orçamento: ${String(erro)}`);
    process.exitCode = 1;
    return;
  }

  const { tamanhos, ausentes } = tamanhosDoBuild(dist, arquivosNecessarios(manifesto, orcamento));
  const { problemas, medidas } = avaliarOrcamento(manifesto, orcamento, tamanhos);
  const falhas = [
    ...ausentes.map((arquivo) => `O arquivo "${arquivo}" do manifesto não existe em ${dist}.`),
    ...problemas,
  ];
  if (falhas.length > 0) {
    console.error(falhas.join('\n'));
    process.exitCode = 1;
    return;
  }

  for (const medida of medidas) {
    console.warn(
      `${medida.nome}: ${formatarKb(medida.gzipKb)} kB de ${formatarKb(medida.limiteGzipKb)} kB (gzip).`,
    );
  }
  console.warn('Orçamento do pacote conferido.');
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) main();
