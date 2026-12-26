import { LiveResponse } from '@my-home/shared';
import { KEPT_PERF_VERSION, KeptPerf, type PerfKept } from '@my-home/shared/perf-measure';
import { shortUserAgent } from '../quality/perfReport';
import type { Scope } from '../scope/scope';
import { readStored, removeStored, storedValue, writeStored } from '../storage/stored';
import { mergedLong, noLongFrames, watchLongFrames } from './observers';
import { asked, PHASES, phaseUrl, planned, type Asked, type Phase } from './plan';
import { perfReport, type PerfContext } from './report';
import { bridge } from './rig';
import { boot, governor, run, sleep, soak, until } from './runs';

const KEPT = 'my-home:perf-measure';
const SETTLE_MOST_MS = 60_000;
const REST_MS = 1000;
const READY_MOST_MS = 90_000;
const NOT_READY = 'The beautiful view did not load: its runs are left out.';

const long = watchLongFrames();

async function commit(): Promise<string | undefined> {
  try {
    const live = LiveResponse.safeParse(await (await fetch('/api/health/live')).json());
    return live.success ? (live.data.commit ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

const kept = (step: number): PerfKept | undefined =>
  step === 0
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
  const steps = ready ? planned(phase) : [];
  if (!ready) say(NOT_READY);
  for (const [index, step] of steps.entries()) {
    say(`Run ${index + 1} of ${steps.length}…`);
    const made =
      step.kind === 'soak'
        ? await soak(phase.tier, ask.soakSeconds * 1000, ask.runSeconds * 1000)
        : await run(phase.tier, step.path, ask.runSeconds * 1000, step.whatIf);
    if (made) into.runs.push(made);
  }
  into.longFrames = mergedLong(into.longFrames, long.take());
}

const context = async (ask: Asked): Promise<PerfContext> => ({
  commit: await commit(),
  time: new Date(),
  device: shortUserAgent(navigator.userAgent),
  gpu: bridge.gpu,
  viewport: { width: innerWidth, height: innerHeight },
  devicePixelRatio,
  timerQuery: bridge.timer?.supported ?? false,
  runSeconds: ask.runSeconds,
  soakSeconds: ask.soakSeconds,
});

export async function measured(
  scope: Scope,
  say: (text: string) => void,
  open: (url: string) => void = (url) => window.location.replace(url),
): Promise<string | undefined> {
  const ask = asked(window.location.search);
  const phase = ask.step === undefined ? undefined : PHASES[ask.step];
  const into = ask.step === undefined ? undefined : kept(ask.step);
  if (ask.step === undefined || !phase || !into) {
    removeStored(KEPT, 'session');
    open(phaseUrl(window.location.href, 0));
    return undefined;
  }
  await until(() => bridge.ready && !document.getElementById('boot'));
  if (scope.ended) return undefined;
  const told = (text: string) => say(`Part ${(ask.step ?? 0) + 1} of ${PHASES.length}. ${text}`);
  told('Waiting for the view to settle…');
  await measure(phase, ask, into, told);
  if (scope.ended) return undefined;
  const next = ask.step + 1;
  if (next < PHASES.length && keeps(into)) {
    told('The page opens again…');
    open(phaseUrl(window.location.href, next));
    return undefined;
  }
  removeStored(KEPT, 'session');
  long.stop();
  return perfReport(await context(ask), into);
}
