import {
  DirectionalLight,
  Group,
  PointLight,
  type Light,
  type LightShadow,
  type Object3D,
  type ShadowMapType,
  type Vector3,
} from 'three';
import { SunFit, type FitKind, type SunView } from './sunShadow';
import { CONTACT_RADIUS, installContactChunks } from './contactShadow';
import type { Vec3 } from '../geom/types';
import { assignPool, litEmitters, type Emitter } from './lamps';
import type { LightRig } from './rig';
import { graphicsDefaults, type Graphics } from '../graphics/defaults';
import { clearRoomBounds, setLampBeam, setRoomBounds } from '../graphics/roomBounds';

export const SUN_SHADOW_RADIUS = 1;
export const SUN_SHADOW_RADIUS_BEAUTIFUL = 3;
export const VOGEL_REACH = Math.sqrt(4.5 / 5);
const BILINEAR_REACH = 1;
const REACH_MARGIN = 1.1;
export const CONTACT_REACH = 1.5;
export const BIAS_TEXELS = 0.5;
const LAMP_SHADOW_MAP = 512;
const SUN_DISTANCE = 39;
const LAMP_SHADOW_NEAR = 0.1;
const AT_EYE = 0.05;

export interface LampFrame {
  emitters: readonly Emitter[];
  focus: Vec3;
}

export interface LightOptions {
  lamps: number;
  shadowLamps: number;
  shadows: boolean;
  sunShadowMap: number;
  softShadows: boolean;
  contactHardening: boolean;
  dynamic: boolean;
}

const poolLamps = (graphics: Graphics): number =>
  graphics.lampLight !== 'baked' ? graphics.lamps : graphics.shadows ? graphics.shadowLamps : 0;

export const lightOptions = (graphics: Graphics): LightOptions => ({
  lamps: poolLamps(graphics),
  shadowLamps: graphics.shadows ? Math.min(graphics.shadowLamps, poolLamps(graphics)) : 0,
  shadows: graphics.shadows,
  sunShadowMap: graphics.sunShadowMap,
  softShadows: graphics.softShadows,
  contactHardening: graphics.shadows && graphics.softShadows && graphics.contactHardening,
  dynamic: graphics.lampLight === 'baked' || graphics.dynamicLighting,
});

export function normalReach(soft: boolean, contact: boolean): number {
  if (contact) return CONTACT_REACH;
  const radius = soft ? SUN_SHADOW_RADIUS_BEAUTIFUL : SUN_SHADOW_RADIUS;
  return (VOGEL_REACH * radius + BILINEAR_REACH) * REACH_MARGIN;
}

export const deviceLights = (phone: boolean): LightOptions => lightOptions(graphicsDefaults(phone));

export interface LightSet {
  lamps: number;
  shadowLamps: number;
  sunShadow: boolean;
}

export const lightSetFor = ({ lamps, shadowLamps, shadows }: LightOptions): LightSet => ({
  lamps,
  shadowLamps,
  sunShadow: shadows,
});

export const holds = (set: LightSet, wanted: LightSet): boolean =>
  wanted.lamps <= set.lamps &&
  wanted.shadowLamps <= set.shadowLamps &&
  (set.sunShadow || !wanted.sunShadow);

const joined = (set: LightSet, wanted: LightSet): LightSet => ({
  lamps: Math.max(set.lamps, wanted.lamps),
  shadowLamps: Math.max(set.shadowLamps, wanted.shadowLamps),
  sunShadow: set.sunShadow || wanted.sunShadow,
});

export const shadowDrawn = (light: Light): boolean =>
  light.castShadow && ((light as Light & { shadow?: LightShadow }).shadow?.intensity ?? 0) > 0;

export function visibleLights(scene: Object3D, eye: Vector3) {
  let shadowLights = 0;
  let lightsAtEye = 0;
  scene.traverseVisible((o) => {
    const light = o as Light;
    if (!light.isLight) return;
    if (shadowDrawn(light)) shadowLights += 1;
    if (light.intensity > 0 && light.position.distanceTo(eye) < AT_EYE) lightsAtEye += 1;
  });
  return { shadowLights, lightsAtEye };
}

export function dropShadowMap(shadow: LightShadow): boolean {
  const { map } = shadow;
  if (!map) return false;
  map.depthTexture?.dispose();
  map.dispose();
  shadow.map = null;
  shadow.needsUpdate = true;
  return true;
}

export interface LampState {
  lit: number;
  reassigned: number;
  output: number;
  shadowsMoved: boolean;
}

function makeCaster(lamp: PointLight) {
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(LAMP_SHADOW_MAP, LAMP_SHADOW_MAP);
  lamp.shadow.camera.near = LAMP_SHADOW_NEAR;
  lamp.shadow.bias = -0.002;
  lamp.shadow.normalBias = 0.02;
  lamp.shadow.autoUpdate = false;
  lamp.shadow.needsUpdate = true;
}

export class SceneLights {
  readonly group = new Group();
  readonly sun = new DirectionalLight();
  readonly lamps: PointLight[] = [];
  private slots: (string | undefined)[] = [];
  private readonly drawnFor: string[] = [];
  private lampIntensity = 0;
  private heldFocus: Vec3 | undefined;
  private made: LightSet = { lamps: 0, shadowLamps: 0, sunShadow: false };
  private sunMap = 0;
  private shadowType: ShadowMapType | undefined;
  private options: LightOptions;
  private readonly fit = new SunFit();

  constructor(options: LightOptions) {
    installContactChunks();
    this.options = options;
    this.sun.shadow.autoUpdate = false;
    this.group.add(this.sun, this.sun.target);
    this.setOptions(options);
  }

  get lightSet(): LightSet {
    return this.made;
  }

  setOptions(options: LightOptions): boolean {
    const before = this.options;
    this.options = options;
    const grew = this.grow(lightSetFor(options));
    if (options.lamps !== before.lamps || options.shadowLamps !== before.shadowLamps)
      this.regather();
    if (options.dynamic !== before.dynamic) this.heldFocus = undefined;
    this.showShadow(this.sun, options.shadows);
    this.lamps.forEach((lamp, index) => {
      if (lamp.castShadow) this.showShadow(lamp, index < options.shadowLamps, index);
    });
    this.setSunMap(options.sunShadowMap);
    this.applyBias();
    return grew;
  }

  private grow(wanted: LightSet): boolean {
    const set = this.made;
    if (holds(set, wanted)) return false;
    const next = joined(set, wanted);
    while (this.lamps.length < next.lamps) {
      const lamp = new PointLight('#ffffff', 0, 1, 2);
      this.lamps.push(lamp);
      this.slots.push(undefined);
      this.drawnFor.push('');
      this.group.add(lamp);
    }
    for (const lamp of this.lamps.slice(set.shadowLamps, next.shadowLamps)) makeCaster(lamp);
    this.sun.castShadow = next.sunShadow;
    this.made = next;
    return true;
  }

  private showShadow(light: PointLight | DirectionalLight, shown: boolean, slot?: number) {
    const intensity = shown ? 1 : 0;
    if (light.shadow.intensity === intensity) return;
    light.shadow.intensity = intensity;
    if (!shown) return;
    if (slot === undefined) light.shadow.needsUpdate = true;
    else this.drawnFor[slot] = '';
  }

  private setSunMap(size: number) {
    if (size === this.sunMap) return;
    this.sunMap = size;
    this.sun.shadow.mapSize.set(size, size);
    if (shadowDrawn(this.sun)) this.sun.shadow.needsUpdate = true;
  }

  matchShadowType(type: ShadowMapType): boolean {
    if (type === this.shadowType) return false;
    this.shadowType = type;
    return [this.sun, ...this.lamps].filter((light) => dropShadowMap(light.shadow)).length > 0;
  }

  get assignment(): readonly (string | undefined)[] {
    return this.slots;
  }

  get shadowCasters(): PointLight[] {
    return this.lamps.filter((lamp) => lamp.castShadow);
  }

  setRig(rig: LightRig) {
    const [x, y, z] = rig.sun.direction;
    const scale = SUN_DISTANCE / (Math.hypot(x, y, z) || 1);
    this.sun.position.set(x * scale, y * scale, z * scale);
    this.sun.color.set(rig.sun.color);
    this.sun.intensity = rig.sun.intensity;
    this.lampIntensity = rig.lamps.on ? rig.lamps.intensity : 0;
  }

  regather() {
    this.slots = this.slots.map(() => undefined);
    this.heldFocus = undefined;
  }

  update(frame: LampFrame): LampState {
    const emitters = this.lampIntensity > 0 ? frame.emitters : [];
    const focus = this.options.dynamic ? frame.focus : (this.heldFocus ??= frame.focus);
    const wanted = litEmitters(emitters, focus, Math.min(this.options.lamps, this.lamps.length));
    const before = this.slots;
    this.slots = assignPool(
      before,
      wanted.map((w) => w.emitter),
    );
    const reassigned = this.slots.filter((id, index) => id !== before[index]).length;
    const byId = new Map(wanted.map((w) => [w.emitter.id, w]));
    let lit = 0;
    let output = 0;
    let shadowsMoved = false;
    this.lamps.forEach((lamp, index) => {
      const id = this.slots[index];
      const held = id === undefined ? undefined : byId.get(id);
      setRoomBounds(index, held?.emitter.bounds);
      setLampBeam(index, held?.emitter.beam);
      if (!held) {
        lamp.intensity = 0;
        this.drawnFor[index] = '';
        return;
      }
      const { emitter, share } = held;
      lamp.position.set(...emitter.position);
      lamp.color.set(emitter.color);
      lamp.intensity = emitter.intensity * this.lampIntensity * share;
      lamp.distance = emitter.range;
      if (share > 0) lit += 1;
      output += lamp.intensity;
      if (!shadowDrawn(lamp)) return;
      const key = `${emitter.position.join(',')}/${emitter.range}`;
      if (key === this.drawnFor[index]) return;
      this.drawnFor[index] = key;
      lamp.shadow.camera.far = emitter.range;
      lamp.shadow.camera.updateProjectionMatrix();
      lamp.shadow.needsUpdate = true;
      shadowsMoved = true;
    });
    return { lit, reassigned, output, shadowsMoved };
  }

  gatherSunShadow(root: Object3D) {
    this.fit.gather(root, this.sun);
  }

  fitSunShadow(view: SunView | undefined, redraw = false, grow = 0) {
    const moved = this.fit.fit(this.sun, view, grow);
    if ((moved || redraw) && shadowDrawn(this.sun)) this.sun.shadow.needsUpdate = true;
    this.applyBias();
  }

  sunShadowCovers(view: SunView): boolean {
    return this.fit.covers(view);
  }

  sunShadowFits(view: SunView): boolean {
    return this.fit.fits(view);
  }

  get sunShadowKind(): FitKind {
    return this.fit.kind;
  }

  private applyBias() {
    const { camera, mapSize } = this.sun.shadow;
    const texel =
      Math.max(camera.right - camera.left, camera.top - camera.bottom) /
      Math.min(mapSize.x, mapSize.y);
    const { softShadows, contactHardening } = this.options;
    this.sun.shadow.normalBias = texel * normalReach(softShadows, contactHardening);
    this.sun.shadow.bias = (-BIAS_TEXELS * texel) / (camera.far - camera.near);
  }

  setShadowFilter(contact: boolean) {
    this.sun.shadow.radius = !this.options.softShadows
      ? SUN_SHADOW_RADIUS
      : contact && this.options.contactHardening
        ? CONTACT_RADIUS
        : SUN_SHADOW_RADIUS_BEAUTIFUL;
  }

  shadowsPending(): boolean {
    return [this.sun, ...this.lamps].some(
      (light) => shadowDrawn(light) && light.shadow.needsUpdate,
    );
  }

  redrawLampShadows() {
    this.lamps.forEach((lamp) => {
      if (shadowDrawn(lamp) && lamp.intensity > 0) lamp.shadow.needsUpdate = true;
    });
  }

  dispose() {
    clearRoomBounds();
    this.sun.dispose();
    for (const lamp of this.lamps) lamp.dispose();
  }
}
