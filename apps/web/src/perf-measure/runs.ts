import type {
  PerfBoot,
  PerfPath,
  PerfRun,
  PerfTier,
  PerfWhatIf,
} from '@my-home/shared/perf-measure';
import type { FrameGovernor } from '../quality/governor';
import { COMPILE_MEASURE, FIRST_FRAME_MARK } from '../scene/Frame';
import { surfaceSwitches } from '../finishes/surface';
import { LAMP_BAKE_MEASURE } from '../lighting/bakedLamps';
import { PROBE_MEASURE } from '../lighting/probe';
import { REFLECTION_MEASURE, reflectionSwitches } from '../lighting/reflections';
import { outputSwitches } from '../scene/outputSwitches';
import { createScope } from '../scope/scope';
import type { Phase } from './plan';
import { intervals } from './report';
import { bridge } from './rig';
import { walkStart } from '../walk/walkStart';
import { lightsAsked, scalesAsked } from './what-if';

const WARM_MS = 500;
const WARM_STEP_MS = 400;
const WARM_MOST_MS = 15_000;
const BAKE_MOST_MS = 60_000;
const FRAME_MOST_MS = 20_000;
const QUERIES_MS = 1500;
const LEAST_FRAMES = 4;
const RECORD_MOST_MS = 60_000;

const waits = createScope();
export const sleep = (ms: number) => waits.sleep(ms);

export async function until(test: () => boolean, most = Infinity, every = 200) {
  const end = performance.now() + most;
  while (!test() && performance.now() < end) await sleep(every);
  return test();
}

export function governor(): FrameGovernor {
  if (!bridge.governor) throw new Error('the measure page has no view to measure');
  return bridge.governor;
}

const rounded = (value: number) => Math.round(value * 100) / 100;

const key = (type: 'keydown' | 'keyup', name: string) =>
  window.dispatchEvent(new KeyboardEvent(type, { key: name, bubbles: true }));

function motion(path: PerfPath, on: boolean) {
  if (path === 'walk') {
    key(on ? 'keydown' : 'keyup', 'w');
    key(on ? 'keydown' : 'keyup', 'q');
    return;
  }
  governor().setMoving('measure', on);
  bridge.orbiting = on;
  if (on) bridge.invalidate();
}

function change(whatIf: PerfWhatIf | undefined) {
  bridge.whatIf = whatIf;
  bridge.setLights(lightsAsked(whatIf));
  bridge.setRatio(whatIf === 'ratio-1' ? 1 : undefined);
  outputSwitches.fxaa = whatIf !== 'fxaa-off';
  Object.assign(outputSwitches, scalesAsked(whatIf));
  outputSwitches.grading = whatIf !== 'grading-off';
  outputSwitches.bloom = whatIf !== 'bloom-off';
  surfaceSwitches.noise = whatIf !== 'surface-noise-off';
  reflectionSwitches.on = whatIf !== 'room-reflections-off';
  bridge.invalidate();
}

async function changed(whatIf: PerfWhatIf | undefined): Promise<number | undefined> {
  const from = performance.now();
  const drawn = bridge.drawn;
  change(whatIf);
  return (await until(() => bridge.drawn > drawn, FRAME_MOST_MS, 16))
    ? bridge.drawnAt - from
    : undefined;
}

async function warmed() {
  await sleep(WARM_MS);
  const end = performance.now() + WARM_MOST_MS;
  let compiles = governor().perf().compiles;
  while (performance.now() < end) {
    await sleep(WARM_STEP_MS);
    const now = governor().perf().compiles;
    if (now === compiles) return;
    compiles = now;
  }
}

const linked = () => governor().perf().compiles;

type Recorded = Omit<
  PerfRun,
  'tier' | 'path' | 'whatIf' | 'afterSoak' | 'switchMs' | 'switchLinks'
>;

const lateLinks = () => governor().perf().lateLinks.length;

function probed() {
  try {
    const found = bridge.probe();
    return found && { groups: found.groups, overdraw: rounded(found.overdraw) };
  } catch {
    return undefined;
  }
}

async function recorded(tier: PerfTier, ms: number, links: number): Promise<Recorded | undefined> {
  if (governor().tier() !== tier) return undefined;
  bridge.timer?.take();
  bridge.frames = [];
  bridge.shadows?.start();
  bridge.recording = true;
  await sleep(ms);
  await until(() => bridge.frames.length >= LEAST_FRAMES, Math.max(0, RECORD_MOST_MS - ms), 50);
  bridge.recording = false;
  const shadows = bridge.shadows?.stop();
  const frames = bridge.frames;
  const perf = governor().perf();
  const drawn = governor().tier() === tier;
  const total = { drawCalls: perf.drawCalls, triangles: perf.triangles };
  const view = bridge.shadows?.view(total);
  const counts = {
    ...total,
    pointLights: bridge.pointLights,
    shadowLights: bridge.shadowLights,
    pixelRatio: bridge.pixelRatio(),
    ...(view && { view }),
    ...(shadows && { shadows }),
    ...probed(),
    lateLinks: perf.lateLinks.slice(links),
  };
  await until(() => (bridge.timer?.pending() ?? 0) === 0, QUERIES_MS, 50);
  if (!drawn) return undefined;
  return {
    frameMs: intervals(frames).map(rounded),
    gpuMs: (bridge.timer?.take() ?? []).map(rounded),
    ...counts,
  };
}

export async function run(
  tier: PerfTier,
  path: PerfPath,
  ms: number,
  whatIf?: PerfWhatIf,
): Promise<PerfRun | undefined> {
  bridge.setWhole(path === 'house');
  bridge.relist = true;
  if (path === 'walk') walkStart.back?.();
  const links = linked();
  const late = lateLinks();
  const from = performance.now();
  const switchMs = whatIf ? await changed(whatIf) : undefined;
  motion(path, true);
  await warmed();
  await until(() => !bridge.baking(), BAKE_MOST_MS, 100);
  const bake = captures(LAMP_BAKE_MEASURE, from);
  const switchLinks = linked() - links;
  const measured = await recorded(tier, ms, late);
  motion(path, false);
  if (whatIf) await changed(undefined);
  else change(undefined);
  if (!measured) return undefined;
  return {
    tier,
    path,
    ...(whatIf && { whatIf, switchLinks }),
    ...(switchMs !== undefined && { switchMs: rounded(switchMs) }),
    ...(bake && { bake }),
    ...measured,
  };
}

export async function soak(
  tier: PerfTier,
  soakMs: number,
  ms: number,
): Promise<PerfRun | undefined> {
  bridge.setWhole(false);
  bridge.relist = true;
  const late = lateLinks();
  motion('first', true);
  await sleep(soakMs);
  const measured = await recorded(tier, ms, late);
  motion('first', false);
  return measured && { tier, path: 'first', afterSoak: true, ...measured };
}

interface Memory {
  memory?: { usedJSHeapSize?: number };
}

function captures(name: string, since = 0) {
  const durations = performance
    .getEntriesByName(name)
    .filter((e) => e.startTime >= since)
    .map((e) => e.duration);
  if (durations.length === 0) return undefined;
  return {
    count: durations.length,
    ms: durations.reduce((sum, ms) => sum + ms, 0),
    slowestMs: Math.max(...durations),
  };
}

export function boot({ tier, walk }: Phase, settledMs: number | undefined): PerfBoot {
  const first = performance.getEntriesByName(FIRST_FRAME_MARK)[0]?.startTime;
  const compiles = performance.getEntriesByName(COMPILE_MEASURE);
  const reflections = captures(REFLECTION_MEASURE);
  const probes = captures(PROBE_MEASURE);
  const perf = governor().perf();
  const heap = (performance as Memory).memory?.usedJSHeapSize;
  return {
    tier,
    walk,
    ...(first !== undefined && { firstFrameMs: first }),
    ...(settledMs !== undefined && { settledMs }),
    ...(compiles.length > 0 && {
      compileMs: compiles.reduce((sum, entry) => sum + entry.duration, 0),
    }),
    compileRuns: perf.compileRuns,
    programs: perf.programs,
    textures: perf.textures,
    uploads: bridge.uploads?.take() ?? { count: 0, ms: 0, slowest: [] },
    ...(reflections && { reflections }),
    ...(probes && { probes }),
    ...(typeof heap === 'number' && heap > 0 && { heapBytes: heap }),
  };
}
