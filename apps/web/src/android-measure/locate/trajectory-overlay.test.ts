import { describe, expect, it } from 'vitest';
import type { LocateMap } from './map';
import {
  depthGaps,
  placeSamples,
  trajectoryOverlay,
  type OverlaySample,
} from './trajectory-overlay';

const wall = (ax: number, az: number, bx: number, bz: number) => ({ ax, az, bx, bz, weight: 1 });
const map: LocateMap = {
  segments: [wall(0, 0, 4, 0), wall(4, 0, 4, 3), wall(4, 3, 0, 3), wall(0, 3, 0, 0)],
  scored: [],
  known: [],
  recovery: {
    levelId: 'test',
    areas: [
      [
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 3],
      ],
    ],
    names: ['Hall <1>'],
  },
};

const sample = (t: number, x: number, published: boolean): OverlaySample => ({
  t,
  raw: { x, z: 0, yaw: 0 },
  position: published ? { x: x + 1, z: 1.5, yaw: 0, status: 'tracking', room: 'Hall <1>' } : null,
});

describe('trajectory overlay', () => {
  it('places a stretch without a published position with the nearest alignment', () => {
    const placed = placeSamples([
      sample(0, 0, false),
      sample(200, 0.5, true),
      sample(400, 1, false),
    ]);
    expect(placed.map(({ x, z, carried }) => [x, z, carried])).toEqual([
      [1, 1.5, true],
      [1.5, 1.5, false],
      [2, 1.5, true],
    ]);
    expect(placeSamples([sample(0, 0, false)])).toEqual([]);
  });

  it('lists the stretches without depth with the reasons recorded in them', () => {
    const missing = [
      { t: 1_500, reason: 'no depth for this frame' },
      { t: 2_500, reason: 'no depth for this frame' },
    ];
    expect(depthGaps([0, 200, 400, 3_400, 3_600], missing, 3_700)).toEqual([
      { from: 400, to: 3_400, why: 'no depth for this frame ×2' },
    ]);
    expect(depthGaps([0, 200], [], 2_000)).toEqual([
      { from: 200, to: 2_000, why: 'no reason recorded' },
    ]);
  });

  it('draws the plan, the path, the markers and the slider, and embeds the searches', () => {
    const page = trajectoryOverlay({
      title: 'Walk <a>',
      map,
      start: { x: 1, z: 1.5, yaw: 0 },
      samples: [sample(0, 0, false), sample(1_000, 0.5, true), sample(2_000, 1, true)],
      searches: [
        {
          t: 900,
          floor: false,
          views: 4,
          status: 'tracking',
          verification: 'the start refined',
          candidates: [{ x: 1.5, z: 1.5, yaw: 0, score: 0.9 }],
        },
      ],
      resets: [1_900],
      depth: [0, 500, 1_000, 1_500, 2_000],
      missing: [],
    });
    expect(page).toContain('<title>Walk &lt;a&gt;</title>');
    expect(page).toContain('Hall &lt;1&gt;');
    expect(page).not.toContain('Hall <1>');
    expect(page.match(/class="walked/g)).toHaveLength(2);
    expect(page).toContain('class="walked carried"');
    expect(page).toContain('Fix at 1.0 s');
    expect(page).toContain('Tracking reset at 1.9 s');
    expect(page).toContain('type="range" min="0" max="2000"');
    expect(page).toContain('"verification":"the start refined"');
    expect(page).toContain('None of a second or more.');
  });
});
