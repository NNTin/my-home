import { readTally } from './gl-tally.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled } from './waits.mjs';

const DEVICE = 'desktop';

async function selectCamera(page) {
  const tools = page.getByRole('button', { name: 'Tools', exact: true });
  if ((await tools.count()) > 0) await tools.click();
  const camera = page.locator('.tools-cameras button').first();
  if ((await camera.count()) === 0) return false;
  await camera.click();
  return true;
}

export async function cameraBudgets({ page, requests }, { check, counted }) {
  await settled(page, { tier: 'fast' });
  const before = await page.evaluate(readTally);
  const asked = requests.count;
  const there = await selectCamera(page);
  check(`on a ${DEVICE}: the home has a camera to turn`, there);
  if (!there) return;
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
