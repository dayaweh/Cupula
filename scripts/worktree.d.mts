export declare const MAXIMO_DE_WORKTREES: number;

export declare function ligarDependencias(principal: string, worktree: string): void;

export declare function desligarDependencias(worktree: string): void;

export declare function pastaDoWorktree(repositorio: string, branch: string): string;

export declare function arquivosProtegidos(ignorados: readonly string[]): string[];
