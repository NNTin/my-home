import { appendFileSync } from 'node:fs';
import {
  dragPath,
  linksTold,
  MATERIAL_MS,
  noLinks,
  runOf,
  spread,
  table,
  verdict,
} from './drag-profile.mjs';
import { firstFrames, gpuAdded, gpuBetween, gpuTold } from './move-counters.mjs';

const { GITHUB_STEP_SUMMARY: summary } = process.env;
const DRAG_RUNS = 5;
export const PHONE_CPU_SLOWDOWN = 4;
const DRAG_PATH = dragPath();
export const LAST_STEP_SHOWN_MS = 12_000;

export async function dragRun([path, shownMs]) {
  const drag = window.__myHomeDrag;
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const drawn = () => window.__myHomePerf?.().frames ?? 0;
  const programs = () => window.__myHomePerf?.().programs ?? 0;
  const tally = () => window.__glTally;
  const counts = () => {
    const perf = window.__myHomePerf?.();
    return {
      compiles: perf?.compileRuns ?? 0,
      held: perf?.heldFrames ?? 0,
      late: [...(perf?.lateLinks ?? [])],
    };
  };
  const perfBefore = window.__myHomePerf?.();
  const movedBefore = perfBefore?.moves?.at(-1)?.n ?? 0;
  const id = drag.begin();
  if (id === undefined) return null;
  const start = drag.where(id);
  await frame();
  await frame();
  const before = drawn();
  const programsBefore = programs();
  const linksBefore = tally()?.links;
  const namedBefore = tally()?.linked.length ?? 0;
  const countsBefore = counts();
  const stamps = [await frame()];
  let farthest = 0;
  let afterLast = drawn();
  for (const offset of path) {
    drag.move(offset);
    afterLast = drawn();
    stamps.push(await frame());
    const at = drag.where(id);
    farthest = Math.max(farthest, Math.hypot(at[0] - start[0], at[1] - start[1]));
  }
  await frame();
  const report = drag.report();
  const frames = drawn() - before;
  const programsNet = programs() - programsBefore;
  const linksAfter = tally()?.links;
  const linked =
    linksBefore === undefined || linksAfter === undefined ? null : linksAfter - linksBefore;
  const linkedNames = [...(tally()?.linked ?? [])].slice(namedBefore);
  const countsAfter = counts();
  const compiles = countsAfter.compiles - countsBefore.compiles;
  const held = countsAfter.held - countsBefore.held;
  const late = countsAfter.late.slice(countsBefore.late.length);
  const waited = performance.now();
  while (drawn() <= afterLast && performance.now() - waited < shownMs) await frame();
  const shown = drawn() > afterLast ? performance.now() - waited : undefined;
  const perfAfter = window.__myHomePerf?.();
  const moves = Array.isArray(perfAfter?.moves)
    ? perfAfter.moves.filter((move) => move.n > movedBefore)
    : null;
  drag.cancel();
  await frame();
  await frame();
  return {
    id,
    start,
    farthest,
    back: drag.where(id),
    report,
    frames,
    shown,
    linked,
    linkedNames,
    programsNet,
    compiles,
    held,
    late,
    stamps,
    moves,
    gpu: { before: perfBefore?.gpu ?? null, after: perfAfter?.gpu ?? null },
  };
}

async function idleRun(steps) {
  const drag = window.__myHomeDrag;
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const drawn = () => window.__myHomePerf?.().frames ?? 0;
  drag.reset();
  const before = drawn();
  const stamps = [await frame()];
  for (let step = 0; step < steps; step++) stamps.push(await frame());
  return { report: drag.report(), frames: drawn() - before, stamps };
}

const same = (a, b) => a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;

export function dragMoves(device, dragged, check) {
  const gpu = gpuAdded(dragged.map((run) => gpuBetween(run.gpu?.before, run.gpu?.after)));
  console.log(`drag   on a ${device}: GPU time of a frame while dragging ${gpuTold(gpu)}`);
  const counted = dragged.filter((run) => Array.isArray(run.moves));
  if (!counted.length) {
    console.log(`skip  on a ${device}: the drags' move counters: a build before them`);
    return;
  }
  const verdicts = counted.map((run) => firstFrames(run.moves));
  check(
    `on a ${device}: no drag waited for the GPU behind frames at rest`,
    counted.length === dragged.length && verdicts.every((v) => v.ok),
    verdicts.map((v) => v.detail).join('; '),
  );
}

export async function dragProfile(device, { context, page }, check) {
  const there = await page.evaluate(() => window.__myHomeDrag !== undefined);
  check(`on a ${device}: the viewer offers its drag probe in perf mode`, there);
  if (!there) return;
  const label = device === 'phone' ? `phone, CPU ${PHONE_CPU_SLOWDOWN}x slower` : device;
  const cpu = device === 'phone' ? await context.newCDPSession(page) : undefined;
  await cpu?.send('Emulation.setCPUThrottlingRate', { rate: PHONE_CPU_SLOWDOWN });
  const raw = { drag: [], idle: [] };
  try {
    for (let run = 0; run <= DRAG_RUNS; run++) {
      const drag = await page.evaluate(dragRun, [DRAG_PATH, LAST_STEP_SHOWN_MS]);
      const idle = await page.evaluate(idleRun, DRAG_PATH.length);
      if (run === 0) continue;
      raw.drag.push(drag);
      raw.idle.push(idle);
    }
  } finally {
    await cpu?.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cpu?.detach();
  }
  const dragged = raw.drag.filter(Boolean);
  check(
    `on a ${device}: the drag moved an item, rebuilt the walking world and drew its last step`,
    dragged.length === DRAG_RUNS &&
      dragged.every(
        (run) =>
          run.farthest > 0.05 &&
          run.report.commits > 0 &&
          run.report.rebuilds > 0 &&
          run.shown !== undefined,
      ),
    dragged
      .map(
        (run) =>
          `${run.farthest.toFixed(2)} m, ${run.report.commits} commits, ${run.frames} frames, ${run.shown === undefined ? `the last step not drawn within ${LAST_STEP_SHOWN_MS} ms` : `the last step drawn after ${run.shown.toFixed(0)} ms`}, ${run.compiles} compiles holding ${run.held} frames`,
      )
      .join('; '),
  );
  dragMoves(device, dragged, check);
  check(`on a ${device}: a drag links no shader program`, noLinks(dragged), linksTold(dragged));
  check(
    `on a ${device}: cancelling the drag put the item back where it started`,
    dragged.every((run) => same(run.start, run.back)),
  );
  check(
    `on a ${device}: the control without movement rebuilt nothing`,
    raw.idle.every(
      ({ report }) => report.drags === 0 && report.commits === 0 && report.rebuilds === 0,
    ),
  );
  if (!dragged.length) return;
  const drags = dragged.map(runOf);
  const idles = raw.idle.map(runOf);
  const markdown = table([
    { label, kind: 'drag', runs: drags },
    { label, kind: 'control', runs: idles },
  ]);
  const decided = verdict(drags);
  const range = (part, measure, runs = drags) => {
    const r = spread(runs, part, measure);
    return r ? `${r.min.toFixed(2)}–${r.max.toFixed(2)} ms` : '–';
  };
  console.log(
    `drag   on a ${label}: item ${dragged[0].id}, ${DRAG_PATH.length} steps, ${DRAG_RUNS} runs after a warm-up`,
  );
  for (const line of markdown.split('\n')) console.log(`drag   ${line}`);
  console.log(
    `drag   on a ${label}: static median ${range('static', 'median')}, p95 ${range('static', 'p95')}; ` +
      `frame p95 ${range('frame', 'p95')} dragging, ${range('frame', 'p95', idles)} still`,
  );
  console.log(
    `drag   on a ${label}: ${decided.decision} at ${MATERIAL_MS.toFixed(2)} ms: ${decided.reason}`,
  );
  if (summary)
    appendFileSync(
      summary,
      `\n### Drag profile, ${label}\n\n${markdown}\n\n**${decided.decision}** at ` +
        `${MATERIAL_MS.toFixed(2)} ms: ${decided.reason}\n`,
    );
}
