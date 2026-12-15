import { WallId, OpeningId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { LEVEL, PLAN, truth, walkThrough } from '../../test/walk-evidence-synthetic';
import { featuresOf } from './walk-evidence-features';
import { PassCollector, type EvidencePass, type EvidenceView } from './walk-evidence';
import { gate } from './walk-evidence-gate';
import { readPass } from './walk-evidence-pass';

const read = (pass: EvidencePass) => readPass(featuresOf(mockHome, LEVEL), [], pass);

describe('layout evidence from AR walks', { timeout: 20_000 }, () => {
  it('proposes a wall move that two walks agree on, and checks the walks with the exterior walls', () => {
    const world = truth([
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: 0.06 },
    ]);
    const passes = [walkThrough(world, 'a', 1), walkThrough(world, 'b', 2)].map(read);
    expect(passes.every(({ usable }) => usable)).toBe(true);
    expect(Math.max(...passes.map(({ noiseM }) => noiseM ?? 1))).toBeLessThan(0.03);
    const { operations } = gate(mockHome, LEVEL, passes);
    const move = operations.find((op) => op.kind === 'moveWall');
    expect(move).toMatchObject({
      wallId: WallId.parse('souterrain-wall-hall-west'),
      source: 'measured',
    });
    expect(move?.kind === 'moveWall' && move.by).toBeCloseTo(0.06, 1);
  });

  it('proposes nothing from a single walk and says why', () => {
    const world = truth([
      { kind: 'moveWall', wallId: WallId.parse('souterrain-wall-hall-west'), by: 0.06 },
    ]);
    const result = gate(mockHome, LEVEL, [read(walkThrough(world, 'a', 1))]);
    expect(result.operations).toEqual([]);
    expect(result.held.join('\n')).toContain('seen on 1 walk, needs 2');
  });

  it('does not use a walk whose exterior walls read off', () => {
    const pass = read(walkThrough(mockHome, 'a', 3, 1.05));
    expect(pass.usable).toBe(false);
    expect(pass.reason).toMatch(/exterior wall .* alignment not good enough/);
    const both = gate(mockHome, LEVEL, [pass, read(walkThrough(mockHome, 'b', 4, 1.05))]);
    expect(both.operations).toEqual([]);
  });

  it('moves a doorway along its wall when both jambs moved together on two walks', () => {
    const world = truth([
      { kind: 'setOpening', openingId: OpeningId.parse('souterrain-living-door'), offset: 2.4 },
    ]);
    const passes = [walkThrough(world, 'a', 5), walkThrough(world, 'b', 6)].map(read);
    const { operations } = gate(mockHome, LEVEL, passes);
    const door = operations.find(
      (op) => 'openingId' in op && op.openingId === 'souterrain-living-door',
    );
    expect(door).toMatchObject({
      kind: 'moveOpening',
      toWallId: WallId.parse('souterrain-wall-hall-west'),
    });
    expect(door?.kind === 'moveOpening' && door.offset).toBeCloseTo(2.4, 1);
  });
});

describe('collecting passes', () => {
  const plain = (t: number): EvidenceView => ({
    t,
    origin: { x: 0, z: 0 },
    points: [],
    plan: PLAN,
  });

  it('keeps an uninterrupted tracked stretch of 8 s as one pass, and ends it when tracking stops', () => {
    const collector = new PassCollector('w');
    for (let t = 0; t <= 9000; t += 250) if (collector.wants(t)) collector.add(plain(t));
    collector.add(null);
    for (let t = 10_000; t <= 14_000; t += 250) collector.add(plain(t));
    collector.end();
    expect(collector.passes.map(({ views }) => views.length)).toEqual([37]);
  });

  it('waits a second after a reset before taking views again', () => {
    const collector = new PassCollector('w');
    collector.end(0);
    expect(collector.wants(500)).toBe(false);
    expect(collector.wants(1000)).toBe(true);
  });
});
