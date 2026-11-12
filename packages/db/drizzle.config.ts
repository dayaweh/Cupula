import { defineConfig } from 'drizzle-kit';

// Rodar a partir de `packages/db` (`npm run db:generate` na raiz já faz isso).
//
// Sobre a tabela virtual `search_fts` (FTS5): o drizzle-kit não modela tabela virtual,
// então ela vive em uma migração SQL própria, criada com `drizzle-kit generate --custom`.
// O `generate` compara o schema TypeScript com o último snapshot em `drizzle/meta`, e não
// com o banco real; como `search_fts` não aparece em nenhum dos dois, gerações futuras
// nunca emitem `DROP` para ela. Os comandos que leem o banco (`push`, `pull`) não fazem
// parte do fluxo deste projeto; se um dia forem usados, o `tablesFilter` abaixo mantém
// `search_fts` e as tabelas internas do FTS5 (`search_fts_*`) fora do alcance deles.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema/index.ts',
  out: './drizzle',
  tablesFilter: ['!search_fts', '!search_fts_*'],
});
