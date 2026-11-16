ALTER TABLE `tasks` ADD `due_key` integer DEFAULT 8000000000000000 NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `priority_rank` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `tasks_order_idx` ON `tasks` (`user_id`,`due_key`,"priority_rank" desc,`position`,`id`);--> statement-breakpoint
-- Backfill (REV-2-05): as duas colunas nascem com o padrão da migração e são preenchidas aqui
-- para as linhas que já existiam, com a mesma expressão que o serviço passou a gravar.
UPDATE `tasks` SET `due_key` = coalesce(`due_at`, cast(strftime('%s', `due_date`) as integer) * 1000, 8000000000000000), `priority_rank` = case `priority` when 'high' then 3 when 'medium' then 2 when 'low' then 1 else 0 end;
