import type { CupolaRole } from '@cupula/contracts';
import { ForbiddenError } from '../errors.ts';

/**
 * Papéis da cúpula (contrato da fase 6, seções 2.1 e 6.2).
 *
 * Módulo **puro** da matriz de acesso. A cúpula pessoal do dono é sempre `owner`; o papel
 * vale para a cúpula inteira, não por projeto.
 *
 * | Papel    | Lê | Cria/edita conteúdo | Apaga projeto/status e mexe em membros |
 * | -------- | -- | ------------------- | -------------------------------------- |
 * | `viewer` | sim| não                 | não                                    |
 * | `editor` | sim| sim                 | não                                    |
 * | `owner`  | sim| sim                 | sim                                    |
 *
 * Não-membro não chega aqui: o serviço responde 404 antes de perguntar o papel (6.2).
 */

/** Peso de cada papel; comparar por aqui evita repetir a matriz em cada serviço. */
export const ROLE_RANK: Readonly<Record<CupolaRole, number>> = {
  viewer: 1,
  editor: 2,
  owner: 3,
};

/**
 * Peso do papel em tempo de execução. Um valor fora da lista (base restaurada ou adulterada)
 * pesa zero e não ganha acesso, em vez de estourar a leitura.
 */
function rankOf(role: CupolaRole): number {
  const ranks: Readonly<Record<string, number | undefined>> = ROLE_RANK;
  return ranks[role] ?? 0;
}

/** Qualquer papel da cúpula lê a cúpula, os projetos e as tarefas (2.1). */
export function canRead(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.viewer;
}

/** `editor` e `owner` criam/editem projeto, status, tarefa e marco (2.1). */
export function canEdit(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.editor;
}

/** Só o `owner` apaga projeto/status, renomeia/apaga a cúpula e mexe em membros (2.1). */
export function canOwn(role: CupolaRole): boolean {
  return rankOf(role) >= ROLE_RANK.owner;
}

/**
 * Confere o papel contra o mínimo exigido e lança `ForbiddenError` (403) quando não alcança.
 * O 404 de não-membro é resolvido antes, pelo serviço, e não por este módulo (6.2).
 */
export function assertRole(role: CupolaRole, minimum: CupolaRole): void {
  if (rankOf(role) < ROLE_RANK[minimum]) {
    throw new ForbiddenError();
  }
}
