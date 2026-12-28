import type { ParamValues } from '@my-home/shared';
import { fetchHome, openingOverridesApi, placementsApi } from '../../api';
import { timing } from '../hands/stats';
import type { LocateResult } from '../locate-report';
import type { PlanTransform } from './frame';
import type { LocateMap } from './map';
import type { Recorder } from './recorder';
import { TrajectoryTracker, type TrackingDecision } from './trajectory';
import { trajectoryMap } from './trajectory-map';
import { observeDepth, separation, walkingPose, type WalkingPose } from './trajectory-views';
import type { TrajectoryRequest, TrajectoryResponse } from './trajectory-worker';
import { evidencePoints, PassCollector } from './walk-evidence';
import { depthOf, depthSampler } from './xr-scan';
import type { LiveDevice } from '@my-home/shared/live';
import type { Figure } from '../../walk/figure';
import { deviceOf, trackedFigure } from './live-pose';
import type { LocateOptions } from './locate-run';
import { shareTracking } from './xr-live';
import { recordWalk } from './xr-walk-recording';

const SUFFIX = { start: ' · from your start', position: ' · heading uncertain', tracking: '' };

async function optionalPlacements(homeId: string, signal: AbortSignal) {
  try {
    return (await placementsApi.list(homeId, signal)).items;
  } catch {
    return [];
  }
}

async function optionalOverrides(homeId: string, signal: AbortSignal) {
  try {
    const { items } = await openingOverridesApi.list(homeId, signal);
    return new Map(items.map((override) => [override.useId, override.params]));
  } catch {
    return new Map<string, ParamValues>();
  }
}

export async function fetchTrajectoryReferences(homeId: string, signal: AbortSignal) {
  const [home, placements, overrides] = await Promise.all([
    fetchHome(homeId, signal),
    optionalPlacements(homeId, signal),
    optionalOverrides(homeId, signal),
  ]);
  signal.throwIfAborted();
  return { home, placements, overrides };
}

export function startTrajectory(
  map: LocateMap,
  result: LocateResult,
  session: XRSession,
  recorder: Recorder | null,
  row: HTMLElement,
  start: { homeId: string; figure: Figure },
  { quiet = false, onPose }: Pick<LocateOptions, 'quiet' | 'onPose'> = {},
) {
  const model = trajectoryMap(map);
  if (!model) return null;
  const tracker = new TrajectoryTracker(model);
  const diagnostics = recorder && recordWalk(recorder, row, !quiet);
  const shared = { pose: 0, hide: 0, keepalive: 0 };
  const report: NonNullable<LocateResult['walking']> = {
    status: 'pending',
    firstMs: null,
    evaluations: 0,
    rooms: 0,
    views: 0,
    noDepth: 0,
    searches: 0,
    wide: 0,
    searchMs: timing([]),
    losses: 0,
    lostMs: 0,
    shared,
  };
  const searchTimes: number[] = [];
  result.walking = report;
  const rooms = new Set<string>();
  const evidence = new PassCollector(new Date().toISOString());
  let latest: WalkingPose | null = null;
  let checked = false;
  let lastFrame: number | null = null;
  let published: ReturnType<TrajectoryTracker['position']> = null;
  let lastTracked: Figure | null = null;
  let started: number | undefined;
  let search: Worker | null = null;
  let busy = false;
  let failed = false;
  let score: number | null = null;
  let device: LiveDevice | null = null;
  const sharing = shareTracking(
    row,
    start.homeId,
    start.figure,
    () => ({
      position: published,
      checked: tracker.plan !== null,
      steady: tracker.steady,
      score,
      device,
    }),
    shared,
    quiet,
  );
  session.addEventListener('end', sharing.end, { once: true });

  function logCorrection(
    before: PlanTransform | null,
    decision: TrackingDecision,
    computeMs: number,
  ) {
    const adjustment = decision.adjustment;
    const after = tracker.target;
    if (!recorder || !adjustment || !after) return;
    if (adjustment.distanceM === 0 && adjustment.turnDeg === 0) return;
    const applied = adjustment.durationMs > 0 ? 'blend' : 'snap';
    const { best, margin } = decision;
    recorder.correction(
      { source: 'walk search', applied, confidence: best?.score, margin, before, after, computeMs },
      latest ?? { x: 0, z: 0 },
    );
  }

  function dispose() {
    search?.terminate();
    search = null;
    busy = false;
  }
  session.addEventListener('end', dispose, { once: true });

  function fail() {
    dispose();
    tracker.reset();
    diagnostics?.reset();
    failed = true;
    result.error ??= 'Walking position search stopped';
  }

  function schedule() {
    if (busy || failed) return;
    const work = tracker.takeWork();
    if (!work) return;
    const from = performance.now();
    try {
      const worker = (search ??= new Worker(new URL('./trajectory-worker.ts', import.meta.url), {
        type: 'module',
      }));
      worker.onmessage = ({ data }: MessageEvent<TrajectoryResponse>) => {
        if (worker !== search) return;
        const before = tracker.shown;
        const decision = tracker.complete(work, data.fits, performance.now());
        logCorrection(before, decision, data.computeMs);
        if (decision.best) report.evaluations++;
        report.searches++;
        if (work.input.global) report.wide++;
        searchTimes.push(data.computeMs);
        report.searchMs = timing(searchTimes);
        score = decision.best?.score ?? score;
        busy = false;
        diagnostics?.search(from, data.computeMs, work.input, decision);
      };
      const onError = () => {
        if (worker === search) fail();
      };
      worker.onerror = onError;
      worker.onmessageerror = onError;
      busy = true;
      worker.postMessage({ map: tracker.map, input: work.input } satisfies TrajectoryRequest);
    } catch {
      fail();
    }
  }

  let hinted = false;
  let lostStreak = false;

  function reanchor() {
    tracker.reanchor();
    evidence.end(latest?.t);
  }

  function lost() {
    published = null;
    report.status = 'lost';
    if (lostStreak || !latest) return false;
    lostStreak = true;
    tracker.reanchor();
    evidence.end(latest.t);
    diagnostics?.reset();
    return true;
  }

  function hint(plan: PlanTransform, matrix: ArrayLike<number>, now: number) {
    const pose = walkingPose(matrix, now);
    if (hinted || !pose) return;
    hinted = true;
    tracker.setHint(plan, pose);
  }

  function gather(info: XRCPUDepthInformation, view: XRView, pose: WalkingPose, floorY: number) {
    const plan = tracker.plan;
    if (!plan) return;
    const sampler = depthSampler(info);
    const points = evidencePoints(sampler, view.projectionMatrix, view.transform.matrix, floorY);
    evidence.add({ t: pose.t, origin: { x: pose.x, z: pose.z }, points, plan });
  }

  function collect(
    frame: XRFrame,
    view: XRView,
    pose: WalkingPose,
    floorY: number,
    recordDue: boolean,
    record: (info: XRCPUDepthInformation) => void,
  ) {
    if (!tracker.plan) evidence.add(null);
    const wanted = tracker.wantsDepth(pose);
    const gathering = tracker.plan !== null && evidence.wants(pose.t);
    if (!wanted && !recordDue && !gathering) return;
    const missing = (reason: string) => recorder?.line({ kind: 'depth-missing', reason });
    const info = depthOf(frame, view, recordDue ? missing : undefined);
    if (!info) {
      if (wanted) report.noDepth++;
      return;
    }
    const floor = tracker.floor ?? floorY;
    const observation = wanted
      ? observeDepth(pose, depthSampler(info), view.projectionMatrix, view.transform.matrix, floor)
      : null;
    if (observation || recordDue) record(info);
    if (observation) {
      tracker.observe(observation);
      report.views++;
    }
    if (gathering) gather(info, view, pose, floor);
  }

  return {
    evidence() {
      evidence.end();
      return evidence.passes;
    },
    reanchor,
    lost,
    hint,
    frame(
      frame: XRFrame,
      view: XRView,
      now: number,
      floor: number,
      base: PlanTransform,
      recordDue: boolean,
      record: (info: XRCPUDepthInformation) => void,
    ): PlanTransform | null {
      const pose = walkingPose(view.transform.matrix, now);
      if (!pose) {
        lost();
        return null;
      }
      lostStreak = false;
      started ??= now;
      tracker.step(pose, floor);
      if (latest) {
        const distance = separation(latest, pose);
        if (distance < 1) result.walkedM += distance;
      }
      latest = pose;
      device = deviceOf(view.transform.matrix, tracker.floor ?? floor);
      collect(frame, view, pose, floor, recordDue, record);
      schedule();
      const position = tracker.position(pose);
      published = position;
      if (position?.status === 'tracking') {
        lastTracked = trackedFigure(start.figure, position, device);
        onPose?.(lastTracked);
      }
      report.status = position?.status ?? (tracker.status === 'lost' ? 'lost' : 'pending');
      diagnostics?.frame(now, report.status, position, pose);
      if (position) {
        if (position.status !== 'start') report.firstMs ??= now - started;
        if (position.room) rooms.add(position.room);
        report.rooms = rooms.size;
      }
      const plan = position?.status === 'tracking' ? tracker.plan : null;
      if (report.firstMs !== null && !plan) {
        if (checked) report.losses++;
        report.lostMs += now - (lastFrame ?? now);
      }
      checked = plan !== null;
      lastFrame = now;
      return plan ? { ...plan, ty: base.ty } : null;
    },
    lastAt(): Figure | undefined {
      return lastTracked ?? undefined;
    },
    shown(base: PlanTransform): PlanTransform | null {
      const plan = tracker.shown;
      return plan ? { ...plan, ty: base.ty } : null;
    },
    get text() {
      if (failed) return 'Position search stopped';
      if (!tracker.steady) return 'Camera tracking is unsteady · hold the phone up and walk slowly';
      const position = published;
      if (!position)
        return tracker.status === 'lost'
          ? 'Finding your position again as you walk…'
          : 'Walk through the rooms with the camera facing ahead';
      const room =
        position.room ??
        (position.lastRoom ? `Room uncertain · last in ${position.lastRoom}` : 'Room uncertain');
      return `${room}${SUFFIX[position.status]}${sharing.text}`;
    },
  };
}
