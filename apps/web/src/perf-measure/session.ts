import { deployedCommit } from '../api';
import { KEPT_PERF_VERSION, KeptPerf, type PerfKept } from '@my-home/shared/perf-measure';
import { graphicsLine, graphicsNow } from '../graphics/settings';
import { MOBILE_QUERY } from '../hud/useLayoutMode';
import { shortUserAgent } from '../quality/perfReport';
import type { Scope } from '../scope/scope';
import { readStored, removeStored, storedValue, writeStored } from '../storage/stored';
import { mergedLong, noLongFrames, watchLongFrames } from './observers';
import { asked, loads, PHASES, phaseUrl, planned, type Asked, type Phase } from './plan';
import { runName } from './names';
import type { PerfContext } from './report';
import { bridge } from './rig';
import { boot, governor, run, sleep, soak, until } from './runs';

const KEPT = 'my-home:perf-measure';
const SETTLE_MOST_MS = 90_000;
const REST_MS = 1000;
const READY_MOST_MS = 90_000;
const NOT_READY = 'The beautiful view did not load: its runs are left out.';

const long = watchLongFrames();

const kept = (first: boolean): PerfKept | undefined =>
  first
    ? { runs: [], boots: [], longFrames: noLongFrames(false) }
    : storedValue(readStored(KEPT, KeptPerf, 'session'))?.value;

const keeps = (value: PerfKept) =>
  writeStored(KEPT, KeptPerf, { v: KEPT_PERF_VERSION, value }, 'session') &&
  storedValue(readStored(KEPT, KeptPerf, 'session')) !== undefined;

async function measure(phase: Phase, ask: Asked, into: PerfKept, say: (text: string) => void) {
  const ready =
    phase.tier !== 'beautiful' ||
    (await until(() => governor().perf().beautifulReady, READY_MOST_MS, 100));
  const settled = await until(() => governor().state === 'settled', SETTLE_MOST_MS, 50);
  const settledMs = settled ? performance.now() : undefined;
  await sleep(REST_MS);
  into.boots.push(boot(phase, settledMs));
  const steps = ready ? planned(phase, ask.scenes) : [];
  if (!ready) say(NOT_READY);
  for (const [index, step] of steps.entries()) {
    say(`Run ${index + 1} of ${steps.length}: ${runName(phase.tier, step, ask.soakSeconds)}…`);
    const made =
      step.kind === 'soak'
        ? await soak(phase.tier, ask.soakSeconds * 1000, ask.runSeconds * 1000)
        : await run(phase.tier, step.path, ask.runSeconds * 1000, step.whatIf);
    if (made) into.runs.push(made);
  }
  into.longFrames = mergedLong(into.longFrames, long.take());
}

const context = async (ask: Asked): Promise<PerfContext> => ({
  commit: await deployedCommit(),
  time: new Date(),
  device: shortUserAgent(navigator.userAgent),
  gpu: bridge.gpu,
  viewport: { width: innerWidth, height: innerHeight },
  devicePixelRatio,
  graphics: graphicsLine(graphicsNow(window.matchMedia?.(MOBILE_QUERY).matches ?? false)),
  timerQuery: bridge.timer?.supported ?? false,
  runSeconds: ask.runSeconds,
  soakSeconds: ask.soakSeconds,
});

export type Measured = { table: string; data: string } | { refused: string };

export async function measured(
  scope: Scope,
  say: (text: string) => void,
  open: (url: string) => void = (url) => window.location.replace(url),
): Promise<Measured | undefined> {
  const ask = asked(window.location.search);
  if (ask.refused !== undefined) {
    say(ask.refused);
    return { refused: ask.refused };
  }
  const order = loads(ask.scenes);
  const at = ask.step === undefined ? -1 : order.indexOf(ask.step);
  const phase = ask.step === undefined ? undefined : PHASES[ask.step];
  const into = at < 0 ? undefined : kept(at === 0);
  if (at < 0 || !phase || !into) {
    removeStored(KEPT, 'session');
    open(phaseUrl(window.location.href, order[0] ?? 0));
    return undefined;
  }
  await until(() => bridge.ready && !document.getElementById('boot'));
  if (scope.ended) return undefined;
  const told = (text: string) => say(`Part ${at + 1} of ${order.length}. ${text}`);
  told('Waiting for the view to settle…');
  await measure(phase, ask, into, told);
  if (scope.ended) return undefined;
  const next = order[at + 1];
  if (next !== undefined && keeps(into)) {
    told('The page opens again…');
    open(phaseUrl(window.location.href, next));
    return undefined;
  }
  removeStored(KEPT, 'session');
  long.stop();
  const [about, { perfData, perfReport }] = await Promise.all([context(ask), import('./report')]);
  return {
    table: perfReport(about, into, ask.scenes),
    data: JSON.stringify(perfData(about, into, ask.scenes)),
  };
}
