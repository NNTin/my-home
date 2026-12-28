import { TIMEOUT } from './timeouts.mjs';
import { chunkLoaded } from './waits.mjs';

const stored = (page) => page.evaluate(() => localStorage['my-home.graphics'] ?? '');

export async function graphicsTabChecks(page, check, { phone, where, renderChunk = [] }) {
  const tab = (name) => page.getByRole('tab', { name, exact: true });
  if ((await tab('Lighting').count()) === 0) {
    console.log(`skip  the graphics tabs ${where}: a build before #958`);
    return;
  }
  const tap = (locator) => (phone ? locator.tap() : locator.click());
  const shadows = page
    .getByRole('tabpanel', { name: 'Lighting' })
    .getByRole('switch', { name: 'Shadows', exact: true });
  const shadowsOn = () =>
    shadows.waitFor({ timeout: TIMEOUT.APPEARS }).then(
      () => shadows.getAttribute('aria-checked'),
      () => 'missing',
    );

  await tap(tab('Rendering'));
  const render = page.getByRole('group', { name: 'Render mode (path tracing)', exact: true });
  const said = await render
    .getByText('This browser cannot make path-traced renders.')
    .waitFor({ timeout: TIMEOUT.APPEARS })
    .then(
      () => true,
      () => false,
    );
  check(
    `${where}: without WebGPU on a graphics card the Rendering tab's render group says so, and no render chunk is asked for`,
    said && renderChunk.length === 0,
    renderChunk.join(', ') || (said ? 'no render chunk' : 'no sentence'),
  );

  await tap(tab('Lighting'));
  check(
    `${where}: the Lighting tab loads the graphics settings' chunk`,
    await chunkLoaded(page, 'graphics-settings').then(
      () => true,
      () => false,
    ),
  );
  const before = await shadowsOn();
  await tap(shadows);
  check(
    `${where}: switching Shadows off stores it on the device`,
    before === 'true' &&
      (await shadowsOn()) === 'false' &&
      (await stored(page)).includes('"shadows":false'),
    await stored(page),
  );

  const again = new URL(page.url());
  again.searchParams.delete('graphics');
  if (!phone) again.searchParams.delete('panel');
  await Promise.all([
    page.waitForURL(again.href, { waitUntil: 'networkidle', timeout: TIMEOUT.PAGE }),
    page.evaluate((href) => globalThis.location.assign(href), again.href).catch(() => undefined),
  ]);
  if (!phone) await page.keyboard.press('v');
  await tap(tab('Lighting'));
  check(
    `${where}: after a reload${phone ? '' : ' and V'} the Lighting tab still has Shadows off`,
    (await shadowsOn()) === 'false',
    await shadowsOn(),
  );

  await tap(tab('Advanced'));
  await tap(page.getByRole('button', { name: 'Reset to defaults', exact: true }));
  await tap(tab('Lighting'));
  check(
    `${where}: Reset to defaults brings Shadows back and stores no option`,
    (await shadowsOn()) === 'true' && (await stored(page)).includes('"value":{}'),
    await stored(page),
  );
  await tap(tab('View'));
}
