# ADR 0008: Conteúdo das notas fora do `Core.mutate`

Data: 14/11/2026. Estado: aceito.

## Contexto

Na fase 0, toda escrita de dado do usuário passa por `Core.mutate`: a mudança e o retrato antes/depois da linha vão juntos para `activity_log`, e isso sustenta o desfazer. Na fase 1, o editor salva o documento da nota a cada 800 ms de digitação. Passar esse documento por `mutate` gravaria duas cópias da nota (até 512 KiB cada) no histórico a cada salvamento.

## Decisão

- Metadados da página (título, ícone, capa, pai, posição, favorito, fixado, lixeira) ficam em `pages` e continuam passando por `mutate`. Tudo o que a pessoa espera desfazer passa por ele.
- O documento fica em `page_contents` e é gravado por `pages.saveContent` numa transação própria, com conferência de revisão (`409` quando outra aba gravou antes). O `activity_log` recebe uma linha agrupada por janela de 10 minutos, sem o documento.
- O histórico de conteúdo é a tabela `page_versions`: versão automática a cada 10 minutos de edição, antes de restaurar, no fim da sessão e manual. Restaurar uma versão substitui o conteúdo e cria a versão `pre_restore` na mesma transação.
- Linhas e campos do bloco "banco de dados" (`note_db_rows`, `note_db_fields`) usam o mesmo caminho, pelo mesmo motivo: uma edição de célula não regrava o documento.
- Também usam transação direta, sem ser dado editável: purga definitiva, versões, sessões, agendador, índice de busca, exportação e o próprio desfazer.

**Acréscimo da fase 5 (Finanças).** Três caminhos novos entraram na lista de exceções, cada um com motivo próprio: `services/finance-transactions.ts` (o lote interno `createMany`, usado pela materialização de recorrências, grava a linha do lançamento, a atividade e o documento de busca juntos, com o teto da soma conferido no fim), `services/finance-import.ts` (o `commit` do extrato grava o lote e os lançamentos importados numa transação só, com **uma** entrada de atividade para o lote e o retrato de todas as linhas) e `services/finance-categories.ts` (a semeadura preguiçosa das categorias padrão, estado de partida do cofre na primeira leitura, sem histórico por desenho). Nos dois primeiros a transação é do lote, e o desfazer continua sendo o do `mutate` que registra a atividade; nenhum deles abre um caminho de escrita paralelo.

**Acréscimo da fase 7 (Pessoas).** `services/person-import.ts` entra pela mesma razão do import de extrato: o `commit` do vCard grava o lote, as pessoas importadas, os filhos e a foto numa transação só, com **uma** entrada de atividade para o lote e o retrato de todas as linhas.

## Regra que impede a exceção de se espalhar

`packages/domain/src/transaction-guard.test.ts` lista os únicos arquivos que podem chamar `transaction(...)` direto. Um arquivo novo nessa lista precisa de justificativa aqui ou num ADR próprio.

## Consequências

- Desfazer (`activity.undo`) não volta o texto da nota; quem faz isso é a aba de versões.
- A purga apaga conteúdo, versões, vínculos, índice e histórico das entidades apagadas; backups antigos ainda guardam cópia até saírem da rotação (`SECURITY.md`).
- Medido em `docs/medicoes/fase-1.md`: p95 do salvamento de uma nota de ~2 000 palavras ≈ 10 ms.
