import { describe, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { cubeMarkdown, replayCube } from './cube-replay';
import { CUBE_RADIUS } from './cube-motion';
import type { RecordingLine } from './recording';

const figure = { x: 0.5, y: 0, z: 0, yaw: 0, levelId: 'souterrain' };
const cube = (
  t: number,
  event: 'grab' | 'carry' | 'release' | 'reset',
  x: number,
  z: number,
  to?: [number, number],
): RecordingLine => ({ kind: 'cube', event, x, z, ...(to && { toX: to[0], toZ: to[1] }), t });

describe('replaying a recording’s cube', () => {
  it('moves the cube again through the same hand targets and reports the stops', () => {
    const lines: RecordingLine[] = [
      { kind: 'prompt', text: 'fix', t: 100 },
      cube(1_000, 'grab', 0.5, 0),
      cube(1_100, 'carry', 0.5, -1.05, [0.5, -1.05]),
      cube(1_200, 'carry', -2, -1.05, [-2, -1.05]),
      cube(1_300, 'release', -2, -1.05),
      cube(2_000, 'grab', -2, -1.05),
      cube(2_100, 'carry', -2, 0.6, [-2, 3]),
      cube(2_200, 'release', -2, 0.6),
      cube(3_000, 'reset', 0.5, 0),
    ];
    const replay = replayCube(figure, lines, mockHome, []);
    expect(replay?.carries).toHaveLength(2);
    expect(replay?.carries[0]).toMatchObject({ from: 1_000, to: 1_300, stops: [] });
    expect(replay?.carries[0]?.end.x).toBeCloseTo(-2, 3);
    expect(replay?.carries[0]?.metres).toBeCloseTo(1.05 + 2.5, 2);
    expect(replay?.carries[0]?.apartM).toBeLessThan(0.01);
    expect(replay?.carries[1]?.stops).toEqual(['a wall']);
    expect(replay?.carries[1]?.end.z).toBeCloseTo(1 - 0.06 - CUBE_RADIUS, 2);
    expect(replay?.carries[1]?.apartM).toBeGreaterThan(0.1);
    expect(replay).toMatchObject({ resets: 1, end: { x: 0.5, z: 0 } });
    const text = cubeMarkdown(replay);
    expect(text).toContain('2 carries, 1 resets; the cube ends at 0.50, 0.00.');
    expect(text).toContain('| 2.0 s | 2.2 s | -2.00, -1.05 |');
    expect(text).toContain('| a wall |');
  });

  it('says so when a recording has no cube', () => {
    expect(replayCube(figure, [{ kind: 'prompt', text: 'fix', t: 1 }], mockHome, [])).toBeNull();
    expect(cubeMarkdown(null)).toContain('no cube events');
  });
});
