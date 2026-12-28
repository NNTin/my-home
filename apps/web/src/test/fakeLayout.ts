import { HomeId, type HomeModel } from '@my-home/shared';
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

export function fakeLayout(modelOf: (id: string) => HomeModel | undefined) {
  const layouts = new Map<string, { model: HomeModel; revision: string; managed: boolean }>();
  const proposals = new Map<string, LayoutProposal>();
  const findModel = (home: string) => layouts.get(home)?.model ?? modelOf(home);

  function listed(url: string) {
    const match = /^\/api\/homes\/([^/]+)\/layout\/proposals(?:\?(.*))?$/.exec(url);
    if (!match?.[1]) return undefined;
    const filter = new URLSearchParams(match[2] ?? '');
    const homeId = decodeURIComponent(match[1]);
    const wanted = (key: string, value: string) => !filter.get(key) || filter.get(key) === value;
    return [...proposals.entries()]
      .filter(([key]) => key.startsWith(`${homeId}/`))
      .map(([, proposal]) => proposal)
      .filter(({ status, source }) => wanted('status', status) && wanted('source', source.kind))
      .map(({ id, version, baseRevision, status, source, operations }) => ({
        ...{ id, version, baseRevision, status, source },
        changes: operations.length,
      }));
  }

  function returnToGit(homeId: HomeId) {
    layouts.delete(homeId);
    for (const [key, proposal] of proposals)
      if (key.startsWith(`${homeId}/`) && proposal.status === 'pending')
        proposals.set(key, {
          ...contentOf(proposal),
          status: 'rejected',
          reason: 'returned-to-git',
        });
    const git = modelOf(homeId);
    return git ? json({ model: git, revision: 'seed', managed: false }) : json({}, 404);
  }

  return {
    findModel,
    request(url: string, method: string, body: unknown) {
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
          affected: resolved.affected,
          operations: edits.operations,
          consequences: resolved.consequences,
          source: edits.source,
          status: 'pending',
        };
        proposals.set(key, proposal);
        return json(proposal);
      }
      const proposal = proposals.get(key);
      if (!proposal) return json({ message: 'Proposal not found' }, 404);
      if (!match[3]) return json(proposal);
      const decision = LayoutDecision.parse(body);
      const decided = decide(proposal, decision);
      if (decided.kind === 'conflict')
        return json({ statusCode: 409, error: 'Conflict', message: decided.message }, 409);
      if (decided.kind === 'repeated') return json(decided.proposal);
      if (decided.kind === 'reject') {
        proposals.set(key, decided.proposal);
        return json(decided.proposal);
      }
      layouts.set(homeId, {
        model: proposal.after,
        revision: key,
        managed:
          (decision.action === 'accept' && Boolean(decision.manageLayout)) || baseline.managed,
      });
      const next = accept(decided.proposal, key);
      proposals.set(key, next);
      return json(next);
    },
  };
}
