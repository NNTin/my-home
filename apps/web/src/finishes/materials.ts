import {
  customTextureKey,
  deviceHasMap,
  finishes,
  measuredRoughnessOf,
  type CustomTexture,
  type DeviceClass,
  type Finish,
  type FinishSurface,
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
import type { DrawMaterial } from '../builder/drawList';
import { materialKey } from '../builder/materialKey';
import { glowOfMaterial, type Glow } from './glow';
import { SECTION_PLANES } from './planes';
import {
  fitSurfaceRoughness,
  noiseAmplitude,
  noiseTint,
  noiseSurface,
  shadeSurface,
  surfaceSwitches,
  untintSurface,
} from './surface';
import { letDaylightThrough } from './backlightSurface';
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

const meanRoughness = (finish: Finish) =>
  finish.roughness * (measuredRoughnessOf(finish)?.mean ?? 1);

const OUTDOOR: ReadonlySet<FinishSurface> = new Set(['facade', 'roof', 'ground']);

export const outdoorFinish = (finish: Finish | undefined): boolean =>
  finish?.surfaces[0] !== undefined && OUTDOOR.has(finish.surfaces[0]);

export interface OutdoorLight {
  map: Texture | null;
  intensity: number;
}

export class FinishMaterials {
  private readonly materials = new Map<string, MeshStandardMaterial[]>();
  private readonly byKey = new Map<string, MeshStandardMaterial>();
  private readonly customs = new Map<string, MeshStandardMaterial[]>();
  private readonly covered = new Set<MeshStandardMaterial>();
  private surfaceNoise: boolean;
  private outdoor: OutdoorLight = { map: null, intensity: 1 };

  constructor(readonly textures: FinishTextures) {
    this.surfaceNoise = textures.device === 'desktop';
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
      if (this.covered.has(material)) continue;
      material[SLOT[event.map]] = texture;
      if (event.map === 'color') this.fit(material, finishes.get(event.finish));
    }
  }

  private fit(material: MeshStandardMaterial, finish: Finish | undefined) {
    if (this.device === 'phone' && finish)
      fitSurfaceRoughness(material, measuredRoughnessOf(finish));
  }

  private roughness(finish: Finish | undefined, m: DrawMaterial | undefined): number {
    if (!finish) return m?.roughness ?? 1;
    return this.device === 'phone' ? meanRoughness(finish) : finish.roughness;
  }

  private shade(material: MeshStandardMaterial, finish: Finish | undefined, colored: boolean) {
    shadeSurface(material, {
      noise: this.surfaceNoise,
      amplitude: noiseAmplitude(finish),
      tint: noiseTint(finish),
    });
    if (colored) this.fit(material, finish);
  }

  private cover(material: MeshStandardMaterial, texture: Texture) {
    this.covered.add(material);
    material.map = texture;
    const finish = finishes.get(material.name);
    if (finish) material.roughness = meanRoughness(finish);
    fitSurfaceRoughness(material);
    if (material.normalMap) material.normalMap = PLACEHOLDERS.normal;
    if (material.roughnessMap) material.roughnessMap = PLACEHOLDERS.roughness;
    if (!material.transparent) untintSurface(material);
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
      roughness: this.roughness(finish, m),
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
    letDaylightThrough(material, m?.backlit);
    this.shade(material, finish, maps.color !== undefined);
    this.light(material, finish);
    this.byKey.set(key, material);
    this.materials.set(finishId, [...(this.materials.get(finishId) ?? []), material]);
    if (custom && customKey) {
      this.customs.set(customKey, [...(this.customs.get(customKey) ?? []), material]);
      const texture = this.textures.custom(custom);
      if (texture) this.cover(material, texture);
    }
    return material;
  }

  private light(material: MeshStandardMaterial, finish: Finish | undefined) {
    if (!outdoorFinish(finish)) return;
    material.envMap = this.outdoor.map;
    material.envMapIntensity = this.outdoor.intensity;
  }

  private relight() {
    for (const material of this.byKey.values()) this.light(material, finishes.get(material.name));
  }

  setOutdoorMap(map: Texture | null): void {
    if (map === this.outdoor.map) return;
    this.outdoor = { ...this.outdoor, map };
    this.relight();
  }

  setOutdoorIntensity(intensity: number): void {
    if (intensity === this.outdoor.intensity) return;
    this.outdoor = { ...this.outdoor, intensity };
    this.relight();
  }

  get outdoorLight(): Readonly<OutdoorLight> {
    return this.outdoor;
  }

  setSurfaceNoise(on: boolean): boolean {
    const shown = on && surfaceSwitches.noise;
    if (shown === this.surfaceNoise) return false;
    this.surfaceNoise = shown;
    for (const material of this.byKey.values()) noiseSurface(material, shown);
    return true;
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
