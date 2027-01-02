import { AppInfo, Thermal, THERMAL_STATES } from '@my-home/shared/android';
import {
  DIAGNOSTICS_ENTRY,
  FRAMES_ENTRY,
  readDiagnosticsRun,
  unzipStored,
  zipStored,
  type DiagnosticsApp,
  type DiagnosticsDevice,
  type DiagnosticsMeta,
  type DiagnosticsRun,
  type DiagnosticsSummary,
  type FrameTimes,
} from '@my-home/shared/diagnostics';
import type { PerfLine } from '@my-home/shared/locate';
import { deployedCommit } from '../../api';
import { diagnosticsApi } from '../../api/diagnostics';
import { graphicsNow } from '../../graphics/settings';
import { nativePort } from '../../native/port';
import { gpuTimesBetween } from '../../quality/frameWork';
import {
  arViewFrames,
  onGpuBetween,
  viewerFrames,
  type ViewerFrames,
} from '../../quality/renderCount';
import { attempt } from '../../save';
import type { Scope } from '../../scope/scope';
import { nativeClient } from '../client';
import { quantile } from '../hands/stats';
import type { Recorder } from './recorder';

export const DIAGNOSTICS_MOST_MS = 15 * 60_000;
export const DIAGNOSTICS_MOST_BYTES = 28_000_000;
const PERF_EVERY_MS = 1000;
const THERMAL_EVERY_MS = 5000;
const NOMINAL_FRAMES = 30;

export interface DiagnosticsChoice {
  on: boolean;
  frames: boolean;
}

export const diagnosticsChoice = (): DiagnosticsChoice => {
  const graphics = graphicsNow(true);
  return { on: graphics.diagnostics, frames: graphics.diagnostics && graphics.diagnosticsFrames };
};

const median = (values: readonly number[]) => quantile(values, 0.5) ?? 0;
const tenth = (v: number) => Math.round(v * 10) / 10;
const sum = (values: readonly number[]) => values.reduce((total, v) => total + v, 0);

export function frameTimes(intervals: readonly number[]): FrameTimes | null {
  if (intervals.length === 0) return null;
  return {
    p50: tenth(median(intervals)),
    p95: tenth(quantile(intervals, 0.95) ?? 0),
    max: tenth(intervals.reduce((most, v) => Math.max(most, v), -Infinity)),
  };
}

export function droppedOf(intervals: readonly number[], nominalMs: number): number {
  if (!(nominalMs > 0)) return 0;
  let dropped = 0;
  for (const interval of intervals) dropped += Math.max(0, Math.round(interval / nominalMs) - 1);
  return dropped;
}

const worse = (a: string | null, b: string | null) => {
  if (a === null) return b;
  if (b === null) return a;
  const order = THERMAL_STATES as readonly string[];
  return order.indexOf(b) > order.indexOf(a) ? b : a;
};

export interface CaptureSystem {
  now(): number;
  every(ms: number, run: () => void): () => void;
  frame(run: () => void): () => void;
  longTasks(record: (ms: number) => void): () => void;
  changes(target: Node, count: (n: number) => void): () => void;
  thermal(): Promise<string | null>;
  heapMb(): number | null;
  pixelRatio(): number;
  viewer(): ViewerFrames;
  arView(): ViewerFrames;
}

export type CaptureSummary = Omit<DiagnosticsSummary, 'firstFixMs' | 'endedBy' | 'error'>;

export interface DiagnosticsCapture {
  frame(time: number): void;
  worked(): void;
  layer(size: { width: number; height: number }): void;
  stop(): void;
  summary(): CaptureSummary;
}

interface Second {
  intervals: number[];
  late: number[];
  work: number[];
  tasks: number;
  taskMs: number;
  pageFrames: number;
  overlayChanges: number;
}

const blankSecond = (): Second => ({
  intervals: [],
  late: [],
  work: [],
  tasks: 0,
  taskMs: 0,
  pageFrames: 0,
  overlayChanges: 0,
});

export function startCapture(
  recorder: Recorder,
  overlay: Node,
  system: CaptureSystem,
): DiagnosticsCapture {
  let last: number | null = null;
  let began: number | null = null;
  let second = blankSecond();
  const all: number[] = [];
  const allWork: number[] = [];
  let nominal = 0;
  const totals = { frames: 0, dropped: 0, tasks: 0, taskMs: 0 };
  let layer: { width: number; height: number } | null = null;
  let thermal: string | null = null;
  let hottest: string | null = null;
  const atStart = { home: system.viewer(), ar: system.arView() };
  let at = atStart;
  let stopped = false;

  const readThermal = async () => {
    try {
      thermal = await system.thermal();
      hottest = worse(hottest, thermal);
    } catch {
      thermal = null;
    }
  };

  const perf = () => {
    const now = { home: system.viewer(), ar: system.arView() };
    const line: Omit<PerfLine, 't'> = {
      kind: 'perf',
      frames: second.intervals.length,
      dropped: droppedOf(second.intervals, nominal),
      frameMs: frameTimes(second.intervals),
      lateMs: frameTimes(second.late),
      workMs: frameTimes(second.work),
      busyMs: Math.round(sum(second.work)),
      longTasks: second.tasks,
      longTaskMs: Math.round(second.taskMs),
      pageFrames: second.pageFrames,
      viewerFrames: now.home.count - at.home.count,
      viewerMs: Math.round(now.home.ms - at.home.ms),
      viewerBeautiful: now.home.beautiful - at.home.beautiful,
      viewerTier: now.home.tier,
      viewerPixelRatio: now.home.pixelRatio,
      arFrames: now.ar.count - at.ar.count,
      arMs: Math.round(now.ar.ms - at.ar.ms),
      arOnGpu: onGpuBetween(at.ar.onGpu, now.ar.onGpu),
      viewerGpu: gpuTimesBetween(at.home.gpu, now.home.gpu),
      arGpu: gpuTimesBetween(at.ar.gpu, now.ar.gpu),
      overlayChanges: second.overlayChanges,
      pixelRatio: system.pixelRatio(),
      layer,
      thermal,
      heapMb: system.heapMb(),
    };
    recorder.line(line);
    at = now;
    second = blankSecond();
  };

  const stops = [
    system.every(PERF_EVERY_MS, perf),
    system.every(THERMAL_EVERY_MS, () => void readThermal()),
    system.frame(() => second.pageFrames++),
    system.longTasks((ms) => {
      totals.tasks++;
      totals.taskMs += ms;
      second.tasks++;
      second.taskMs += ms;
    }),
    system.changes(overlay, (n) => (second.overlayChanges += n)),
  ];
  void readThermal();

  return {
    frame(time) {
      totals.frames++;
      began = system.now();
      second.late.push(tenth(began - time));
      if (last !== null) {
        const interval = time - last;
        second.intervals.push(interval);
        all.push(interval);
        if (!nominal && all.length === NOMINAL_FRAMES) nominal = median(all);
        totals.dropped += droppedOf([interval], nominal);
      }
      last = time;
    },
    worked() {
      if (began === null) return;
      const ms = system.now() - began;
      began = null;
      second.work.push(ms);
      allWork.push(ms);
    },
    layer(size) {
      layer = size;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      perf();
      for (const stop of stops) stop();
    },
    summary: () => ({
      xrFrames: totals.frames,
      dropped: totals.dropped,
      frameMs: frameTimes(all),
      workMs: frameTimes(allWork),
      longTasks: totals.tasks,
      longTaskMs: Math.round(totals.taskMs),
      viewerFrames: system.viewer().count - atStart.home.count,
      viewerMs: Math.round(system.viewer().ms - atStart.home.ms),
      arFrames: system.arView().count - atStart.ar.count,
      corrections: recorder.corrections,
      thermal: hottest,
    }),
  };
}

type MemoryPerformance = Performance & { memory?: { usedJSHeapSize: number } };

const noStop = () => {};

function observeLongTasks(record: (ms: number) => void) {
  if (
    typeof PerformanceObserver === 'undefined' ||
    !PerformanceObserver.supportedEntryTypes.includes('longtask')
  )
    return noStop;
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) record(entry.duration);
  });
  observer.observe({ type: 'longtask' });
  return () => observer.disconnect();
}

function observeChanges(target: Node, count: (n: number) => void) {
  if (typeof MutationObserver === 'undefined') return noStop;
  const observer = new MutationObserver((records) => count(records.length));
  observer.observe(target, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  return () => observer.disconnect();
}

export function browserSystem(scope: Scope): CaptureSystem {
  const app = nativeClient(nativePort, scope);
  return {
    now: () => performance.now(),
    every: (ms, run) => scope.every(ms, run),
    frame(run) {
      let cancel = noStop;
      const tick = () => {
        run();
        cancel = scope.frame(tick);
      };
      cancel = scope.frame(tick);
      return () => cancel();
    },
    longTasks: observeLongTasks,
    changes: observeChanges,
    async thermal() {
      if (nativePort.state() !== 'bound') return null;
      return (await app.request('device.thermal', {}, Thermal, 2000)).status;
    },
    heapMb() {
      const used = (performance as MemoryPerformance).memory?.usedJSHeapSize;
      return used === undefined ? null : Math.round(used / 1e5) / 10;
    },
    pixelRatio: () => window.devicePixelRatio,
    viewer: viewerFrames,
    arView: arViewFrames,
  };
}

async function appOf(scope: Scope): Promise<DiagnosticsApp | null> {
  if (nativePort.state() !== 'bound') return null;
  try {
    const info = await nativeClient(nativePort, scope).request('app.info', {}, AppInfo, 2000);
    return {
      versionName: info.versionName,
      versionCode: info.versionCode,
      environment: info.environment,
    };
  } catch {
    return null;
  }
}

type DeviceNavigator = Navigator & { deviceMemory?: number };

export function deviceOf(): DiagnosticsDevice {
  const nav = navigator as DeviceNavigator;
  return {
    userAgent: nav.userAgent.slice(0, 400),
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory ?? null,
    screen: {
      width: window.screen.width,
      height: window.screen.height,
      pixelRatio: window.devicePixelRatio,
    },
  };
}

export interface Facts {
  commit: string | null;
  app: DiagnosticsApp | null;
}

export async function factsOf(scope: Scope): Promise<Facts> {
  const [commit, app] = await Promise.all([deployedCommit(scope.signal), appOf(scope)]);
  return { commit: commit ?? null, app };
}

export function buildRun(
  recording: Uint8Array<ArrayBuffer>,
  meta: DiagnosticsMeta,
  homeId: string,
): Uint8Array<ArrayBuffer> {
  const entries = unzipStored(recording).filter(
    (entry) => entry.name !== DIAGNOSTICS_ENTRY && (meta.frames || entry.name !== FRAMES_ENTRY),
  );
  const run = zipStored([
    ...entries,
    { name: DIAGNOSTICS_ENTRY, bytes: new TextEncoder().encode(JSON.stringify(meta)) },
  ]);
  readDiagnosticsRun(run, homeId);
  return run;
}

export const sentText = (run: DiagnosticsRun) =>
  `Diagnostics sent: ${(run.byteSize / 1e6).toFixed(1)} MB, kept until ${run.expiresAt.slice(0, 10)}`;

export async function sendRun(homeId: string, run: Uint8Array<ArrayBuffer>): Promise<string> {
  const outcome = await attempt(() => diagnosticsApi.send(homeId, run));
  return outcome.failure
    ? `Diagnostics not sent: ${outcome.failure.message}`
    : sentText(outcome.saved);
}
