import type { Scene, Texture, Vector3, WebGLRenderTarget } from 'three';
import type { Vec3 } from '../geom/types';
import { roomCaptured } from './captures';
import { insideLampOutline, roomAt, type LampRoom } from './lamps';

export const ROOM_CUBE_SLOTS = 3;

interface ReflectionBounds {
  min: Vec3;
  max: Vec3;
  at: Vec3;
}
export const ROOM_CUBES_KEPT = 6;
const GRID = 5;

export interface RoomCubeUniforms {
  roomReflection0: { value: Texture | null };
  roomReflection1: { value: Texture | null };
  roomReflection2: { value: Texture | null };
  roomReflectionMin: { value: Vector3[] };
  roomReflectionMax: { value: Vector3[] };
  roomReflectionAt: { value: Vector3[] };
  roomReflectionLod: { value: number[] };
  roomReflections: { value: number };
}

export type Capture = (scene: Scene, at: Vec3) => WebGLRenderTarget;

interface Cube {
  version: number;
  target: WebGLRenderTarget;
  bounds: ReflectionBounds;
}

function boxOf(room: LampRoom): Pick<ReflectionBounds, 'min' | 'max'> {
  const xs = room.outline.map(([x]) => x);
  const zs = room.outline.map(([, z]) => z);
  return {
    min: [Math.min(...xs), room.floor, Math.min(...zs)],
    max: [Math.max(...xs), room.ceiling, Math.max(...zs)],
  };
}

export function capturePoint(room: LampRoom): Vec3 {
  const { min, max } = boxOf(room);
  const middle: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const inside = Array.from({ length: GRID * GRID }, (_, k): Vec3 => [
    min[0] + ((max[0] - min[0]) * ((k % GRID) + 0.5)) / GRID,
    middle[1],
    min[2] + ((max[2] - min[2]) * (Math.floor(k / GRID) + 0.5)) / GRID,
  ]).filter(([x, , z]) => insideLampOutline(room.outline, x, z));
  const gap = ([x, , z]: Vec3) => Math.hypot(x - middle[0], z - middle[2]);
  if (insideLampOutline(room.outline, middle[0], middle[2]) || inside.length === 0) return middle;
  return inside.reduce((best, p) => (gap(p) < gap(best) ? p : best));
}

function gapTo({ min, max }: Pick<ReflectionBounds, 'min' | 'max'>, at: Vec3): number {
  const out = at.map((v, axis) => Math.max((min[axis] ?? 0) - v, 0, v - (max[axis] ?? 0)));
  return Math.hypot(...out);
}

export function slotRooms(rooms: readonly LampRoom[], at: Vec3): LampRoom[] {
  const eye = roomAt(rooms, at);
  const others = rooms
    .filter((room) => room !== eye)
    .map((room) => ({ room, gap: gapTo(boxOf(room), at) }))
    .sort((a, b) => a.gap - b.gap || a.room.id.localeCompare(b.room.id))
    .map(({ room }) => room);
  return [...(eye ? [eye] : []), ...others].slice(0, ROOM_CUBE_SLOTS);
}

export interface CubeView {
  rooms: readonly LampRoom[];
  at: Vec3;
  moving: boolean;
  version: number;
}

const SLOT_MAPS = ['roomReflection0', 'roomReflection1', 'roomReflection2'] as const;

export class RoomCubes {
  private readonly cubes = new Map<string, Cube>();

  constructor(
    private readonly capture: Capture,
    private readonly uniforms: RoomCubeUniforms,
  ) {}

  update(scene: Scene, { rooms, at, moving, version }: CubeView): boolean {
    const slots = slotRooms(rooms, at);
    const owed = slots.filter((room) => this.cubes.get(room.id)?.version !== version);
    const next = moving ? undefined : owed[0];
    if (next) this.captureRoom(scene, next, version);
    this.show(slots);
    return owed.length > (next ? 1 : 0);
  }

  private captureRoom(scene: Scene, room: LampRoom, version: number): void {
    const at = capturePoint(room);
    const target = this.capture(scene, at);
    roomCaptured();
    this.cubes.get(room.id)?.target.dispose();
    this.cubes.delete(room.id);
    this.cubes.set(room.id, { version, target, bounds: { ...boxOf(room), at } });
    for (const [id, cube] of this.cubes) {
      if (this.cubes.size <= ROOM_CUBES_KEPT) break;
      cube.target.dispose();
      this.cubes.delete(id);
    }
  }

  private show(slots: readonly LampRoom[]): void {
    const u = this.uniforms;
    const shown = slots.flatMap((room) => this.cubes.get(room.id) ?? []);
    SLOT_MAPS.forEach((name, slot) => {
      const cube = shown[slot];
      u[name].value = cube?.target.texture ?? null;
      if (!cube) return;
      u.roomReflectionMin.value[slot]?.set(...cube.bounds.min);
      u.roomReflectionMax.value[slot]?.set(...cube.bounds.max);
      u.roomReflectionAt.value[slot]?.set(...cube.bounds.at);
      u.roomReflectionLod.value[slot] = Math.max(0, cube.target.texture.mipmaps.length - 1);
    });
    u.roomReflections.value = shown.length;
  }

  hide(): void {
    this.uniforms.roomReflections.value = 0;
  }

  dispose(): void {
    for (const cube of this.cubes.values()) cube.target.dispose();
    this.cubes.clear();
    this.hide();
    SLOT_MAPS.forEach((name) => {
      this.uniforms[name].value = null;
    });
  }
}
