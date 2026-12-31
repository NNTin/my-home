import { Scene, Vector2, Vector3, type WebGLRenderTarget } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Vec2, Vec3 } from '../geom/types';
import type { LampRoom } from './lamps';
import {
  PROBE_BLEND,
  PROBE_INTENSITY,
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
    probeSh0: { value: null },
    probeSh1: { value: null },
    probeMin: { value: vectors(2) },
    probeMax: { value: vectors(2) },
    probeWeight: { value: new Vector2() },
    probeIntensity: { value: 0 },
    probeRevision: { value: 0 },
  };
};

interface Asked {
  at: Vec3;
  background: string;
  into: WebGLRenderTarget;
}

function capturing() {
  const asked: Asked[] = [];
  const failing = { next: 0 };
  const capture: ProbeCapture = {
    irradiance: (_scene, at, background, into) => {
      asked.push({ at, background: background.getHexString(), into });
      if (failing.next > 0) {
        failing.next -= 1;
        throw new Error('lost');
      }
    },
  };
  return { asked, failing, capture };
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
  const { asked, failing, capture } = capturing();
  const uniforms = uniformsMade();
  const probe = new RoomProbe(capture, uniforms);
  return { asked, failing, uniforms, probe, scene: new Scene() };
}

afterEach(() => performance.clearMeasures(PROBE_MEASURE));

describe('RoomProbe', () => {
  it('lights the focus room in the frame of its capture, by the coefficients the GPU projects into its own target', () => {
    const { asked, uniforms, probe, scene } = probing();
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked.map(({ at, background }) => ({ at, background }))).toEqual([
      { at: [1, 1.25, 1], background: 'b4cde3' },
    ]);
    const [first] = asked;
    expect(first?.into.width).toBe(9);
    expect(first?.into.height).toBe(1);
    expect(uniforms.probeSh0.value).toBe(first?.into.texture);
    expect(uniforms.probeMin.value[0]?.toArray()).toEqual([0, 0, 0]);
    expect(uniforms.probeMax.value[0]?.toArray()).toEqual([6, 2.5, 6]);
    expect(uniforms.probeWeight.value.toArray()).toEqual([1, 0]);
    expect(uniforms.probeIntensity.value).toBe(PROBE_INTENSITY);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(1);
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked).toHaveLength(1);
  });

  it('lights a room at 2.2 of its one-bounce irradiance, the bounces a white room adds, now that the downlights shine downward', () => {
    expect(PROBE_INTENSITY).toBe(2.2);
  });

  it('captures both rooms at a door in one frame, each into its own target, and none while moving', () => {
    const { asked, uniforms, probe, scene } = probing();
    const door: Vec3 = [5.8, 1.6, 1];
    probe.update(scene, viewAt(door, { moving: true }));
    expect(asked).toHaveLength(0);
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
    probe.update(scene, viewAt(door));
    expect(asked.map(({ at }) => at)).toEqual([
      [5.8, 1.25, 1],
      [7.6, 1.25, 1],
    ]);
    expect(asked[0]?.into).not.toBe(asked[1]?.into);
    probe.update(scene, viewAt(door, { moving: true }));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeSh0.value).toBe(asked[0]?.into.texture);
    expect(uniforms.probeSh1.value).toBe(asked[1]?.into.texture);
    expect(uniforms.probeMin.value[1]?.toArray()).toEqual([6.2, 0, 0]);
    expect(uniforms.probeWeight.value.x).toBe(1);
    expect(uniforms.probeWeight.value.y).toBeCloseTo(smooth(0.6));
  });

  it('captures each scene minute in the frame that asks for it, into the same targets, with nothing left to wait for', () => {
    const { asked, uniforms, probe, scene } = probing();
    const at: Vec3 = [5.8, 1.6, 1];
    probe.update(scene, viewAt(at, { rig: { minute: 0 } }));
    const [living, hall] = asked.map(({ into }) => into);
    for (let minute = 1; minute <= 5; minute += 1) {
      probe.update(scene, viewAt(at, { rig: { minute } }));
      expect(asked).toHaveLength(2 * (minute + 1));
      expect(asked.slice(-2).map(({ into }) => into)).toEqual([living, hall]);
      expect(uniforms.probeSh0.value).toBe(living?.texture);
      expect(uniforms.probeSh1.value).toBe(hall?.texture);
      expect(uniforms.probeWeight.value.x).toBe(1);
    }
  });

  it('captures again when the light, the lamps or the casters change', () => {
    const { asked, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    probe.update(scene, viewAt(at));
    probe.update(scene, viewAt(at, { rig: {} }));
    expect(asked).toHaveLength(2);
    probe.update(scene, viewAt(at, { rig: {}, emitters: [] }));
    expect(asked).toHaveLength(3);
    probe.changed();
    probe.update(scene, viewAt(at, { rig: {}, emitters: [] }));
    expect(asked).toHaveLength(4);
  });

  it('waits for the shadows a frame still has to draw, and captures again once they or the textures settled', () => {
    const { asked, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    expect(probe.update(scene, viewAt(at, { inputs: { pending: true, key: '1:0' } }))).toBe(true);
    expect(asked).toHaveLength(0);
    expect(uniforms.probeWeight.value.x).toBe(0);
    expect(probe.update(scene, viewAt(at, { inputs: { pending: false, key: '1:0' } }))).toBe(false);
    expect(asked).toHaveLength(1);
    expect(probe.update(scene, viewAt(at, { inputs: { pending: false, key: '1:0' } }))).toBe(false);
    expect(asked).toHaveLength(1);
    probe.update(scene, viewAt(at, { inputs: { pending: false, key: '1:4' } }));
    expect(asked).toHaveLength(2);
    expect(probe.update(scene, viewAt(at, { inputs: { pending: true, key: '2:4' } }))).toBe(true);
    expect(asked).toHaveLength(2);
    expect(uniforms.probeWeight.value.x).toBe(1);
    probe.update(scene, viewAt(at, { inputs: { pending: false, key: '2:4' } }));
    expect(asked).toHaveLength(3);
  });

  it('ends on a capture of the complete inputs, whatever order the shadows and textures came in', () => {
    const last = (steps: [boolean, string][]) => {
      const { asked, probe, scene } = probing();
      let seen = -1;
      steps.forEach(([pending, key], step) => {
        const before = asked.length;
        probe.update(scene, viewAt([1, 1.6, 1], { inputs: { pending, key } }));
        if (asked.length > before) seen = step;
      });
      return seen;
    };
    const early: [boolean, string][] = [
      [false, '0:0'],
      [false, '0:3'],
      [true, '1:3'],
      [false, '1:3'],
      [false, '1:6'],
    ];
    const late: [boolean, string][] = [
      [true, '1:0'],
      [true, '2:0'],
      [false, '2:6'],
    ];
    expect(last(early)).toBe(early.length - 1);
    expect(last(late)).toBe(late.length - 1);
  });

  it('probes a roofed passage beside the rooms like a room of its own', () => {
    const passage = {
      id: 'passage',
      outline: [
        [-2, 0],
        [-0.4, 0],
        [-0.4, 6],
        [-2, 6],
      ] satisfies Vec2[],
      floor: -0.2,
      ceiling: 2.1,
    };
    const { asked, uniforms, probe, scene } = probing();
    probe.update(scene, viewAt([-1.2, 1.4, 3], { interior: { ...interior, covered: [passage] } }));
    expect(asked).toHaveLength(1);
    asked[0]?.at.forEach((value, axis) =>
      expect(value).toBeCloseTo([-1.2, 0.95, 3][axis] ?? NaN, 9),
    );
    expect(uniforms.probeMin.value[0]?.toArray()).toEqual([-2, -0.2, 0]);
    expect(uniforms.probeMax.value[0]?.toArray()).toEqual([-0.4, 2.1, 6]);
    expect(uniforms.probeWeight.value.x).toBe(1);
    probe.update(scene, viewAt([-1.2, 1.4, 3]));
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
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

  it('tries a failed capture again only after a change, keeps the last light through one, and frees its targets', () => {
    const { asked, failing, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    failing.next = 1;
    probe.update(scene, viewAt(at));
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(1);
    expect(uniforms.probeWeight.value.x).toBe(0);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(0);
    probe.changed();
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeWeight.value.x).toBe(1);
    failing.next = 1;
    probe.changed();
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(3);
    expect(uniforms.probeWeight.value.x).toBe(1);
    const target = asked[0]?.into;
    const freed = vi.fn();
    target?.addEventListener('dispose', freed);
    probe.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
  });
});
