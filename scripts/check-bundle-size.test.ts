import { describe, expect, it } from 'vitest';
import {
  avaliarOrcamento,
  formatarKb,
  type GrupoOrcamento,
  type Manifesto,
  type Orcamento,
} from './check-bundle-size.mjs';

const TAMANHOS: Readonly<Record<string, number>> = {
  'assets/entrada.js': 1000,
  'assets/base.js': 500,
  'assets/entrada.css': 30,
  'assets/rota.js': 200,
  'assets/pesada.js': 300,
  'assets/compartilhada.js': 70,
};

function manifestoExemplo(): Manifesto {
  return {
    'index.html': {
      file: 'assets/entrada.js',
      imports: ['_base.js'],
      css: ['assets/entrada.css'],
    },
    '_base.js': { file: 'assets/base.js' },
    'src/area/rota.tsx': {
      file: 'assets/rota.js',
      name: 'rota',
      imports: ['_base.js', '_compartilhada.js'],
    },
    'src/area/pesada.tsx': {
      file: 'assets/pesada.js',
      name: 'pesada',
      imports: ['_base.js', '_compartilhada.js'],
    },
    '_compartilhada.js': { file: 'assets/compartilhada.js' },
  };
}

function grupoBase(limiteGzipKb: number): GrupoOrcamento {
  return { nome: 'inicial', ancoras: ['index.html'], limiteGzipKb };
}

function orcamentoDeExemplo(limiteDoEditor: number): Orcamento {
  return {
    grupos: [
      grupoBase(100),
      {
        nome: 'editor',
        ancoras: ['rota', 'pesada'],
        seguirDinamicos: true,
        limiteGzipKb: limiteDoEditor,
      },
    ],
  };
}

describe('orçamento do pacote', () => {
  it('passa quando todos os grupos cabem no limite', () => {
    const { problemas, medidas } = avaliarOrcamento(
      manifestoExemplo(),
      orcamentoDeExemplo(100),
      TAMANHOS,
    );

    expect(problemas).toEqual([]);
    expect(medidas.map((medida) => medida.nome)).toEqual(['inicial', 'editor']);
    expect(medidas[0]?.gzipKb).toBeCloseTo(1.53);
    expect(medidas[1]?.gzipKb).toBeCloseTo(0.57);
  });

  it('estoura e diz o grupo, a medida, o limite e o PR necessário', () => {
    const { problemas } = avaliarOrcamento(manifestoExemplo(), orcamentoDeExemplo(0.5), TAMANHOS);

    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toContain('"editor"');
    expect(problemas[0]).toContain('0,6 kB');
    expect(problemas[0]).toContain('0,5 kB');
    expect(problemas[0]).toContain('PR');
  });

  it('falha quando o grupo não é achado no manifesto', () => {
    const { problemas } = avaliarOrcamento(
      manifestoExemplo(),
      {
        grupos: [
          grupoBase(100),
          { nome: 'mapa', ancoras: ['globo'], seguirDinamicos: true, limiteGzipKb: 100 },
        ],
      },
      TAMANHOS,
    );

    expect(problemas).toHaveLength(1);
    expect(problemas[0]).toContain('"mapa"');
    expect(problemas[0]).toContain('"globo"');
  });

  it('conta import compartilhado uma vez só', () => {
    const { medidas } = avaliarOrcamento(manifestoExemplo(), orcamentoDeExemplo(100), TAMANHOS);

    expect(medidas[1]?.arquivos).toEqual([
      'assets/compartilhada.js',
      'assets/pesada.js',
      'assets/rota.js',
    ]);
    expect(medidas[1]?.gzipKb).toBeCloseTo(0.57);
  });

  it('termina e conta uma vez só quando os imports formam ciclo', () => {
    const manifesto: Manifesto = {
      'index.html': { file: 'assets/entrada.js' },
      'src/ciclo/a.tsx': { file: 'assets/a.js', name: 'a', imports: ['_b.js'] },
      '_b.js': { file: 'assets/b.js', imports: ['src/ciclo/a.tsx'] },
    };
    const { problemas, medidas } = avaliarOrcamento(
      manifesto,
      {
        grupos: [
          grupoBase(10),
          { nome: 'ciclo', ancoras: ['a'], seguirDinamicos: true, limiteGzipKb: 10 },
        ],
      },
      { 'assets/entrada.js': 100, 'assets/a.js': 40, 'assets/b.js': 60 },
    );

    expect(problemas).toEqual([]);
    expect(medidas[1]?.arquivos).toEqual(['assets/a.js', 'assets/b.js']);
    expect(medidas[1]?.gzipKb).toBeCloseTo(0.1);
  });

  it('segue o import dinâmico de um bloco compartilhado, mas não o da entrada', () => {
    const manifesto: Manifesto = {
      'index.html': {
        file: 'assets/entrada.js',
        isEntry: true,
        imports: ['_base.js'],
        dynamicImports: ['src/outra.tsx', 'src/area.tsx'],
      },
      '_base.js': { file: 'assets/base.js', dynamicImports: ['src/pesado.ts'] },
      'src/outra.tsx': { file: 'assets/outra.js' },
      'src/area.tsx': {
        file: 'assets/area.js',
        name: 'area',
        imports: ['index.html', '_base.js'],
      },
      'src/pesado.ts': { file: 'assets/pesado.js' },
    };
    const { medidas } = avaliarOrcamento(
      manifesto,
      {
        grupos: [
          grupoBase(10),
          { nome: 'area', ancoras: ['area'], seguirDinamicos: true, limiteGzipKb: 10 },
        ],
      },
      {},
    );

    expect(medidas[1]?.arquivos).toEqual(['assets/area.js', 'assets/pesado.js']);
  });

  it('recusa grupo pesado que já entrou na carga inicial', () => {
    const { problemas } = avaliarOrcamento(
      manifestoExemplo(),
      {
        grupos: [grupoBase(100), { nome: 'editor', ancoras: ['_base.js'], limiteGzipKb: 100 }],
      },
      TAMANHOS,
    );

    expect(problemas[0]).toContain('"editor"');
    expect(problemas[0]).toContain('carregar sob demanda');
  });

  it('exige um grupo inicial no orçamento', () => {
    const { problemas, medidas } = avaliarOrcamento(manifestoExemplo(), { grupos: [] }, TAMANHOS);

    expect(problemas).toEqual(['O orçamento precisa de um grupo chamado "inicial".']);
    expect(medidas).toEqual([]);
  });

  it('formata kB com vírgula', () => {
    expect(formatarKb(273.56)).toBe('273,6');
    expect(formatarKb(0)).toBe('0,0');
  });
});
