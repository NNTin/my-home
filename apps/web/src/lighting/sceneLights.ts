import { DirectionalLight, Group, PointLight, type Box3 } from 'three';
import { fitShadowCamera } from './sunShadow';
import type { Vec3 } from '../geom/types';
import { assignPool, poolSize, shadowLamps, type Emitter } from './lamps';
import type { LightRig } from './rig';

const SUN_SHADOW_MAP = 2048;
const PHONE_SUN_SHADOW_MAP = 1024;
const SUN_SHADOW_RADIUS = 1;
const SUN_SHADOW_RADIUS_BEAUTIFUL = 3;
const LAMP_SHADOW_MAP = 512;
const SUN_DISTANCE = 39;
const LAMP_SHADOW_NEAR = 0.1;
const HEAD_LAMP_INTENSITY = 0.9;

export interface LampFrame {
  emitters: readonly Emitter[];
  focus: Vec3;
  eye?: { position: Vec3; roomId: string | undefined };
}

export interface LampState {
  lit: number;
  reassigned: number;
  shadowsMoved: boolean;
}

export class SceneLights {
  readonly group = new Group();
  readonly sun = new DirectionalLight();
  readonly lamps: PointLight[];
  readonly head = new PointLight('#ffffff', 0, 0, 0);
  private slots: (string | undefined)[];
  private lampIntensity = 0;
  private readonly drawnFor: string[];

  constructor(readonly phone: boolean) {
    const size = phone ? PHONE_SUN_SHADOW_MAP : SUN_SHADOW_MAP;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(size, size);
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.autoUpdate = false;
    this.group.add(this.sun, this.sun.target);

    const casting = shadowLamps(phone);
    this.lamps = Array.from({ length: poolSize(phone) }, (_, index) => {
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
    this.group.add(...this.lamps, this.head);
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
  }

  update(frame: LampFrame): LampState {
    const { eye } = frame;
    const emitters = this.lampIntensity > 0 ? frame.emitters : [];
    const inSight = eye
      ? (e: Emitter) => e.roomId !== undefined && e.roomId === eye.roomId
      : () => true;
    const before = this.slots;
    this.slots = assignPool(before, emitters, frame.focus, inSight);
    const reassigned = this.slots.filter((id, index) => id !== before[index]).length;
    const byId = new Map(emitters.map((e) => [e.id, e]));
    let lit = 0;
    let shadowsMoved = false;
    this.lamps.forEach((lamp, index) => {
      const id = this.slots[index];
      const emitter = id === undefined ? undefined : byId.get(id);
      if (!emitter) {
        lamp.intensity = 0;
        this.drawnFor[index] = '';
        return;
      }
      lit += 1;
      lamp.position.set(...emitter.position);
      lamp.color.set(emitter.color);
      lamp.intensity = emitter.intensity * this.lampIntensity;
      lamp.distance = emitter.range;
      if (!lamp.castShadow) return;
      const key = `${emitter.position.join(',')}/${emitter.range}`;
      if (key === this.drawnFor[index]) return;
      this.drawnFor[index] = key;
      lamp.shadow.camera.far = emitter.range;
      lamp.shadow.camera.updateProjectionMatrix();
      lamp.shadow.needsUpdate = true;
      shadowsMoved = true;
    });

    const dark = eye && !emitters.some((e) => e.roomId !== undefined && e.roomId === eye.roomId);
    this.head.intensity = dark ? HEAD_LAMP_INTENSITY : 0;
    if (eye) this.head.position.set(...eye.position);
    return { lit, reassigned, shadowsMoved };
  }

  fitSunShadow(bounds: Box3) {
    fitShadowCamera(this.sun, bounds);
    this.sun.shadow.needsUpdate = true;
  }

  setShadowFilter(wide: boolean) {
    this.sun.shadow.radius = wide ? SUN_SHADOW_RADIUS_BEAUTIFUL : SUN_SHADOW_RADIUS;
  }

  redrawLampShadows() {
    this.lamps.forEach((lamp) => {
      if (lamp.castShadow && lamp.intensity > 0) lamp.shadow.needsUpdate = true;
    });
  }

  dispose() {
    this.sun.dispose();
    this.head.dispose();
    for (const lamp of this.lamps) lamp.dispose();
  }
}
