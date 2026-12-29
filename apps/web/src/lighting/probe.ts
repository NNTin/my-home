import type { GraphicsChoice } from '@my-home/shared';
import { Color, type Scene, type SphericalHarmonics3, type Vector2, type Vector3 } from 'three';
import type { Vec3 } from '../geom/types';
import { createScope } from '../scope/scope';
import { outsideBy, type LampRoom } from './lamps';
import { roomBounds, type ReflectionView } from './reflections';

export type IndirectLight = GraphicsChoice['indirectLight'];

export const PROBE_MEASURE = 'frame:probe';

export const PROBE_BLEND = 1;

export const PROBE_HOLD_MS = 60_000;

const PROBE_SLOTS = 2;

const PROBE_INTENSITY = 1;

export interface ProbeUniforms {
  probeSh0: { value: Vector3[] };
  probeSh1: { value: Vector3[] };
  probeMin: { value: Vector3[] };
  probeMax: { value: Vector3[] };
  probeWeight: { value: Vector2 };
  probeIntensity: { value: number };
}

export interface ProbeCapture {
  irradiance(scene: Scene, at: Vec3, background: Color): Promise<SphericalHarmonics3>;
}

export type ProbeView = Omit<ReflectionView, 'mode'> & { mode: IndirectLight };

export interface ProbeRoom {
  room: LampRoom;
  weight: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export function probeRooms(rooms: readonly LampRoom[], [x, y, z]: Vec3): ProbeRoom[] {
  return rooms
    .filter((room) => y >= room.floor && y <= room.ceiling)
    .map((room) => ({ room, away: outsideBy(room.outline, x, z) }))
    .filter(({ away }) => away < PROBE_BLEND)
    .sort((a, b) => a.away - b.away || (a.room.id < b.room.id ? -1 : 1))
    .slice(0, PROBE_SLOTS)
    .map(({ room, away }) => ({ room, weight: smooth(1 - away / PROBE_BLEND) }));
}

interface Captured {
  key: string;
  sh: readonly Vector3[] | undefined;
}

interface Flight {
  first: boolean;
  start: number;
}

export class RoomProbe {
  private readonly captured = new Map<string, Captured>();
  private version = 0;
  private rig: unknown;
  private emitters: unknown;
  private flight: Flight | undefined;
  private readonly scope = createScope();
  private readonly background = new Color();

  constructor(
    private readonly capture: ProbeCapture,
    private readonly uniforms: ProbeUniforms,
    private readonly ready: () => void,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get holding(): boolean {
    const flight = this.flight;
    return flight !== undefined && flight.first && this.now() - flight.start < PROBE_HOLD_MS;
  }

  changed(): void {
    this.version += 1;
  }

  update(scene: Scene, view: ProbeView): void {
    this.place(scene, view);
    if (this.holding) this.ready();
  }

  private place(scene: Scene, view: ProbeView): void {
    if (view.rig !== this.rig || view.emitters !== this.emitters) {
      this.rig = view.rig;
      this.emitters = view.emitters;
      this.changed();
    }
    this.uniforms.probeWeight.value.set(0, 0);
    if (view.mode === 'studio' || !view.lit || !view.eye || !view.interior) return;
    const near = probeRooms(view.interior.rooms, view.at);
    if (!view.moving) this.captureStale(scene, near, view);
    near.forEach((shown, slot) => this.show(slot, shown, view.at));
  }

  private keyOf(room: LampRoom) {
    return `${room.id}:${this.version}`;
  }

  private captureStale(scene: Scene, near: readonly ProbeRoom[], view: ProbeView) {
    if (this.flight) return;
    const stale = near.filter(({ room }) => this.captured.get(room.id)?.key !== this.keyOf(room));
    const next = stale.find(({ room }) => !this.captured.get(room.id)?.sh) ?? stale[0];
    if (next) void this.captureRoom(scene, next.room, view);
  }

  private async captureRoom(scene: Scene, room: LampRoom, view: ProbeView): Promise<void> {
    const { scope } = this;
    const key = this.keyOf(room);
    const last = this.captured.get(room.id);
    const start = performance.now();
    this.flight = { first: !last?.sh, start: this.now() };
    try {
      const { coefficients } = await this.capture.irradiance(
        scene,
        roomBounds(room, view.at).at,
        this.background.set(view.background),
      );
      if (scope.ended) return;
      performance.measure(PROBE_MEASURE, { start, end: performance.now() });
      this.captured.set(room.id, { key, sh: coefficients.map((c) => c.clone()) });
      this.ready();
    } catch {
      if (!scope.ended) this.captured.set(room.id, { key, sh: last?.sh });
    } finally {
      this.flight = undefined;
    }
  }

  private show(slot: number, { room, weight }: ProbeRoom, at: Vec3) {
    const sh = this.captured.get(room.id)?.sh;
    if (!sh) return;
    const u = this.uniforms;
    const coefficients = slot === 0 ? u.probeSh0.value : u.probeSh1.value;
    sh.forEach((c, i) => coefficients[i]?.copy(c));
    const { min, max } = roomBounds(room, at);
    u.probeMin.value[slot]?.set(...min);
    u.probeMax.value[slot]?.set(...max);
    u.probeWeight.value.setComponent(slot, weight);
    u.probeIntensity.value = PROBE_INTENSITY;
  }

  dispose(): void {
    this.scope.end();
    this.captured.clear();
    this.uniforms.probeWeight.value.set(0, 0);
  }
}
