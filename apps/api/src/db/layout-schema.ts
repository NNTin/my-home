import { HomeId, HomeModel } from '@my-home/shared';
import {
  LayoutEditInput,
  LayoutProposalContent,
  LayoutProposalOutcome,
  LayoutProposalStatus,
} from '@my-home/shared/layout';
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

const SnapshotContent = LayoutProposalContent;
const OldLayoutProposal = SnapshotContent.extend({
  status: LayoutProposalStatus,
  acceptedRevision: SnapshotContent.shape.baseRevision.optional(),
  createdPlacements: z.record(z.string(), z.string()).optional(),
});
const OldLayoutProposalWithoutOperations = OldLayoutProposal.omit({
  operations: true,
  consequences: true,
});
export const StoredLayoutSnapshot = z.union([
  SnapshotContent,
  OldLayoutProposal,
  OldLayoutProposalWithoutOperations,
]);
export type StoredLayoutSnapshot = z.infer<typeof StoredLayoutSnapshot>;

const OldPlacementEdits = { placements: z.array(z.unknown()).optional() };
export const StoredLayoutInput = LayoutEditInput.extend(OldPlacementEdits);
export type StoredLayoutInput = z.infer<typeof StoredLayoutInput>;

const OldAccepted = LayoutProposalOutcome.options[1].extend({
  createdPlacements: z.record(z.string(), z.string()),
});
export const StoredLayoutOutcome = z.union([LayoutProposalOutcome, OldAccepted]);
export type StoredLayoutOutcome = z.infer<typeof StoredLayoutOutcome>;

const proposalColumns = columnsOf('userdata.layout_proposals');

export const layoutProposals = userdata.table(
  'layout_proposals',
  {
    homeId: proposalColumns.textOf('home_id', HomeId).notNull(),
    id: text('id').notNull(),
    version: integer('version').notNull(),
    input: proposalColumns.jsonbOf('input', StoredLayoutInput).notNull(),
    snapshot: proposalColumns.jsonbOf('snapshot', StoredLayoutSnapshot).notNull(),
    status: proposalColumns.textOf('status', LayoutProposalStatus),
    outcome: proposalColumns.jsonbOf('outcome', StoredLayoutOutcome),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.homeId, table.id, table.version] })],
);
