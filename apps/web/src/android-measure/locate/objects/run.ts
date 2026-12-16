import type { ObjectCategory } from './categories';
import { HOME_WAIT_MS, LOAD_MOST_MS } from './plan';
import { runs, type ObjectsReport } from './report';

const SLOW_FRAME_MS = 50;

export type RunState = 'waiting' | 'loading' | 'running' | 'stopped';

export interface Detection {
  ms: number;
  answerMs: number;
  whole: boolean;
  categories: readonly ObjectCategory[];
}

const blankCounts = (): Record<ObjectCategory, number> => ({
  people: 0,
  animals: 0,
  furniture: 0,
  other: 0,
});

export class ObjectsRun {
  state: RunState = 'waiting';
  private waitingFrom: number | null = null;
  private loadingFrom = 0;
  private home: ObjectsReport['home'] = 'not reached';
  private readyMs: number | null = null;
  private stopped: string | null = null;
  private last: { state: RunState; time: number } | null = null;
  private readonly loading: number[] = [];
  private readonly running: number[] = [];
  private readonly detector: number[] = [];
  private readonly answer: number[] = [];
  private readonly counts = blankCounts();
  private readonly statuses: string[] = [];
  private readonly camera = { granted: false, width: 0, height: 0, frames: 0, withImage: 0 };
  private readonly read = { width: 0, height: 0, ms: [] as number[] };
  private readonly failures = new Map<string, number>();
  private notSent = 0;
  private wholes = 0;

  constructor(granted: boolean) {
    this.camera.granted = granted;
    if (!granted) this.stop('the session has no camera access');
  }

  private stop(reason: string) {
    this.state = 'stopped';
    this.stopped ??= reason;
  }

  private advance(time: number, settled: boolean) {
    if (this.state === 'waiting') {
      this.waitingFrom ??= time;
      if (!settled && time - this.waitingFrom < HOME_WAIT_MS) return;
      this.home = settled ? 'drawn' : 'not drawn';
      this.state = 'loading';
      this.loadingFrom = time;
    } else if (this.state === 'loading' && time - this.loadingFrom >= LOAD_MOST_MS)
      this.stop(`the detector was not ready in ${LOAD_MOST_MS / 1000} s`);
  }

  frame(time: number, image: { width: number; height: number } | null, settled: boolean): RunState {
    this.camera.frames++;
    if (image) {
      this.camera.withImage++;
      this.camera.width = image.width;
      this.camera.height = image.height;
    }
    this.advance(time, settled);
    const { state, last } = this;
    if (last?.state === state && state === 'loading') this.loading.push(time - last.time);
    if (last?.state === state && state === 'running') this.running.push(time - last.time);
    this.last = { state, time };
    return state;
  }

  ready(ms: number) {
    if (this.state !== 'loading') return;
    this.readyMs = ms;
    this.state = 'running';
  }

  unavailable(reason: string) {
    this.stop(reason);
  }

  get answers(): number {
    return this.detector.length;
  }

  thermal(status: string | undefined) {
    const known = status ?? 'unknown';
    if (this.statuses.at(-1) !== known) this.statuses.push(known);
  }

  readback(ms: number, width: number, height: number) {
    this.read.ms.push(ms);
    this.read.width = width;
    this.read.height = height;
  }

  detected({ ms, answerMs, whole, categories }: Detection) {
    if (whole) this.wholes++;
    this.detector.push(ms);
    this.answer.push(answerMs);
    for (const category of categories) this.counts[category]++;
  }

  skipped() {
    this.notSent++;
  }

  failed(error: string) {
    this.failures.set(error, (this.failures.get(error) ?? 0) + 1);
  }

  report(): Omit<ObjectsReport, 'tracking' | 'shared' | 'looks' | 'cats'> {
    const pictures = this.detector.length;
    const perPicture = blankCounts();
    for (const category of Object.keys(perPicture) as ObjectCategory[])
      perPicture[category] = pictures ? this.counts[category] / pictures : 0;
    const slow = this.running.filter((interval) => interval > SLOW_FRAME_MS).length;
    return {
      home: this.home,
      readyMs: this.readyMs,
      stopped: this.stopped,
      camera: { ...this.camera },
      readback: { width: this.read.width, height: this.read.height, ms: runs(this.read.ms) },
      seconds: this.running.reduce((sum, interval) => sum + interval, 0) / 1000,
      loading: runs(this.loading),
      frame: runs(this.running),
      slowShare: this.running.length ? slow / this.running.length : null,
      thermal: this.statuses.length ? this.statuses.join(' → ') : 'unknown',
      detector: runs(this.detector),
      answer: runs(this.answer),
      first: this.answer[0] ?? null,
      notSent: this.notSent,
      wholes: this.wholes,
      perPicture: pictures ? perPicture : null,
      failures: [...this.failures].map(([error, times]) =>
        times > 1 ? `${error} (${times} times)` : error,
      ),
    };
  }
}
