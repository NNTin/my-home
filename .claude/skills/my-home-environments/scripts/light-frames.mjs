export const lastFrame = (page) =>
  page.evaluate(() => window.__myHomeFrames?.samples().at(-1)?.frame ?? 0);

export async function framesSince(page, after) {
  const all = await page.evaluate(() => window.__myHomeFrames?.samples() ?? null);
  if (!all?.length) throw new Error('the page read no frame in its frame callback (?perf=1)');
  const settled = all.at(-1);
  const moving = all.filter((f) => f.frame > after && f.moving && f.frame < settled.frame).at(-1);
  return { settled, moving, drawn: all.filter((f) => f.frame > after).length };
}
