import {
  KEPT_PERF_VERSION,
  KeptPerf,
  MeasuredPerf,
  PERF_FAST_WHAT_IFS,
} from '@my-home/shared/perf-measure';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { surfaceSwitches } from '../finishes/surface';
import { FrameGovernor } from '../quality/governor';
import type { LightsAsked } from '../scene/frameControl';
import { outputSwitches } from '../scene/outputSwitches';
import { createScope } from '../scope/scope';
import { readStored, storedValue, writeStored } from '../storage/stored';
import { phaseUrl } from './plan';
import { NOT_AVAILABLE } from './report';
import { bridge } from './rig';
import { measured } from './session';

const KEPT = 'my-home:perf-measure';
const kept = () => storedValue(readStored(KEPT, KeptPerf, 'session'))?.value;

const at = (step: number | undefined, more = '&run=1&soak=0') => {
  const start = `${window.location.origin}/?perf=measure${more}`;
  window.history.replaceState(null, '', step === undefined ? start : phaseUrl(start, step));
};

interface Seen {
  whatIfs: (string | undefined)[];
  lights: (LightsAsked | undefined)[];
  ratios: (number | undefined)[];
  whole: boolean[];
  fxaa: boolean[];
  grading: boolean[];
  noise: boolean[];
}

let clock = createScope();

function view(frameMs = 100): Seen {
  const seen: Seen = {
    whatIfs: [],
    lights: [],
    ratios: [],
    whole: [],
    fxaa: [],
    grading: [],
    noise: [],
  };
  bridge.ready = true;
  bridge.governor = new FrameGovernor();
  bridge.drawn = 0;
  bridge.gpu = undefined;
  bridge.timer = undefined;
  bridge.uploads = undefined;
  bridge.whatIf = undefined;
  bridge.setWhole = (whole) => seen.whole.push(whole);
  bridge.setRatio = (ratio) => seen.ratios.push(ratio);
  bridge.setLights = (asked) => seen.lights.push(asked);
  bridge.invalidate = () => {
    bridge.drawn += 1;
    bridge.drawnAt = performance.now();
    seen.whatIfs.push(bridge.whatIf);
    seen.fxaa.push(outputSwitches.fxaa);
    seen.grading.push(outputSwitches.grading);
    seen.noise.push(surfaceSwitches.noise);
  };
  clock.end();
  clock = createScope();
  clock.every(frameMs, () => {
    if (bridge.recording) bridge.frames.push(performance.now());
  });
  return seen;
}

async function finished(step: number | undefined, more?: string) {
  at(step, more);
  const opened: string[] = [];
  const said: string[] = [];
  const result = measured(
    createScope(),
    (text) => said.push(text),
    (url) => opened.push(url),
  );
  await vi.advanceTimersByTimeAsync(200_000);
  const done = await result;
  const report = done && 'table' in done ? done.table : undefined;
  return { done, report, opened, said };
}

describe('the frame time page, part by part', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new Error('offline'))),
    );
    sessionStorage.clear();
  });
  afterEach(() => {
    clock.end();
    bridge.ready = false;
    bridge.governor = undefined;
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('starts at the first part, with nothing kept, when the address names no part', async () => {
    view();
    sessionStorage.setItem(KEPT, 'old');
    const { report, opened } = await finished(undefined);
    expect(report).toBeUndefined();
    expect(opened).toEqual([phaseUrl(window.location.href, 0)]);
    expect(sessionStorage.getItem(KEPT)).toBeNull();
  });

  it('starts again when a later part finds nothing kept of the earlier ones', async () => {
    view();
    const { report, opened } = await finished(2);
    expect(report).toBeUndefined();
    expect(opened).toEqual([phaseUrl(window.location.href, 0)]);
  });

  it('measures the first part, keeps it and opens the second', async () => {
    const seen = view();
    const { report, opened, said } = await finished(0);
    expect(report).toBeUndefined();
    expect(opened).toEqual([phaseUrl(window.location.href, 1)]);
    const value = kept();
    expect(value?.boots).toHaveLength(1);
    expect(value?.runs.map((run) => [run.path, run.whatIf, run.afterSoak])).toEqual([
      ['first', undefined, undefined],
      ['house', undefined, undefined],
      ...PERF_FAST_WHAT_IFS.map((whatIf) => ['first', whatIf, undefined]),
      ['first', undefined, true],
    ]);
    expect(value?.runs.every((run) => run.tier === 'fast')).toBe(true);
    expect(seen.whole.slice(0, 3)).toEqual([false, true, false]);
    expect(new Set(seen.whatIfs)).toEqual(new Set([undefined, ...PERF_FAST_WHAT_IFS]));
    expect(seen.ratios.filter((ratio) => ratio === 1)).toHaveLength(1);
    expect(seen.lights.filter((asked) => asked !== undefined)).toEqual([
      { shadows: false },
      { lamps: 2 },
      { lamps: 0 },
      { environmentLight: false },
      { indirectLight: 'studio' },
      { lampLight: 'baked', shadowLamps: 0 },
    ]);
    expect(value?.runs.filter((run) => run.whatIf).map((run) => run.switchLinks)).toEqual(
      PERF_FAST_WHAT_IFS.map(() => 0),
    );
    expect(value?.runs.some((run) => !run.whatIf && 'switchLinks' in run)).toBe(false);
    expect(seen.fxaa.some((on) => !on)).toBe(true);
    expect(seen.fxaa.at(-1)).toBe(true);
    expect(seen.grading.some((on) => !on)).toBe(true);
    expect(seen.grading.at(-1)).toBe(true);
    expect(seen.noise.some((on) => !on)).toBe(true);
    expect(seen.noise.at(-1)).toBe(true);
    expect(said.at(-1)).toBe('Part 1 of 4. The page opens again…');
  });

  it('names each run in its status, so a check that waits for the page can say where it is', async () => {
    view();
    const { said } = await finished(0);
    const runs = said.filter((text) => text.includes(' Run '));
    const total = PERF_FAST_WHAT_IFS.length + 3;
    expect(runs).toHaveLength(total);
    expect(runs[0]).toBe(`Part 1 of 4. Run 1 of ${total}: Fast, the first view, turning…`);
    expect(runs[1]).toBe(`Part 1 of 4. Run 2 of ${total}: Fast, the whole house, turning…`);
    expect(runs[2]).toBe(
      `Part 1 of 4. Run 3 of ${total}: Fast, the first view, turning, what if: Shadows off…`,
    );
    expect(runs.at(-1)).toBe(
      `Part 1 of 4. Run ${total} of ${total}: Fast, the first view, turning, after 0 s of turning without a pause…`,
    );
  });

  it('leaves the view as it was after the last what-if', async () => {
    const seen = view();
    await finished(0);
    expect(bridge.whatIf).toBeUndefined();
    expect(seen.lights.at(-1)).toBeUndefined();
    expect(outputSwitches.fxaa).toBe(true);
    expect(outputSwitches.grading).toBe(true);
    expect(surfaceSwitches.noise).toBe(true);
    expect(seen.ratios.at(-1)).toBeUndefined();
    expect(bridge.orbiting).toBe(false);
    expect(bridge.recording).toBe(false);
  });

  it('gives no time for a view that never settled and no first frame it did not see', async () => {
    view();
    await finished(0);
    const boot = kept()?.boots[0];
    expect(boot).toBeDefined();
    expect(boot).not.toHaveProperty('settledMs');
    expect(boot).not.toHaveProperty('firstFrameMs');
    expect(boot).not.toHaveProperty('compileMs');
  });

  it('prints the table after the last part and keeps nothing', async () => {
    view();
    await finished(0);
    const first = kept();
    expect(first).toBeDefined();
    if (!first) return;
    writeStored(KEPT, KeptPerf, { v: KEPT_PERF_VERSION, value: first }, 'session');
    const { report, opened } = await finished(3);
    expect(opened).toEqual([]);
    expect(sessionStorage.getItem(KEPT)).toBeNull();
    expect(report).toContain('### Frame time on this device (`/?perf=measure`)');
    expect(report).toContain('| Beautiful | A walk, forward and turning |');
    expect(report).toContain(`| Commit | ${NOT_AVAILABLE} |`);
    expect(report).toContain(`| GPU | ${NOT_AVAILABLE} |`);
    expect(report).toContain('| Runs | 1 s each; the continuous motion before the last one: 0 s |');
    expect(report?.match(/^\| (Fast|Beautiful)(, walking)? \| not available \|/gm)).toHaveLength(4);
  });

  it('leaves out the runs of a beautiful part whose tier never became ready, and says so', async () => {
    view();
    await finished(0);
    const first = kept();
    if (!first) throw new Error('the first part kept nothing');
    writeStored(KEPT, KeptPerf, { v: KEPT_PERF_VERSION, value: first }, 'session');
    const { opened, said } = await finished(2);
    expect(opened).toEqual([phaseUrl(window.location.href, 3)]);
    expect(said).toContain('Part 3 of 4. The beautiful view did not load: its runs are left out.');
    expect(kept()?.runs.filter((run) => run.tier === 'beautiful')).toEqual([]);
    expect(kept()?.boots.map((boot) => boot.tier)).toEqual(['fast', 'beautiful']);
  });

  it('measures a beautiful part once its tier is ready, and drops a run the tier left', async () => {
    view();
    await finished(0);
    const first = kept();
    if (!first) throw new Error('the first part kept nothing');
    writeStored(KEPT, KeptPerf, { v: KEPT_PERF_VERSION, value: first }, 'session');
    const governor = bridge.governor;
    governor?.setSetting('beautiful');
    governor?.setBeautifulReady(true);
    const whole = bridge.setWhole;
    bridge.setWhole = (on) => {
      whole(on);
      if (on) governor?.setBeautifulReady(false);
    };
    await finished(2);
    expect(
      kept()
        ?.runs.filter((run) => run.tier === 'beautiful')
        .map((run) => run.path),
    ).toEqual(['first']);
  });

  it('prints what it has when the browser keeps nothing between the loads', async () => {
    view();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const { report, opened } = await finished(0);
    vi.restoreAllMocks();
    expect(opened).toEqual([]);
    expect(report).toContain('#### What if (fast tier, the first view turning)');
    expect(report).toContain(`| Beautiful | The whole house, turning | ${NOT_AVAILABLE} |`);
  });

  it('measures nothing more once the page is gone', async () => {
    view();
    at(0);
    const scope = createScope();
    const opened: string[] = [];
    const result = measured(
      scope,
      () => {},
      (url) => opened.push(url),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    scope.end();
    await vi.advanceTimersByTimeAsync(200_000);
    expect(await result).toBeUndefined();
    expect(opened).toEqual([]);
  });

  it('opens only the loads its scenes need, from the first of them, and gives its data', async () => {
    view();
    const scenes = '&run=1&soak=0&scenes=fast-walk,beautiful-walk';
    const start = await finished(undefined, scenes);
    expect(start.opened).toEqual([phaseUrl(window.location.href, 1)]);
    const walk = await finished(1, scenes);
    expect(walk.report).toBeUndefined();
    expect(walk.said.at(-1)).toBe('Part 1 of 2. The page opens again…');
    expect(walk.opened).toEqual([phaseUrl(window.location.href, 3)]);
    expect(kept()?.runs.map((run) => [run.tier, run.path])).toEqual([['fast', 'walk']]);
    const last = await finished(3, scenes);
    expect(last.opened).toEqual([]);
    expect(last.said[0]).toBe('Part 2 of 2. Waiting for the view to settle…');
    expect(last.report).toContain('| Scenes | fast-walk, beautiful-walk |');
    expect(last.report).not.toContain('#### What if');
    const data = last.done && 'data' in last.done ? last.done.data : undefined;
    const parsed = MeasuredPerf.parse(JSON.parse(data ?? 'null'));
    expect(parsed.scenes).toEqual(['fast-walk', 'beautiful-walk']);
    expect(parsed.kept.boots.map((boot) => [boot.tier, boot.walk])).toEqual([
      ['fast', true],
      ['beautiful', true],
    ]);
  });

  it('records a walk that draws a frame every 13 s on until it has three frame times', async () => {
    view(13_000);
    const { done, opened } = await finished(1, '&run=12&soak=0&scenes=fast-walk');
    expect(opened).toEqual([]);
    const data = done && 'data' in done ? done.data : undefined;
    const [walk] = MeasuredPerf.parse(JSON.parse(data ?? 'null')).kept.runs;
    expect(walk?.path).toBe('walk');
    expect(walk?.frameMs).toEqual([13_000, 13_000, 13_000]);
    expect(bridge.recording).toBe(false);
  });

  it('starts again at the first load its scenes need from a load they do not', async () => {
    view();
    const { opened } = await finished(0, '&scenes=beautiful-house');
    expect(opened).toEqual([phaseUrl(window.location.href, 2)]);
  });

  it('refuses a scene it does not know, and measures nothing', async () => {
    view();
    const { done, opened, said } = await finished(undefined, '&scenes=fast-first,fast-run');
    expect(opened).toEqual([]);
    expect(done).toEqual({ refused: said[0] });
    expect(said).toEqual([expect.stringContaining('knows no scene "fast-run"')]);
  });
});
