import { TIMEOUT } from './timeouts.mjs';
import { figure, figureCondition, figureStill, until } from './waits.mjs';

const AIMED = 0.15;
const AIM_TRIES = 4;
const STUCK_TRIES = 2;
const GAINED = 0.05;
const PUSH_MS = 6000;

const bearing = (f, [tx, tz]) => {
  const diff = Math.atan2(-(tx - f.x), -(tz - f.z)) - f.yaw;
  return ((((diff + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
};

async function holdUntil(page, [dx, dy], what, predicate, arg) {
  const box = await page.locator('.joystick').boundingBox();
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy);
  const reached = await until(page, what, figureCondition(predicate, arg), undefined, {
    timeout: PUSH_MS,
    polling: 100,
  }).then(
    () => true,
    () => false,
  );
  await page.mouse.move(cx, cy);
  await page.mouse.up();
  const released = performance.now();
  await figureStill(page);
  return { reached, released };
}

export async function steer(page, target, reach = 0.2) {
  let released = performance.now();
  let stuck = 0;
  for (let attempt = 0; attempt < AIM_TRIES && stuck < STUCK_TRIES; attempt++) {
    const f = await figure(page);
    const before = Math.hypot(target[0] - f.x, target[1] - f.z);
    if (before < reach) break;
    const off = bearing(f, target);
    if (Math.abs(off) > AIMED) {
      await holdUntil(
        page,
        [off > 0 ? -12 : 12, 0],
        'the walker to face the next point',
        (now, [tx, tz, aimed, side]) => {
          const d = Math.atan2(-(tx - now.x), -(tz - now.z)) - now.yaw;
          const wrapped =
            ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
          return Math.abs(wrapped) <= aimed || Math.sign(wrapped) !== side;
        },
        [...target, AIMED, Math.sign(off)],
      );
    }
    ({ released } = await holdUntil(
      page,
      [0, -20],
      'the walker to reach the next point',
      (now, [tx, tz, near], state) => {
        const left = Math.hypot(tx - now.x, tz - now.z);
        state.best = Math.min(state.best ?? Infinity, left);
        return left < near || left > state.best + 0.3;
      },
      [...target, reach],
    ));
    const now = await figure(page);
    if (before - Math.hypot(target[0] - now.x, target[1] - now.z) < GAINED) stuck += 1;
  }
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
