-- Índice da lista de lançamentos (fase 5, 5.1 das medições): só `CREATE INDEX`, parcial
-- `deleted_at is null` como os da 0011. Nenhuma tabela muda de SQL e nenhum dado é tocado.
--
-- Um índice só serve as duas leituras que dominam a janela de 5 anos:
-- `finance_transactions_list_idx` cobre os totais do filtro inteiro (o `SUM(CASE kind ...)`
-- lê `kind` e `amount_cents` do próprio índice, sem busca na tabela) e serve a ordem da
-- página (`day desc, created_at desc, id desc`): o SQLite percorre o índice ao contrário,
-- sem B-tree temporário. `account_id` e `transfer_account_id` entram no fim da cobertura
-- para o filtro de conta (as duas pontas da transferência) não voltar à tabela.
CREATE INDEX `finance_transactions_list_idx` ON `finance_transactions` (`user_id`,`day`,`created_at`,`id`,`kind`,`status`,`amount_cents`,`account_id`,`transfer_account_id`) WHERE "deleted_at" is null;
