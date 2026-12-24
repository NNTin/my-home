import { TIMEOUT } from './timeouts.mjs';
import { figureAt, figureCondition, figureStill, until } from './waits.mjs';

const STEER_STEPS = 400;
const BATH_DOOR = [7.725, -7.6];
const TOILET_FRONT = [8.5, -9.82];
const nearSpot = (f, [x, z]) => Math.hypot(f.x - x, f.z - z) < 0.3;
const shown = (f) => `${f.x.toFixed(2)}, ${f.z.toFixed(2)}`;

export function walkSteering(page, figure) {
  const screenOf = ([x, z]) =>
    page.evaluate(
      ([x, z]) => {
        const m = document.querySelector('.walk-map-large .walk-map-svg > g')?.getScreenCTM();
        return m ? [m.a * x + m.c * z + m.e, m.b * x + m.d * z + m.f] : null;
      },
      [x, z],
    );
  const closed = () =>
    page
      .locator('.walk-map-large')
      .waitFor({ state: 'detached', timeout: TIMEOUT.REACTS })
      .then(
        () => true,
        () => false,
      );
  const steer = async ([tx, tz], reach = 0.2) => {
    const box = await page.locator('.joystick').boundingBox();
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    for (let step = 0; step < STEER_STEPS; step++) {
      const f = await figure();
      const [dx, dz] = [tx - f.x, tz - f.z];
      const distance = Math.hypot(dx, dz);
      if (distance < reach) break;
      let diff = Math.atan2(-dx, -dz) - f.yaw;
      diff = ((((diff + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      const kx = Math.max(-44, Math.min(44, -diff * 50));
      const ky = Math.abs(diff) < 0.35 ? -Math.min(36, 8 + distance * 60) : 0;
      await page.mouse.move(cx + kx, cy + ky);
      const answered = await until(
        page,
        'the walk HUD to show the figure after a step of the pad',
        figureCondition((now, was) => now.x !== was.x || now.z !== was.z || now.yaw !== was.yaw, f),
        undefined,
        { timeout: TIMEOUT.REACTS },
      ).then(
        () => true,
        () => false,
      );
      if (!answered) break;
    }
    await page.mouse.move(cx, cy);
    await page.mouse.up();
  };
  const walkToToilet = async () => {
    await page.locator('.walk-map').click();
    await page.getByRole('button', { name: /Move/ }).click();
    const door = await screenOf(BATH_DOOR);
    if (!door) return { reached: false, detail: 'no enlarged map' };
    await page.mouse.click(...door);
    await closed();
    await figureAt(page, 'at the Bath room door', nearSpot, BATH_DOOR, {
      timeout: TIMEOUT.REACTS,
    }).catch((error) => console.log(`      (${error.message})`));
    const from = await figure();
    await steer(TOILET_FRONT);
    await figureStill(page).catch((error) => console.log(`      (${error.message})`));
    const to = await figure();
    return {
      reached: nearSpot(from, BATH_DOOR) && nearSpot(to, TOILET_FRONT),
      detail: `${shown(from)} -> ${shown(to)}`,
    };
  };
  return { screenOf, closed, steer, walkToToilet };
}
