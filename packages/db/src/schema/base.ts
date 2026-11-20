import { text } from 'drizzle-orm/sqlite-core';
import { coreColumns } from './columns.ts';
import { users } from './users.ts';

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
