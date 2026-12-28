import { launch } from './browser.mjs';
import { open, viewerContext } from './live-pages.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { stateIs, until } from './waits.mjs';

export const AGENT_STATES = ['stand', 'walk', 'leave'];
const SLOT = 8;
const KEEPALIVE_MS = 1000;
const POLL_MS = 100;

export const missingStates = (seen) => AGENT_STATES.filter((state) => !seen.includes(state));

const poseOf = (spot) => ({
  position: { x: spot.at.x, y: spot.elevation, z: spot.at.z },
  yaw: spot.yaw,
  levelId: spot.levelId,
});

const apart = (a, b) => Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z);

export function pickSpots(spots) {
  const [arrive] = spots
    .filter(({ activity }) => activity === 'arrive')
    .sort((a, b) => a.elevation - b.elevation || a.id.localeCompare(b.id));
  if (!arrive) return undefined;
  const onFloor = spots.filter(({ levelId }) => levelId === arrive.levelId);
  const stand = onFloor.find(({ activity, posture }) => activity === 'wait' && posture === 'stand');
  const [desk] = onFloor
    .filter(({ activity }) => activity === 'code')
    .sort((a, b) => apart(b, arrive) - apart(a, arrive));
  return stand && desk ? { arrive, stand, desk } : undefined;
}

function watchStates(entityId) {
  const seen = [];
  window.__agentStates = seen;
  const note = () => {
    const tag = document.querySelector(`.agent-name[data-agent="${entityId}"]`);
    const state = tag ? (tag.dataset.state ?? '') : 'gone';
    if (seen.at(-1) !== state) seen.push(state);
  };
  new MutationObserver(note).observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-state'],
  });
  note();
}

const statesOf = (page) => page.evaluate(() => [...(window.__agentStates ?? [])]);

const stateIn = (page, what, wanted, timeout) =>
  until(page, what, (list) => list.includes(window.__agentStates?.at(-1)), wanted, {
    timeout,
    polling: POLL_MS,
    show: () => (window.__agentStates ?? []).join(' > '),
  });

function leaseWriter(api, homeId, lease) {
  const [entityId] = lease.entityIds;
  const url = `/api/homes/${homeId}/live/leases/${lease.leaseId}`;
  const header = { 'x-live-lease': lease.secret };
  let seq = 0;
  let shown;
  let timer;
  const write = (spot = shown) => {
    shown = spot;
    const agent = { slot: SLOT, role: 'worker', activity: spot.activity, spotId: spot.id };
    return api(
      'PUT',
      url,
      { seq: seq++, poses: [{ entityId, pose: poseOf(spot), agent }] },
      header,
    );
  };
  return {
    entityId,
    write,
    keepAlive: () => {
      timer = setInterval(() => void write().catch(() => {}), KEEPALIVE_MS);
    },
    letExpire: () => clearInterval(timer),
  };
}

async function walkToDesk(page, writer, { stand, desk }) {
  await writer.write(desk);
  await stateIn(page, `the agent to rest at ${desk.id}`, ['walk', 'type'], TIMEOUT.REACTS);
  await stateIs(page, 'nav', 'ready', { timeout: TIMEOUT.SETTLE });
  await writer.write(stand);
  await stateIn(page, `the agent to walk back to ${stand.id}`, ['walk'], TIMEOUT.REACTS);
  await stateIn(page, `the agent to stand at ${stand.id}`, ['stand'], TIMEOUT.SETTLE);
  await writer.write(desk);
  await stateIn(page, `the agent to sit and type at ${desk.id}`, ['type'], TIMEOUT.SETTLE);
}

export async function checkAgents(check, { base, host, token, homeId, api }) {
  const { spots } = await api('GET', `/api/homes/${homeId}/agent-spots`);
  const picked = pickSpots(spots ?? []);
  if (!picked) return check('the home has an arrival, a wait spot and a desk on one floor', false);
  const { arrive, stand } = picked;
  const session = {
    homeId,
    view: 'first',
    mode: 'manual',
    figure: {
      x: arrive.at.x,
      y: arrive.elevation,
      z: arrive.at.z,
      levelId: arrive.levelId,
      yaw: 0,
      pitch: 0,
    },
  };
  const lease = await api('POST', `/api/homes/${homeId}/live/leases`, {
    entities: [{ category: 'agent', source: 'synthetic' }],
  });
  const writer = leaseWriter(api, homeId, lease);
  const browser = await launch();
  try {
    await writer.write(stand);
    writer.keepAlive();
    const { context } = await viewerContext(browser, { host, token, session, writes: [] });
    const page = await open(context, base, homeId, true);
    await page.evaluate(watchStates, writer.entityId);
    await stateIn(page, `the agent to stand at ${stand.id}`, ['stand'], TIMEOUT.APPEARS);
    await walkToDesk(page, writer, picked);
    writer.letExpire();
    await stateIn(page, 'the agent to walk out and be gone', ['gone'], TIMEOUT.SETTLE);
    const seen = await statesOf(page);
    check(
      'a live agent stands, walks to a desk, and walks out through the Reception when gone',
      missingStates(seen).length === 0,
      seen.join(' > '),
    );
  } catch (error) {
    check(
      'a live agent stands, walks to a desk, and walks out',
      false,
      error.message.split('\n')[0],
    );
  } finally {
    writer.letExpire();
    await browser.close().catch(() => {});
  }
}
