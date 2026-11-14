-- Migração escrita à mão (REV-0-04 e REV-0-05): preenche dados que o drizzle-kit não gera.
-- 1. Documentos repetidos no índice de busca (não deveriam existir, mas `search_fts` não tem
--    chave única): fica só o mais novo de cada entidade, para o mapa ter uma linha por entidade.
DELETE FROM `search_fts`
 WHERE `rowid` NOT IN (
   SELECT max(`rowid`) FROM `search_fts` GROUP BY `user_id`, `entity_type`, `entity_id`
 );
--> statement-breakpoint
-- 2. O mapa entidade → rowid nasce do índice que já existe; nada precisa ser reindexado.
--    O id segue o formato UUIDv7 (carimbo em ms, versão 7, variante 10xx, resto aleatório).
INSERT INTO `search_docs` (`id`, `user_id`, `created_at`, `updated_at`, `deleted_at`, `entity_type`, `entity_id`, `fts_rowid`)
SELECT
  lower(
    substr(printf('%012x', `ms`), 1, 8) || '-' ||
    substr(printf('%012x', `ms`), 9, 4) || '-7' ||
    substr(hex(randomblob(2)), 2, 3) || '-' ||
    substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2, 3) || '-' ||
    hex(randomblob(6))
  ),
  `user_id`, `ms`, `ms`, NULL, `entity_type`, `entity_id`, `rowid`
FROM (
  SELECT `rowid`, `user_id`, `entity_type`, `entity_id`,
         CAST(strftime('%s', 'now') AS INTEGER) * 1000 AS `ms`
    FROM `search_fts`
   WHERE `user_id` IN (SELECT `id` FROM `users`)
);
--> statement-breakpoint
-- 3. O disparo de lembrete pelo agendador deixa de ser desfazível também no histórico antigo.
UPDATE `activity_log` SET `undoable` = 0
 WHERE `summary` = 'Lembrete disparado' AND `actor_type` = 'system';
