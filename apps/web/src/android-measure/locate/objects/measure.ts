import { median } from '../../hands/stats';
import { categoryOf, type ObjectCategory } from './categories';
import { PHASE_LABEL, PHASES, phaseAt, type PhaseName, type Step } from './plan';
import { runs, type ObjectsReport, type PhaseReport } from './report';
import type { Found, Loaded, Masked, Segmented } from './types';

const SLOW_FRAME_MS = 50;

interface PhaseRun {
  phase: PhaseName;
  intervals: number[];
  work: number[];
  thermal: string[];
}

const blankCounts = (): Record<ObjectCategory, number> => ({
  people: 0,
  animals: 0,
  furniture: 0,
  other: 0,
});

const known = (values: readonly (number | null)[]) =>
  values.filter((value): value is number => value !== null);

export class ObjectsMeasure {
  private startedAt: number | null = null;
  private lastFrame: number | null = null;
  private readonly phases: PhaseRun[] = [];
  private readonly camera = { granted: false, width: 0, height: 0, frames: 0, withImage: 0 };
  private readonly read = { width: 0, height: 0, ms: [] as number[] };
  private models: Loaded[] = [];
  private mainDetector: Loaded | null = null;
  private readonly worker: number[] = [];
  private readonly roundTrip: number[] = [];
  private readonly main: number[] = [];
  private skippedFrames = 0;
  private detectorFrames = 0;
  private readonly counts = blankCounts();
  private readonly masks: Masked[] = [];
  private readonly segments: Segmented[] = [];
  private readonly failures = new Map<string, number>();
  private readonly memory: ObjectsReport['memory'] = {
    deviceGb: null,
    pageMb: { before: null, loaded: null, end: null },
    workerMb: { loaded: null, end: null },
    fetchedMb: null,
  };
  ready = false;
  done = false;
  waiting = 'while the models were loading';
  during = 'not started';

  constructor(granted: boolean, deviceGb: number | null, pageMb: number | null) {
    this.camera.granted = granted;
    this.memory.deviceGb = deviceGb;
    this.memory.pageMb.before = pageMb;
  }

  loaded(models: Loaded[], workerMb: number | null, fetchedMb: number, pageMb: number | null) {
    this.models = models;
    this.memory.workerMb.loaded = workerMb;
    this.memory.fetchedMb = fetchedMb;
    this.memory.pageMb.loaded = pageMb;
  }

  mainLoaded(loaded: Loaded) {
    this.mainDetector = loaded;
  }

  frame(time: number, image: { width: number; height: number } | null): Step | null {
    this.camera.frames++;
    if (image) {
      this.camera.withImage++;
      this.camera.width = image.width;
      this.camera.height = image.height;
    }
    if (!this.ready || this.done) return null;
    this.startedAt ??= time;
    const step = phaseAt(time - this.startedAt);
    const last = this.lastFrame;
    this.lastFrame = time;
    if (!step) {
      this.done = true;
      return null;
    }
    let run = this.phases[step.index];
    if (!run) {
      run = { phase: step.phase, intervals: [], work: [], thermal: [] };
      this.phases[step.index] = run;
    } else if (last !== null) run.intervals.push(time - last);
    return step;
  }

  get phase(): number {
    return this.phases.length - 1;
  }

  worked(ms: number) {
    if (!this.done) this.phases.at(-1)?.work.push(ms);
  }

  thermal(index: number, status: string | undefined) {
    this.phases[index]?.thermal.push(status ?? 'unknown');
  }

  readback(ms: number, width: number, height: number) {
    this.read.ms.push(ms);
    this.read.width = width;
    this.read.height = height;
  }

  private count(found: readonly Found[]) {
    this.detectorFrames++;
    for (const { name } of found) this.counts[categoryOf(name)]++;
  }

  detectedInWorker(ms: number, roundTripMs: number, found: readonly Found[]) {
    this.worker.push(ms);
    this.roundTrip.push(roundTripMs);
    this.count(found);
  }

  detectedOnMain(ms: number, found: readonly Found[]) {
    this.main.push(ms);
    this.count(found);
  }

  skipped() {
    this.skippedFrames++;
  }

  masked(result: Masked) {
    this.masks.push(result);
  }

  segmented(result: Segmented) {
    this.segments.push(result);
  }

  failed(step: string, error: string) {
    const key = `${step}: ${error}`;
    this.failures.set(key, (this.failures.get(key) ?? 0) + 1);
  }

  ended(pageMb: number | null, workerMb: number | null) {
    this.memory.pageMb.end = pageMb ?? this.memory.pageMb.end;
    this.memory.workerMb.end = workerMb ?? this.memory.workerMb.end;
  }

  private phaseReports(): PhaseReport[] {
    return this.phases.map(({ phase, intervals, work, thermal }, index) => {
      const slow = intervals.filter((interval) => interval > SLOW_FRAME_MS).length;
      return {
        phase,
        seconds: intervals.reduce((sum, interval) => sum + interval, 0) / 1000,
        planned: PHASES[index]?.seconds ?? 0,
        frame: runs(intervals),
        work: runs(work),
        slowShare: intervals.length ? slow / intervals.length : null,
        thermal: thermal.length ? thermal.join(' → ') : 'unknown',
      };
    });
  }

  private state(): string {
    if (this.done) return 'measured, every phase';
    if (!this.ready) return `ended ${this.waiting}: no phase was run`;
    const missing = PHASES.length - this.phases.length;
    const last = this.phases.at(-1);
    if (!last) return 'ended before the first phase';
    return `NOT COMPLETE: the session ended in phase ${this.phases.length} of ${PHASES.length} ("${PHASE_LABEL[last.phase]}")${missing ? `, ${missing} later ones did not run` : ''}`;
  }

  report(): ObjectsReport {
    const frames = this.detectorFrames;
    const perFrame = blankCounts();
    for (const category of Object.keys(perFrame) as ObjectCategory[])
      perFrame[category] = frames ? this.counts[category] / frames : 0;
    return {
      state: this.state(),
      during: this.during,
      camera: { ...this.camera },
      readback: { width: this.read.width, height: this.read.height, ms: runs(this.read.ms) },
      models: this.models,
      mainDetector: this.mainDetector,
      phases: this.phaseReports(),
      detector: {
        worker: runs(this.worker),
        roundTrip: runs(this.roundTrip),
        main: runs(this.main),
        skipped: this.skippedFrames,
        perFrame: frames ? perFrame : null,
      },
      mask: {
        ms: runs(known(this.masks.map(({ maskMs }) => maskMs))),
        coverage: median(known(this.masks.map(({ coverage }) => coverage))),
        embedMs: runs(known(this.masks.map(({ embedMs }) => embedMs))),
        dimensions: this.masks.find(({ dimensions }) => dimensions)?.dimensions ?? null,
      },
      edgetam: {
        prepMs: runs(known(this.segments.map(({ prepMs }) => prepMs))),
        encoderMs: runs(known(this.segments.map(({ encoderMs }) => encoderMs))),
        decoderMs: runs(known(this.segments.map(({ decoderMs }) => decoderMs))),
        coverage: median(known(this.segments.map(({ coverage }) => coverage))),
      },
      memory: this.memory,
      failures: [...this.failures].map(([key, times]) =>
        times > 1 ? `${key} (${times} times)` : key,
      ),
    };
  }
}
