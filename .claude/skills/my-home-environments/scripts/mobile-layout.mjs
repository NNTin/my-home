import { answeredInfrastructure } from './infrastructure.mjs';
import { sendsPlacements, withPlacements } from './placements-fake.mjs';
import { SCENE } from './scene.mjs';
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
    trash: null,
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
      edit.kind === 'update'
        ? edit.body
        : { version: edit.version, trash: { removedAt: updatedAt, purgeAt: updatedAt } };
    const { version, ...changes } = patch;
    if (!current || current.trash || current.version !== version) return;
    placements.set(edit.id, { ...current, ...changes, version: version + 1, updatedAt });
  }
  return { placements, created: Object.fromEntries(created) };
}

function listedProposals(proposals, url) {
  if (!/^\/api\/homes\/[^/]+\/layout\/proposals$/.test(url.pathname)) return null;
  const wanted = (key, value) => !url.searchParams.get(key) || url.searchParams.get(key) === value;
  const items = [...proposals.values()]
    .map(({ proposal }) => proposal)
    .filter(({ status, source }) => wanted('status', status) && wanted('source', source.kind))
    .map(({ id, version, baseRevision, status, source, operations, placements }) => ({
      ...{ id, version, baseRevision, status, source },
      changes: operations.length + placements.length,
    }));
  return { items };
}

function layoutResponse(proposals, model, method, id, action, input) {
  if (!id && method === 'GET') return { revision: REVISION, managed: false, model };
  const existing = proposals.get(id);
  if (id && !action && method === 'PUT' && Array.isArray(input?.operations)) {
    if (input.baseRevision !== REVISION || input.version !== (existing?.version ?? 0)) return;
    const edits = input.placements ?? [];
    if (!edits.length && !input.operations.length) return;
    const proposal = {
      id,
      version: input.version + 1,
      baseRevision: REVISION,
      source: input.source,
      status: 'pending',
      before: model,
      after: model,
      affected: edits.map((edit) => edit.id),
      operations: input.operations,
      placements: edits,
      consequences: [],
    };
    proposals.set(id, { version: proposal.version, proposal });
    return proposal;
  }
}

export async function interceptMobileLayout(context, { host, token, blocked }) {
  const proposals = new Map();
  const operations = [];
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
    const result = applyEdits(model.id, placements, pending.proposal.placements);
    if (!result) return;
    placements = result.placements;
    accepted++;
    operations.push(...pending.proposal.operations);
    pending.proposal = {
      ...pending.proposal,
      status: 'accepted',
      acceptedRevision: REVISION,
      createdPlacements: result.created,
    };
    return pending.proposal;
  };
  const answerLayout = ([, , id, action], method, input) => {
    const proposal = layoutResponse(proposals, model, method, id, action, input);
    if (proposal) return proposal;
    return action && method === 'POST' ? decide(id, input) : null;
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
    const waiting = method === 'GET' && listedProposals(proposals, url);
    if (waiting) return json(waiting);
    if (layout && !model && method === 'GET' && !layout[2]) {
      const response = await route.fetch({ url: new URL(layout[1], url).href, headers });
      if (!response.ok()) return route.fulfill({ response });
      model = await response.json();
    }
    const answer = layout && model && answerLayout(layout, method, request.postDataJSON());
    if (answer) return json(answer);
    if (method === 'GET' && sendsPlacements(url.pathname)) {
      const response = await route.fetch({ headers });
      if (!response.ok()) return route.fulfill({ response });
      const shown = (items) =>
        [...items, ...placements.values()].filter((row) => row.trash === null);
      return json(withPlacements(url.pathname, await response.json(), shown));
    }
    if (method === 'GET' || method === 'HEAD') return route.continue({ headers });
    blocked.push(`${method} ${url.pathname}`);
    return route.abort();
  });
  return {
    active: () => [...placements.values()].filter((row) => row.trash === null),
    decisions: () => accepted,
    operations: () => [...operations],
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

export async function comparisonPanes(review) {
  const after = review.getByRole('region', { name: 'After' });
  const before = review.getByRole('region', { name: 'Before' });
  await after.locator(SCENE).first().waitFor({ timeout: TIMEOUT.REACTS });
  const width = await review.evaluate((dialog) => dialog.getBoundingClientRect().width);
  const afterBox = await after.boundingBox();
  const afterAlone = (await before.count()) === 0;
  await review.getByRole('radio', { name: 'Before' }).tap({ timeout: TIMEOUT.REACTS });
  await before.locator(SCENE).first().waitFor({ timeout: TIMEOUT.REACTS });
  const beforeAlone = (await after.count()) === 0;
  await review.getByRole('radio', { name: 'After' }).tap({ timeout: TIMEOUT.REACTS });
  const full = Boolean(afterBox && afterBox.width >= width * 0.9);
  return { ok: afterAlone && beforeAlone && full, afterAlone, beforeAlone, full };
}

const height = async (locator) => (await locator.boundingBox())?.height ?? 0;

async function nudgeDoor(editor) {
  const sheet = editor.getByText('Dimensions and AR import');
  await sheet.tap({ timeout: TIMEOUT.REACTS });
  const feature = editor.getByLabel('Feature');
  const opening = await feature
    .locator('option')
    .evaluateAll((options) => options.map((o) => o.value).find((v) => v.startsWith('openings:')));
  await feature.selectOption(opening);
  await editor
    .getByRole('button', { name: 'Offset from wall start: 1 cm more' })
    .tap({ timeout: TIMEOUT.REACTS });
  return sheet;
}

const noSideways = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

export async function phoneLayoutEdit(page, check, operations) {
  const tap = (locator) => locator.tap({ timeout: TIMEOUT.REACTS });
  await tap(page.getByRole('button', { name: 'Edit layout' }));
  const editor = page.getByRole('dialog', { name: 'Edit layout' });
  await editor.waitFor({ timeout: TIMEOUT.APPEARS });
  const plan = editor.getByLabel('Floor plan editing surface');
  await plan.waitFor({ timeout: TIMEOUT.APPEARS });
  await tap(editor.getByRole('radio', { name: '3D' }));
  const draft = editor.getByRole('region', { name: 'Draft' });
  await draft.waitFor({ timeout: TIMEOUT.REACTS });
  check('a phone shows the plan or the 3D draft, one at a time', (await plan.count()) === 0);
  await tap(editor.getByRole('radio', { name: 'Plan' }));
  const closedPlan = await height(plan);
  await nudgeDoor(editor);
  check(
    'the dimensions sheet lies over the plan instead of squeezing it',
    Math.abs((await height(plan)) - closedPlan) <= 2,
    `${Math.round(closedPlan)} → ${Math.round(await height(plan))} px`,
  );
  await tap(editor.getByRole('button', { name: 'Review changes' }));
  const review = page.getByRole('dialog', { name: 'Review layout changes' });
  await review.getByRole('region', { name: 'After' }).waitFor({ timeout: TIMEOUT.ANSWER });
  await tap(review.getByRole('radio', { name: 'Before' }));
  await review.getByRole('region', { name: 'Before' }).waitFor({ timeout: TIMEOUT.REACTS });
  check('review shows Before and After one at a time on a phone', await noSideways(page));
  const viewport = page.viewportSize();
  const beforeHeight = await height(review.getByRole('region', { name: 'Before' }));
  check(
    'in portrait the review keeps a third of the screen for the view',
    beforeHeight >= viewport.height / 3,
    `${Math.round(beforeHeight)} of ${viewport.height} px`,
  );
  const manage = 'Save layout revisions in the app for this home';
  await tap(review.getByText(manage));
  check(
    'tapping its label ticks the save-revisions box',
    await review.getByRole('checkbox', { name: manage }).isChecked(),
  );
  await tap(review.getByRole('button', { name: 'Accept changes' }));
  await review.waitFor({ state: 'detached', timeout: TIMEOUT.ANSWER });
  const accepted = operations().at(-1);
  check(
    'a door offset edited on a phone is accepted as one operation',
    accepted?.kind === 'setOpening' && accepted.offset !== undefined,
    JSON.stringify(accepted),
  );
}

export async function phoneLandscapeLayout(page, check, shot) {
  await page.screenshot({ path: shot, timeout: TIMEOUT.SHOT });
  const tap = (locator) => locator.tap({ timeout: TIMEOUT.REACTS });
  const { width, height: tall } = page.viewportSize();
  const editing = (checked) =>
    page
      .getByRole('switch', { name: 'Edit', exact: true, checked })
      .waitFor({ timeout: TIMEOUT.REACTS });
  const edit = page.getByRole('switch', { name: 'Edit', exact: true });
  await tap(edit);
  await editing(true);
  await tap(page.getByRole('button', { name: 'Edit layout' }));
  const editor = page.getByRole('dialog', { name: 'Edit layout' });
  const plan = editor.getByLabel('Floor plan editing surface');
  await plan.waitFor({ timeout: TIMEOUT.APPEARS });
  const planBox = await plan.boundingBox();
  const actions = await editor.getByRole('button', { name: 'Review changes' }).boundingBox();
  check(
    'held across, the plan has most of the width and the actions sit beside it',
    Boolean(planBox && actions) &&
      planBox.width >= width * 0.55 &&
      planBox.height >= tall * 0.5 &&
      actions.x >= planBox.x + planBox.width,
    `plan ${Math.round(planBox?.width ?? 0)}×${Math.round(planBox?.height ?? 0)} px`,
  );
  const sheet = await nudgeDoor(editor);
  check(
    'held across, the dimensions sheet leaves the plan its size',
    Math.abs((await height(plan)) - planBox.height) <= 2,
  );
  await tap(sheet);
  await tap(editor.getByRole('button', { name: 'Review changes' }));
  const review = page.getByRole('dialog', { name: 'Review layout changes' });
  const shown = {};
  for (const name of ['After', 'Before']) {
    if (name === 'Before') await tap(review.getByRole('radio', { name }));
    const region = review.getByRole('region', { name });
    await region.locator(SCENE).first().waitFor({ timeout: TIMEOUT.ANSWER });
    shown[name] = Math.round(await height(region));
  }
  check(
    'held across, the review shows Before and After at full height',
    shown.After >= tall * 0.6 && shown.Before >= tall * 0.6 && (await noSideways(page)),
    `After ${shown.After}, Before ${shown.Before} of ${tall} px`,
  );
  await tap(review.getByRole('button', { name: 'Continue editing' }));
  await tap(editor.getByRole('button', { name: 'Undo last layout change' }));
  await tap(editor.getByRole('button', { name: 'Close the layout editor' }));
  await editor.waitFor({ state: 'detached', timeout: TIMEOUT.ANSWER });
  await tap(edit);
  await editing(false);
}
