import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  arquivosProtegidos,
  desligarDependencias,
  ligarDependencias,
  pastaDoWorktree,
} from './worktree.mjs';

let raiz: string;
let principal: string;
let worktree: string;

function escrever(caminho: string, conteudo: string): void {
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, conteudo);
}

beforeEach(() => {
  raiz = realpathSync(mkdtempSync(join(tmpdir(), 'cupula-wt-')));
  principal = join(raiz, 'principal');
  worktree = join(raiz, 'wt', 'pista');
  escrever(join(principal, 'node_modules', 'zod', 'index.js'), 'zod');
  escrever(join(principal, 'node_modules', '@types', 'node', 'index.d.ts'), 'tipos');
  escrever(join(principal, 'node_modules', '.bin', 'vitest'), 'bin');
  escrever(join(principal, 'node_modules', '.package-lock.json'), '{}');
  escrever(join(principal, 'packages', 'domain', 'src', 'index.ts'), 'velho');
  mkdirSync(join(principal, 'node_modules', '@cupula'), { recursive: true });
  symlinkSync(
    join(principal, 'packages', 'domain'),
    join(principal, 'node_modules', '@cupula', 'domain'),
    'junction',
  );
  escrever(join(worktree, 'packages', 'domain', 'src', 'index.ts'), 'novo');
});

afterEach(() => {
  if (existsSync(worktree)) desligarDependencias(worktree);
  rmSync(raiz, { recursive: true, force: true });
});

describe('dependências de um worktree', () => {
  it('usa as bibliotecas da pasta principal e os pacotes @cupula do próprio worktree', () => {
    ligarDependencias(principal, worktree);

    const modulos = join(worktree, 'node_modules');
    expect(realpathSync(join(modulos, 'zod'))).toBe(join(principal, 'node_modules', 'zod'));
    expect(readFileSync(join(modulos, '@types', 'node', 'index.d.ts'), 'utf8')).toBe('tipos');
    expect(readFileSync(join(modulos, '.bin', 'vitest'), 'utf8')).toBe('bin');
    expect(realpathSync(join(modulos, '@cupula', 'domain'))).toBe(
      join(worktree, 'packages', 'domain'),
    );
    expect(readFileSync(join(modulos, '@cupula', 'domain', 'src', 'index.ts'), 'utf8')).toBe(
      'novo',
    );
  });

  it('troca um atalho antigo do node_modules inteiro pelos atalhos certos', () => {
    symlinkSync(join(principal, 'node_modules'), join(worktree, 'node_modules'), 'junction');

    ligarDependencias(principal, worktree);

    expect(realpathSync(join(worktree, 'node_modules', '@cupula', 'domain'))).toBe(
      join(worktree, 'packages', 'domain'),
    );
    expect(realpathSync(join(principal, 'node_modules', '@cupula', 'domain'))).toBe(
      join(principal, 'packages', 'domain'),
    );
  });

  it('recusa um node_modules de verdade no worktree, para não misturar instalações', () => {
    escrever(join(worktree, 'node_modules', 'zod', 'index.js'), 'instalado');

    expect(() => {
      ligarDependencias(principal, worktree);
    }).toThrow(/node_modules/);
    expect(readFileSync(join(worktree, 'node_modules', 'zod', 'index.js'), 'utf8')).toBe(
      'instalado',
    );
  });

  it('desligar remove só os atalhos e preserva a pasta principal e o código do worktree', () => {
    ligarDependencias(principal, worktree);

    desligarDependencias(worktree);

    expect(existsSync(join(worktree, 'node_modules'))).toBe(false);
    expect(readFileSync(join(principal, 'node_modules', 'zod', 'index.js'), 'utf8')).toBe('zod');
    expect(readFileSync(join(principal, 'node_modules', '.bin', 'vitest'), 'utf8')).toBe('bin');
    expect(readFileSync(join(principal, 'packages', 'domain', 'src', 'index.ts'), 'utf8')).toBe(
      'velho',
    );
    expect(readFileSync(join(worktree, 'packages', 'domain', 'src', 'index.ts'), 'utf8')).toBe(
      'novo',
    );
  });

  it('desligar também desfaz o atalho antigo do node_modules inteiro', () => {
    symlinkSync(join(principal, 'node_modules'), join(worktree, 'node_modules'), 'junction');

    desligarDependencias(worktree);

    expect(existsSync(join(worktree, 'node_modules'))).toBe(false);
    expect(readFileSync(join(principal, 'node_modules', 'zod', 'index.js'), 'utf8')).toBe('zod');
  });
  it('desligar não entra numa junção guardada dentro de uma pasta de escopo de verdade', () => {
    mkdirSync(join(worktree, 'node_modules', '@escopo'), { recursive: true });
    symlinkSync(
      join(principal, 'node_modules', 'zod'),
      join(worktree, 'node_modules', '@escopo', 'zod'),
      'junction',
    );

    desligarDependencias(worktree);

    expect(existsSync(join(worktree, 'node_modules'))).toBe(false);
    expect(readFileSync(join(principal, 'node_modules', 'zod', 'index.js'), 'utf8')).toBe('zod');
  });

  it('sem node_modules na pasta principal, recusa sem deixar nada criado no worktree', () => {
    rmSync(join(principal, 'node_modules'), { recursive: true, force: true });

    expect(() => {
      ligarDependencias(principal, worktree);
    }).toThrow(/npm ci/);
    expect(existsSync(join(worktree, 'node_modules'))).toBe(false);
  });
  it('se falhar no meio da ligação, desfaz o que criou no worktree', () => {
    symlinkSync(join(raiz, 'nao-existe'), join(principal, 'node_modules', 'quebrado'), 'junction');

    expect(() => {
      ligarDependencias(principal, worktree);
    }).toThrow();
    expect(existsSync(join(worktree, 'node_modules'))).toBe(false);
    expect(readFileSync(join(principal, 'node_modules', 'zod', 'index.js'), 'utf8')).toBe('zod');
  });
});

describe('pasta do worktree', () => {
  it('fica ao lado do repositório, em cupula-wt, com a branch sem barras', () => {
    expect(pastaDoWorktree(join(raiz, 'my_notes'), 'feat/fase-11.5-rag')).toBe(
      join(raiz, 'cupula-wt', 'feat-fase-11.5-rag'),
    );
  });

  it('recusa nomes de branch que sairiam da pasta cupula-wt', () => {
    expect(() => pastaDoWorktree(join(raiz, 'my_notes'), '../fora')).toThrow(/branch/);
    expect(() => pastaDoWorktree(join(raiz, 'my_notes'), '')).toThrow(/branch/);
  });
});

describe('arquivos que o remover não apaga', () => {
  it('acha dados, .env e bancos em qualquer nível, e deixa passar o que se refaz', () => {
    expect(
      arquivosProtegidos([
        'node_modules/',
        'apps/web/dist/',
        'test-results/',
        '.env.example',
        'data/',
        'apps/server/data/',
        '.env',
        'packages/db/.env.local',
        'packages/x/cofre.sqlite',
        'apps/server/teste.db-wal',
        'banco.db',
      ]),
    ).toEqual([
      'data/',
      'apps/server/data/',
      '.env',
      'packages/db/.env.local',
      'packages/x/cofre.sqlite',
      'apps/server/teste.db-wal',
      'banco.db',
    ]);
  });
});
