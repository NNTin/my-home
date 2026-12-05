import { normalizeAngle, pointInPolygon } from '@my-home/shared';
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Scope } from '../../scope/scope';
import { clearLocateStart, loadLocateStart } from '../../walk/walkSession';
import { clearPending, markPending, type DepthRequest } from '../locate-kept';
import type { LocateOutcome, LocateResult } from '../locate-report';
import { roomRenderer } from '../hands/draw';
import { sessionEnding } from '../hands/ending';
import { cameraReader, readbackSize } from '../hands/readback';
import { median, p95 } from '../hands/stats';
import { distanceField } from './field';
import {
  afterReset,
  between,
  corrected,
  headingOf,
  priorFrom,
  toHome,
  type PlanTransform,
} from './frame';
import { locateMap, nearestKnown } from './map';
import { stepWithin, type Candidate, type PlanPoint, type SearchWindow } from './match';
import { DEFAULT_PARAMS, type LocateParams } from './params';
import { checkSearch, judgeCheck } from './pipeline';
import { firstFix, recoveryFor, type FirstFix } from './recovery';
import { startRecorder, type Recorder } from './recorder';
import { rounded } from './recording';
import { withTrajectoryObjects } from './trajectory-objects';
import { mapLines } from './xr-overlay';
import { finishLocateRecording } from './xr-recording';
import { depthOf, depthRecord, pointCollection } from './xr-scan';
import { fetchTrajectoryReferences, startTrajectory } from './xr-trajectory';

export interface LocateOptions {
  overlay: HTMLElement;
  end: HTMLElement;
  scope: Scope;
  channel: string;
  depth: DepthRequest;
  record?: boolean;
  commit?: string | undefined;
  params?: LocateParams;
}

export interface LocateRecordingFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  seconds: number;
}

export interface LocateRun {
  outcome: LocateOutcome;
  recording?: LocateRecordingFile;
}

const MOST_MS = 15 * 60_000;
const FLOOR_AFTER_MS = 3000;
const BLEND_MS = 1000;
const SEARCH_BUDGET_MS = 12;
const KNOWN_WITHIN_M = 1;
const DEG = 180 / Math.PI;
const MOST_TRIES = 50;
const RECORDED_CANDIDATES = 20;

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

const candidatesOf = (candidates: readonly Candidate[]): Candidate[] =>
  candidates.slice(0, RECORDED_CANDIDATES).map((c) => ({
    dx: +c.dx.toFixed(3),
    dz: +c.dz.toFixed(3),
    dyaw: +c.dyaw.toFixed(5),
    pivotX: +c.pivotX.toFixed(3),
    pivotZ: +c.pivotZ.toFixed(3),
    share: +c.share.toFixed(4),
  }));

async function sha256Of(text: string): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export default async function measureLocate(options: LocateOptions): Promise<LocateRun> {
  const { overlay, end, scope } = options;
  const params = options.params ?? DEFAULT_PARAMS;
  const start = loadLocateStart();
  if (!start)
    return {
      outcome: {
        failed:
          'no walk-mode start: save a position in the viewer’s walk mode, then come back here',
      },
    };
  let references: Awaited<ReturnType<typeof fetchTrajectoryReferences>>;
  try {
    references = await fetchTrajectoryReferences(start.homeId, scope.signal);
  } catch (error) {
    return { outcome: { failed: `the home model: ${message(error)}` } };
  }
  const figure = start.figure;
  const built = performance.now();
  const { home, placements } = references;
  const map = withTrajectoryObjects(locateMap(home, figure.levelId, params.scoredMinM), placements);
  const field = distanceField(map.scored);
  const scored = map.scored;
  const rooms = home.rooms
    .filter((room) => room.levelId === figure.levelId)
    .map((room) => ({
      id: room.id,
      name: room.name,
      outline: room.outline.map((p) => [p.x.value, p.z.value] as [number, number]),
    }));
  const recording = options.record === true;
  const modelSha256 = recording ? await sha256Of(JSON.stringify(home)) : null;
  const requested = [
    'local-floor',
    'depth-sensing',
    'hit-test',
    'dom-overlay',
    'plane-detection',
    ...(recording ? ['camera-access'] : []),
  ];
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
    recording: null,
  };
  if (!navigator.xr) return { outcome: { ...result, error: 'this browser has no WebXR' } };
  let session: XRSession;
  markPending({ startedAt: new Date().toISOString().slice(11, 19), depth: options.depth });
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor', 'depth-sensing'],
      optionalFeatures: [
        'hit-test',
        'dom-overlay',
        'plane-detection',
        ...(recording ? ['camera-access'] : []),
      ],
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
    return { outcome: { ...result, error: message(error) } };
  }
  result.supported = true;
  const startedAt = new Date();
  const recorder: Recorder | null = recording ? startRecorder() : null;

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
  let collectFrom = 0;
  let fixStarted = 0;
  let attemptStarted = 0;
  let turned = 0;
  let turnedForAttempt = 0;
  let lastHeading: number | null = null;
  const recovery = recoveryFor(map);
  const collection = pointCollection(params, recovery !== undefined);
  const walking = startTrajectory(map, result, session);
  const placeName = (camera: { x: number; y: number; z: number }, plan: PlanTransform) => {
    const here = toHome(plan, camera.x, camera.y, camera.z);
    return (
      rooms.find((room) => pointInPolygon([here.x, here.z], room.outline))?.name ??
      'the current level'
    );
  };
  const partialPosition = (
    found: FirstFix,
    plan: PlanTransform,
    camera: { x: number; y: number; z: number },
  ) => {
    if (found.outcome === 'position only' && found.refined)
      result.fix.positionArea = placeName(camera, corrected(plan, found.refined));
  };
  const overlayPlan = () =>
    phase !== 'located' && (walking || result.fix.positionArea) ? null : current;
  let steps: Generator<void, FirstFix> | null = null;
  let searchPoints: PlanPoint[] = [];
  let checkWanted = false;
  let checkStarted = 0;
  let checkWindowWide = false;
  let checkJob: {
    steps: Generator<void, Candidate[]>;
    points: PlanPoint[];
    window: SearchWindow;
    wide: boolean;
    from: number;
    computeMs: number;
  } | null = null;
  let lastCheck = 0;
  let lastCheckAt: { x: number; z: number } | null = null;
  let blend: { from: PlanTransform; to: PlanTransform; startedAt: number } | null = null;
  let lastCamera: { x: number; z: number } | null = null;
  let lastArea = '';
  let lastTime: number | null = null;
  let lastPrompt = '';
  let frameIndex = 0;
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
  const sinceStart = (now: number) => recorder?.since(now) ?? 0;

  const setDepth = (on: boolean) => {
    if (recorder?.active && !on) return;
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
    if (walking && phase !== 'located') return;
    result.taps.count++;
    recorder?.line({ kind: 'tap', point: { ...centre } });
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
  if (!walking)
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
    const binding = recorder
      ? (new XRWebGLBinding(session, gl) as unknown as {
          getCameraImage(camera: object): WebGLTexture | null;
        })
      : null;
    let reader: ((image: WebGLTexture) => ImageData) | null = null;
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
      walking?.reset();
      const moved = event.transform;
      let applied: { x: number; y: number; z: number; yaw: number } | null = null;
      if (moved && current) {
        const turn = new Vector3(0, 0, -1).applyQuaternion(
          new Quaternion(
            moved.orientation.x,
            moved.orientation.y,
            moved.orientation.z,
            moved.orientation.w,
          ),
        );
        applied = {
          x: moved.position.x,
          y: moved.position.y,
          z: moved.position.z,
          yaw: headingOf(turn.x, turn.z),
        };
        current = afterReset(current, applied);
        blend = null;
        result.resetsWithTransform++;
      }
      recorder?.line({ kind: 'reset', transform: applied });
      checkWanted = true;
      checkWindowWide = true;
    });
    const limit = scope.after(MOST_MS, () => void ending.stop(`the ${MOST_MS / 60_000} min limit`));
    session.addEventListener('end', () => limit());

    const recordDepth = (
      info: XRCPUDepthInformation,
      view: XRView,
      plan: PlanTransform,
      use: 'fix' | 'check' | 'between',
    ) => {
      if (!recorder?.active || floorX === null) return;
      recorder.line(
        depthRecord(
          info,
          view,
          floorX,
          plan,
          use,
          frameIndex,
          result.depth.format ?? 'luminance-alpha',
        ),
      );
    };

    const readPoints = (frame: XRFrame, view: XRView, t: PlanTransform, use: 'fix' | 'check') => {
      if (floorX === null) return;
      const info = depthOf(frame, view);
      if (!info) return;
      recordDepth(info, view, t, use);
      collection.read(info, view, floorX, t, use);
    };

    const showStatus = () => {
      const text =
        phase === 'floor'
          ? 'Point the phone at the floor'
          : walking
            ? walking.text
            : phase === 'fix'
              ? `Turn around slowly, all the way, looking at the walls (${Math.round(turned * DEG)}° of ${Math.round(params.fixTurnRad * DEG)}°, ${collection.size} points)${result.fix.attempts > 1 ? `, attempt ${result.fix.attempts}` : ''}`
              : phase === 'searching'
                ? 'Finding you in the model…'
                : 'Located. Walk through the rooms and outside; on a room corner, doorway or building corner, aim the centre at it on the floor and tap I am here.';
      if (prompt.textContent !== text) prompt.textContent = text;
      if (phase !== lastPrompt) {
        lastPrompt = phase;
        recorder?.line({ kind: 'prompt', text: phase });
      }
      const recordingNote = recorder
        ? recorder.active
          ? ', recording'
          : ', recording stopped'
        : '';
      const line = result.walking
        ? `${result.walking.evaluations} position checks · walked ${result.walkedM.toFixed(1)} m${recordingNote}`
        : result.fix.positionArea
          ? `Last scan found a position near ${result.fix.positionArea} · heading uncertain${recordingNote}`
          : `checks ${result.checks.count} (${result.checks.accepted} accepted), taps ${result.taps.count}, walked ${result.walkedM.toFixed(1)} m${recordingNote}`;
      if (status.textContent !== line) status.textContent = line;
    };

    const paint = (view: XRView) => {
      const matrix = new Matrix4()
        .fromArray(Array.from(view.projectionMatrix))
        .multiply(new Matrix4().fromArray(Array.from(view.transform.inverse.matrix)));
      const viewport = layer.getViewport(view) ?? { x: 0, y: 0, width: 1, height: 1 };
      const plan = overlayPlan();
      const lines = plan && floorX !== null ? mapLines(map, plan, floorX + plan.ty) : [];
      draw(
        layer.framebuffer,
        viewport,
        new Float32Array(matrix.elements),
        { triangles: [], lines },
        [],
        [0, 0, 0, 0],
      );
    };

    const renderFrame = (view: XRView) => {
      paint(view);
      showStatus();
    };

    const followWalk = (frame: XRFrame, view: XRView, now: number) => {
      if (!walking || floorX === null || !current) return false;
      const base = current;
      const plan = walking.frame(
        frame,
        view,
        now,
        floorX,
        base,
        recorder?.depthDue() ?? false,
        (info) => recordDepth(info, view, base, 'between'),
      );
      phase = plan ? 'located' : 'fix';
      if (plan) {
        current = plan;
        if (!fixed) clearLocateStart();
        fixed ??= plan;
      }
      return true;
    };

    const startOnFloor = (time: number, now: number, view: XRView, hitY: number | undefined) => {
      const { position: camera, matrix } = view.transform;
      const measured = hitY !== undefined && hitY < camera.y - 0.5;
      if (measured) floorX = hitY;
      else if (time - (firstFrame ?? time) > FLOOR_AFTER_MS) floorX = 0;
      if (floorX === null) return;
      recorder?.line({ kind: 'floor', floorX, how: measured ? 'hit test' : 'local-floor' });
      prior = priorFrom(
        figure,
        { x: camera.x, z: camera.z, forwardX: -(matrix[8] ?? 0), forwardZ: -(matrix[10] ?? 1) },
        floorX,
      );
      current = prior;
      phase = 'fix';
      fixStarted = now;
      attemptStarted = now;
      collectFrom = sinceStart(now);
      turned = 0;
      lastHeading = null;
      collectingUntil = now + params.fixCollectMs;
      collection.clear();
      result.fix.attempts = 1;
    };

    const onFrame = (time: number, frame: XRFrame) => {
      session.requestAnimationFrame(onFrame);
      const pose = frame.getViewerPose(space);
      const view = pose?.emulatedPosition ? undefined : pose?.views[0];
      if (!view) {
        if (walking?.reset()) recorder?.line({ kind: 'reset', transform: null });
        showStatus();
        return;
      }
      firstFrame ??= time;
      if (lastTime !== null) frameTimes.push(time - lastTime);
      lastTime = time;
      result.frames++;
      frameIndex++;
      const now = performance.now();
      const camera = view.transform.position;
      const m = view.transform.matrix;
      const hit = centreSource
        ? frame.getHitTestResults(centreSource)[0]?.getPose(space)
        : undefined;
      centre = hit
        ? { x: hit.transform.position.x, y: hit.transform.position.y, z: hit.transform.position.z }
        : null;
      recorder?.line({
        kind: 'frame',
        i: frameIndex,
        pose: rounded(m, 5),
        phase,
        plan: current ? { ...current } : null,
      });

      const xrCamera = (view as unknown as { camera?: { width: number; height: number } }).camera;
      if (recorder?.cameraDue() && binding && xrCamera) {
        if (!reader) {
          const size = readbackSize(xrCamera.width, xrCamera.height, 360);
          reader = cameraReader(gl, size.width, size.height);
        }
        const image = binding.getCameraImage(xrCamera);
        if (image) recorder.camera(reader(image));
      }

      if (phase === 'floor') startOnFloor(time, now, view, hit?.transform.position.y);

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

      if (followWalk(frame, view, now)) {
        renderFrame(view);
        return;
      }
      const collecting = phase === 'fix' || checkStarted > 0;
      if (!collecting && current && floorX !== null && recorder?.depthDue()) {
        const info = depthOf(frame, view);
        if (info) recordDepth(info, view, current, 'between');
      }

      if (phase === 'fix' && current) {
        readPoints(frame, view, current, 'fix');
        const heading = headingOf(-m[8]!, -m[10]!);
        if (lastHeading !== null) turned += Math.abs(normalizeAngle(heading - lastHeading));
        lastHeading = heading;
        const enough =
          now >= collectingUntil &&
          collection.size >= params.fixMinPoints &&
          (turned >= params.fixTurnRad || now - attemptStarted >= params.fixLongestMs);
        if (enough) {
          const { points, rays } = collection.fix();
          searchPoints = points;
          turnedForAttempt = turned;
          steps = firstFix(field, scored, searchPoints, params, recovery, rays);
          phase = 'searching';
        }
      } else if (phase === 'searching' && steps && current) {
        const stepped = stepWithin(steps, SEARCH_BUDGET_MS);
        const done = stepped.done ? stepped.value : null;
        if (done) {
          steps = null;
          const { refined, share, strict, margin: gap, outcome, candidates } = done;
          partialPosition(done, current, camera);
          const offset = refined
            ? between(current, corrected(current, refined), camera.x, camera.z)
            : null;
          recorder?.line({
            kind: 'attempt',
            n: result.fix.attempts,
            from: collectFrom,
            to: sinceStart(now),
            points: searchPoints.length,
            candidates: candidatesOf(candidates),
            refined: refined ? { ...refined, share } : null,
            share,
            strict,
            margin: gap,
            outcome,
          });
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
              outcome,
            });
          if (refined && outcome === 'accepted') {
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
            delete result.fix.positionArea;
            lastCheckAt = { x: camera.x, z: camera.z };
            setDepth(false);
          } else {
            result.fix = { ...result.fix, share: null, margin: gap, points: searchPoints.length };
            result.fix.attempts++;
            collection.clear();
            collectingUntil = now + params.fixCollectMs;
            attemptStarted = now;
            collectFrom = sinceStart(now);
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
          (checkWanted ||
            entered ||
            now - lastCheck >= params.checkEveryMs ||
            walked >= params.checkAfterM)
        ) {
          checkWanted = false;
          checkStarted = now;
          collectFrom = sinceStart(now);
          collection.clear();
          setDepth(true);
        }
        if (checkStarted > 0) {
          readPoints(frame, view, current, 'check');
          if (now - checkStarted >= params.checkCollectMs) {
            result.checks.count++;
            const points = collection.check();
            const wide = checkWindowWide;
            const window = wide ? params.fixWindow : params.checkWindow;
            checkStarted = 0;
            checkWindowWide = false;
            setDepth(false);
            if (points.length < params.fixMinPoints / 3) {
              reject('few wall points');
              recorder?.line({
                kind: 'check',
                from: collectFrom,
                to: sinceStart(now),
                wide,
                points: points.length,
                candidates: [],
                refined: null,
                share: 0,
                outcome: 'few wall points',
              });
              lastCheck = now;
              lastCheckAt = { x: camera.x, z: camera.z };
            } else
              checkJob = {
                steps: checkSearch(field, scored, points, wide, params),
                points,
                window,
                wide,
                from: collectFrom,
                computeMs: 0,
              };
          }
        } else if (checkJob) {
          const job = checkJob;
          const budget = performance.now();
          const stepped = stepWithin(job.steps, SEARCH_BUDGET_MS);
          const done = stepped.done ? stepped.value : null;
          if (done) {
            const judged = judgeCheck(field, scored, job.points, done, job.window, params);
            recorder?.line({
              kind: 'check',
              from: job.from,
              to: sinceStart(now),
              wide: job.wide,
              points: job.points.length,
              candidates: candidatesOf(done),
              refined: judged.refined ? { ...judged.refined, share: judged.share } : null,
              share: judged.share,
              outcome: judged.outcome,
            });
            if (judged.outcome !== 'accepted' || !judged.refined) reject(judged.outcome);
            else {
              const target = corrected(current, judged.refined);
              const moved = between(current, target, camera.x, camera.z);
              checkCm.push(moved.moveM * 100);
              checkDeg.push(moved.turnRad * DEG);
              checkShare.push(judged.share * 100);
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

      renderFrame(view);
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
  result.areas = result.walking?.rooms ?? areas.size;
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
  if (!recorder) return { outcome: result };
  return finishLocateRecording(recorder, result, {
    startedAt,
    commit: options.commit ?? null,
    start: { homeId: start.homeId, figure, ageS: result.start.ageS },
    modelSha256,
    map,
    params,
  });
}
