import { graphicsNow } from '../graphics/settings';

export type Delegate = 'GPU' | 'CPU';
export type Cadence = 'every' | 'second';

export const DELEGATES: readonly Delegate[] = ['GPU', 'CPU'];
export const CADENCES: readonly Cadence[] = ['every', 'second'];

export const DEFAULT_DELEGATE: Delegate = 'GPU';
export const DEFAULT_CADENCE: Cadence = 'second';

export const cadenceFor = (delegate: Delegate): Cadence =>
  delegate === 'CPU' ? 'every' : DEFAULT_CADENCE;

export const storedHands = (): { delegate: Delegate; cadence: Cadence } => {
  const delegate = graphicsNow(true).handDelegate;
  return { delegate, cadence: cadenceFor(delegate) };
};

export const comboName = (delegate: Delegate, cadence: Cadence) =>
  `${delegate}, ${cadence === 'every' ? 'every frame' : 'every second frame'}`;

export interface Timing {
  median: number | null;
  p95: number | null;
}

export interface ComboMeasure {
  delegate: Delegate;
  cadence: Cadence;
  frames: number;
  frame: Timing;
  inferences: number;
  handFrames: number;
  readback: Timing;
  inference: Timing;
}

export interface RunMeasure {
  delegate: Delegate;
  cadence: Cadence;
  stillFrames: number;
  stillHandFrames: number;
  jitterPx: number | null;
  falsePinches: number;
  pinchesAsked: number;
  pinchesDetected: number;
  triesAsked: number;
  tries: number;
  intendedPicked: number;
  dropsWithin: number;
}

export interface DepthMeasure {
  usage: string | null;
  format: string | null;
  widthPx: number | null;
  heightPx: number | null;
  calls: number;
  missing: number;
  cost: Timing;
  wristSamples: number;
  wristM: Timing;
  indexTipSamples: number;
  indexTipM: Timing;
}

export interface HandsResult {
  step: 'hands' | 'depth';
  supported: boolean;
  requested: string[];
  granted: string[];
  channel: string;
  files: { modelBytes: number | null; wasmBytes: number | null; loadMs: number | null };
  camera: { widthPx: number; heightPx: number } | null;
  readback: { widthPx: number; heightPx: number } | null;
  room: 'hit test' | 'the floor of local-floor' | null;
  combos: ComboMeasure[];
  handsOff: { frames: number; frame: Timing };
  runs: RunMeasure[];
  depth: DepthMeasure | null;
  thermal: string[];
  seconds: number;
  endedBy: string;
  error: string | null;
}

export type HandsOutcome = HandsResult | { failed: string };

export const GATE_FPS = 24;
export const GATE_PINCHES = 9;
export const GATE_FALSE_PINCHES = 1;
export const GATE_DROPS = 8;
export const GATE_HEAT_SECONDS = 300;
const HOT = ['severe', 'critical', 'emergency', 'shutdown'];

const NOT = 'not measured';
const ms = (value: number | null) => (value === null ? NOT : `${value.toFixed(1)} ms`);
const timing = (value: Timing) => `${ms(value.median)} / ${ms(value.p95)}`;
const metres = (value: Timing) =>
  value.median === null
    ? NOT
    : `${value.median.toFixed(2)} m median, ${value.p95?.toFixed(2) ?? '?'} m p95`;
const bytes = (value: number | null) =>
  value === null ? NOT : `${(value / 1_000_000).toFixed(1)} MB`;
const fps = (value: Timing) =>
  value.median === null ? NOT : `${(1000 / value.median).toFixed(1)} fps`;
const share = (part: number, whole: number) =>
  whole === 0 ? NOT : `${Math.round((part / whole) * 100)} %`;
const verdict = (passed: boolean | null) => (passed === null ? NOT : passed ? 'pass' : 'fail');

const READING = /^\+(\d+) s (\S+)$/;

export function heatGate(result: HandsResult): boolean | null {
  const known = result.thermal.flatMap((entry) => {
    const match = READING.exec(entry);
    return match && match[2] !== 'unknown' ? [{ at: Number(match[1]), status: match[2]! }] : [];
  });
  if (known.some((reading) => HOT.includes(reading.status))) return false;
  if (known.length === 0) return null;
  return Math.max(...known.map((reading) => reading.at)) >= GATE_HEAT_SECONDS ? true : null;
}

export function gates(result: HandsResult, combo: ComboMeasure) {
  const runs = result.runs.filter(
    (run) => run.delegate === combo.delegate && run.cadence === combo.cadence,
  );
  const pinchRuns = runs.filter((run) => run.pinchesAsked > 0 && run.stillFrames > 0);
  const moveRuns = runs.filter((run) => run.tries >= run.triesAsked && run.triesAsked > 0);
  return {
    fps: combo.frame.median === null ? null : 1000 / combo.frame.median >= GATE_FPS,
    pinches:
      pinchRuns.length === 0
        ? null
        : pinchRuns.some(
            (run) =>
              run.pinchesDetected >= GATE_PINCHES &&
              run.pinchesDetected <= run.pinchesAsked + GATE_FALSE_PINCHES &&
              run.falsePinches <= GATE_FALSE_PINCHES,
          ),
    drops: moveRuns.length === 0 ? null : moveRuns.some((run) => run.dropsWithin >= GATE_DROPS),
    heat: heatGate(result),
  };
}

function comboLines(result: HandsResult): string[] {
  if (result.combos.length === 0) return ['- no frame was analysed'];
  const lines = [
    '| Delegate and cadence | AR frames | AR frame median / p95 | Readback median / p95 | Inference median / p95 | Frames with a hand | Gates: fps, pinch, grab, heat |',
    '| --- | --- | --- | --- | --- | --- | --- |',
  ];
  for (const combo of result.combos) {
    const passed = gates(result, combo);
    lines.push(
      `| ${comboName(combo.delegate, combo.cadence)} | ${combo.frames} (${fps(combo.frame)}) | ${timing(combo.frame)} | ${timing(combo.readback)} | ${timing(combo.inference)} | ${share(combo.handFrames, combo.inferences)} of ${combo.inferences} | ${verdict(passed.fps)}, ${verdict(passed.pinches)}, ${verdict(passed.drops)}, ${verdict(passed.heat)} |`,
    );
  }
  lines.push(
    '',
    `- hands off: ${result.handsOff.frames} frames, ${timing(result.handsOff.frame)} (${fps(result.handsOff.frame)})`,
  );
  return lines;
}

function runLines(result: HandsResult): string[] {
  if (result.runs.length === 0) return ['- the scripted run was not started'];
  return result.runs.map(
    (run, index) =>
      `- run ${index + 1} (${comboName(run.delegate, run.cadence)}): still ${share(run.stillHandFrames, run.stillFrames)} of ${run.stillFrames} frames with a hand, jitter ${
        run.jitterPx === null ? NOT : `${run.jitterPx.toFixed(1)} px`
      }, false pinches ${run.falsePinches}; pinches ${run.pinchesDetected} detected of ${run.pinchesAsked} asked; moves ${run.tries} of ${run.triesAsked} tries, ${run.intendedPicked} on the intended cube, ${run.dropsWithin} within 10 cm of the mark`,
  );
}

function depthLines(depth: DepthMeasure | null): string[] {
  if (!depth) return ['- depth sensing: not granted'];
  return [
    `- depth sensing: ${depth.usage ?? '?'}, ${depth.format ?? '?'}, ${
      depth.widthPx === null ? 'no depth image' : `${depth.widthPx} × ${depth.heightPx} px`
    }`,
    `- depth reads: ${depth.calls}, of which ${depth.missing} gave none; cost ${timing(depth.cost)}`,
    `- depth at the wrist: ${metres(depth.wristM)} (${depth.wristSamples} reads); at the index tip: ${metres(depth.indexTipM)} (${depth.indexTipSamples} reads)`,
  ];
}

export function handsLines(result: HandsOutcome | undefined): string[] {
  if (!result) return [`- ${NOT}`];
  if ('failed' in result) return [`- failed before AR: ${result.failed}`];
  if (!result.supported)
    return ['- `immersive-ar` is not supported here', `- error: ${result.error ?? 'none'}`];
  return [
    `- requested: ${result.requested.join(', ')}`,
    `- granted: ${result.granted.join(', ') || 'none reported'}`,
    `- channel: ${result.channel}`,
    `- model ${bytes(result.files.modelBytes)}, WASM ${bytes(result.files.wasmBytes)}, first load ${ms(result.files.loadMs)}`,
    `- camera image: ${
      result.camera ? `${result.camera.widthPx} × ${result.camera.heightPx} px` : NOT
    }; read back at ${
      result.readback ? `${result.readback.widthPx} × ${result.readback.heightPx} px` : NOT
    }`,
    `- room placed on: ${result.room ?? 'never placed'}`,
    '',
    ...comboLines(result),
    '',
    ...runLines(result),
    ...(result.step === 'depth' ? ['', ...depthLines(result.depth)] : []),
    '',
    `- thermal: ${result.thermal.join(', ') || NOT}`,
    `- ${result.seconds.toFixed(0)} s, ended by: ${result.endedBy}; error: ${result.error ?? 'none'}`,
  ];
}
