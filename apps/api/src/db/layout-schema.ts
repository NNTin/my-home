import type { HomeId, HomeModel } from '@my-home/shared';
import type { LayoutEditInput, LayoutProposal } from '@my-home/shared/layout';
import { integer, jsonb, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { userdata } from './userdata-schema';

export const layoutHeads = userdata.table('layout_heads', {
  homeId: text('home_id').$type<HomeId>().primaryKey(),
  revision: text('revision').notNull(),
  model: jsonb('model').$type<HomeModel>().notNull(),
});

export const layoutProposals = userdata.table(
  'layout_proposals',
  {
    homeId: text('home_id').$type<HomeId>().notNull(),
    id: text('id').notNull(),
    version: integer('version').notNull(),
    input: jsonb('input').$type<LayoutEditInput>().notNull(),
    snapshot: jsonb('snapshot').$type<LayoutProposal>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.homeId, table.id, table.version] })],
);
