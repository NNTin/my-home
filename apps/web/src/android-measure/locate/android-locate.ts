import { normalizeAngle, pointInPolygon, type HomeModel } from '@my-home/shared';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { fetchHome } from '../../api';
import type { Scope } from '../../scope/scope';
import { clearLocateStart, loadLocateStart } from '../../walk/walkSession';
import { clearPending, markPending, type DepthRequest } from '../locate-kept';
import type { LocateOutcome, LocateResult } from '../locate-report';
import { roomRenderer } from '../hands/draw';
import { sessionEnding } from '../hands/ending';
import { median, p95 } from '../hands/stats';
import { distanceField } from './field';
import {
  afterReset,
  between,
  corrected,
  headingOf,
  priorFrom,
  toHome,
  toXr,
  type Correction,
  type PlanTransform,
} from './frame';
import { locateMap, nearestKnown, type LocateMap } from './map';
import {
  CHECK_WINDOW,
  STRICT,
  TOLERANT,
  TOLERANT_DISTINCT_M,
  TOLERANT_DISTINCT_RAD,
  WIDE_WINDOW,
  coarseToFine,
  corrects,
  margin,
  refine,
  sample,
  search,
  shareOf,
  type Candidate,
  type PlanPoint,
  stepWithin,
  type SearchWindow,
} from './match';
import { thin, wallPoints } from './points';

export interface LocateOptions {
  overlay: HTMLElement;
  end: HTMLElement;
  scope: Scope;
  channel: string;
  depth: DepthRequest;
}

const MOST_MS = 15 * 60_000;
const FLOOR_AFTER_MS = 3000;
const FIX_COLLECT_MS = 4000;
const FIX_TURN_RAD = (300 * Math.PI) / 180;
const FIX_LONGEST_MS = 12_000;
const FIX_MIN_POINTS = 150;
const FIX_SHARE = 0.35;
const FIX_MARGIN = 0.08;
const CHECK_EVERY_MS = 10_000;
const CHECK_AFTER_M = 2;
const CHECK_COLLECT_MS = 1000;
const CHECK_SHARE = 0.35;
const BLEND_MS = 1000;
const SEARCH_BUDGET_MS = 12;
const KNOWN_WITHIN_M = 1;
const BUFFER_MOST = 4000;
const DEG = 180 / Math.PI;
const MOST_TRIES = 50;

type Phase = 'floor' | 'fix' | 'searching' | 'located';

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const timing = (values: readonly number[]) => ({ median: median(values), p95: p95(values) });

function button(parent: HTMLElement, text: string, onClick: () => void): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', onClick);
  parent.append(element);
  return element;
}

const COLOURS: Readonly<Record<string, readonly [number, number, number]>> = {
  high: [0.3, 1, 0.55],
  mid: [0.35, 0.75, 1],
  low: [1, 0.75, 0.25],
};

function mapLines(map: LocateMap, t: PlanTransform, floorY: number): number[] {
  const lines: number[] = [];
  const push = (x: number, y: number, z: number, c: readonly [number, number, number]) => {
    const p = toXr(t, x, y, z);
    lines.push(p.x, p.y, p.z, c[0], c[1], c[2]);
  };
  for (const s of map.segments) {
    const c = s.weight >= 1 ? COLOURS.high! : s.weight >= 0.8 ? COLOURS.mid! : COLOURS.low!;
    for (const y of [floorY, floorY + 2]) {
      push(s.ax, y, s.az, c);
      push(s.bx, y, s.bz, c);
    }
    for (const [x, z] of [
      [s.ax, s.az],
      [s.bx, s.bz],
    ] as const) {
      push(x, floorY, z, c);
      push(x, floorY + 2, z, c);
    }
  }
  return lines;
}

export default async function measureLocate(options: LocateOptions): Promise<LocateOutcome> {
  const { overlay, end, scope } = options;
  const start = loadLocateStart();
  if (!start)
    return {
      failed:
        'no walk-mode start: in the viewer, walk the figure to where you stand and face it the way the phone looks, then come back here',
    };
  let home: HomeModel;
  try {
    home = await fetchHome(start.homeId, scope.signal);
  } catch (error) {
    return { failed: `the home model: ${message(error)}` };
  }
  const figure = start.figure;
  const built = performance.now();
  const map = locateMap(home, figure.levelId);
  const field = distanceField(map.scored);
  const scored = map.scored;
  const rooms = home.rooms
    .filter((room) => room.levelId === figure.levelId)
    .map((room) => ({
      id: room.id,
      outline: room.outline.map((p) => [p.x.value, p.z.value] as [number, number]),
    }));
  const requested = ['local-floor', 'depth-sensing', 'hit-test', 'dom-overlay', 'plane-detection'];
  const result: LocateResult = {
    supported: false,
    requested,
    granted: [],
    channel: options.channel,
    depth: { asked: options.depth, usage: null, format: null, type: null, pauseResume: false },
    planeDetection: false,
    start: {
      inside: figure.levelId !== undefined,
      ageS: Math.round((Date.now() - start.savedAt) / 1000),
    },
    map: {
      segments: map.segments.length,
      scored: map.scored.length,
      known: map.known.length,
      buildMs: performance.now() - built,
    },
    fix: {
      attempts: 0,
      ms: null,
      points: 0,
      share: null,
      margin: null,
      moveCm: null,
      turnDeg: null,
      tries: [],
    },
    checks: {
      count: 0,
      accepted: 0,
      rejected: {},
      correctionCm: { median: null, p95: null },
      correctionDeg: { median: null, p95: null },
      sharePct: { median: null, p95: null },
      ms: { median: null, p95: null },
    },
    taps: {
      count: 0,
      matched: 0,
      priorCm: { median: null, p95: null },
      fixCm: { median: null, p95: null },
      currentCm: { median: null, p95: null },
    },
    areas: 0,
    walkedM: 0,
    resets: 0,
    resetsWithTransform: 0,
    frames: 0,
    frame: { median: null, p95: null },
    seconds: 0,
    endedBy: 'never started',
    error: null,
  };
  if (!navigator.xr) return { ...result, error: 'this browser has no WebXR' };
  let session: XRSession;
  markPending({ startedAt: new Date().toISOString().slice(11, 19), depth: options.depth });
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor', 'depth-sensing'],
      optionalFeatures: ['hit-test', 'dom-overlay', 'plane-detection'],
      domOverlay: { root: overlay },
      depthSensing: {
        usagePreference: ['cpu-optimized'],
        dataFormatPreference: ['luminance-alpha', 'float32', 'unsigned-short'],
        ...(options.depth === 'raw'
          ? { depthTypeRequest: ['raw', 'smooth'] as XRDepthType[] }
          : {}),
      },
    });
  } catch (error) {
    clearPending();
    return { ...result, error: message(error) };
  }
  result.supported = true;

  const panel = document.createElement('div');
  panel.className = 'android-hands';
  const prompt = document.createElement('p');
  const status = document.createElement('p');
  const row = document.createElement('div');
  row.className = 'android-hands-actions';
  panel.append(prompt, status, row);
  const reticle = document.createElement('div');
  reticle.className = 'android-locate-reticle';
  overlay.append(reticle, panel);
  panel.addEventListener('beforexrselect', (event) => event.preventDefault());

  let phase: Phase = 'floor';
  let floorX: number | null = null;
  let firstFrame: number | null = null;
  let prior: PlanTransform | null = null;
  let fixed: PlanTransform | null = null;
  let current: PlanTransform | null = null;
  let collectingUntil = 0;
  let fixStarted = 0;
  let attemptStarted = 0;
  let turned = 0;
  let turnedForAttempt = 0;
  let lastHeading: number | null = null;
  let buffer = new Map<string, PlanPoint>();
  let steps: Generator<void, Candidate[]> | null = null;
  let searchPoints: PlanPoint[] = [];
  let checkWanted = false;
  let checkStarted = 0;
  let checkWindowWide = false;
  let checkJob: {
    steps: Generator<void, Candidate[]>;
    points: PlanPoint[];
    window: SearchWindow;
    computeMs: number;
  } | null = null;
  let lastCheck = 0;
  let lastCheckAt: { x: number; z: number } | null = null;
  let blend: { from: PlanTransform; to: PlanTransform; startedAt: number } | null = null;
  let lastCamera: { x: number; z: number } | null = null;
  let lastArea = '';
  let lastTime: number | null = null;
  let centre: { x: number; y: number; z: number } | null = null;
  const areas = new Set<string>();
  const frameTimes: number[] = [];
  const checkCm: number[] = [];
  const checkDeg: number[] = [];
  const checkShare: number[] = [];
  const checkMs: number[] = [];
  const tapPrior: number[] = [];
  const tapFix: number[] = [];
  const tapCurrent: number[] = [];
  const depthActive = { on: true };
  const canPause =
    typeof session.pauseDepthSensing === 'function' &&
    typeof session.resumeDepthSensing === 'function';
  result.depth.pauseResume = canPause;

  const setDepth = (on: boolean) => {
    if (!canPause || depthActive.on === on) return;
    try {
      if (on) session.resumeDepthSensing!();
      else session.pauseDepthSensing!();
      depthActive.on = on;
    } catch (error) {
      result.error ??= `pausing depth: ${message(error)}`;
    }
  };

  const reject = (reason: string) => {
    result.checks.rejected[reason] = (result.checks.rejected[reason] ?? 0) + 1;
  };

  button(row, 'I am here', () => {
    if (!centre || !current || !prior) return;
    result.taps.count++;
    const errorUnder = (t: PlanTransform | null, into: number[]) => {
      if (!t || !centre) return;
      const p = toHome(t, centre.x, centre.y, centre.z);
      const near = nearestKnown(map.known, p.x, p.z);
      if (near && near.distance <= KNOWN_WITHIN_M) into.push(near.distance * 100);
    };
    const before = tapCurrent.length;
    errorUnder(current, tapCurrent);
    if (tapCurrent.length > before) {
      result.taps.matched++;
      errorUnder(prior, tapPrior);
      errorUnder(fixed, tapFix);
    }
  });
  button(row, 'Check now', () => {
    checkWanted = true;
  });

  const ending = sessionEnding(session, end, scope);
  let failedBy: string | null = null;
  const started = performance.now();
  const finished = new Promise<void>((resolve) => session.addEventListener('end', () => resolve()));
  const glCanvas = document.createElement('canvas');
  let centreSource: XRHitTestSource | undefined;
  try {
    const gl = glCanvas.getContext('webgl2', { xrCompatible: true });
    if (!gl) throw new Error('no WebGL2 context');
    await gl.makeXRCompatible();
    const layer = new XRWebGLLayer(session, gl, { alpha: true });
    await session.updateRenderState({ baseLayer: layer });
    const space = await session.requestReferenceSpace('local-floor');
    const viewer = await session.requestReferenceSpace('viewer');
    centreSource = await session.requestHitTestSource?.({ space: viewer });
    const draw = roomRenderer(gl);
    result.granted = [...(session.enabledFeatures ?? [])];
    result.planeDetection = result.granted.includes('plane-detection');
    try {
      result.depth.usage = session.depthUsage ?? null;
      result.depth.format = session.depthDataFormat ?? null;
      result.depth.type = session.depthType ?? null;
    } catch (error) {
      result.error = `depth sensing: ${message(error)}`;
    }
    if (result.depth.usage !== 'cpu-optimized') {
      result.error ??= `depth usage ${result.depth.usage ?? 'none'}: locating needs CPU-optimised depth`;
      void ending.stop('no CPU-optimised depth');
    }
    space.addEventListener('reset', (event) => {
      result.resets++;
      const moved = event.transform;
      if (moved && current) {
        const turn = new Vector3(0, 0, -1).applyQuaternion(
          new Quaternion(
            moved.orientation.x,
            moved.orientation.y,
            moved.orientation.z,
            moved.orientation.w,
          ),
        );
        current = afterReset(current, {
          x: moved.position.x,
          y: moved.position.y,
          z: moved.position.z,
          yaw: headingOf(turn.x, turn.z),
        });
        blend = null;
        result.resetsWithTransform++;
      }
      checkWanted = true;
      checkWindowWide = true;
    });
    const limit = scope.after(MOST_MS, () => void ending.stop(`the ${MOST_MS / 60_000} min limit`));
    session.addEventListener('end', () => limit());

    const readPoints = (frame: XRFrame, view: XRView, t: PlanTransform) => {
      if (floorX === null) return;
      let info: XRCPUDepthInformation | null | undefined;
      try {
        info = frame.getDepthInformation(view);
      } catch {
        info = null;
      }
      if (!info) return;
      const depth = info;
      const points = wallPoints(
        {
          width: depth.width,
          height: depth.height,
          depthAt: (u, v) => {
            try {
              return depth.getDepthInMeters(u, v);
            } catch {
              return null;
            }
          },
        },
        view.projectionMatrix,
        view.transform.matrix,
        floorX,
      );
      for (const p of thin(points.map((q) => toHome(t, q.x, q.y, q.z)))) {
        if (buffer.size >= BUFFER_MOST) break;
        const key = `${Math.round(p.x / 0.05)}:${Math.round(p.z / 0.05)}`;
        if (!buffer.has(key)) buffer.set(key, { x: p.x, z: p.z });
      }
    };

    const onFrame = (time: number, frame: XRFrame) => {
      session.requestAnimationFrame(onFrame);
      const pose = frame.getViewerPose(space);
      const view = pose?.views[0];
      if (!view) return;
      firstFrame ??= time;
      if (lastTime !== null) frameTimes.push(time - lastTime);
      lastTime = time;
      result.frames++;
      const now = performance.now();
      const camera = view.transform.position;
      const m = view.transform.matrix;
      const hit = centreSource
        ? frame.getHitTestResults(centreSource)[0]?.getPose(space)
        : undefined;
      centre = hit
        ? { x: hit.transform.position.x, y: hit.transform.position.y, z: hit.transform.position.z }
        : null;

      if (phase === 'floor') {
        if (hit && hit.transform.position.y < camera.y - 0.5) floorX = hit.transform.position.y;
        else if (time - firstFrame > FLOOR_AFTER_MS) floorX = 0;
        if (floorX !== null) {
          prior = priorFrom(
            figure,
            { x: camera.x, z: camera.z, forwardX: -m[8]!, forwardZ: -m[10]! },
            floorX,
          );
          current = prior;
          phase = 'fix';
          fixStarted = now;
          attemptStarted = now;
          turned = 0;
          lastHeading = null;
          collectingUntil = now + FIX_COLLECT_MS;
          buffer = new Map();
          result.fix.attempts = 1;
        }
      }

      if (blend && current) {
        const f = Math.min(1, (now - blend.startedAt) / BLEND_MS);
        const dyaw = normalizeAngle(blend.to.yaw - blend.from.yaw);
        current = {
          yaw: normalizeAngle(blend.from.yaw + dyaw * f),
          tx: blend.from.tx + (blend.to.tx - blend.from.tx) * f,
          tz: blend.from.tz + (blend.to.tz - blend.from.tz) * f,
          ty: blend.to.ty,
        };
        if (f >= 1) blend = null;
      }

      if (phase === 'fix' && current) {
        readPoints(frame, view, current);
        const heading = headingOf(-m[8]!, -m[10]!);
        if (lastHeading !== null) turned += Math.abs(normalizeAngle(heading - lastHeading));
        lastHeading = heading;
        const enough =
          now >= collectingUntil &&
          buffer.size >= FIX_MIN_POINTS &&
          (turned >= FIX_TURN_RAD || now - attemptStarted >= FIX_LONGEST_MS);
        if (enough) {
          searchPoints = sample([...buffer.values()]);
          turnedForAttempt = turned;
          steps = coarseToFine(field, scored, searchPoints, WIDE_WINDOW, TOLERANT);
          phase = 'searching';
        }
      } else if (phase === 'searching' && steps && current) {
        const stepped = stepWithin(steps, SEARCH_BUDGET_MS);
        const done = stepped.done ? stepped.value : null;
        if (done) {
          steps = null;
          const best = done[0];
          const refined: Correction | null = best
            ? refine(field, scored, searchPoints, best, 8, TOLERANT.zero)
            : null;
          const moved = refined ? corrects(refined, searchPoints) : [];
          const share = refined ? shareOf(field, scored, moved, TOLERANT) : 0;
          const strict = refined ? shareOf(field, scored, moved, STRICT) : null;
          const gap = margin(done, TOLERANT_DISTINCT_M, TOLERANT_DISTINCT_RAD);
          const accepted = refined !== null && share >= FIX_SHARE && gap >= FIX_MARGIN;
          const offset = refined
            ? between(current, corrected(current, refined), camera.x, camera.z)
            : null;
          if (result.fix.tries.length < MOST_TRIES)
            result.fix.tries.push({
              points: searchPoints.length,
              share: refined ? share : null,
              strict,
              turnedDeg: turnedForAttempt * DEG,
              margin: gap,
              offsetCm: offset ? offset.moveM * 100 : null,
              turnDeg: offset ? offset.turnRad * DEG : null,
              ms: now - attemptStarted,
              outcome: accepted
                ? 'accepted'
                : !refined
                  ? 'no pose'
                  : share < FIX_SHARE
                    ? 'low matching'
                    : 'small margin',
            });
          if (refined && accepted) {
            current = corrected(current, refined);
            fixed = current;
            const moved = prior ? between(prior, current, camera.x, camera.z) : null;
            result.fix = {
              ...result.fix,
              ms: now - fixStarted,
              points: searchPoints.length,
              share,
              margin: gap,
              moveCm: moved ? moved.moveM * 100 : null,
              turnDeg: moved ? moved.turnRad * DEG : null,
            };
            phase = 'located';
            clearLocateStart();
            lastCheck = now;
            lastCheckAt = { x: camera.x, z: camera.z };
            setDepth(false);
          } else {
            result.fix = { ...result.fix, share: null, margin: gap, points: searchPoints.length };
            result.fix.attempts++;
            buffer = new Map();
            collectingUntil = now + FIX_COLLECT_MS;
            attemptStarted = now;
            turned = 0;
            lastHeading = null;
            phase = 'fix';
          }
        }
      } else if (phase === 'located' && current) {
        const here = toHome(current, camera.x, camera.y, camera.z);
        const area =
          rooms.find((room) => pointInPolygon([here.x, here.z], room.outline))?.id ?? 'outside';
        areas.add(area);
        const entered = lastArea !== '' && area !== lastArea;
        lastArea = area;
        if (lastCamera) {
          const step = Math.hypot(camera.x - lastCamera.x, camera.z - lastCamera.z);
          if (step < 1) result.walkedM += step;
        }
        lastCamera = { x: camera.x, z: camera.z };
        const walked = lastCheckAt
          ? Math.hypot(camera.x - lastCheckAt.x, camera.z - lastCheckAt.z)
          : 0;
        if (
          checkStarted === 0 &&
          !checkJob &&
          !blend &&
          (checkWanted || entered || now - lastCheck >= CHECK_EVERY_MS || walked >= CHECK_AFTER_M)
        ) {
          checkWanted = false;
          checkStarted = now;
          buffer = new Map();
          setDepth(true);
        }
        if (checkStarted > 0) {
          readPoints(frame, view, current);
          if (now - checkStarted >= CHECK_COLLECT_MS) {
            result.checks.count++;
            const points = sample([...buffer.values()]);
            const window = checkWindowWide ? WIDE_WINDOW : CHECK_WINDOW;
            checkStarted = 0;
            checkWindowWide = false;
            setDepth(false);
            if (points.length < FIX_MIN_POINTS / 3) {
              reject('few wall points');
              lastCheck = now;
              lastCheckAt = { x: camera.x, z: camera.z };
            } else
              checkJob = {
                steps:
                  window === WIDE_WINDOW
                    ? coarseToFine(field, scored, points, window, TOLERANT)
                    : search(field, scored, points, window, TOLERANT),
                points,
                window,
                computeMs: 0,
              };
          }
        } else if (checkJob) {
          const job = checkJob;
          const budget = performance.now();
          const stepped = stepWithin(job.steps, SEARCH_BUDGET_MS);
          const done = stepped.done ? stepped.value : null;
          if (done) {
            const best = done[0];
            const refined = best ? refine(field, scored, job.points, best, 8, TOLERANT.zero) : null;
            const share = refined
              ? shareOf(field, scored, corrects(refined, job.points), TOLERANT)
              : 0;
            if (!refined || share < CHECK_SHARE) reject('low matching');
            else if (
              Math.hypot(refined.dx, refined.dz) > job.window.reach + 0.05 ||
              Math.abs(refined.dyaw) > job.window.turn + 0.01
            )
              reject('outside the window');
            else {
              const target = corrected(current, refined);
              const moved = between(current, target, camera.x, camera.z);
              checkCm.push(moved.moveM * 100);
              checkDeg.push(moved.turnRad * DEG);
              checkShare.push(share * 100);
              result.checks.accepted++;
              blend = { from: current, to: target, startedAt: now };
            }
            checkJob = null;
            lastCheck = now;
            lastCheckAt = { x: camera.x, z: camera.z };
          }
          job.computeMs += performance.now() - budget;
          if (done) checkMs.push(job.computeMs);
        }
      }

      const matrix = new Matrix4()
        .fromArray(Array.from(view.projectionMatrix))
        .multiply(new Matrix4().fromArray(Array.from(view.transform.inverse.matrix)));
      const viewport = layer.getViewport(view) ?? { x: 0, y: 0, width: 1, height: 1 };
      const lines = current && floorX !== null ? mapLines(map, current, floorX + current.ty) : [];
      draw(
        layer.framebuffer,
        viewport,
        new Float32Array(matrix.elements),
        { triangles: [], lines },
        [],
        [0, 0, 0, 0],
      );

      const text =
        phase === 'floor'
          ? 'Point the phone at the floor'
          : phase === 'fix'
            ? `Turn around slowly, all the way, looking at the walls (${Math.round(turned * DEG)}° of 300°, ${buffer.size} points)${result.fix.attempts > 1 ? `, attempt ${result.fix.attempts}` : ''}`
            : phase === 'searching'
              ? 'Finding you in the model…'
              : 'Located. Walk through the rooms and outside; on a room corner, doorway or building corner, aim the centre at it on the floor and tap I am here.';
      if (prompt.textContent !== text) prompt.textContent = text;
      const line = `checks ${result.checks.count} (${result.checks.accepted} accepted), taps ${result.taps.count}, walked ${result.walkedM.toFixed(1)} m`;
      if (status.textContent !== line) status.textContent = line;
    };
    session.requestAnimationFrame(onFrame);
    await finished;
  } catch (error) {
    result.error = message(error);
    failedBy = 'an error';
    try {
      await session.end();
    } catch {
      failedBy = 'an error, after the session had ended';
    }
  } finally {
    clearPending();
    ending.detach();
    centreSource?.cancel();
    panel.remove();
    reticle.remove();
  }
  result.areas = areas.size;
  result.frame = timing(frameTimes);
  result.checks.correctionCm = timing(checkCm);
  result.checks.correctionDeg = timing(checkDeg);
  result.checks.sharePct = timing(checkShare);
  result.checks.ms = timing(checkMs);
  result.taps.priorCm = timing(tapPrior);
  result.taps.fixCm = timing(tapFix);
  result.taps.currentCm = timing(tapCurrent);
  result.seconds = (performance.now() - started) / 1000;
  result.endedBy = failedBy ?? ending.endedBy();
  return result;
}
