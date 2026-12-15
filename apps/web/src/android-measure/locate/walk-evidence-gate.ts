import type { HomeModel } from '@my-home/shared';
import { axesOf, resolveLayout, wallLine, type LayoutOperation } from '@my-home/shared/layout';
import { qualifies, type PassReading } from './walk-evidence-pass';
import type { FeatureReading } from './walk-evidence';

const MIN_CHANGE_M = 0.02;
const AGREE_M = 0.04;
const FACES_AGREE_M = 0.03;
const MIN_WALKS = 2;

type Wall = HomeModel['walls'][number];

export interface Sample {
  walk: string;
  pass: number;
  value: number;
  noiseM: number;
}

export interface GateResult {
  operations: LayoutOperation[];
  held: string[];
  usable: number;
  walks: number;
}

const cm = (metres: number) => `${metres >= 0 ? '+' : ''}${(metres * 100).toFixed(1)} cm`;
const mm = (metres: number) => Math.round(metres * 1000) / 1000;
const median = (values: readonly number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};

type Verdict = { held: string } | { value: number; note: string };

export function decide(name: string, samples: readonly Sample[]): Verdict {
  const walks = new Set(samples.map(({ walk }) => walk)).size;
  if (walks < MIN_WALKS)
    return { held: `${name}: seen on ${walks} walk${walks === 1 ? '' : 's'}, needs ${MIN_WALKS}` };
  const values = samples.map(({ value }) => value);
  if (Math.max(...values) - Math.min(...values) > AGREE_M)
    return { held: `${name}: the passes disagree (${values.map(cm).join(', ')})` };
  const value = median(values);
  const noise = Math.max(...samples.map(({ noiseM }) => noiseM));
  const floor = Math.max(MIN_CHANGE_M, 2 * noise);
  if (Math.abs(value) < floor)
    return { held: `${name}: ${cm(value)} is within the noise (${cm(floor)})` };
  const controls = `controls ≤ ${(noise * 100).toFixed(1)} cm`;
  return {
    value,
    note: `${walks} walks, ${samples.length} passes: ${values.map(cm).join('/')}; ${controls}`,
  };
}

function readingsOf(passes: readonly PassReading[], keys: ReadonlySet<string>) {
  return passes.map((pass) => ({
    pass,
    readings: pass.features.filter((f) => keys.has(f.key) && qualifies(f)),
  }));
}

function lineSamples(first: Wall, line: readonly Wall[], passes: readonly PassReading[]) {
  const normal = axesOf(first).normal;
  const turn = new Map<string, number>(
    line.map((wall) => {
      const [x, z] = axesOf(wall).normal;
      return [wall.id, Math.sign(x * normal[0] + z * normal[1]) || 1];
    }),
  );
  const keys = new Set(line.flatMap(({ id }) => [`wall:${id}:1`, `wall:${id}:-1`]));
  const samples: Sample[] = [];
  const split: string[] = [];
  for (const { pass, readings } of readingsOf(passes, keys)) {
    if (!readings.length) continue;
    const moves = readings.map((f) => f.offsetM * f.side * (turn.get(f.wallId) ?? 1));
    if (Math.max(...moves) - Math.min(...moves) > FACES_AGREE_M)
      split.push(moves.map(cm).join('/'));
    else
      samples.push({
        walk: pass.walk,
        pass: pass.index,
        value: median(moves),
        noiseM: pass.noiseM ?? 0,
      });
  }
  return { samples, split };
}

function wallChanges(model: HomeModel, levelId: string, passes: readonly PassReading[]) {
  const level = model.walls.filter((wall) => wall.levelId === levelId);
  const done = new Set<string>();
  const operations: LayoutOperation[] = [];
  const held: string[] = [];
  for (const wall of level) {
    if (done.has(wall.id)) continue;
    const line = wallLine(level, wall);
    for (const member of line) done.add(member.id);
    const name = `Wall ${line.map(({ id }) => id).join(' + ')}`;
    const { samples, split } = lineSamples(wall, line, passes);
    if (split.length)
      held.push(`${name}: its faces moved apart (${split.join('; ')}), a thickness question`);
    if (!samples.length) continue;
    const verdict = decide(name, samples);
    if ('held' in verdict) held.push(verdict.held);
    else if (line.some(({ kind }) => kind === 'exterior'))
      held.push(`${name}: measured ${cm(verdict.value)}, but exterior walls are fixed`);
    else
      operations.push({
        kind: 'moveWall',
        wallId: wall.id,
        by: mm(verdict.value),
        source: 'measured',
        note: verdict.note,
      });
  }
  return { operations, held };
}

function jambPair(readings: readonly FeatureReading[]) {
  const start = readings.find(({ key }) => key.endsWith(':start'));
  const end = readings.find(({ key }) => key.endsWith(':end'));
  return start && end ? { shift: start.offsetM, width: -(start.offsetM + end.offsetM) } : null;
}

function openingChanges(model: HomeModel, levelId: string, passes: readonly PassReading[]) {
  const walls = new Set(model.walls.filter((w) => w.levelId === levelId).map(({ id }) => id));
  const operations: LayoutOperation[] = [];
  const held: string[] = [];
  for (const opening of model.openings.filter(({ wallId }) => walls.has(wallId))) {
    const keys = new Set([`jamb:${opening.id}:start`, `jamb:${opening.id}:end`]);
    const pairs = readingsOf(passes, keys).flatMap(({ pass, readings }) => {
      const pair = jambPair(readings);
      return pair ? [{ pass, pair }] : [];
    });
    if (!pairs.length) continue;
    const sample = (pick: 'shift' | 'width') =>
      pairs.map(({ pass, pair }) => ({
        walk: pass.walk,
        pass: pass.index,
        value: pair[pick],
        noiseM: pass.noiseM ?? 0,
      }));
    const name = `Opening ${opening.id}`;
    const shift = decide(`${name} position`, sample('shift'));
    const width = decide(`${name} width`, sample('width'));
    const offset = mm(opening.offset.value + ('value' in shift ? shift.value : 0));
    if ('value' in width)
      operations.push({
        kind: 'setOpening',
        openingId: opening.id,
        offset,
        width: mm(opening.width.value + width.value),
        source: 'measured',
        note: width.note,
      });
    else if ('value' in shift)
      operations.push({
        kind: 'moveOpening',
        openingId: opening.id,
        toWallId: opening.wallId,
        offset,
        source: 'measured',
        note: shift.note,
      });
    else held.push(...[shift, width].flatMap((v) => ('held' in v ? [v.held] : [])));
  }
  return { operations, held };
}

export function gate(
  model: HomeModel,
  levelId: string,
  passes: readonly PassReading[],
): GateResult {
  const usable = passes.filter(({ usable }) => usable);
  const walls = wallChanges(model, levelId, usable);
  const openings = openingChanges(model, levelId, usable);
  const held = [...walls.held, ...openings.held];
  const operations = [...walls.operations, ...openings.operations].filter((operation) => {
    const result = resolveLayout(model, [operation]);
    if (!result.ok) held.push(`${result.issues[0]?.message ?? 'Refused'}: left out`);
    return result.ok;
  });
  const together = resolveLayout(model, operations);
  if (!together.ok) {
    held.push(
      `The changes do not fit together: ${together.issues.map(({ message }) => message).join('; ')}`,
    );
    operations.length = 0;
  }
  return {
    operations,
    held,
    usable: usable.length,
    walks: new Set(usable.map(({ walk }) => walk)).size,
  };
}
