import { createHash, randomUUID } from 'node:crypto';
import { HomeModel, type HomeId } from '@my-home/shared';
import {
  LayoutProposal,
  type LayoutBaseline,
  type LayoutDecision,
  type LayoutEditInput,
} from '@my-home/shared';
import { and, desc, eq } from 'drizzle-orm';
import type { ResolvedActor } from '../core/actor';
import { conflict, found, refused } from '../core/errors';
import { atomically, insertIfAbsent, lockRows, type TxOf } from '../write';
import { sameJson } from './history';
import { writeHomeProjection } from './homes';
import { layoutHeads, layoutProposals } from './layout-schema';
import { checkedLayout } from './layout-validation';
import { placementStore } from './placements';
import { homes } from './schema';
import type { Db } from './types';

const onHome = (homeId: HomeId) => eq(homes.id, homeId);
const key = (homeId: HomeId, id: string) =>
  and(eq(layoutProposals.homeId, homeId), eq(layoutProposals.id, id));

async function revisionOf(db: Db, homeId: HomeId, model: HomeModel): Promise<LayoutBaseline> {
  const [managed] = await db.select().from(layoutHeads).where(eq(layoutHeads.homeId, homeId));
  if (managed)
    return { managed: true, model: HomeModel.parse(managed.model), revision: managed.revision };
  const revision = createHash('sha256').update(JSON.stringify(model)).digest('hex');
  return { managed: false, model, revision };
}

async function current(db: Db, homeId: HomeId, lock: boolean) {
  const rows = lock
    ? await lockRows(db, homes, onHome(homeId))
    : await db.select().from(homes).where(onHome(homeId));
  return revisionOf(db, homeId, HomeModel.parse(found(rows[0], 'Home', homeId).model));
}

async function versionOf(db: Db, homeId: HomeId, id: string, version?: number) {
  const [row] = await db
    .select()
    .from(layoutProposals)
    .where(
      version === undefined
        ? key(homeId, id)
        : and(key(homeId, id), eq(layoutProposals.version, version)),
    )
    .orderBy(desc(layoutProposals.version))
    .limit(1);
  return row;
}

const staleVersion = (version: number) =>
  conflict('The proposal has changed. Load the latest version before reviewing it.', {
    currentVersion: version,
    conflicts: ['proposal'],
  });
const pinnedBase = () =>
  conflict('This proposal is pinned to an older saved layout. Start a new proposal against it.', {
    conflicts: ['proposalBase'],
  });
const staleBase = () =>
  conflict('The saved layout has changed. Refresh the comparison against the latest layout.', {
    conflicts: ['baseRevision'],
  });

async function writeLayout(tx: TxOf<Db>, model: HomeModel) {
  const revision = randomUUID();
  const inserted = await insertIfAbsent(tx, layoutHeads, { homeId: model.id, model, revision });
  if (!inserted.length)
    await tx.update(layoutHeads).set({ model, revision }).where(eq(layoutHeads.homeId, model.id));
  await writeHomeProjection(tx, model, true);
  return revision;
}

async function applyPlacements(
  tx: TxOf<Db>,
  homeId: HomeId,
  input: LayoutEditInput,
  actor: ResolvedActor,
  retentionDays: number,
) {
  const store = placementStore(tx, { retentionDays });
  const created: [string, string][] = [];
  for (const edit of input.placements ?? []) {
    if (edit.kind === 'create')
      created.push([edit.id, (await store.create(homeId, edit.body, actor)).id]);
    if (edit.kind === 'update') await store.update(homeId, edit.id, edit.body, actor);
    if (edit.kind === 'remove') await store.setRemoved(homeId, edit.id, true, actor, edit.version);
  }
  return created;
}

function ensureAcceptable(saved: LayoutBaseline, proposal: LayoutProposal, manageLayout: boolean) {
  if (proposal.baseRevision !== saved.revision) throw staleBase();
  if (proposal.source.kind === 'ar' && proposal.source.alignment !== 'verified')
    throw refused('unfit', 'Confirm the scan alignment before accepting this proposal');
  const changesGeometry = !sameJson(proposal.before, proposal.after);
  if (changesGeometry && !saved.managed && !manageLayout)
    throw conflict('Confirm database-managed layout editing for this home', {
      conflicts: ['manageLayout'],
    });
  return changesGeometry;
}

export function layoutStore(db: Db, retentionDays: number) {
  return {
    baseline: (homeId: HomeId) => current(db, homeId, false),
    async read(homeId: HomeId, id: string, version?: number) {
      return LayoutProposal.parse(
        found(await versionOf(db, homeId, id, version), 'Layout proposal', id).snapshot,
      );
    },
    put(homeId: HomeId, id: string, input: LayoutEditInput) {
      return atomically(db, async (tx) => {
        const saved = await current(tx, homeId, true);
        const previous = await versionOf(tx, homeId, id);
        if (previous && sameJson(previous.input, input))
          return LayoutProposal.parse(previous.snapshot);
        if ((previous?.version ?? 0) !== input.version) throw staleVersion(previous?.version ?? 0);
        if (previous && previous.snapshot.status !== 'pending')
          throw staleVersion(previous.version);
        if (input.baseRevision !== saved.revision) throw staleBase();
        if (
          previous?.input.baseRevision !== undefined &&
          previous.input.baseRevision !== input.baseRevision
        )
          throw pinnedBase();
        const { after, affected } = checkedLayout(saved.model, input);
        if (!affected.length) throw refused('invalid', 'The proposal contains no changes');
        const proposal: LayoutProposal = {
          id,
          version: input.version + 1,
          baseRevision: saved.revision,
          before: saved.model,
          after,
          affected,
          source: input.source,
          status: 'pending',
        };
        await tx.insert(layoutProposals).values({
          homeId,
          id,
          version: proposal.version,
          input,
          snapshot: proposal,
        });
        return proposal;
      });
    },
    decide(homeId: HomeId, id: string, decision: LayoutDecision, actor: ResolvedActor) {
      return atomically(db, async (tx) => {
        const saved = await current(tx, homeId, true);
        const row = found(await versionOf(tx, homeId, id), 'Layout proposal', id);
        if (row.version !== decision.version) throw staleVersion(row.version);
        const proposal = LayoutProposal.parse(row.snapshot);
        const status = decision.action === 'accept' ? 'accepted' : 'rejected';
        if (proposal.status === status) return proposal;
        if (proposal.status !== 'pending')
          throw conflict('This proposal has already been reviewed');

        if (decision.action === 'accept') {
          const changesGeometry = ensureAcceptable(saved, proposal, decision.manageLayout ?? false);
          proposal.acceptedRevision = changesGeometry
            ? await writeLayout(tx, proposal.after)
            : saved.revision;
          const created = await applyPlacements(tx, homeId, row.input, actor, retentionDays);
          if (created.length) proposal.createdPlacements = Object.fromEntries(created);
        }
        proposal.status = status;
        await tx
          .update(layoutProposals)
          .set({ snapshot: proposal })
          .where(and(key(homeId, id), eq(layoutProposals.version, row.version)));
        return proposal;
      });
    },
  };
}
