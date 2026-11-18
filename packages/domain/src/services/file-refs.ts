import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  attachments,
  customFieldValues,
  noteDbRows,
  noteTemplates,
  pageContents,
  pages,
  pageVersions,
} from '@cupula/db';
import type { CupulaDatabase } from '@cupula/db';

/**
 * Trava de referência de arquivo, uma só para a purga (B2) e para o job de órfãos (B6).
 *
 * Antes havia duas cópias da mesma regra (`pages-content.ts` e `files.ts`), e as duas
 * contavam linha de `attachments` excluída logicamente como referência — era o REV-1-06.
 * A partir daqui só conta referência **viva**: anexo não excluído, capa de página, documento,
 * versão, linha de banco de dados, modelo ou valor de campo não excluídos.
 *
 * O anexo de lançamento de finanças entra pela mesma tabela (`entity_type =
 * 'finance_transaction'`): enquanto a linha estiver viva, o comprovante é referência viva; ao
 * apagar o lançamento, `finance-transactions.ts` recolhe o anexo junto (I7), e o desfazer o
 * devolve.
 */

/** Coluna JSON consultada sem abrir o documento: só para saber se cita este arquivo. */
export function jsonMentions(column: AnySQLiteColumn, fileId: string) {
  return sql`instr(${column}, ${fileId}) > 0`;
}

/**
 * O arquivo ainda é citado por alguma entidade viva? A capa conta mesmo em página na
 * lixeira: a página pode voltar e o blob precisa estar lá até a purga. Documento, versão,
 * linha de banco, modelo e valor de campo só contam enquanto a linha não foi excluída.
 *
 * A conferência é global porque o armazenamento de blobs é único na instalação: apagar o
 * blob de outro usuário seria pior do que deixar lixo para a próxima rodada.
 */
export function fileHasLiveReference(db: CupulaDatabase, fileId: string): boolean {
  const total = sql<number>`count(*)`;
  const checks = [
    db
      .select({ n: total })
      .from(attachments)
      .where(and(eq(attachments.fileId, fileId), isNull(attachments.deletedAt)))
      .get(),
    db.select({ n: total }).from(pages).where(eq(pages.coverFileId, fileId)).get(),
    db
      .select({ n: total })
      .from(pageContents)
      .where(and(jsonMentions(pageContents.contentJson, fileId), isNull(pageContents.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(pageVersions)
      .where(
        and(
          or(
            jsonMentions(pageVersions.contentJson, fileId),
            jsonMentions(pageVersions.dataJson, fileId),
          ),
          isNull(pageVersions.deletedAt),
        ),
      )
      .get(),
    db
      .select({ n: total })
      .from(noteDbRows)
      .where(and(jsonMentions(noteDbRows.valuesJson, fileId), isNull(noteDbRows.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(noteTemplates)
      .where(and(jsonMentions(noteTemplates.contentJson, fileId), isNull(noteTemplates.deletedAt)))
      .get(),
    db
      .select({ n: total })
      .from(customFieldValues)
      .where(
        and(jsonMentions(customFieldValues.valueJson, fileId), isNull(customFieldValues.deletedAt)),
      )
      .get(),
  ];
  return checks.some((row) => (row?.n ?? 0) > 0);
}
