import { HomeId, HomeModel } from '@my-home/shared';
import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { columnsOf } from './columns';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

const homeColumns = columnsOf('public.homes');

export const homes = pgTable('homes', {
  id: homeColumns.textOf('id', HomeId).primaryKey(),
  name: text('name').notNull(),
  schemaVersion: integer('schema_version').notNull(),
  model: homeColumns.jsonbOf('model', HomeModel).notNull(),
  ...timestamps,
});

export type HomeRow = typeof homes.$inferSelect;
