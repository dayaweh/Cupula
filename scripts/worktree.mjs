import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const MAXIMO_DE_WORKTREES = 4;

const CACHES_PROPRIOS = new Set(['.vite', '.vite-temp', '.cache']);
const BRANCH_VALIDA = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;

function existe(caminho) {
  try {
    lstatSync(caminho);
    return true;
  } catch {
    return false;
  }
}

function ehAtalho(caminho) {
  return lstatSync(caminho).isSymbolicLink();
}

function removerAtalho(caminho) {
  try {
    unlinkSync(caminho);
  } catch {
    rmdirSync(caminho);
  }
}

function removerSemSeguirAtalhos(caminho) {
  const info = lstatSync(caminho);
  if (info.isSymbolicLink()) {
    removerAtalho(caminho);
    return;
  }
  if (info.isDirectory()) {
    for (const nome of readdirSync(caminho)) removerSemSeguirAtalhos(join(caminho, nome));
    rmdirSync(caminho);
    return;
  }
  unlinkSync(caminho);
}

function ligarPacotesCupula(principal, worktree, modulos) {
  const origem = join(principal, 'node_modules', '@cupula');
  if (!existsSync(origem)) return;
  const destino = join(modulos, '@cupula');
  mkdirSync(destino);
  for (const nome of readdirSync(origem)) {
    const caminhoNoRepo = relative(principal, realpathSync(join(origem, nome)));
    if (caminhoNoRepo.startsWith('..') || isAbsolute(caminhoNoRepo)) continue;
    const pacote = join(worktree, caminhoNoRepo);
    if (existsSync(pacote)) symlinkSync(pacote, join(destino, nome), 'junction');
    else console.warn(`@cupula/${nome} não existe neste worktree; ficou sem atalho.`);
  }
}

export function ligarDependencias(principalInformada, worktreeInformado) {
  const principal = realpathSync(principalInformada);
  const worktree = realpathSync(worktreeInformado);
  const origem = join(principal, 'node_modules');
  if (!existsSync(origem)) {
    throw new Error(`${origem} não existe; rode npm ci na pasta principal antes.`);
  }
  const modulos = join(worktree, 'node_modules');
  if (existe(modulos)) {
    if (!ehAtalho(modulos)) {
      throw new Error(
        `${modulos} é uma instalação de verdade; apague-a antes de ligar as dependências.`,
      );
    }
    removerAtalho(modulos);
  }
  mkdirSync(modulos);
  try {
    for (const nome of readdirSync(origem)) {
      if (nome === '@cupula' || CACHES_PROPRIOS.has(nome)) continue;
      const caminho = join(origem, nome);
      if (lstatSync(caminho).isFile()) copyFileSync(caminho, join(modulos, nome));
      else symlinkSync(realpathSync(caminho), join(modulos, nome), 'junction');
    }
    ligarPacotesCupula(principal, worktree, modulos);
  } catch (erro) {
    try {
      removerSemSeguirAtalhos(modulos);
    } catch (limpeza) {
      throw new AggregateError(
        [erro, limpeza],
        `Falhou ao ligar (${String(erro)}) e ao desfazer (${String(limpeza)}); confira ${modulos} à mão.`,
      );
    }
    throw erro;
  }
}

export function desligarDependencias(worktree) {
  const modulos = join(worktree, 'node_modules');
  if (existe(modulos)) removerSemSeguirAtalhos(modulos);
}

const BANCO = /\.(db|db-wal|db-shm|sqlite)$/;

export function arquivosProtegidos(ignorados) {
  return ignorados.filter((caminho) => {
    const partes = caminho.split('/').filter((parte) => parte !== '');
    const nome = partes.at(-1) ?? '';
    return (
      partes.includes('data') ||
      (nome.startsWith('.env') && nome !== '.env.example') ||
      BANCO.test(nome)
    );
  });
}

export function pastaDoWorktree(repositorio, branch) {
  if (!BRANCH_VALIDA.test(branch) || branch.split('/').includes('..')) {
    throw new Error(`Nome de branch inválido: "${branch}".`);
  }
  return join(dirname(resolve(repositorio)), 'cupula-wt', branch.replaceAll('/', '-'));
}

function git(argumentos, cwd) {
  return execFileSync('git', argumentos, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
}

function repositorioPrincipal() {
  return dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir'], process.cwd()));
}

function caminhoComparavel(caminho) {
  const absoluto = resolve(caminho);
  return process.platform === 'win32' ? absoluto.toLowerCase() : absoluto;
}

function worktreesAbertos(principal) {
  git(['worktree', 'prune'], principal);
  return git(['worktree', 'list', '--porcelain'], principal)
    .split('\n')
    .filter((linha) => linha.startsWith('worktree '))
    .map((linha) => caminhoComparavel(linha.slice('worktree '.length)))
    .filter((caminho) => caminho !== caminhoComparavel(principal));
}

function branchExiste(principal, referencia) {
  try {
    git(['rev-parse', '--verify', '--quiet', referencia], principal);
    return true;
  } catch {
    return false;
  }
}

function novo(branch, baseInformada) {
  const base = baseInformada ?? 'origin/main';
  if (!BRANCH_VALIDA.test(base)) throw new Error(`Base inválida: "${base}".`);
  const principal = repositorioPrincipal();
  const pasta = pastaDoWorktree(principal, branch);
  const abertos = worktreesAbertos(principal);
  if (abertos.length >= MAXIMO_DE_WORKTREES) {
    throw new Error(
      `Já há ${abertos.length} worktrees abertos (máximo ${MAXIMO_DE_WORKTREES}). Remova um antes.`,
    );
  }
  git(['fetch', '--quiet', 'origin'], principal);
  const existente = branchExiste(principal, `refs/heads/${branch}`);
  const remota = branchExiste(principal, `refs/remotes/origin/${branch}`);
  if ((existente || remota) && baseInformada !== undefined) {
    console.warn(`A branch ${branch} já existe; a base ${base} foi ignorada.`);
  }
  if (existente) {
    git(['worktree', 'add', pasta, branch], principal);
  } else if (remota) {
    git(['worktree', 'add', '--track', '-b', branch, pasta, `origin/${branch}`], principal);
  } else {
    git(['worktree', 'add', '--no-track', '-b', branch, pasta, base], principal);
  }
  ligarDependencias(principal, pasta);
  console.warn(`Worktree pronto em ${pasta}, na branch ${branch}.`);
}

function remover(branch) {
  const principal = repositorioPrincipal();
  const pasta = pastaDoWorktree(principal, branch);
  const atual = git(['branch', '--show-current'], pasta);
  if (atual !== branch) {
    throw new Error(`${pasta} está na branch "${atual}", não em "${branch}"; nada foi removido.`);
  }
  if (git(['status', '--porcelain'], pasta) !== '') {
    throw new Error(`${pasta} tem mudanças não commitadas; nada foi removido.`);
  }
  const protegidos = arquivosProtegidos(
    git(
      [
        'ls-files',
        '-z',
        '--others',
        '--ignored',
        '--exclude-standard',
        '--',
        '.',
        ':(exclude,glob)**/node_modules/**',
      ],
      pasta,
    )
      .split('\0')
      .filter((linha) => linha !== ''),
  );
  if (protegidos.length > 0) {
    throw new Error(
      `${pasta} tem ${protegidos.join(' e ')}; tire-os à mão antes. Nada foi removido.`,
    );
  }
  desligarDependencias(pasta);
  git(['worktree', 'remove', pasta], principal);
  git(['worktree', 'prune'], principal);
  console.warn(`Worktree ${pasta} removido; a branch ${branch} continua.`);
}

function ligar() {
  const principal = repositorioPrincipal();
  const pasta = git(['rev-parse', '--show-toplevel'], process.cwd());
  if (resolve(pasta) === resolve(principal))
    throw new Error('Rode "ligar" dentro de um worktree, não na pasta principal.');
  ligarDependencias(principal, pasta);
  console.warn(`Dependências ligadas em ${pasta}.`);
}

function main() {
  const [comando, branch, base] = process.argv.slice(2);
  if (comando === 'novo' && branch) novo(branch, base);
  else if (comando === 'remover' && branch) remover(branch);
  else if (comando === 'ligar') ligar();
  else {
    console.error('Uso: npm run wt -- novo <branch> [base] | remover <branch> | ligar');
    process.exitCode = 1;
  }
}

const invocadoDireto =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invocadoDireto) {
  try {
    main();
  } catch (erro) {
    console.error(erro instanceof Error ? erro.message : erro);
    process.exitCode = 1;
  }
}
