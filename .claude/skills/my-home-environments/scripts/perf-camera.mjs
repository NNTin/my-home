import { readTally } from './gl-tally.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled } from './waits.mjs';

const DEVICE = 'desktop';
const TOOLS_FETCHES = ['/api/access/status', '/downloads/android/release.json'];

async function openTools(page, requests, loading) {
  const tools = page.getByRole('button', { name: 'Tools', exact: true });
  if ((await tools.count()) === 0) return;
  const asked = requests.count;
  const answered = TOOLS_FETCHES.map((path) =>
    page.waitForResponse((response) => new URL(response.url()).pathname === path, {
      timeout: TIMEOUT.APPEARS,
    }),
  );
  await tools.click();
  await Promise.all(answered);
  await loading();
  return requests.count - asked;
}

export async function cameraBudgets({ page, requests, loading }, { check, counted }) {
  await settled(page, { tier: 'fast' });
  const tools = await openTools(page, requests, loading);
  if (tools !== undefined) counted(DEVICE, 'requests made by opening the tools menu', tools);
  const camera = page.locator('.tools-cameras button').first();
  const there = (await camera.count()) > 0;
  check(`on a ${DEVICE}: the home has a camera to turn`, there);
  if (!there) return;
  const before = await page.evaluate(readTally);
  const asked = requests.count;
  await camera.click();
  const pan = page.getByRole('button', { name: 'Pan right', exact: true });
  await pan.waitFor({ timeout: TIMEOUT.APPEARS });
  await pan.click();
  await pan.click();
  await settled(page, { tier: 'fast' });
  const after = await page.evaluate(readTally);
  counted(DEVICE, 'programs linked by turning a camera', after.links - before.links);
  for (const name of after.linked.slice(before.linked.length)) console.log(`      linked: ${name}`);
  counted(DEVICE, 'requests made by turning a camera', requests.count - asked);
  await page.keyboard.press('Escape');
  await settled(page, { tier: 'fast' });
}
