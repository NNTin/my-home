import { readTally } from './gl-tally.mjs';
import { TIMEOUT } from './timeouts.mjs';
import { settled, WALK_HUD } from './waits.mjs';

export const FIRST_USES = [
  'programs linked by switching a section on',
  'programs linked by selecting a piece',
  'programs linked by starting a walk',
];

const press = (device, locator) => (device === 'phone' ? locator.tap() : locator.click());

async function linkedBy(device, { page, counted, settle }, name, act) {
  await settle(page, { tier: 'fast' });
  const before = await page.evaluate(readTally);
  const done = await act();
  if (!done) return false;
  await settle(page, { tier: 'fast' });
  const after = await page.evaluate(readTally);
  counted(device, name, after.links - before.links);
  for (const program of after.linked.slice(before.linked.length))
    console.log(`      linked: ${program}`);
  return true;
}

async function viewRadio(device, page, name) {
  const radio = page
    .getByRole('group', { name: 'Views', exact: true })
    .getByRole('radio', { name, exact: true });
  if ((await radio.count()) === 0 || !(await radio.isVisible())) {
    const views = page.getByRole('button', { name: 'Views', exact: true });
    if ((await views.count()) > 0) await press(device, views.first());
  }
  await radio.waitFor({ timeout: TIMEOUT.APPEARS }).catch(() => undefined);
  return radio;
}

async function pressView(device, page, name) {
  const radio = await viewRadio(device, page, name);
  if ((await radio.count()) === 0) return false;
  await radio.scrollIntoViewIfNeeded();
  await press(device, radio);
  return true;
}

export async function firstUseBudgets(
  device,
  { page },
  { check, counted, model, settle = settled },
) {
  const [FIRST_USE_SECTION, FIRST_USE_SELECT, FIRST_USE_WALK] = FIRST_USES;
  const by = { page, counted, settle };
  const cut = await linkedBy(device, by, FIRST_USE_SECTION, () =>
    pressView(device, page, 'Section'),
  );
  check(`on a ${device}: the viewer offers a section to switch on`, cut);
  if (cut) {
    await pressView(device, page, 'Free');
    await page.keyboard.press('Escape');
  }

  const piece = model.openings?.[0]?.id;
  const selected = await linkedBy(device, by, FIRST_USE_SELECT, () =>
    page.evaluate((id) => {
      if (!window.__myHomeSelect || id === undefined) return false;
      window.__myHomeSelect.piece(id);
      return true;
    }, piece),
  );
  check(`on a ${device}: the viewer offers its select probe in perf mode, and a piece`, selected);
  if (selected) await page.keyboard.press('Escape');

  const walk = page.getByRole('button', { name: 'Walk and take photos' }).first();
  const walked = await linkedBy(device, by, FIRST_USE_WALK, async () => {
    if ((await walk.count()) === 0) return false;
    await press(device, walk);
    await page.locator(WALK_HUD).waitFor({ timeout: TIMEOUT.ANSWER });
    return true;
  });
  check(`on a ${device}: the viewer offers a walk to start`, walked);
  if (walked) {
    await press(device, page.getByRole('button', { name: /Exit/ }).first());
    await page.locator(WALK_HUD).waitFor({ state: 'detached', timeout: TIMEOUT.ANSWER });
    await settle(page, { tier: 'fast' });
  }
}
