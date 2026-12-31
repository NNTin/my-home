export const readFrames = () => globalThis.__myHomeFrameReadout?.() ?? null;

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

function asksDuring(before, after) {
  return Object.entries(after.asks)
    .map(([name, { count, last }]) => ({
      name,
      count: count - (before?.asks[name]?.count ?? 0),
      last,
    }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function cameraDuring(before, after) {
  const moves = after.camera.moves - (before?.camera.moves ?? 0);
  const at = after.camera.at.map((v) => v.toFixed(2)).join(', ');
  const last =
    after.camera.last === null
      ? 'never'
      : `${seconds(after.at - after.camera.last)} before the end`;
  return `camera moved in ${moves} frames, last ${last}, at (${at})`;
}

function loopNow({ loop }) {
  const held = loop.held || 'nothing';
  const bake = loop.owed === 0 && /\bframe\b/.test(held) ? ' (no frame owed: a lamp bake)' : '';
  return `loop: ${loop.owed} frames owed${bake}, held ${held}, governor ${loop.state}, frameloop ${loop.frameloop}`;
}

export function settleReadout(before, after) {
  if (!after) return 'the page gives no frame readout';
  const span = before ? `in the ${seconds(after.at - before.at)} waited` : 'since the page opened';
  const drawn = after.drawn - (before?.drawn ?? 0);
  const asks = asksDuring(before, after);
  const named = asks.reduce((sum, { count }) => sum + count, 0);
  const listed = asks.length
    ? asks
        .map(
          ({ name, count, last }) =>
            `${name} ×${count} (last ${seconds(after.at - last)} before the end)`,
        )
        .join(', ')
    : 'none';
  return [
    `frames ${span}: ${drawn} drawn for ${named} named requests`,
    `asked by ${listed}`,
    cameraDuring(before, after),
    loopNow(after),
  ].join('; ');
}

export async function frameReadout(page) {
  try {
    return await page.evaluate(readFrames);
  } catch {
    return null;
  }
}
