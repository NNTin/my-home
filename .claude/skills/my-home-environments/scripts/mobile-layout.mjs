import { answeredInfrastructure } from './infrastructure.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { saved } from './waits.mjs';

const REVISION = 'mobile-smoke-layout';

function createPlacement(homeId, index, body) {
  const at = new Date().toISOString();
  return {
    id: `mobile-smoke-${index}`,
    homeId,
    name: body.name ?? `Mobile smoke · ${index}`,
    typeId: body.typeId,
    levelId: body.levelId,
    roomId: null,
    position: body.position,
    rotationY: body.rotationY ?? 0,
    mounting: body.mounting ?? 'floor',
    elevation: body.elevation ?? 0,
    params: body.params ?? {},
    version: 1,
    createdAt: at,
    updatedAt: at,
    removedAt: null,
    purgeAt: null,
  };
}

function applyEdits(homeId, previous, edits) {
  const placements = new Map(previous);
  const created = [];
  for (const edit of edits) {
    if (edit.kind === 'create') {
      const row = createPlacement(homeId, placements.size + 1, edit.body);
      placements.set(row.id, row);
      created.push([edit.id, row.id]);
      continue;
    }
    const current = placements.get(edit.id);
    const updatedAt = new Date().toISOString();
    const patch =
      edit.kind === 'update' ? edit.body : { version: edit.version, removedAt: updatedAt };
    const { version, ...changes } = patch;
    if (!current || current.removedAt || current.version !== version) return;
    placements.set(edit.id, { ...current, ...changes, version: version + 1, updatedAt });
  }
  return { placements, created: Object.fromEntries(created) };
}

function layoutResponse(proposals, model, method, id, action, input) {
  if (!id && method === 'GET') return { revision: REVISION, managed: false, model };
  const existing = proposals.get(id);
  if (id && !action && method === 'PUT' && Array.isArray(input?.operations)) {
    if (input.baseRevision !== REVISION || input.version !== (existing?.version ?? 0)) return;
    const edits = input.placements ?? [];
    if (!edits.length || input.operations.length) return;
    const proposal = {
      id,
      version: input.version + 1,
      baseRevision: REVISION,
      source: input.source,
      status: 'pending',
      before: model,
      after: model,
      affected: edits.map((edit) => edit.id),
      operations: [],
      consequences: [],
    };
    proposals.set(id, { version: proposal.version, proposal, edits });
    return proposal;
  }
}

export async function interceptMobileLayout(context, { host, token, blocked }) {
  const proposals = new Map();
  let model;
  let placements = new Map();
  let accepted = 0;
  const decide = (id, input) => {
    const pending = proposals.get(id);
    if (
      !pending ||
      pending.proposal.status !== 'pending' ||
      pending.version !== input?.version ||
      input.action !== 'accept'
    )
      return;
    const result = applyEdits(model.id, placements, pending.edits);
    if (!result) return;
    placements = result.placements;
    accepted++;
    pending.proposal = {
      ...pending.proposal,
      status: 'accepted',
      acceptedRevision: REVISION,
      createdPlacements: result.created,
    };
    return pending.proposal;
  };
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.host !== host) return route.continue();
    if (answeredInfrastructure(route, host)) return;
    const method = request.method();
    const headers = { ...request.headers(), authorization: `Bearer ${token}` };
    const json = (body, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    const layout = /^(\/api\/homes\/[^/]+)\/layout(?:\/proposals\/([^/]+)(\/decision)?)?$/.exec(
      url.pathname,
    );
    if (layout && !model && method === 'GET' && !layout[2]) {
      const response = await route.fetch({ url: new URL(layout[1], url).href, headers });
      if (!response.ok()) return route.fulfill({ response });
      model = await response.json();
    }
    if (layout && model) {
      const [, , id, action] = layout;
      const input = request.postDataJSON();
      const proposal = layoutResponse(proposals, model, method, id, action, input);
      if (proposal) return json(proposal);
      if (action && method === 'POST') {
        const decided = decide(id, input);
        if (decided) return json(decided);
      }
    }
    if (method === 'GET' && /^\/api\/homes\/[^/]+\/placements$/.test(url.pathname)) {
      const response = await route.fetch({ headers });
      if (!response.ok()) return route.fulfill({ response });
      const { items } = await response.json();
      return json({
        items: [...items, ...placements.values()].filter((row) => row.removedAt === null),
      });
    }
    if (method === 'GET' || method === 'HEAD') return route.continue({ headers });
    blocked.push(`${method} ${url.pathname}`);
    return route.abort();
  });
  return {
    active: () => [...placements.values()].filter((row) => row.removedAt === null),
    decisions: () => accepted,
  };
}

export async function acceptPlacementDraft(page, inspect) {
  await page
    .getByRole('button', { name: 'Review unsaved changes' })
    .tap({ timeout: TIMEOUT.REACTS });
  const review = page.getByRole('dialog', { name: 'Review layout changes' });
  await review.waitFor({ timeout: TIMEOUT.APPEARS });
  if (inspect) await inspect(review);
  await review.getByRole('button', { name: 'Accept changes' }).tap({ timeout: TIMEOUT.ANSWER });
  await review.waitFor({ state: 'detached', timeout: TIMEOUT.ANSWER });
  await saved(page);
}

export async function comparisonBounds(review) {
  const canvases = review.locator('.layout-comparison .layout-scene canvas');
  await canvases.first().waitFor({ timeout: TIMEOUT.REACTS });
  await canvases.nth(1).waitFor({ timeout: TIMEOUT.REACTS });
  return canvases.evaluateAll((elements) =>
    elements.map((canvas) => {
      const { left, right, top, width, height } = canvas.getBoundingClientRect();
      return { left, right, top, width, height };
    }),
  );
}
