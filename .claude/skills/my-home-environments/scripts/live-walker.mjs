import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, mapIs, until } from './waits.mjs';

export async function letGo(page, box) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.up();
}

export async function stairOf(page, level) {
  await page.locator('.walk-map').click();
  return page.locator('.walk-map-large .walk-map-svg').evaluate((svg, from) => {
    const element = [...svg.querySelectorAll('.map-stair')].find((e) => e.dataset.from === from);
    if (!element) return undefined;
    const centres = element
      .getAttribute('d')
      .split('Z')
      .filter((part) => part.includes('M'))
      .map((part) => {
        const points = part
          .replace('M', '')
          .split('L')
          .map((p) => p.trim().split(' ').map(Number));
        return [0, 1].map((i) => points.reduce((sum, p) => sum + p[i], 0) / points.length);
      });
    return { to: element.dataset.to, centres };
  }, level);
}

const screenOf = (page, [x, z]) =>
  page.evaluate(
    ([x, z]) => {
      const m = document.querySelector('.walk-map-large .walk-map-svg > g')?.getScreenCTM();
      return m ? [m.a * x + m.c * z + m.e, m.b * x + m.d * z + m.f] : null;
    },
    [x, z],
  );

export async function moveOnMap(page, spots) {
  await mapIs(page, 'open');
  await page.getByRole('button', { name: /Move/ }).click();
  for (const point of spots) {
    const spot = await screenOf(page, point);
    if (!spot) continue;
    const before = await figure(page);
    await page.mouse.click(spot[0], spot[1]);
    const moved = await until(
      page,
      'the walker to move to the spot',
      figureCondition(
        (now, [x, z]) => Math.hypot(now.x - x, now.z - z) > 0.3,
        [before.x, before.z],
      ),
      undefined,
      { timeout: TIMEOUT.REACTS, polling: 100 },
    ).then(
      () => true,
      () => false,
    );
    if (moved) break;
  }
  await page
    .locator('.walk-map-large')
    .waitFor({ state: 'detached', timeout: TIMEOUT.REACTS })
    .catch(() => {});
  await figureStill(page);
}
