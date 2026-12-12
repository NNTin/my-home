import { HomeId, Placement, type HomeModel } from '@my-home/shared';
import {
  accept,
  contentOf,
  decide,
  LayoutDecision,
  LayoutEditInput,
  resolveLayout,
  type LayoutProposal,
} from '@my-home/shared/layout';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

export function fakeLayout(
  modelOf: (id: string) => HomeModel | undefined,
  handle: (url: string, init?: RequestInit) => Promise<Response>,
) {
  const layouts = new Map<string, { model: HomeModel; revision: string; managed: boolean }>();
  const proposals = new Map<string, { proposal: LayoutProposal; edits: LayoutEditInput }>();
  const findModel = (home: string) => layouts.get(home)?.model ?? modelOf(home);

  async function applyPlacements(
    homeId: HomeId,
    edits: LayoutEditInput,
    created: Record<string, string>,
  ) {
    for (const edit of edits.placements ?? []) {
      const base = `/api/homes/${homeId}/placements`;
      const url = edit.kind === 'create' ? base : `${base}/${edit.id}`;
      const result = await (edit.kind === 'remove'
        ? handle(`${url}?version=${edit.version}`, { method: 'DELETE' })
        : handle(url, {
            method: edit.kind === 'create' ? 'POST' : 'PATCH',
            body: JSON.stringify(edit.body),
          }));
      if (!result.ok) return result;
      if (edit.kind === 'create') created[edit.id] = Placement.parse(await result.json()).id;
    }
  }

  function listed(url: string) {
    const match = /^\/api\/homes\/([^/]+)\/layout\/proposals(?:\?(.*))?$/.exec(url);
    if (!match?.[1]) return undefined;
    const filter = new URLSearchParams(match[2] ?? '');
    const homeId = decodeURIComponent(match[1]);
    const wanted = (key: string, value: string) => !filter.get(key) || filter.get(key) === value;
    return [...proposals.entries()]
      .filter(([key]) => key.startsWith(`${homeId}/`))
      .map(([, { proposal }]) => proposal)
      .filter(({ status, source }) => wanted('status', status) && wanted('source', source.kind))
      .map(({ id, version, baseRevision, status, source, operations }) => ({
        ...{ id, version, baseRevision, status, source },
        changes: operations.length,
      }));
  }

  function returnToGit(homeId: HomeId) {
    layouts.delete(homeId);
    for (const [key, { proposal, edits }] of proposals)
      if (key.startsWith(`${homeId}/`) && proposal.status === 'pending')
        proposals.set(key, {
          proposal: { ...contentOf(proposal), status: 'rejected', reason: 'returned-to-git' },
          edits,
        });
    const git = modelOf(homeId);
    return git ? json({ model: git, revision: 'seed', managed: false }) : json({}, 404);
  }

  return {
    findModel,
    async request(url: string, method: string, body: unknown) {
      const waiting = method === 'GET' ? listed(url) : undefined;
      if (waiting) return json({ items: waiting });
      const match = /^\/api\/homes\/([^/]+)\/layout(?:\/proposals\/([^/]+)(\/decision)?)?$/.exec(
        url,
      );
      if (!match?.[1]) return;
      const homeId = HomeId.parse(decodeURIComponent(match[1]));
      const model = findModel(homeId);
      if (!model) return json({ message: 'Home not found' }, 404);
      const baseline = layouts.get(homeId) ?? { model, revision: 'seed', managed: false };
      const id = match[2];
      if (!id && method === 'DELETE') return returnToGit(homeId);
      if (!id) return json(baseline);
      const key = `${homeId}/${id}`;
      if (method === 'PUT') {
        const edits = LayoutEditInput.parse(body);
        const resolved = resolveLayout(model, edits.operations);
        if (!resolved.ok)
          return json(
            {
              statusCode: 400,
              error: 'Bad Request',
              message: 'The proposed layout contains invalid changes',
              issues: resolved.issues.map(({ path, message }) => ({ path, message })),
              kind: 'refused',
              reason: 'invalid',
            },
            400,
          );
        const proposal: LayoutProposal = {
          id,
          version: edits.version + 1,
          baseRevision: baseline.revision,
          before: model,
          after: resolved.after,
          affected: [...resolved.affected, ...(edits.placements ?? []).map(({ id }) => id)],
          operations: edits.operations,
          consequences: resolved.consequences,
          source: edits.source,
          status: 'pending',
        };
        proposals.set(key, { proposal, edits });
        return json(proposal);
      }
      const found = proposals.get(key);
      if (!found) return json({ message: 'Proposal not found' }, 404);
      const { proposal, edits } = found;
      if (!match[3]) return json(proposal);
      const decision = LayoutDecision.parse(body);
      const decided = decide(proposal, decision);
      if (decided.kind === 'conflict')
        return json({ statusCode: 409, error: 'Conflict', message: decided.message }, 409);
      if (decided.kind === 'repeated') return json(decided.proposal);
      if (decided.kind === 'reject') {
        proposals.set(key, { proposal: decided.proposal, edits });
        return json(decided.proposal);
      }
      const created: Record<string, string> = {};
      const failed = await applyPlacements(homeId, edits, created);
      if (failed) return failed;
      layouts.set(homeId, {
        model: proposal.after,
        revision: key,
        managed:
          (decision.action === 'accept' && Boolean(decision.manageLayout)) || baseline.managed,
      });
      const next = accept(decided.proposal, key, created);
      proposals.set(key, { proposal: next, edits });
      return json(next);
    },
  };
}
