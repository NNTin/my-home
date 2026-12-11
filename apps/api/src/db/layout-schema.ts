import { HomeId, HomeModel } from '@my-home/shared';
import { LayoutEditInput, LayoutProposal } from '@my-home/shared/layout';
import { integer, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { columnsOf } from './columns';
import { userdata } from './userdata-schema';

const headColumns = columnsOf('userdata.layout_heads');

export const layoutHeads = userdata.table('layout_heads', {
  homeId: headColumns.textOf('home_id', HomeId).primaryKey(),
  revision: text('revision').notNull(),
  model: headColumns.jsonbOf('model', HomeModel).notNull(),
});

export const LegacyLayoutProposal = LayoutProposal.omit({ operations: true, consequences: true });
const StoredLayoutProposal = z.union([LayoutProposal, LegacyLayoutProposal]);

const proposalColumns = columnsOf('userdata.layout_proposals');

export const layoutProposals = userdata.table(
  'layout_proposals',
  {
    homeId: proposalColumns.textOf('home_id', HomeId).notNull(),
    id: text('id').notNull(),
    version: integer('version').notNull(),
    input: proposalColumns.jsonbOf('input', LayoutEditInput).notNull(),
    snapshot: proposalColumns.jsonbOf('snapshot', StoredLayoutProposal).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.homeId, table.id, table.version] })],
);
