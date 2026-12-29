import { Scene, SphericalHarmonics3, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import type { Vec3 } from '../geom/types';
import type { LampRoom } from './lamps';
import {
  PROBE_BLEND,
  PROBE_MEASURE,
  probeRooms,
  RoomProbe,
  type ProbeCapture,
  type ProbeUniforms,
  type ProbeView,
} from './probe';
import type { SunInterior } from './sunShadow';

const living: LampRoom = {
  id: 'living',
  levelId: 'eg',
  outline: [
    [0, 0],
    [6, 0],
    [6, 2],
    [2, 2],
    [2, 6],
    [0, 6],
  ],
  floor: 0,
  ceiling: 2.5,
};

const hall: LampRoom = {
  id: 'hall',
  levelId: 'eg',
  outline: [
    [6.2, 0],
    [9, 0],
    [9, 2],
    [6.2, 2],
  ],
  floor: 0,
  ceiling: 2.5,
};

const upstairs: LampRoom = {
  id: 'upstairs',
  levelId: 'og',
  outline: [
    [0, 0],
    [9, 0],
    [9, 6],
    [0, 6],
  ],
  floor: 2.7,
  ceiling: 5.2,
};

const interior: SunInterior = {
  rooms: [living, hall, upstairs],
  min: [0, 0, 0],
  max: [9, 5.2, 6],
  portals: [],
};

const smooth = (t: number) => t * t * (3 - 2 * t);

describe('probeRooms', () => {
  it('lights the focus by its room, and fades in the next room on its level within a metre', () => {
    expect(probeRooms(interior.rooms, [1, 1.6, 1])).toEqual([{ room: living, weight: 1 }]);
    const [first, next] = probeRooms(interior.rooms, [5.8, 1.6, 1]);
    expect(first).toEqual({ room: living, weight: 1 });
    expect(next?.room).toBe(hall);
    expect(next?.weight).toBeCloseTo(smooth(1 - 0.4 / PROBE_BLEND));
    const door = probeRooms(interior.rooms, [6.1, 1.6, 1]);
    expect(door.map(({ room }) => room.id).sort()).toEqual(['hall', 'living']);
    for (const { weight } of door) expect(weight).toBeCloseTo(smooth(0.9));
    expect(probeRooms(interior.rooms, [12, 1.6, 1])).toEqual([]);
    expect(probeRooms(interior.rooms, [1, 4, 1])).toEqual([{ room: upstairs, weight: 1 }]);
  });
});

const uniformsMade = (): ProbeUniforms => {
  const vectors = (count: number) => Array.from({ length: count }, () => new Vector3());
  return {
    probeSh0: { value: vectors(9) },
    probeSh1: { value: vectors(9) },
    probeMin: { value: vectors(2) },
    probeMax: { value: vectors(2) },
    probeWeight: { value: new Vector2() },
    probeIntensity: { value: 0 },
  };
};

interface Asked {
  at: Vec3;
  background: string;
}

function capturing() {
  const asked: Asked[] = [];
  const levels: (number | Error)[] = [];
  const capture: ProbeCapture = {
    irradiance: (_scene, at, background) => {
      asked.push({ at, background: background.getHexString() });
      const level = levels.shift() ?? 0.4;
      if (level instanceof Error) throw level;
      const sh = new SphericalHarmonics3();
      sh.coefficients[0]?.setScalar(level);
      return sh;
    },
  };
  return { asked, levels, capture };
}

const rig = {};
const emitters: unknown[] = [];

const viewAt = (at: Vec3, change: Partial<ProbeView> = {}): ProbeView => ({
  mode: 'room',
  lit: true,
  eye: true,
  interior,
  at,
  moving: false,
  background: '#b4cde3',
  rig,
  emitters,
  ...change,
});

function probing() {
  const { asked, levels, capture } = capturing();
  const uniforms = uniformsMade();
  const probe = new RoomProbe(capture, uniforms);
  return { asked, levels, uniforms, probe, scene: new Scene() };
}

afterEach(() => performance.clearMeasures(PROBE_MEASURE));

describe('RoomProbe', () => {
  it('lights the focus room in the same frame by the irradiance of a capture from its middle', () => {
    const { asked, uniforms, probe, scene } = probing();
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked).toEqual([{ at: [1, 1.25, 1], background: 'b4cde3' }]);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(1);
    expect(uniforms.probeSh0.value[0]?.toArray()).toEqual([0.4, 0.4, 0.4]);
    expect(uniforms.probeMin.value[0]?.toArray()).toEqual([0, 0, 0]);
    expect(uniforms.probeMax.value[0]?.toArray()).toEqual([6, 2.5, 6]);
    expect(uniforms.probeWeight.value.toArray()).toEqual([1, 0]);
    expect(uniforms.probeIntensity.value).toBe(1);
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked).toHaveLength(1);
  });

  it('captures both rooms at a door in one frame, and none while moving', () => {
    const { asked, levels, uniforms, probe, scene } = probing();
    const door: Vec3 = [5.8, 1.6, 1];
    probe.update(scene, viewAt(door, { moving: true }));
    expect(asked).toHaveLength(0);
    levels.push(0.4, 0.9);
    probe.update(scene, viewAt(door));
    expect(asked.map(({ at }) => at)).toEqual([
      [5.8, 1.25, 1],
      [7.6, 1.25, 1],
    ]);
    probe.update(scene, viewAt(door, { moving: true }));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    expect(uniforms.probeSh1.value[0]?.x).toBe(0.9);
    expect(uniforms.probeMin.value[1]?.toArray()).toEqual([6.2, 0, 0]);
    expect(uniforms.probeWeight.value.x).toBe(1);
    expect(uniforms.probeWeight.value.y).toBeCloseTo(smooth(0.6));
  });

  it('shows the capture of each scene minute in the frame that asks for it, however often the light changes', () => {
    const { asked, levels, uniforms, probe, scene } = probing();
    const at: Vec3 = [5.8, 1.6, 1];
    for (let minute = 1; minute <= 5; minute += 1) {
      levels.push(minute / 10, minute / 5);
      probe.update(scene, viewAt(at, { rig: { minute } }));
      expect(asked).toHaveLength(minute * 2);
      expect(uniforms.probeSh0.value[0]?.x).toBe(minute / 10);
      expect(uniforms.probeSh1.value[0]?.x).toBe(minute / 5);
    }
  });

  it('captures again when the light, the lamps or the casters change', () => {
    const { asked, levels, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    probe.update(scene, viewAt(at));
    levels.push(0.2);
    probe.update(scene, viewAt(at, { rig: {} }));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.2);
    probe.update(scene, viewAt(at, { rig: {}, emitters: [] }));
    expect(asked).toHaveLength(3);
    levels.push(0.3);
    probe.changed();
    probe.update(scene, viewAt(at, { rig: {}, emitters: [] }));
    expect(asked).toHaveLength(4);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.3);
  });

  it('keeps the environment with `studio`, without the environment light, outside the eye view or a room', () => {
    const { asked, uniforms, probe, scene } = probing();
    uniforms.probeWeight.value.set(1, 1);
    for (const change of [
      { mode: 'studio' as const },
      { lit: false },
      { eye: false },
      { interior: undefined },
    ]) {
      probe.update(scene, viewAt([1, 1.6, 1], change));
      expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
    }
    probe.update(scene, viewAt([12, 1.6, 1]));
    expect(asked).toHaveLength(0);
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
  });

  it('tries a failed capture again only after a change, and keeps the last capture until then', () => {
    const { asked, levels, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    levels.push(new Error('lost'));
    probe.update(scene, viewAt(at));
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(1);
    expect(uniforms.probeWeight.value.x).toBe(0);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(0);
    probe.changed();
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    levels.push(new Error('lost'));
    probe.changed();
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(3);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    expect(uniforms.probeWeight.value.x).toBe(1);
    probe.dispose();
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
  });
});
