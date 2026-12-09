import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, until } from './waits.mjs';

const STEER_STEPS = 60;
const STEP_MS = 3000;

const bearing = (f, [tx, tz]) => {
  const diff = Math.atan2(-(tx - f.x), -(tz - f.z)) - f.yaw;
  return ((((diff + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
};

export async function steer(page, [tx, tz], reach = 0.2) {
  const box = await page.locator('.joystick').boundingBox();
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let step = 0; step < STEER_STEPS; step++) {
    const f = await figure(page);
    const [dx, dz] = [tx - f.x, tz - f.z];
    const distance = Math.hypot(dx, dz);
    if (distance < reach) break;
    const diff = bearing(f, [tx, tz]);
    const kx = Math.max(-44, Math.min(44, -diff * 50));
    const ky = Math.abs(diff) < 0.35 ? -Math.min(36, 8 + distance * 60) : 0;
    await page.mouse.move(cx + kx, cy + ky);
    const moved = await until(
      page,
      'the walk HUD to show a step of the pad',
      figureCondition((now, was) => now.x !== was.x || now.z !== was.z || now.yaw !== was.yaw, f),
      undefined,
      { timeout: STEP_MS, polling: 100 },
    ).then(
      () => true,
      () => false,
    );
    if (!moved) break;
  }
  await page.mouse.move(cx, cy);
  await page.mouse.up();
  const released = performance.now();
  await figureStill(page);
  return released;
}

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
  await page.getByRole('button', { name: /Move/ }).click();
  const large = page.locator('.walk-map-large');
  for (const point of spots) {
    const spot = await screenOf(page, point);
    if (spot) await page.mouse.click(spot[0], spot[1]);
    const closed = await large.waitFor({ state: 'detached', timeout: TIMEOUT.REACTS }).then(
      () => true,
      () => false,
    );
    if (closed) break;
  }
  await figureStill(page);
}
