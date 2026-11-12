import { text } from 'drizzle-orm/sqlite-core';
import { coreColumns } from './columns.ts';
import { users } from './users.ts';

/** Colunas padrão do contrato: `id`, `user_id`, `created_at`, `updated_at`, `deleted_at`. */
export function baseColumns() {
  const { id, ...timestamps } = coreColumns();
  return {
    id,
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    ...timestamps,
  };
}
