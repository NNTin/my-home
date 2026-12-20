import { createHash, randomUUID } from 'node:crypto';
import {
  HomeModel,
  seedGeometryIssues,
  describeGeometryIssue,
  type HomeId,
  type PlacementEdit,
} from '@my-home/shared';
import {
  accept,
  decide,
  outcomeOf,
  ProposalSource,
  resolveLayout,
  type LayoutProposal,
  type LayoutProposalContent,
  type LayoutProposalOutcome,
  type LayoutProposalStatus,
  type PendingProposal,
  type LayoutBaseline,
  type LayoutConsequence,
  type LayoutDecision,
  type LayoutEditInput,
} from '@my-home/shared/layout';
import { and, desc, eq, sql, type SQL } from 'drizzle-orm';
import type { ResolvedActor } from '../core/actor';
import { conflict, found, refused } from '../core/errors';
import { atomically, insertIfAbsent, lockRows, type TxOf } from '../write';
import { sameJson } from './history';
import { writeHomeProjection } from './homes';
import { layoutHeads, layoutProposals, type StoredLayoutSnapshot } from './layout-schema';
import { placementStore } from './placements';
import { exportSeed } from './seed-sync';
import { homes } from './schema';
import type { Db } from './types';

type LayoutProposalFilter = {
  status?: LayoutProposalStatus | undefined;
  source?: LayoutProposal['source']['kind'] | undefined;
};

const onHome = (homeId: HomeId) => eq(homes.id, homeId);
const key = (homeId: HomeId, id: string) =>
  and(eq(layoutProposals.homeId, homeId), eq(layoutProposals.id, id));

async function revisionOf(db: Db, homeId: HomeId, model: HomeModel): Promise<LayoutBaseline> {
  const [managed] = await db.select().from(layoutHeads).where(eq(layoutHeads.homeId, homeId));
  if (managed) return { managed: true, model: managed.model, revision: managed.revision };
  const revision = createHash('sha256').update(JSON.stringify(model)).digest('hex');
  return { managed: false, model, revision };
}

async function current(db: Db, homeId: HomeId, lock: boolean) {
  const rows = lock
    ? await lockRows(db, homes, onHome(homeId))
    : await db.select().from(homes).where(onHome(homeId));
  return revisionOf(db, homeId, found(rows[0], 'Home', homeId).model);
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

function legacyOutcome(snapshot: StoredLayoutSnapshot): LayoutProposalOutcome {
  if (!('status' in snapshot)) return { status: 'pending' };
  if (snapshot.status === 'accepted')
    return {
      status: 'accepted',
      acceptedRevision: snapshot.acceptedRevision ?? snapshot.baseRevision,
      createdPlacements: snapshot.createdPlacements ?? {},
    };
  if (snapshot.status === 'pending' && 'operations' in snapshot) return { status: 'pending' };
  return { status: 'rejected', reason: 'owner' };
}

function snapshotOf(content: LayoutProposalContent | StoredLayoutSnapshot) {
  const { id, version, baseRevision, before, after, affected, source } = content;
  const { operations, consequences } =
    'operations' in content ? content : { operations: [], consequences: [] };
  return { id, version, baseRevision, before, after, affected, operations, consequences, source };
}

type StoredRow = {
  input: LayoutEditInput;
  snapshot: StoredLayoutSnapshot;
  outcome: LayoutProposalOutcome | null;
};

const readProposal = ({ input, snapshot, outcome }: StoredRow): LayoutProposal => ({
  ...snapshotOf(snapshot),
  placements: input.placements ?? [],
  ...(outcome ?? legacyOutcome(snapshot)),
});

const latestOf = (
  homeId: HomeId,
): SQL => sql`(${layoutProposals.id}, ${layoutProposals.version}) in (
  select distinct on (id) id, version from ${layoutProposals}
  where home_id = ${homeId}
  order by id, version desc)`;

const statusOf = (): SQL<LayoutProposalStatus> => {
  const { snapshot, status } = layoutProposals;
  return sql<LayoutProposalStatus>`coalesce(${status}, case
    when ${snapshot} -> 'operations' is null and ${snapshot} ->> 'status' <> 'accepted' then 'rejected'
    else ${snapshot} ->> 'status' end)`;
};

function resolvedLayout(model: HomeModel, input: LayoutEditInput) {
  const resolved = resolveLayout(model, input.operations);
  const placements = input.placements ?? [];
  const issues = resolved.ok
    ? []
    : resolved.issues.map(({ operation, path, message }) => ({
        path,
        message: operation === null ? message : `Operation ${operation + 1}: ${message}`,
      }));
  if (new Set(placements.map(({ id }) => id)).size !== placements.length)
    issues.push({ path: 'placements', message: 'A placement can only appear once in a proposal' });
  if (!resolved.ok || issues.length)
    throw refused('invalid', 'The proposed layout contains invalid changes', issues);
  if (!resolved.affected.length && !placements.length)
    throw refused('invalid', 'The proposal contains no changes');
  return resolved;
}

async function furnitureConsequences(tx: TxOf<Db>, before: HomeModel, after: HomeModel) {
  if (sameJson(before, after)) return [];
  const seed = await exportSeed(tx, before);
  const key = (issue: { pieceId: string; rule: string }) => `${issue.pieceId}:${issue.rule}`;
  const known = new Set(seedGeometryIssues(seed, before).map(key));
  return seedGeometryIssues(seed, after)
    .filter((issue) => issue.severity === 'error' && !known.has(key(issue)))
    .map((issue): LayoutConsequence => ({
      operation: 0,
      feature: 'placement',
      id: issue.pieceId,
      effect: 'check',
      message: describeGeometryIssue(issue),
    }));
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
  edits: readonly PlacementEdit[],
  actor: ResolvedActor,
  retentionDays: number,
) {
  const store = placementStore(tx, { retentionDays });
  const created: [string, string][] = [];
  for (const edit of edits) {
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
  const accepted = async (
    tx: TxOf<Db>,
    saved: LayoutBaseline,
    proposal: PendingProposal,
    {
      homeId,
      manageLayout,
      actor,
    }: { homeId: HomeId; manageLayout: boolean; actor: ResolvedActor },
  ) => {
    const changesGeometry = ensureAcceptable(saved, proposal, manageLayout);
    const revision = changesGeometry ? await writeLayout(tx, proposal.after) : saved.revision;
    const created = await applyPlacements(tx, homeId, proposal.placements, actor, retentionDays);
    return accept(proposal, revision, Object.fromEntries(created));
  };
  return {
    baseline: (homeId: HomeId) => current(db, homeId, false),
    async list(homeId: HomeId, { source, status }: LayoutProposalFilter) {
      const saved = await current(db, homeId, false);
      const snapshot = layoutProposals.snapshot;
      const latest = db
        .selectDistinctOn([layoutProposals.id], {
          id: layoutProposals.id,
          version: layoutProposals.version,
          status: statusOf().as('status'),
          baseRevision: sql<string>`${snapshot} ->> 'baseRevision'`.as('base_revision'),
          source: sql<unknown>`${snapshot} -> 'source'`.as('source'),
          kind: sql<string>`${snapshot} -> 'source' ->> 'kind'`.as('kind'),
          changes: sql<number>`coalesce(jsonb_array_length(${snapshot} -> 'operations'), 0)
            + coalesce(jsonb_array_length(${layoutProposals.input} -> 'placements'), 0)`.as(
            'changes',
          ),
        })
        .from(layoutProposals)
        .where(eq(layoutProposals.homeId, homeId))
        .orderBy(layoutProposals.id, desc(layoutProposals.version))
        .as('latest');
      const rows = await db
        .select()
        .from(latest)
        .where(
          and(
            eq(latest.baseRevision, saved.revision),
            status ? eq(latest.status, status) : undefined,
            source ? eq(latest.kind, source) : undefined,
          ),
        );
      return rows.map((row) => ({
        id: row.id,
        version: row.version,
        baseRevision: row.baseRevision,
        status: row.status,
        source: ProposalSource.parse(row.source),
        changes: Number(row.changes),
      }));
    },
    returnToGit(homeId: HomeId, git: HomeModel) {
      return atomically(db, async (tx) => {
        await current(tx, homeId, true);
        await tx.delete(layoutHeads).where(eq(layoutHeads.homeId, homeId));
        await writeHomeProjection(tx, git, true);
        await tx
          .update(layoutProposals)
          .set({ status: 'rejected', outcome: { status: 'rejected', reason: 'returned-to-git' } })
          .where(
            and(
              eq(layoutProposals.homeId, homeId),
              latestOf(homeId),
              sql`${statusOf()} = 'pending'`,
            ),
          );
        return current(tx, homeId, false);
      });
    },
    async read(homeId: HomeId, id: string, version?: number) {
      return readProposal(found(await versionOf(db, homeId, id, version), 'Layout proposal', id));
    },
    put(homeId: HomeId, id: string, input: LayoutEditInput) {
      return atomically(db, async (tx) => {
        const saved = await current(tx, homeId, true);
        const previous = await versionOf(tx, homeId, id);
        if (previous && sameJson(previous.input, input)) return readProposal(previous);
        if ((previous?.version ?? 0) !== input.version) throw staleVersion(previous?.version ?? 0);
        if (previous && readProposal(previous).status !== 'pending')
          throw staleVersion(previous.version);
        if (input.baseRevision !== saved.revision) throw staleBase();
        if (
          previous?.input.baseRevision !== undefined &&
          previous.input.baseRevision !== input.baseRevision
        )
          throw pinnedBase();
        const resolved = resolvedLayout(saved.model, input);
        const consequences = [
          ...resolved.consequences,
          ...(await furnitureConsequences(tx, saved.model, resolved.after)),
        ];
        const proposal: LayoutProposal = {
          status: 'pending',
          id,
          version: input.version + 1,
          baseRevision: saved.revision,
          before: saved.model,
          after: resolved.after,
          affected: [
            ...resolved.affected,
            ...(input.placements ?? []).map(({ id: placementId }) => placementId),
          ],
          operations: input.operations,
          placements: input.placements ?? [],
          consequences,
          source: input.source,
        };
        await tx.insert(layoutProposals).values({
          homeId,
          id,
          version: proposal.version,
          input,
          snapshot: snapshotOf(proposal),
          status: 'pending',
          outcome: { status: 'pending' },
        });
        return proposal;
      });
    },
    decide(homeId: HomeId, id: string, decision: LayoutDecision, actor: ResolvedActor) {
      return atomically(db, async (tx) => {
        const saved = await current(tx, homeId, true);
        const row = found(await versionOf(tx, homeId, id), 'Layout proposal', id);
        if (row.version !== decision.version) throw staleVersion(row.version);
        const decided = decide(readProposal(row), decision);
        if (decided.kind === 'repeated') return decided.proposal;
        if (decided.kind === 'conflict') throw conflict(decided.message);
        const next =
          decided.kind === 'reject'
            ? decided.proposal
            : await accepted(tx, saved, decided.proposal, {
                homeId,
                manageLayout: decision.action === 'accept' && (decision.manageLayout ?? false),
                actor,
              });
        await tx
          .update(layoutProposals)
          .set({ status: next.status, outcome: outcomeOf(next) })
          .where(and(key(homeId, id), eq(layoutProposals.version, row.version)));
        return next;
      });
    },
  };
}
