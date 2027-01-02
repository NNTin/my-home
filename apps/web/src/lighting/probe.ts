import type { GraphicsChoice } from '@my-home/shared';
import {
  Color,
  type Scene,
  type Texture,
  type Vector2,
  type Vector3,
  type WebGLRenderTarget,
} from 'three';
import type { Vec3 } from '../geom/types';
import { roomCaptured } from './captures';
import { outsideBy, type RoomSpace } from './lamps';
import { roomBounds, type ReflectionView } from './reflections';
import { shTarget } from './shProjection';

export type IndirectLight = GraphicsChoice['indirectLight'];

export const PROBE_MEASURE = 'frame:probe';

export const PROBE_BLEND = 1;

const PROBE_SLOTS = 2;

export const PROBE_INTENSITY = 2.2;

export interface ProbeUniforms {
  probeSh0: { value: Texture | null };
  probeSh1: { value: Texture | null };
  probeMin: { value: Vector3[] };
  probeMax: { value: Vector3[] };
  probeWeight: { value: Vector2 };
  probeIntensity: { value: number };
  probeRevision: { value: number };
}

export interface ProbeCapture {
  irradiance(scene: Scene, at: Vec3, background: Color, into: WebGLRenderTarget): void;
}

export interface ProbeInputs {
  pending: boolean;
  key: string;
}

export type ProbeView = Omit<ReflectionView, 'mode'> & {
  mode: IndirectLight;
  inputs?: ProbeInputs | undefined;
};

export interface ProbeRoom {
  room: RoomSpace;
  weight: number;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export function probeRooms(rooms: readonly RoomSpace[], [x, y, z]: Vec3): ProbeRoom[] {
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
  target: WebGLRenderTarget;
  lit: boolean;
}

export class RoomProbe {
  private readonly captured = new Map<string, Captured>();
  private version = 0;
  private rig: unknown;
  private emitters: unknown;
  private readonly background = new Color();

  constructor(
    private readonly capture: ProbeCapture,
    private readonly uniforms: ProbeUniforms,
  ) {}

  changed(): void {
    this.version += 1;
  }

  update(scene: Scene, view: ProbeView): boolean {
    if (view.rig !== this.rig || view.emitters !== this.emitters) {
      this.rig = view.rig;
      this.emitters = view.emitters;
      this.changed();
    }
    this.uniforms.probeWeight.value.set(0, 0);
    if (view.mode === 'studio' || !view.lit || !view.eye || !view.interior) return false;
    const { rooms, covered = [] } = view.interior;
    const near = probeRooms([...rooms, ...covered], view.at);
    let owed = false;
    if (!view.moving)
      for (const { room } of near) owed = this.captureStale(scene, room, view) || owed;
    near.forEach((shown, slot) => this.show(slot, shown, view.at));
    return owed;
  }

  private captureStale(scene: Scene, room: RoomSpace, view: ProbeView): boolean {
    const key = `${room.id}:${this.version}:${view.inputs?.key ?? ''}`;
    const last = this.captured.get(room.id);
    if (last?.key === key) return false;
    if (view.inputs?.pending) return true;
    const captured = last ?? { key, target: shTarget(), lit: false };
    captured.key = key;
    this.captured.set(room.id, captured);
    const start = performance.now();
    try {
      const at = roomBounds(room, view.at).at;
      this.capture.irradiance(scene, at, this.background.set(view.background), captured.target);
      roomCaptured();
      performance.measure(PROBE_MEASURE, { start, end: performance.now() });
      captured.lit = true;
      this.uniforms.probeRevision.value += 1;
    } catch {
      captured.lit = last?.lit === true;
    }
    return false;
  }

  private show(slot: number, { room, weight }: ProbeRoom, at: Vec3) {
    const captured = this.captured.get(room.id);
    if (!captured?.lit) return;
    const u = this.uniforms;
    (slot === 0 ? u.probeSh0 : u.probeSh1).value = captured.target.texture;
    const { min, max } = roomBounds(room, at);
    u.probeMin.value[slot]?.set(...min);
    u.probeMax.value[slot]?.set(...max);
    u.probeWeight.value.setComponent(slot, weight);
    u.probeIntensity.value = PROBE_INTENSITY;
  }

  dispose(): void {
    for (const { target } of this.captured.values()) target.dispose();
    this.captured.clear();
    this.uniforms.probeWeight.value.set(0, 0);
  }
}
