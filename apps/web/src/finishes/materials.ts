import {
  customTextureKey,
  deviceHasMap,
  finishes,
  type CustomTexture,
  type DeviceClass,
} from '@my-home/shared';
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
import { materialKey, type DrawMaterial } from '../builder/drawList';
import { glowOfMaterial, type Glow } from './glow';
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

const SLOT = { color: 'map', normal: 'normalMap', roughness: 'roughnessMap' } as const;

export class FinishMaterials {
  private readonly materials = new Map<string, MeshStandardMaterial[]>();
  private readonly byKey = new Map<string, MeshStandardMaterial>();
  private readonly customs = new Map<string, MeshStandardMaterial[]>();
  private readonly covered = new Set<MeshStandardMaterial>();

  constructor(readonly textures: FinishTextures) {
    textures.subscribe((event) => this.arrived(event));
  }

  get device(): DeviceClass {
    return this.textures.device;
  }

  private arrived(event: TextureEvent) {
    const { texture } = event;
    if (!texture) return;
    if ('custom' in event) {
      for (const material of this.customs.get(event.custom) ?? []) this.cover(material, texture);
      return;
    }
    for (const material of this.materials.get(event.finish) ?? []) {
      if (!this.covered.has(material)) material[SLOT[event.map]] = texture;
    }
  }

  private cover(material: MeshStandardMaterial, texture: Texture) {
    this.covered.add(material);
    material.map = texture;
    if (material.normalMap) material.normalMap = PLACEHOLDERS.normal;
    if (material.roughnessMap) material.roughnessMap = PLACEHOLDERS.roughness;
    if (material.transparent) return;
    material.vertexColors = false;
    material.needsUpdate = true;
  }

  material(
    finishId: string,
    m?: DrawMaterial,
    selected?: Glow,
    custom?: CustomTexture,
  ): MeshStandardMaterial {
    const glow = glowOfMaterial(m, selected);
    const customKey = custom && customTextureKey(custom);
    const key = `${finishId}|${materialKey(m)}|${glow ? `${glow.color}/${glow.intensity}` : ''}|${customKey ?? ''}`;
    const found = this.byKey.get(key);
    if (found) return found;
    const finish = finishes.get(finishId);
    const maps = this.textures.maps(finishId);
    const material = new MeshStandardMaterial({
      vertexColors: true,
      transparent: m?.transparent ?? false,
      depthWrite: m?.depthWrite ?? true,
      side: m?.doubleSided ? DoubleSide : FrontSide,
      roughness: finish?.roughness ?? m?.roughness ?? 1,
      metalness: finish?.metalness ?? m?.metalness ?? 0,
      ...(glow && { emissive: glow.color, emissiveIntensity: glow.intensity }),
      clippingPlanes: SECTION_PLANES,
      clipShadows: true,
      ...((finish?.texture || custom) && { map: maps.color ?? PLACEHOLDERS.color }),
      ...(finish?.texture && {
        normalMap: maps.normal ?? PLACEHOLDERS.normal,
        ...(deviceHasMap(this.device, 'roughness') && {
          roughnessMap: maps.roughness ?? PLACEHOLDERS.roughness,
        }),
      }),
    });
    material.name = finishId;
    this.byKey.set(key, material);
    this.materials.set(finishId, [...(this.materials.get(finishId) ?? []), material]);
    if (custom && customKey) {
      this.customs.set(customKey, [...(this.customs.get(customKey) ?? []), material]);
      const texture = this.textures.custom(custom);
      if (texture) this.cover(material, texture);
    }
    return material;
  }

  dispose() {
    for (const material of this.byKey.values()) material.dispose();
    this.byKey.clear();
    this.materials.clear();
    this.customs.clear();
    this.covered.clear();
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
