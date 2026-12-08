import type { HomeModel } from '@my-home/shared';
import type { LocateMap } from './map';
import { wallPoints } from './points';
import { depthSamplerOf, type Recording } from './recording';
import { replayTrajectory, type DepthLine } from './trajectory-replay';
import { walkingPose } from './trajectory-views';
import type { PlanTransform } from './frame';
import { BAND, featuresOf, type furnitureOf } from './walk-evidence-features';
import { PassCollector, type EvidencePoint } from './walk-evidence';
import { readPass, type PassReading } from './walk-evidence-pass';
import type { GateResult } from './walk-evidence-gate';

const POINT_STEP = 3;

export function depthPoints(line: DepthLine): EvidencePoint[] {
  return wallPoints(depthSamplerOf(line), line.projection, line.view, line.floorX, POINT_STEP)
    .map(({ x, y, z }) => ({ x, z, h: y - line.floorX }))
    .filter(({ h }) => h >= BAND.low && h <= BAND.high);
}

export function passesOf(
  recording: Recording,
  map: LocateMap,
  model: HomeModel,
  furniture: ReturnType<typeof furnitureOf>,
  walk: string,
): PassReading[] {
  const levelId = map.recovery?.levelId ?? recording.header.start.figure.levelId ?? '';
  const features = featuresOf(model, levelId);
  const collector = new PassCollector(walk);
  const depth = (line: DepthLine, plan: PlanTransform | null) => {
    const pose = walkingPose(line.view, line.t);
    if (!pose) return;
    if (!plan) return collector.add(null);
    if (!collector.wants(line.t)) return;
    collector.add({ t: line.t, origin: { x: pose.x, z: pose.z }, points: depthPoints(line), plan });
  };
  replayTrajectory(recording, map, { depth, reset: (t) => collector.end(t) });
  collector.end();
  return collector.passes.map((pass) => readPass(features, furniture, pass));
}

const s = (ms: number) => (ms / 1000).toFixed(1);
const cm = (metres: number) => `${metres >= 0 ? '+' : ''}${(metres * 100).toFixed(1)}`;

function passRows(passes: readonly PassReading[]) {
  return passes.map(
    (p) =>
      `| ${p.walk} | ${p.index} | ${s(p.fromMs)}–${s(p.toMs)} s | ${p.views} | ${(p.shiftM * 100).toFixed(1)} cm | ${p.noiseM === null ? '–' : `${(p.noiseM * 100).toFixed(1)} cm`} | ${p.usable ? 'yes' : `no: ${p.reason ?? ''}`} |`,
  );
}

function featureRows(passes: readonly PassReading[]) {
  return passes.flatMap((p) =>
    [...p.features]
      .sort((a, b) => a.key.localeCompare(b.key))
      .map(
        (f) =>
          `| ${p.walk}/${p.index} | \`${f.key}\`${f.exterior ? ' (exterior)' : ''} | ${cm(f.offsetM)} | ${(f.spreadM * 100).toFixed(1)} | ${f.views} | ${f.coverageM.toFixed(2)} |`,
      ),
  );
}

export function evidenceMarkdown(
  walks: readonly string[],
  passes: readonly PassReading[],
  result: GateResult,
) {
  const silent = walks.filter((walk) => !passes.some((pass) => pass.walk === walk));
  return [
    '## AR layout evidence',
    '',
    `${result.usable} usable passes from ${result.walks} walks; ${result.operations.length} operations proposed.`,
    ...silent.map((walk) => `${walk}: no stretch of 8 s or more with a live fix, so no evidence.`),
    '',
    '| Walk | Pass | Time | Views | Refined vs live | Controls | Usable |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...passRows(passes),
    '',
    '| Pass | Feature | Offset (cm) | Spread (cm) | Views | Coverage (m) |',
    '| --- | --- | --- | --- | --- | --- |',
    ...featureRows(passes),
    '',
    '### Proposed operations',
    '',
    ...(result.operations.length
      ? result.operations.map((op) => `- \`${JSON.stringify(op)}\``)
      : ['None.']),
    '',
    '### Held back',
    '',
    ...(result.held.length ? result.held.map((line) => `- ${line}`) : ['Nothing.']),
    '',
  ].join('\n');
}
