import { DirectionalLight, Group, PointLight, type Box3 } from 'three';
import { fitShadowCamera } from './sunShadow';
import type { Vec3 } from '../geom/types';
import { assignPool, litEmitters, type Emitter } from './lamps';
import type { LightRig } from './rig';
import { graphicsDefaults, type Graphics } from '../graphics/defaults';

const SUN_SHADOW_RADIUS = 1;
const SUN_SHADOW_RADIUS_BEAUTIFUL = 3;
const LAMP_SHADOW_MAP = 512;
const SUN_DISTANCE = 39;
const LAMP_SHADOW_NEAR = 0.1;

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
  dynamic: boolean;
}

export const lightOptions = (graphics: Graphics): LightOptions => ({
  lamps: graphics.lamps,
  shadowLamps: graphics.shadows ? Math.min(graphics.shadowLamps, graphics.lamps) : 0,
  shadows: graphics.shadows,
  sunShadowMap: graphics.sunShadowMap,
  softShadows: graphics.softShadows,
  dynamic: graphics.dynamicLighting,
});

export const deviceLights = (phone: boolean): LightOptions => lightOptions(graphicsDefaults(phone));

export interface LampState {
  lit: number;
  reassigned: number;
  output: number;
  shadowsMoved: boolean;
}

export class SceneLights {
  readonly group = new Group();
  readonly sun = new DirectionalLight();
  readonly lamps: PointLight[];
  private slots: (string | undefined)[];
  private lampIntensity = 0;
  private readonly drawnFor: string[];
  private heldFocus: Vec3 | undefined;
  private soft: boolean;
  private dynamic: boolean;

  constructor(readonly options: LightOptions) {
    const size = options.sunShadowMap;
    this.soft = options.softShadows;
    this.dynamic = options.dynamic;
    this.sun.castShadow = options.shadows;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.autoUpdate = false;
    this.group.add(this.sun, this.sun.target);

    const casting = options.shadowLamps;
    this.lamps = Array.from({ length: options.lamps }, (_, index) => {
      const lamp = new PointLight('#ffffff', 0, 1, 2);
      if (index < casting) {
        lamp.castShadow = true;
        lamp.shadow.mapSize.set(LAMP_SHADOW_MAP, LAMP_SHADOW_MAP);
        lamp.shadow.camera.near = LAMP_SHADOW_NEAR;
        lamp.shadow.bias = -0.002;
        lamp.shadow.normalBias = 0.02;
        lamp.shadow.autoUpdate = false;
        lamp.shadow.needsUpdate = true;
      }
      return lamp;
    });
    this.slots = this.lamps.map(() => undefined);
    this.drawnFor = this.lamps.map(() => '');
    if (this.lamps.length > 0) this.group.add(...this.lamps);
  }

  setSoftShadows(soft: boolean) {
    this.soft = soft;
  }

  setDynamic(dynamic: boolean) {
    if (dynamic === this.dynamic) return;
    this.dynamic = dynamic;
    this.heldFocus = undefined;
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
    const focus = this.dynamic ? frame.focus : (this.heldFocus ??= frame.focus);
    const wanted = litEmitters(emitters, focus, this.lamps.length);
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
      if (!lamp.castShadow) return;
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

  fitSunShadow(bounds: Box3) {
    fitShadowCamera(this.sun, bounds);
    this.sun.shadow.needsUpdate = true;
  }

  setShadowFilter(wide: boolean) {
    this.sun.shadow.radius = wide && this.soft ? SUN_SHADOW_RADIUS_BEAUTIFUL : SUN_SHADOW_RADIUS;
  }

  redrawLampShadows() {
    this.lamps.forEach((lamp) => {
      if (lamp.castShadow && lamp.intensity > 0) lamp.shadow.needsUpdate = true;
    });
  }

  dispose() {
    this.sun.dispose();
    for (const lamp of this.lamps) lamp.dispose();
  }
}
