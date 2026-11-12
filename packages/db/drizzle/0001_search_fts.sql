-- Migração escrita à mão: o drizzle-kit não modela tabela virtual.
-- Índice de busca global. As três primeiras colunas só identificam o registro e não são indexadas.
CREATE VIRTUAL TABLE `search_fts` USING fts5(
	entity_type UNINDEXED,
	entity_id UNINDEXED,
	user_id UNINDEXED,
	title,
	body,
	tokenize = 'unicode61 remove_diacritics 2'
);
