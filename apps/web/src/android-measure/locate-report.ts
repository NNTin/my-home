import type { Timing } from './hands-report';

export interface LocateAttempt {
  points: number;
  turnedDeg: number;
  share: number | null;
  strict: number | null;
  margin: number;
  offsetCm: number | null;
  turnDeg: number | null;
  ms: number;
  outcome: 'accepted' | 'position only' | 'no pose' | 'low matching' | 'small margin';
}

export interface LocateFix {
  attempts: number;
  ms: number | null;
  points: number;
  share: number | null;
  margin: number | null;
  moveCm: number | null;
  turnDeg: number | null;
  tries: LocateAttempt[];
  positionArea?: string;
}

export interface LocateChecks {
  count: number;
  accepted: number;
  rejected: Record<string, number>;
  correctionCm: Timing;
  correctionDeg: Timing;
  sharePct: Timing;
  ms: Timing;
}

export interface LocateTaps {
  count: number;
  matched: number;
  priorCm: Timing;
  fixCm: Timing;
  currentCm: Timing;
}

export interface CubeReport {
  hands: string;
  view: string;
  shown: { walk: number; simple: number; size: string };
  objects?: string[] | string | null;
  doors?: string[] | null;
  analysed: number;
  handFrames: number;
  readback: Timing;
  inference: Timing;
  grabs: number;
  misses: number;
  releases: number;
  carriedM: number;
  stopsWall: number;
  stopsItem: number;
}

export interface LocateResult {
  supported: boolean;
  requested: string[];
  granted: string[];
  channel: string;
  depth: {
    asked: 'default' | 'raw';
    usage: string | null;
    format: string | null;
    type: string | null;
    pauseResume: boolean;
  };
  planeDetection: boolean;
  start: { inside: boolean; ageS: number };
  map: { segments: number; scored: number; known: number; buildMs: number };
  fix: LocateFix;
  checks: LocateChecks;
  taps: LocateTaps;
  areas: number;
  walkedM: number;
  resets: number;
  resetsWithTransform: number;
  frames: number;
  frame: Timing;
  seconds: number;
  endedBy: string;
  error: string | null;
  walking?: {
    status: 'pending' | 'start' | 'position' | 'tracking' | 'lost';
    firstMs: number | null;
    evaluations: number;
    rooms: number;
    views: number;
    noDepth: number;
    searches: number;
    wide: number;
    searchMs: Timing;
    losses: number;
    lostMs: number;
    shared?: { pose: number; hide: number; keepalive: number };
  };
  cube?: CubeReport | null;
  recording?: {
    name: string;
    bytes: number;
    seconds: number;
    video: boolean;
    camera: boolean;
    stoppedBy: string | null;
  } | null;
}

export type LocateOutcome = LocateResult | { failed: string };

const NOT = 'not measured';
const num = (value: number | null, unit: string, digits = 1) =>
  value === null ? NOT : `${value.toFixed(digits)} ${unit}`;
const timing = (value: Timing, unit: string, digits = 1) =>
  value.median === null
    ? NOT
    : `${num(value.median, unit, digits)} median, ${num(value.p95, unit, digits)} p95`;
const share = (value: number | null) => (value === null ? NOT : `${Math.round(value * 100)} %`);

function attemptLines(tries: readonly LocateAttempt[]): string[] {
  if (tries.length === 0) return ['- first-fix attempts: none finished'];
  return [
    '',
    '| Attempt | Wall points | Turned | Matching, tolerant / strict | Margin | Best pose moves the start | Time | Outcome |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...tries.map(
      (t, index) =>
        `| ${index + 1} | ${t.points} | ${t.turnedDeg.toFixed(0)}° | ${share(t.share)} / ${share(t.strict)} | ${share(t.margin)} | ${num(t.offsetCm, 'cm')}, ${num(t.turnDeg, '°')} | ${num(t.ms, 'ms', 0)} | ${t.outcome} |`,
    ),
    '',
  ];
}

export function headline(outcome: LocateOutcome | undefined): string | undefined {
  if (!outcome) return undefined;
  if ('failed' in outcome) return `Locate failed before AR: ${outcome.failed}`;
  if (!outcome.supported)
    return `Locate is not available here: ${outcome.error ?? 'no reason given'}`;
  if (outcome.walking)
    return outcome.walking.firstMs === null ? 'No verified position during this walk.' : undefined;
  if (outcome.fix.share === null && outcome.fix.positionArea)
    return `Locate found a position near ${outcome.fix.positionArea}. Heading is still uncertain.`;
  if (outcome.fix.share === null)
    return `Locate found no first fix after ${outcome.fix.tries.length} attempts (see the attempts in the report)`;
  return undefined;
}

function sharedLines(shared: NonNullable<LocateResult['walking']>['shared']): string[] {
  if (!shared || shared.pose + shared.hide + shared.keepalive === 0) return [];
  return [
    `- position shared: ${shared.pose} poses, ${shared.keepalive} keepalives, taken off the feed ${shared.hide} times`,
  ];
}

function cubeLines(cube: CubeReport | null | undefined): string[] {
  if (!cube) return [];
  const share = cube.analysed ? Math.round((cube.handFrames / cube.analysed) * 100) : 0;
  return [
    `- cube: ${cube.grabs} grabs (${cube.misses} pinches beside it), ${cube.releases} releases, carried ${cube.carriedM.toFixed(1)} m; ran into a wall ${cube.stopsWall} times, into furniture ${cube.stopsItem} times`,
    `- the home in AR: ${cube.view === 'on' ? 'as Walk draws it' : cube.view}; ${cube.shown.walk} frames as Walk draws it${cube.shown.size ? ` at ${cube.shown.size}` : ''}, ${cube.shown.simple} in simple shapes`,
    `- hands in Locate: ${cube.hands}; a hand in ${share} % of ${cube.analysed} analysed frames; readback ${timing(cube.readback, 'ms')}, inference ${timing(cube.inference, 'ms')}`,
  ];
}

type Walking = NonNullable<LocateResult['walking']>;

const objectsOf = (objects: string[] | string | null | undefined): string[] =>
  typeof objects === 'string' ? [`- objects in AR: ${objects}`] : (objects ?? []);

function fixLines({ fix }: LocateResult): string[] {
  return [
    `- first fix: ${fix.share === null ? 'none' : `after ${num(fix.ms, 'ms', 0)}, attempt ${fix.attempts}`}; ${fix.points} wall points; matching ${share(fix.share)}, margin to the next pose ${share(fix.margin)}; moved the start by ${num(fix.moveCm, 'cm')} and ${num(fix.turnDeg, '°')}`,
    ...(fix.positionArea ? [`- position near ${fix.positionArea}, heading uncertain`] : []),
    ...attemptLines(fix.tries),
  ];
}

function walkingLines(walking: Walking): string[] {
  const first =
    walking.firstMs === null ? 'none' : `after ${(walking.firstMs / 1000).toFixed(1)} s`;
  const lost = walking.losses
    ? `lost it ${walking.losses === 1 ? 'once' : `${walking.losses} times`}, ${(walking.lostMs / 1000).toFixed(1)} s without one in all`
    : 'never lost it';
  return [
    `- walking localization: ${walking.status} at the end; first checked position ${first}${walking.firstMs === null ? '' : `, ${lost}`}; ${walking.rooms} rooms`,
    `- what it used: ${walking.views} depth views, ARCore gave no depth ${walking.noDepth} times; ${walking.searches} searches, ${walking.wide} of them over the whole level, ${walking.evaluations} gave a pose; search time ${timing(walking.searchMs, 'ms', 0)}`,
    ...sharedLines(walking.shared),
  ];
}

function checkLines({ checks }: LocateResult): string[] {
  const rejected = Object.entries(checks.rejected)
    .map(([reason, count]) => `${reason} ${count}`)
    .join(', ');
  return [
    `- checks: ${checks.count}, accepted ${checks.accepted}${rejected ? `, rejected: ${rejected}` : ''}; correction ${timing(checks.correctionCm, 'cm')}, ${timing(checks.correctionDeg, '°', 2)}; matching ${timing(checks.sharePct, '%', 0)}; check time ${timing(checks.ms, 'ms', 0)}`,
  ];
}

function tapLine({ taps, walking }: LocateResult): string {
  const [first, now] = walking
    ? ['at the first checked position', 'at the current position']
    : ['after the first fix', 'with the checks'];
  return `- "I am here": ${taps.count} taps, ${taps.matched} within 1 m of a known point; error from the start ${timing(taps.priorCm, 'cm')}, ${first} ${timing(taps.fixCm, 'cm')}, ${now} ${timing(taps.currentCm, 'cm')}`;
}

function sessionLines(result: LocateOutcome, index: number): string[] {
  const head = `#### Locate session ${index + 1}`;
  if ('failed' in result) return [head, '', `- failed before AR: ${result.failed}`];
  if (!result.supported)
    return [
      head,
      '',
      '- AR with CPU-optimised depth is not available here',
      `- error: ${result.error ?? 'none'}`,
    ];
  return [
    head,
    '',
    `- requested: ${result.requested.join(', ')}; granted: ${result.granted.join(', ') || 'none reported'}; channel: ${result.channel}`,
    `- ARCore depth (asked: ${result.depth.asked}): ${result.depth.type ?? 'type not reported'}, ${result.depth.usage ?? 'none'}, ${result.depth.format ?? '?'}; pause and resume: ${result.depth.pauseResume ? 'yes' : 'no'}; plane detection: ${result.planeDetection ? 'granted' : 'not granted'}`,
    `- start from walk mode: ${result.start.inside ? 'inside, on a level' : 'outside'}, ${Math.round(result.start.ageS / 60)} min old; map: ${result.map.segments} surfaces, ${result.map.scored} of them scored (1 m or longer), ${result.map.known} known points, built in ${num(result.map.buildMs, 'ms')}`,
    ...(result.walking ? walkingLines(result.walking) : fixLines(result)),
    ...cubeLines(result.cube),
    ...(result.walking ? [] : checkLines(result)),
    tapLine(result),
    `- walked ${result.walkedM.toFixed(1)} m through ${result.areas} rooms or areas; tracking resets: ${result.resets} (${result.resetsWithTransform} with a transform, applied)`,
    `- AR frames: ${result.frames}, frame ${timing(result.frame, 'ms')}; ${result.seconds.toFixed(0)} s, ended by: ${result.endedBy}; error: ${result.error ?? 'none'}`,
    ...(result.recording
      ? [
          `- recorded: ${result.recording.name}, ${(result.recording.bytes / 1_000_000).toFixed(1)} MB, ${result.recording.seconds.toFixed(0)} s, video ${result.recording.video ? 'yes' : result.recording.camera ? 'no (no encoder)' : 'no (camera not granted)'}${result.recording.stoppedBy ? `, stopped by ${result.recording.stoppedBy}` : ''}; frame and check times are those of a recorded session`,
        ]
      : []),
    ...objectsOf(result.cube?.objects),
    ...(result.cube?.doors ?? []),
  ];
}

export function locateLines(outcomes: readonly LocateOutcome[]): string[] {
  if (outcomes.length === 0) return [`- ${NOT}`];
  return outcomes.flatMap((outcome, index) => [
    ...(index > 0 ? [''] : []),
    ...sessionLines(outcome, index),
  ]);
}

export const LOCATE_HELP =
  'Save a start on your floor in the viewer’s walk mode, then return here. Start Locate, point at ' +
  'the floor, and walk with the camera facing ahead. The screen then shows the home as walk mode ' +
  'draws it, not the camera: keep your way clear. A cube stands at your start: hold a hand in ' +
  'front of the camera and pinch the cube to carry it through the rooms; walls and furniture stop ' +
  'it, opening the hand puts it down. For an outdoor start, place the figure near your ' +
  'position facing the same way, then turn slowly when prompted. Once located, aim at a corner or ' +
  'doorway on the floor and tap I am here to check it. Sessions survive a reload. Raw depth asks ' +
  'ARCore for unsmoothed depth.';

export function blankLocate() {
  return {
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
  } satisfies Partial<LocateResult>;
}
