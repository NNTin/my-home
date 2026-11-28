import { deviceHasMap, finishes, type DeviceClass } from '@my-home/shared';
import {
  DataTexture,
  DoubleSide,
  FrontSide,
  MeshStandardMaterial,
  NoColorSpace,
  SRGBColorSpace,
  type ColorSpace,
  type Texture,
} from 'three';
import type { DrawMaterial } from '../builder/drawList';
import type { Glow } from './glow';
import { SECTION_PLANES } from './planes';
import { FinishTextures, type TextureEvent } from './textures';

function pixel(rgba: [number, number, number, number], colorSpace: ColorSpace): Texture {
  const texture = new DataTexture(new Uint8Array(rgba), 1, 1);
  texture.colorSpace = colorSpace;
  texture.needsUpdate = true;
  return texture;
}

export const PLACEHOLDERS = {
  color: pixel([255, 255, 255, 255], SRGBColorSpace),
  normal: pixel([128, 128, 255, 255], NoColorSpace),
  roughness: pixel([255, 255, 255, 255], NoColorSpace),
} as const;

const drawKey = (m: DrawMaterial | undefined) =>
  [
    m?.transparent ? 't' : 'o',
    m?.depthWrite === false ? 'n' : 'w',
    m?.doubleSided ? '2' : '1',
  ].join('/');

const SLOT = { color: 'map', normal: 'normalMap', roughness: 'roughnessMap' } as const;

export class FinishMaterials {
  private readonly materials = new Map<string, MeshStandardMaterial[]>();
  private readonly byKey = new Map<string, MeshStandardMaterial>();

  constructor(readonly textures: FinishTextures) {
    textures.subscribe((event) => this.arrived(event));
  }

  get device(): DeviceClass {
    return this.textures.device;
  }

  private arrived({ finish, map, texture }: TextureEvent) {
    if (!texture) return;
    for (const material of this.materials.get(finish) ?? []) material[SLOT[map]] = texture;
  }

  material(finishId: string, m?: DrawMaterial, glow?: Glow): MeshStandardMaterial {
    const key = `${finishId}|${drawKey(m)}|${glow ? `${glow.color}/${glow.intensity}` : ''}`;
    const found = this.byKey.get(key);
    if (found) return found;
    const finish = finishes.get(finishId);
    const maps = this.textures.maps(finishId);
    const material = new MeshStandardMaterial({
      vertexColors: true,
      transparent: m?.transparent ?? false,
      depthWrite: m?.depthWrite ?? true,
      side: m?.doubleSided ? DoubleSide : FrontSide,
      roughness: finish?.roughness ?? 1,
      metalness: finish?.metalness ?? 0,
      ...(glow && { emissive: glow.color, emissiveIntensity: glow.intensity }),
      clippingPlanes: SECTION_PLANES,
      clipShadows: true,
      ...(finish?.texture && {
        map: maps.color ?? PLACEHOLDERS.color,
        normalMap: maps.normal ?? PLACEHOLDERS.normal,
        ...(deviceHasMap(this.device, 'roughness') && {
          roughnessMap: maps.roughness ?? PLACEHOLDERS.roughness,
        }),
      }),
    });
    material.name = finishId;
    this.byKey.set(key, material);
    this.materials.set(finishId, [...(this.materials.get(finishId) ?? []), material]);
    return material;
  }

  dispose() {
    for (const material of this.byKey.values()) material.dispose();
    this.byKey.clear();
    this.materials.clear();
    this.textures.dispose();
  }
}

const byDevice = new Map<DeviceClass, FinishMaterials>();

export function finishMaterials(device: DeviceClass): FinishMaterials {
  let found = byDevice.get(device);
  if (!found) {
    found = new FinishMaterials(new FinishTextures(device));
    byDevice.set(device, found);
  }
  return found;
}

export function releaseOtherDevices(device: DeviceClass) {
  for (const [other, set] of byDevice) {
    if (other === device) continue;
    set.dispose();
    byDevice.delete(other);
  }
}
