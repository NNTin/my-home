import type { GraphicsChoice } from '@my-home/shared';
import { Color, type Scene, type Texture, type Vector3, type WebGLRenderTarget } from 'three';
import type { Vec3 } from '../geom/types';
import { roomCaptured } from './captures';
import type { SceneEnvironment } from './environment';
import { insideLampOutline, roomAt, type LampRoom, type RoomSpace } from './lamps';
import { RoomCubes, type RoomCubeUniforms } from './roomCubes';
import type { SunInterior } from './sunShadow';

export type Reflections = GraphicsChoice['reflections'];

export const reflectionSwitches = { on: true };

export const REFLECTION_MEASURE = 'frame:reflection';

const ROOM_INTENSITY = 1;

export interface ReflectionUniforms {
  reflectionMap: { value: Texture | null };
  reflectionWeight: { value: number };
  reflectionIntensity: { value: number };
  reflectionMaxLod: { value: number };
  reflectionBox: { value: number };
  reflectionMin: { value: Vector3 };
  reflectionMax: { value: Vector3 };
  reflectionAt: { value: Vector3 };
}

export interface ReflectionBounds {
  min: Vec3;
  max: Vec3;
  at: Vec3;
}

export function roomBounds(room: RoomSpace, [x, , z]: Vec3): ReflectionBounds {
  const xs = room.outline.map(([px]) => px);
  const zs = room.outline.map(([, pz]) => pz);
  const min: Vec3 = [Math.min(...xs), room.floor, Math.min(...zs)];
  const max: Vec3 = [Math.max(...xs), room.ceiling, Math.max(...zs)];
  const middle: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const inside = insideLampOutline(room.outline, middle[0], middle[2]);
  return { min, max, at: inside ? middle : [x, middle[1], z] };
}

export interface ReflectionView {
  mode: Reflections;
  lit: boolean;
  eye: boolean;
  interior: SunInterior | undefined;
  at: Vec3;
  moving: boolean;
  background: string;
  rig: unknown;
  emitters: unknown;
  baked?: boolean | undefined;
}

interface ShownRoom {
  key: string;
  target: WebGLRenderTarget;
  id: string;
  bounds: ReflectionBounds;
}

export class RoomReflections {
  private room: ShownRoom | undefined;
  private version = 0;
  private rig: unknown;
  private emitters: unknown;
  private readonly background = new Color();
  private readonly cubes: RoomCubes | undefined;

  constructor(
    private readonly environment: SceneEnvironment,
    private readonly uniforms: ReflectionUniforms,
    cubeUniforms?: RoomCubeUniforms,
  ) {
    this.cubes =
      cubeUniforms &&
      new RoomCubes((scene, at) => environment.room(scene, at, this.background), cubeUniforms);
  }

  changed(): void {
    this.version += 1;
  }

  update(scene: Scene, view: ReflectionView): boolean {
    if (view.rig !== this.rig || view.emitters !== this.emitters) {
      this.rig = view.rig;
      this.emitters = view.emitters;
      this.changed();
    }
    this.hide();
    if (view.mode === 'studio' || !view.lit || !reflectionSwitches.on) return false;
    if (view.baked && this.cubes) return this.showRooms(scene, this.cubes, view);
    const room = view.eye && view.interior ? roomAt(view.interior.rooms, view.at) : undefined;
    if (room) this.showRoom(scene, room, view);
    return false;
  }

  hide(): void {
    this.uniforms.reflectionWeight.value = 0;
    this.cubes?.hide();
  }

  private showRooms(scene: Scene, cubes: RoomCubes, view: ReflectionView): boolean {
    const rooms = view.interior?.rooms ?? [];
    this.background.set(view.background);
    this.uniforms.reflectionIntensity.value = ROOM_INTENSITY;
    this.uniforms.reflectionBox.value = view.mode === 'box' ? 1 : 0;
    const start = performance.now();
    const owed = cubes.update(scene, {
      rooms,
      at: view.at,
      moving: view.moving,
      version: this.version,
    });
    performance.measure(REFLECTION_MEASURE, { start, end: performance.now() });
    return owed;
  }

  private showRoom(scene: Scene, room: LampRoom, view: ReflectionView) {
    const key = `${room.id}:${this.version}`;
    if (this.room?.key !== key && !view.moving) {
      const bounds = roomBounds(room, view.at);
      const start = performance.now();
      const target = this.environment.room(scene, bounds.at, this.background.set(view.background));
      roomCaptured();
      performance.measure(REFLECTION_MEASURE, { start, end: performance.now() });
      this.room?.target.dispose();
      this.room = { key, id: room.id, target, bounds };
    }
    const shown = this.room;
    if (shown?.id !== room.id) return;
    const { bounds, target } = shown;
    const u = this.uniforms;
    u.reflectionMap.value = target.texture;
    u.reflectionMaxLod.value = Math.max(0, target.texture.mipmaps.length - 1);
    u.reflectionIntensity.value = ROOM_INTENSITY;
    u.reflectionBox.value = view.mode === 'box' ? 1 : 0;
    u.reflectionMin.value.set(...bounds.min);
    u.reflectionMax.value.set(...bounds.max);
    u.reflectionAt.value.set(...bounds.at);
    u.reflectionWeight.value = 1;
  }

  dispose(): void {
    this.cubes?.dispose();
    this.room?.target.dispose();
    this.room = undefined;
    this.uniforms.reflectionWeight.value = 0;
    this.uniforms.reflectionMap.value = null;
    this.environment.dispose();
  }
}
