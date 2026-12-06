import { Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { toHome } from './frame';
import type { LocateMap, ModeledDoor, Segment } from './map';
import { doorWidth, measureGeometry, wallSpan } from './walk-geometry';
import { toBase64, type RecordingLine } from './recording';
import { anchorWalk, markerAlignment, type GeometryView } from './walk-geometry-anchors';

const low: Segment = {
  ax: 0,
  az: 0,
  bx: 4,
  bz: 0,
  levelId: 'floor',
  featureId: 'low',
  face: 1,
  weight: 1,
};
const high: Segment = {
  ax: 4,
  az: 4,
  bx: 0,
  bz: 4,
  levelId: 'floor',
  featureId: 'high',
  face: 1,
  weight: 1,
};
const door: ModeledDoor = {
  ax: 1,
  az: 8,
  bx: 2.2,
  bz: 8,
  halfThickness: 0.15,
  id: 'opening',
  wallId: 'door wall',
  weight: 1,
};
const map: LocateMap = {
  segments: [low, high],
  scored: [low, high],
  known: [],
  recovery: { levelId: 'floor', areas: [], doors: [door] },
};

function pass(direction: number, wallShift = 0.18): GeometryView[] {
  return [0, 0.25, 0.5, 0.75].flatMap((step) => [
    {
      origin: { x: 1 + step, z: 1.5 },
      points: Array.from({ length: 10 }, (_, i) => ({
        x: 0.7 + i * 0.23,
        z: wallShift,
        height: 1.3,
      })),
    },
    {
      origin: { x: 1 + step, z: 2.5 },
      points: Array.from({ length: 10 }, (_, i) => ({ x: 0.7 + i * 0.23, z: 3.9, height: 1.3 })),
    },
    {
      origin: { x: 1.73, z: 8 + direction * (0.25 + step) },
      points: Array.from({ length: 12 }, (_, i) => ({
        x: i < 6 ? 1.16 : 2.28,
        z: 7.89 + (i % 6) * 0.04,
        height: 1.3,
      })),
    },
  ]);
}

function capturedPass() {
  const projection = new PerspectiveCamera(60, 1, 0.1, 20).projectionMatrix.toArray();
  const lines: RecordingLine[] = [];
  for (let i = 0; i < 7; i++) {
    const t = i * 300;
    const x = 0.8 + i * 0.28;
    const z = 1.5;
    const pose = new Matrix4().toArray();
    pose[12] = x;
    pose[13] = 1.2;
    pose[14] = z;
    const depth = new Uint16Array(32 * 32).fill(1_320);
    lines.push({ kind: 'frame', t, i, pose, plan: null, phase: 'fix' });
    if (i === 0 || i === 6) {
      lines.push({ kind: 'walk-mark', t, n: i === 0 ? 1 : 2, poseAt: t, position: null });
    }
    lines.push({
      t,
      kind: 'depth',
      i,
      width: 32,
      height: 32,
      format: 'luminance-alpha',
      rawValueToMeters: 0.001,
      normDepthBufferFromNormView: new Matrix4().toArray(),
      data: toBase64(new Uint8Array(depth.buffer)),
      projection,
      view: pose,
      floorX: 0,
      plan: { yaw: 0, tx: 0, tz: 0, ty: 0 },
      use: 'between',
    });
  }
  return lines;
}

describe('repeated walking geometry', () => {
  it('aligns camera poses against independent markers without changing scale', () => {
    const plan = { yaw: 0.43, tx: 1.4, tz: -2.3, ty: 0 };
    const markers = [
      { x: 0, z: 0 },
      { x: 2, z: 2 },
      { x: 3, z: 0 },
    ];
    const pairs = markers.map((xr) => ({ xr, measured: toHome(plan, xr.x, 0, xr.z) }));
    const result = markerAlignment(pairs);
    expect(result?.rmsM).toBeCloseTo(0);
    expect(result?.plan.yaw).toBeCloseTo(plan.yaw);
    expect(result?.plan.tx).toBeCloseTo(plan.tx);
    expect(result?.plan.tz).toBeCloseTo(plan.tz);
    expect(markerAlignment(pairs.slice(0, 1))).toBeNull();
    expect(
      markerAlignment([
        { xr: { x: 0, z: 0 }, measured: { x: 0, z: 0 } },
        { xr: { x: 3, z: 0 }, measured: { x: 4, z: 0 } },
      ]),
    ).toBeNull();
  });

  it('measures displaced wall faces and jambs across independent passes', () => {
    const measured = measureGeometry({ map, walks: [pass(1), pass(-1)] });
    const row = measured.rows.get('wall:low:1');
    expect(row?.evidence[0]?.offsetM).toBeCloseTo(0.18);
    expect(row?.repeated).toBe(true);
    expect(measured.rows.get('jamb:opening:start')?.evidence[0]?.offsetM).toBeCloseTo(0.16);
    expect(doorWidth(measured, door).observedM).toBeCloseTo(1.12);
    expect(
      wallSpan(measured, { label: 'span', from: 'wall:low:1', to: 'wall:high:1' })?.observedM,
    ).toBeCloseTo(3.72);
  });

  it('withholds dimensions with single-pass or conflicting evidence', () => {
    const once = measureGeometry({ map, walks: [pass(1)] });
    expect(doorWidth(once, door).observedM).toBeNull();
    const disagrees = measureGeometry({ map, walks: [pass(1), pass(-1, 0.4)] });
    expect(disagrees.rows.get('wall:low:1')?.repeated).toBe(false);
    expect(
      wallSpan(disagrees, { label: 'span', from: 'wall:low:1', to: 'wall:high:1' })?.observedM,
    ).toBeNull();
  });

  it('does not count repeated low foreground returns as wall evidence', () => {
    const blocked = pass(1).map(({ origin, points }) => ({
      origin,
      points: points.map((point) => ({ ...point, height: 0.7 })),
    }));
    expect(
      measureGeometry({ map, walks: [pass(-1), blocked] }).rows.get('wall:low:1')?.repeated,
    ).toBe(false);
  });

  it('uses the raw pose and depth bracketed by marks in one tracking section', () => {
    const lines = capturedPass();
    const marks = [
      { n: 1, x: 0.8, z: 1.5 },
      { n: 2, x: 2.48, z: 1.5 },
    ];
    const walk = anchorWalk({ lines }, marks);
    expect(walk.views).toHaveLength(7);
    const evidence = measureGeometry({ map, walks: [walk.views] }).rows.get('wall:low:1');
    expect(evidence?.evidence[0]?.offsetM).toBeCloseTo(0.18);
    lines.splice(5, 0, { t: 550, kind: 'reset', transform: null });
    expect(anchorWalk({ lines }, marks).views).toHaveLength(0);
  });
});
