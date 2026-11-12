import { sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { coreColumns } from './columns.ts';

export const users = sqliteTable('users', {
  ...coreColumns(),
  displayName: text('display_name').notNull(),
  locale: text('locale').notNull().default('pt-BR'),
  timezone: text('timezone').notNull().default('America/Sao_Paulo'),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
