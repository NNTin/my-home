import type { ObjectCategory } from './categories';
import { HOME_WAIT_MS, LOAD_MOST_MS, STEPS, variantOf, type PhaseName, type Step } from './plan';
import { runs, type ObjectsReport, type PhaseReport } from './report';
import type { Loaded } from './types';

const SLOW_FRAME_MS = 50;

export interface Detection {
  ms: number;
  answerMs: number;
  categories: readonly ObjectCategory[];
  encodeMs?: number;
  decodeMs?: number;
}

interface PhaseRun {
  phase: PhaseName;
  enteredAt: number;
  startedAt: number | null;
  loaded: Loaded | null;
  unavailable: string | null;
  loading: number[];
  running: number[];
  thermal: string[];
  detector: number[];
  answer: number[];
  encode: number[];
  decode: number[];
  skipped: number;
  counts: Record<ObjectCategory, number>;
}

const blankCounts = (): Record<ObjectCategory, number> => ({
  people: 0,
  animals: 0,
  furniture: 0,
  other: 0,
});

export class ObjectsMeasure {
  private waitingFrom: number | null = null;
  private home: ObjectsReport['home'] = 'not reached';
  private last: { index: number; state: Step['state']; time: number } | null = null;
  private readonly phases: PhaseRun[] = [];
  private readonly camera = { granted: false, width: 0, height: 0, frames: 0, withImage: 0 };
  private readonly read = { width: 0, height: 0, ms: [] as number[] };
  private readonly failures = new Map<string, number>();
  private readonly memory: ObjectsReport['memory'];
  done = false;

  constructor(granted: boolean, deviceGb: number | null, pageMb: number | null) {
    this.camera.granted = granted;
    this.memory = { deviceGb, pageMb: { before: pageMb, end: null } };
  }

  private enter(index: number, time: number): PhaseRun | null {
    const step = STEPS[index];
    if (!step) {
      this.done = true;
      return null;
    }
    const run: PhaseRun = {
      phase: step.phase,
      enteredAt: time,
      startedAt: variantOf(step.phase) ? null : time,
      loaded: null,
      unavailable: null,
      loading: [],
      running: [],
      thermal: [],
      detector: [],
      answer: [],
      encode: [],
      decode: [],
      skipped: 0,
      counts: blankCounts(),
    };
    this.phases[index] = run;
    return run;
  }

  private current(time: number, settled: boolean): PhaseRun | null {
    const index = this.phases.length - 1;
    if (index < 0) {
      this.waitingFrom ??= time;
      if (!settled && time - this.waitingFrom < HOME_WAIT_MS) return null;
      this.home = settled ? 'drawn' : 'not drawn';
      return this.enter(0, time);
    }
    const run = this.phases[index];
    const seconds = STEPS[index]?.seconds ?? 0;
    if (!run) return null;
    if (run.unavailable !== null) return this.enter(index + 1, time);
    if (run.startedAt === null) {
      if (run.loaded) {
        run.startedAt = time;
        return run;
      }
      if (time - run.enteredAt < LOAD_MOST_MS) return run;
      run.unavailable = `not ready in ${LOAD_MOST_MS / 1000} s`;
      return this.enter(index + 1, time);
    }
    return time - run.startedAt >= seconds * 1000 ? this.enter(index + 1, time) : run;
  }

  frame(
    time: number,
    image: { width: number; height: number } | null,
    settled: boolean,
  ): Step | null {
    this.camera.frames++;
    if (image) {
      this.camera.withImage++;
      this.camera.width = image.width;
      this.camera.height = image.height;
    }
    if (this.done) return null;
    const run = this.current(time, settled);
    if (!run) return null;
    const index = this.phases.length - 1;
    const state = run.startedAt === null ? 'loading' : 'running';
    const last = this.last;
    if (last?.index === index && last.state === state)
      (state === 'loading' ? run.loading : run.running).push(time - last.time);
    this.last = { index, state, time };
    const seconds = STEPS[index]?.seconds ?? 0;
    const leftS =
      run.startedAt === null ? null : Math.ceil(seconds - (time - run.startedAt) / 1000);
    return { index, phase: run.phase, state, leftS };
  }

  ready(index: number, loaded: Loaded) {
    const run = this.phases[index];
    if (run && run.startedAt === null && run.unavailable === null) run.loaded ??= loaded;
  }

  unavailable(index: number, reason: string) {
    const run = this.phases[index];
    if (run && run.startedAt === null) run.unavailable ??= reason;
  }

  get phase(): number {
    return this.phases.length - 1;
  }

  thermal(index: number, status: string | undefined) {
    this.phases[index]?.thermal.push(status ?? 'unknown');
  }

  readback(ms: number, width: number, height: number) {
    this.read.ms.push(ms);
    this.read.width = width;
    this.read.height = height;
  }

  detected(index: number, { ms, answerMs, categories, encodeMs, decodeMs }: Detection) {
    const run = this.phases[index];
    if (!run) return;
    run.detector.push(ms);
    run.answer.push(answerMs);
    if (encodeMs !== undefined) run.encode.push(encodeMs);
    if (decodeMs !== undefined) run.decode.push(decodeMs);
    for (const category of categories) run.counts[category]++;
  }

  skipped(index: number) {
    const run = this.phases[index];
    if (run) run.skipped++;
  }

  failed(step: string, error: string) {
    const key = `${step}: ${error}`;
    this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
  }

  ended(pageMb: number | null) {
    this.memory.pageMb.end = pageMb ?? this.memory.pageMb.end;
  }

  private phaseReports(): PhaseReport[] {
    return this.phases.map((run) => {
      const slow = run.running.filter((interval) => interval > SLOW_FRAME_MS).length;
      const frames = run.detector.length;
      const perFrame = blankCounts();
      for (const category of Object.keys(perFrame) as ObjectCategory[])
        perFrame[category] = frames ? run.counts[category] / frames : 0;
      return {
        phase: run.phase,
        loaded: run.loaded,
        unavailable: run.unavailable,
        loading: runs(run.loading),
        seconds: run.running.reduce((sum, interval) => sum + interval, 0) / 1000,
        frame: runs(run.running),
        slowShare: run.running.length ? slow / run.running.length : null,
        thermal: run.thermal.length ? run.thermal.join(' → ') : 'unknown',
        detector: runs(run.detector),
        answer: runs(run.answer),
        first: run.answer[0] ?? null,
        encode: runs(run.encode),
        decode: runs(run.decode),
        skipped: run.skipped,
        perFrame: frames ? perFrame : null,
      };
    });
  }

  private state(): string {
    if (this.done) return 'measured, every phase';
    const last = this.phases.at(-1);
    if (!last) return 'ended before the first phase';
    return `ended in the phase "${last.phase}"`;
  }

  report(): ObjectsReport {
    return {
      state: this.state(),
      home: this.home,
      camera: { ...this.camera },
      readback: { width: this.read.width, height: this.read.height, ms: runs(this.read.ms) },
      phases: this.phaseReports(),
      memory: this.memory,
      failures: [...this.failures].map(([key, times]) =>
        times > 1 ? `${key} (${times} times)` : key,
      ),
    };
  }
}
