export const readView = (doc = document, win = window) => {
  const hud = doc.querySelector('[data-testid=walk-hud]');
  if (!hud) return undefined;
  const { yaw, pitch, x, z, mode } = hud.dataset;
  const degrees = (radians) => (radians * 180) / Math.PI;
  return {
    heading: ((-degrees(Number(yaw)) % 360) + 360) % 360,
    pitch: degrees(Number(pitch)),
    x: Number(x),
    z: Number(z),
    mode,
    still: doc.documentElement.getAttribute('data-app-figure') === 'still',
    notice: doc.querySelector('.walk-bar .walk-notice')?.textContent ?? '',
    sent: win.__sent ?? 0,
  };
};

export const viewIs = (target, view) => {
  if (!view) return false;
  const off = (a, b) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);
  return (
    (target.heading === undefined || off(view.heading, target.heading[0]) < target.heading[1]) &&
    (target.pitch === undefined || Math.abs(view.pitch - target.pitch[0]) < target.pitch[1]) &&
    (target.mode === undefined || view.mode === target.mode) &&
    (target.from === undefined ||
      Math.hypot(view.x - target.from[0], view.z - target.from[1]) > target.from[2]) &&
    (!target.still || view.still)
  );
};

export async function sensorsOn(s, type, init) {
  await s.stream(type, init);
  await s.mode(/Sensors/).click();
}
