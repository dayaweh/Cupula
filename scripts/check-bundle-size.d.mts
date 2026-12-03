export interface EntradaManifesto {
  readonly file: string;
  readonly name?: string;
  readonly isEntry?: boolean;
  readonly imports?: readonly string[];
  readonly dynamicImports?: readonly string[];
  readonly css?: readonly string[];
  readonly assets?: readonly string[];
}

export type Manifesto = Readonly<Record<string, EntradaManifesto>>;

export interface GrupoOrcamento {
  readonly nome: string;
  readonly ancoras: readonly string[];
  readonly seguirDinamicos?: boolean;
  readonly descricao?: string;
  readonly limiteGzipKb: number;
}

export interface Orcamento {
  readonly grupos: readonly GrupoOrcamento[];
}

export interface MedidaGrupo {
  readonly nome: string;
  readonly arquivos: readonly string[];
  readonly gzipKb: number;
  readonly limiteGzipKb: number;
}

export interface AvaliacaoOrcamento {
  readonly problemas: readonly string[];
  readonly medidas: readonly MedidaGrupo[];
}

export declare function formatarKb(valor: number): string;

export declare function avaliarOrcamento(
  manifesto: Manifesto,
  orcamento: Orcamento,
  tamanhos: Readonly<Record<string, number>>,
): AvaliacaoOrcamento;

export declare function arquivosNecessarios(
  manifesto: Manifesto,
  orcamento: Orcamento,
): readonly string[];
