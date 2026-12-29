import { Scene, SphericalHarmonics3, Vector2, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Vec3 } from '../geom/types';
import type { LampRoom } from './lamps';
import {
  PROBE_BLEND,
  PROBE_HOLD_MS,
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
  land(level: number): void;
  fail(): void;
}

function capturing() {
  const asked: Asked[] = [];
  const capture: ProbeCapture = {
    irradiance: (_scene, at, background) =>
      new Promise((resolve, reject) => {
        asked.push({
          at,
          background: background.getHexString(),
          land: (level) => {
            const sh = new SphericalHarmonics3();
            sh.coefficients[0]?.setScalar(level);
            resolve(sh);
          },
          fail: () => reject(new Error('lost')),
        });
      }),
  };
  return { asked, capture };
}

const flush = async () => {
  for (let turn = 0; turn < 4; turn += 1) await Promise.resolve();
};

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
  const { asked, capture } = capturing();
  const uniforms = uniformsMade();
  const ready = vi.fn();
  const clock = { now: 0 };
  const probe = new RoomProbe(capture, uniforms, ready, () => clock.now);
  return { asked, uniforms, ready, clock, probe, scene: new Scene() };
}

afterEach(() => performance.clearMeasures(PROBE_MEASURE));

describe('RoomProbe', () => {
  it('lights the focus room by a capture from its middle once it lands, holding the settle for that first light', async () => {
    const { asked, uniforms, ready, probe, scene } = probing();
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked.map(({ at, background }) => ({ at, background }))).toEqual([
      { at: [1, 1.25, 1], background: 'b4cde3' },
    ]);
    expect(uniforms.probeWeight.value.toArray()).toEqual([0, 0]);
    expect(probe.holding).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    asked[0]?.land(0.4);
    await flush();
    expect(probe.holding).toBe(false);
    expect(ready).toHaveBeenCalledTimes(2);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(1);
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked).toHaveLength(1);
    expect(uniforms.probeSh0.value[0]?.toArray()).toEqual([0.4, 0.4, 0.4]);
    expect(uniforms.probeMin.value[0]?.toArray()).toEqual([0, 0, 0]);
    expect(uniforms.probeMax.value[0]?.toArray()).toEqual([6, 2.5, 6]);
    expect(uniforms.probeWeight.value.toArray()).toEqual([1, 0]);
    expect(uniforms.probeIntensity.value).toBe(1);
  });

  it('captures one room at a time, a room without light first, and none while moving', async () => {
    const { asked, uniforms, probe, scene } = probing();
    const door: Vec3 = [5.8, 1.6, 1];
    probe.update(scene, viewAt(door, { moving: true }));
    expect(asked).toHaveLength(0);
    probe.update(scene, viewAt(door));
    probe.update(scene, viewAt(door));
    expect(asked).toHaveLength(1);
    asked[0]?.land(0.4);
    await flush();
    probe.update(scene, viewAt(door, { rig: {} }));
    expect(asked).toHaveLength(2);
    expect(asked[1]?.at).toEqual([7.6, 1.25, 1]);
    expect(probe.holding).toBe(true);
    asked[1]?.land(0.9);
    await flush();
    probe.update(scene, viewAt(door, { moving: true }));
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    expect(uniforms.probeSh1.value[0]?.x).toBe(0.9);
    expect(uniforms.probeMin.value[1]?.toArray()).toEqual([6.2, 0, 0]);
    expect(uniforms.probeWeight.value.x).toBe(1);
    expect(uniforms.probeWeight.value.y).toBeCloseTo(smooth(0.6));
  });

  it('holds no settle for the capture of a later scene minute, and a capture that lands after the next minute still lights its room', async () => {
    const { asked, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    const minutes = Array.from({ length: 7 }, (_, minute) => ({ minute }));
    probe.update(scene, viewAt(at, { rig: minutes[1] }));
    probe.update(scene, viewAt(at, { rig: minutes[2] }));
    asked[0]?.land(0.4);
    await flush();
    probe.update(scene, viewAt(at, { rig: minutes[2] }));
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    expect(uniforms.probeWeight.value.x).toBe(1);
    for (let minute = 3; minute <= 6; minute += 1) {
      expect(probe.holding).toBe(false);
      asked.at(-1)?.land((minute - 1) / 10);
      await flush();
      probe.update(scene, viewAt(at, { rig: minutes[minute] }));
      expect(asked).toHaveLength(minute);
      expect(uniforms.probeSh0.value[0]?.x).toBe((minute - 1) / 10);
    }
    asked.at(-1)?.land(0.6);
    await flush();
    probe.update(scene, viewAt(at, { rig: minutes[6] }));
    expect(asked).toHaveLength(6);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.6);
  });

  it('asks for the next frame on each update while a first light is on its way, since its read back may land only after one', async () => {
    const { asked, ready, clock, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    probe.update(scene, viewAt(at));
    probe.update(scene, viewAt(at, { moving: true }));
    probe.update(scene, viewAt(at, { eye: false }));
    expect(ready).toHaveBeenCalledTimes(3);
    asked[0]?.land(0.4);
    await flush();
    ready.mockClear();
    probe.update(scene, viewAt(at, { rig: {} }));
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(2);
    expect(ready).not.toHaveBeenCalled();
    probe.changed();
    asked[1]?.land(0.2);
    await flush();
    ready.mockClear();
    probe.update(scene, viewAt([7, 1.6, 1]));
    expect(asked).toHaveLength(3);
    expect(ready).toHaveBeenCalledTimes(1);
    clock.now = PROBE_HOLD_MS;
    probe.update(scene, viewAt([7, 1.6, 1]));
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('holds the settle for a first light only until its bound, when the capture never lands', () => {
    const { asked, clock, probe, scene } = probing();
    probe.update(scene, viewAt([1, 1.6, 1]));
    expect(asked).toHaveLength(1);
    clock.now = PROBE_HOLD_MS - 1;
    expect(probe.holding).toBe(true);
    clock.now = PROBE_HOLD_MS;
    expect(probe.holding).toBe(false);
    probe.update(scene, viewAt([1, 1.6, 1], { rig: {} }));
    expect(asked).toHaveLength(1);
  });

  it('captures again when the light, the lamps or the casters change, and shows the last until then', async () => {
    const { asked, uniforms, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    probe.update(scene, viewAt(at));
    asked[0]?.land(0.4);
    await flush();
    probe.update(scene, viewAt(at, { rig: {} }));
    expect(asked).toHaveLength(2);
    expect(uniforms.probeSh0.value[0]?.x).toBe(0.4);
    asked[1]?.land(0.2);
    await flush();
    probe.update(scene, viewAt(at, { rig: {}, emitters: [] }));
    expect(asked).toHaveLength(3);
    asked[2]?.land(0.3);
    await flush();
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

  it('tries a failed capture again only after a change, and ignores one that lands after it is freed', async () => {
    const { asked, uniforms, ready, probe, scene } = probing();
    const at: Vec3 = [1, 1.6, 1];
    probe.update(scene, viewAt(at));
    asked[0]?.fail();
    await flush();
    expect(probe.holding).toBe(false);
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(1);
    expect(uniforms.probeWeight.value.x).toBe(0);
    probe.changed();
    probe.update(scene, viewAt(at));
    expect(asked).toHaveLength(2);
    const asks = ready.mock.calls.length;
    probe.dispose();
    asked[1]?.land(0.5);
    await flush();
    expect(ready).toHaveBeenCalledTimes(asks);
    expect(performance.getEntriesByName(PROBE_MEASURE)).toHaveLength(0);
  });
});
