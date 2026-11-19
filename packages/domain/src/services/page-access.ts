import { and, eq, isNull } from 'drizzle-orm';
import { cupolaMembers, pages } from '@cupula/db';
import type { CupulaDatabase, CupolaRole, Page as PageRow } from '@cupula/db';
import type { CupolaRole as ContractCupolaRole } from '@cupula/contracts';
import { NotFoundError } from '../errors.ts';
import { assertRole } from '../projects/roles.ts';

/**
 * Acesso à página (contrato da fase 6, seções 4.5, 6.2 e 6.3): a **única** porta de entrada de
 * `pages`, `pages-content`, `page-versions`, `page-links`, `files` e `tags`.
 *
 * Duas classes de página convivem na mesma tabela:
 *
 * - `pages.cupola_id = null`: página pessoal. Só o dono dos dados (`pages.user_id`) entra; os
 *   demais recebem **404**, exatamente como na fase 1. O papel devolvido é nulo, porque não
 *   existe cúpula.
 * - `pages.cupola_id` preenchido: nota de cúpula. O papel vem de `cupola_members` e vale para a
 *   cúpula inteira: qualquer membro lê (`viewer` inclusive), `editor`/`owner` escrevem em
 *   conteúdo, metadados, versões e anexos, e só o `owner` move para a lixeira, restaura e apaga
 *   de vez. Quem não é membro (ou foi removido) recebe **404**, sem confirmar a existência; quem
 *   é membro sem papel para a escrita recebe **403**.
 *
 * `dataOwnerId` é sempre `pages.user_id`: as linhas filhas (`page_contents`, `page_versions`,
 * `note_db_fields`, `note_db_rows`, `attachments`, `taggings` e `links`) continuam gravadas e
 * lidas com esse `user_id`, nunca com o `ctx.userId` do membro que editou. O criador da página
 * não tem privilégio extra enquanto ela está na cúpula (2.2 e 6.3).
 */

/** Papel mínimo pedido por quem chama: ler, escrever ou apagar/restaurar/purgar. */
export type PageAccessMinimum = 'read' | 'write' | 'own';

/** O papel da cúpula que cada mínimo exige; a página pessoal não pergunta papel. */
const MINIMUM_ROLE: Readonly<Record<PageAccessMinimum, ContractCupolaRole>> = {
  read: 'viewer',
  write: 'editor',
  own: 'owner',
};

const PAGE_MISSING_MESSAGE = 'Página não encontrada.';

export interface PageAccess {
  /** Linha de `pages`, inclusive na lixeira: quem restaura e purga precisa vê-la. */
  readonly page: PageRow;
  /** Dono dos dados: `pages.user_id`, o mesmo de todas as linhas filhas. */
  readonly dataOwnerId: string;
  /** Cúpula da nota, ou nulo na página pessoal. */
  readonly cupolaId: string | null;
  /** Papel de quem pediu na cúpula; nulo na página pessoal. */
  readonly role: CupolaRole | null;
}

/** Papel vivo da pessoa na cúpula; `null` quando não é membro (ou foi removida). */
export function cupolaRoleOf(
  db: CupulaDatabase,
  cupolaId: string,
  userId: string,
): CupolaRole | null {
  const row = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  return row === undefined ? null : row.role;
}

/**
 * Resolve o acesso de uma página e confere o papel mínimo.
 *
 * A página na lixeira continua acessível por aqui: `trash`/`restore`/`purge` e a listagem de
 * versões precisam dela. Quem lê a página viva (detalhe, conteúdo, exportação, anexos) faz a
 * checagem de `deletedAt` depois, para manter o 404 da fase 1.
 */
export function resolvePageAccess(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  minimum: PageAccessMinimum = 'read',
): PageAccess {
  const page = db.select().from(pages).where(eq(pages.id, pageId)).get();
  if (page === undefined) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }

  // Página pessoal: só o dono dos dados entra; qualquer outro usuário recebe 404.
  if (page.cupolaId === null) {
    if (page.userId !== userId) {
      throw new NotFoundError(PAGE_MISSING_MESSAGE);
    }
    return { page, dataOwnerId: page.userId, cupolaId: null, role: null };
  }

  // Nota de cúpula: não-membro e membro removido recebem 404; membro sem papel, 403.
  const role = cupolaRoleOf(db, page.cupolaId, userId);
  if (role === null) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  assertRole(role, MINIMUM_ROLE[minimum]);
  return { page, dataOwnerId: page.userId, cupolaId: page.cupolaId, role };
}

/** Página viva para quem só pode ler: a lixeira responde 404, como na fase 1. */
export function resolveLivePageAccess(
  db: CupulaDatabase,
  userId: string,
  pageId: string,
  minimum: PageAccessMinimum = 'read',
): PageAccess {
  const access = resolvePageAccess(db, userId, pageId, minimum);
  if (access.page.deletedAt !== null) {
    throw new NotFoundError(PAGE_MISSING_MESSAGE);
  }
  return access;
}
