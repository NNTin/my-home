import type { HomeModel, SeedPlacement } from '@my-home/shared';
import type { CubeLine } from './cube-carry';
import { blockersOf, freeSpot, moveCube } from './cube-motion';
import { homeSolids } from './home-scene';
import type { PlanPoint } from './match';
import type { Recording, RecordingLine } from './recording';

interface Carry {
  from: number;
  to: number;
  start: PlanPoint;
  end: PlanPoint;
  metres: number;
  stops: string[];
  apartM: number;
}

export interface CubeReplay {
  carries: Carry[];
  resets: number;
  end: PlanPoint;
}

type Timed = CubeLine & { t: number };

export function replayCube(
  figure: Recording['header']['start']['figure'],
  recorded: readonly RecordingLine[],
  home: HomeModel,
  placements: readonly SeedPlacement[],
): CubeReplay | null {
  const lines = recorded.filter((line): line is Timed => line.kind === 'cube');
  if (!figure.levelId || !lines.length) return null;
  const blockers = blockersOf(homeSolids(home, placements, figure.levelId));
  const origin = freeSpot(blockers, figure);
  let at = origin;
  let carry: Carry | null = null;
  let touching: string | null = null;
  let resets = 0;
  const carries: Carry[] = [];
  for (const line of lines) {
    if (line.event === 'reset') {
      at = origin;
      resets++;
    } else if (line.event === 'grab') {
      carry = { from: line.t, to: line.t, start: at, end: at, metres: 0, stops: [], apartM: 0 };
      touching = null;
    } else if (
      carry &&
      line.event === 'carry' &&
      line.toX !== undefined &&
      line.toZ !== undefined
    ) {
      const moved = moveCube(blockers, at, { x: line.toX, z: line.toZ });
      carry.metres += Math.hypot(moved.x - at.x, moved.z - at.z);
      if (moved.blocked && moved.blocked !== touching)
        carry.stops.push(moved.blocked === 'wall' ? 'a wall' : 'furniture');
      touching = moved.blocked;
      at = { x: moved.x, z: moved.z };
      carry.apartM = Math.max(carry.apartM, Math.hypot(at.x - line.x, at.z - line.z));
      carry.end = at;
      carry.to = line.t;
    } else if (carry && line.event === 'release') {
      carries.push({ ...carry, to: line.t });
      carry = null;
    }
  }
  if (carry) carries.push(carry);
  return { carries, resets, end: at };
}

const seconds = (t: number) => (t / 1000).toFixed(1);
const spot = ({ x, z }: PlanPoint) => `${x.toFixed(2)}, ${z.toFixed(2)}`;

export function cubeMarkdown(replay: CubeReplay | null): string {
  if (!replay) return '## Cube\n\nThis recording holds no cube events.';
  return [
    '## Cube',
    '',
    `${replay.carries.length} carries, ${replay.resets} resets; the cube ends at ${spot(replay.end)}.`,
    '',
    '| Grabbed | Released | From (m) | To (m) | Carried (m) | Ran into | Apart from the phone’s cube (m) |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...replay.carries.map(
      (carry) =>
        `| ${seconds(carry.from)} s | ${seconds(carry.to)} s | ${spot(carry.start)} | ${spot(carry.end)} | ${carry.metres.toFixed(2)} | ${carry.stops.join(', ') || '–'} | ${carry.apartM.toFixed(2)} |`,
    ),
  ].join('\n');
}
