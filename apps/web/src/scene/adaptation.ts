import {
  type Camera,
  DataUtils,
  GLSL3,
  HalfFloatType,
  OrthographicCamera,
  RawShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type Mesh,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { probeUniforms, type ProbeUniforms } from '../finishes/surface';
import { BAKED_EYE_PARS, bakedEye, bakedEyeKey, keyNumber, type BakedEye } from './bakedEye';
import { fullScreenTriangle } from './fullScreen';
import {
  decodeLog,
  ES3_VERTEX,
  METER_LOW,
  METER_PARS,
  METER_RANGE,
  ViewMeter,
  viewKey,
  type Backdrop,
} from './viewMeter';
import { SH_COEFFICIENTS } from '../lighting/shProjection';

export const ADAPTATION_PARAMETER = 'adapt';
export const ADAPTATION_NAME = 'my-home eye adaptation';

export const ADAPT_KEY = 0.18;
export const ADAPT_STRENGTH = 0.5;
export const ADAPT_LIMIT = 1;
export const ADAPT_TIME_MS = 400;
export const ADAPT_SETTLE_MS = 1500;
export const ADAPT_HOLD = 4;
export const ADAPT_VIEW = 0.75;

const SH_DC = 0.282095;

export const adaptationAsked = (search: string): boolean =>
  new URLSearchParams(search).get(ADAPTATION_PARAMETER) !== 'off';

export const adaptZero = (floats: boolean): number => (floats ? 0.5 : 128 / 255);

export const encodeStops = (stops: number, zero = 0.5): number => stops / (2 * ADAPT_LIMIT) + zero;

const LUMA = [0.2126, 0.7152, 0.0722] as const;

export function meanLuminance(dc: readonly [number, number, number]): number {
  return (LUMA[0] * dc[0] + LUMA[1] * dc[1] + LUMA[2] * dc[2]) * SH_DC;
}

export function adaptedStops(
  slots: readonly { dc: readonly [number, number, number]; weight: number }[],
  key: number,
  { strength = ADAPT_STRENGTH, view }: { strength?: number; view?: number } = {},
): number {
  const shown = slots.filter(({ weight }) => weight > 0);
  const total = shown.reduce((sum, { weight }) => sum + weight, 0);
  if (total <= 0) return 0;
  const rooms =
    shown.reduce(
      (sum, { dc, weight }) => sum + weight * Math.log2(Math.max(meanLuminance(dc), 1e-6)),
      0,
    ) / total;
  const seen = view === undefined ? rooms : rooms + (view - rooms) * ADAPT_VIEW;
  const stops = Math.min(ADAPT_LIMIT, Math.max(-ADAPT_LIMIT, strength * (Math.log2(key) - seen)));
  return stops * Math.min(total * ADAPT_HOLD, 1);
}

export const ADAPTATION_PARS = `
  uniform sampler2D tAdapted;
  uniform float adaptZero;
  float adaptedGain() {
    return exp2((texture2D(tAdapted, vec2(0.5)).r - adaptZero) * ${(2 * ADAPT_LIMIT).toFixed(1)});
  }`;

const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export const ADAPTATION_VERTEX = ES3_VERTEX;

export const ADAPTATION_FRAGMENT = `
  precision highp float;
  precision highp sampler3D;
  uniform sampler2D probeSh0;
  uniform sampler2D probeSh1;
  uniform vec2 probeWeight;
  uniform sampler2D adaptedBefore;
  uniform float adaptRate;
  uniform float adaptKey;
  uniform float adaptStrength;
  uniform float adaptZero;
  in vec2 vUv;
  out vec4 adaptedOut;
  const float LIMIT = ${glsl(ADAPT_LIMIT)};
  const float HOLD = ${glsl(ADAPT_HOLD)};
  const float VIEW = ${glsl(ADAPT_VIEW)};
  const vec2 DC = vec2(${glsl(0.5 / SH_COEFFICIENTS)}, 0.5);
  float seenStops(sampler2D sh) {
    float mean = dot(texture(sh, DC).rgb, vec3(${LUMA.join(', ')})) * ${SH_DC};
    return log2(max(mean, 1e-6));
  }
  ${BAKED_EYE_PARS}
  ${METER_PARS}
  void main() {
    float total = probeWeight.x + probeWeight.y;
    float seen = 0.0;
    if (total > 0.0) {
      if (probeWeight.x > 0.0) seen += probeWeight.x * seenStops(probeSh0);
      if (probeWeight.y > 0.0) seen += probeWeight.y * seenStops(probeSh1);
    } else {
      total = bakeEyeWeight.x + bakeEyeWeight.y;
      if (bakeEyeWeight.x > 0.0) seen += bakeEyeWeight.x * bakedStops(bakeEyeRoom.x, bakeEyeAmbient.x);
      if (bakeEyeWeight.y > 0.0) seen += bakeEyeWeight.y * bakedStops(bakeEyeRoom.y, bakeEyeAmbient.y);
    }
    float target = 0.0;
    if (total > 0.0) {
      seen = mix(seen / total, viewStops(), VIEW);
      target = clamp(adaptStrength * (log2(adaptKey) - seen), -LIMIT, LIMIT) * min(total * HOLD, 1.0);
    }
    float before = (texture(adaptedBefore, vec2(0.5)).r - adaptZero) * 2.0 * LIMIT;
    float adapted = mix(before, target, adaptRate);
    float seenOut = clamp((seen - (${METER_LOW}.0)) / ${METER_RANGE}.0, 0.0, 1.0);
    adaptedOut = vec4(adapted / (2.0 * LIMIT) + adaptZero, target / (2.0 * LIMIT) + adaptZero, seenOut, 1.0);
  }`;

export class AdaptationClock {
  private key: string | undefined;
  private changedAt = 0;
  private lastAt: number | undefined;
  private snapped = false;
  private moved = false;

  step(now: number, key: string, snap = false, moving = false): number {
    if (key !== this.key) {
      const atRest = !moving && !this.moved && this.lastAt !== undefined;
      this.key = key;
      if (!(atRest && !this.snapped)) this.changedAt = now;
      this.snapped = atRest && this.snapped;
    }
    this.moved = moving;
    const last = this.lastAt;
    this.lastAt = now;
    if (last === undefined || snap || this.snapped || now - this.changedAt >= ADAPT_SETTLE_MS) {
      this.snapped = true;
      return 1;
    }
    return 1 - Math.exp(-Math.max(0, now - last) / ADAPT_TIME_MS);
  }

  get pending(): boolean {
    return !this.snapped;
  }
}

export function adaptationKey(
  probe: ProbeUniforms,
  key: number,
  eye: BakedEye = bakedEye,
  view = '',
): string {
  const { probeSh0, probeSh1, probeWeight, probeRevision } = probe;
  const { x, y } = probeWeight.value;
  const id = (texture: Texture | null) => (texture ? texture.id : -1);
  const weights = `${x.toFixed(3)},${y.toFixed(3)}`;
  const probed = `${weights},${id(probeSh0.value)},${id(probeSh1.value)},${probeRevision.value}`;
  const rooms = x + y > 0 ? '' : bakedEyeKey(eye);
  return `${probed},${rooms},${keyNumber(key)},${rooms || x + y > 0 ? view : ''}`;
}

export interface AdaptationReadout {
  seen: number;
  key: number;
  target: number;
  adapted: number;
}

export function readoutOf(
  [r, g, b]: readonly number[],
  zero: number,
  key: number,
): AdaptationReadout {
  const stops = (value: number) => (value - zero) * 2 * ADAPT_LIMIT;
  return {
    seen: decodeLog(b ?? 0),
    key: Math.log2(key),
    target: stops(g ?? zero),
    adapted: stops(r ?? zero),
  };
}

export class EyeAdaptation {
  private readonly targets: [WebGLRenderTarget, WebGLRenderTarget];
  private written: 0 | 1 = 0;
  private readonly clock = new AdaptationClock();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly uniforms = {
    adaptedBefore: { value: null as Texture | null },
    adaptRate: { value: 1 },
    adaptKey: { value: ADAPT_KEY },
    adaptStrength: { value: ADAPT_STRENGTH },
    adaptZero: { value: 0.5 },
  };
  private readonly material: RawShaderMaterial;
  private readonly quad: Mesh;
  private readonly meterPass: ViewMeter;
  private readonly floats: boolean;

  constructor(
    floats: boolean,
    private readonly on = true,
    private readonly probe: ProbeUniforms = probeUniforms,
    private readonly eye: BakedEye = bakedEye,
  ) {
    const made = () =>
      new WebGLRenderTarget(1, 1, {
        type: floats ? HalfFloatType : UnsignedByteType,
        depthBuffer: false,
      });
    this.targets = [made(), made()];
    this.uniforms.adaptStrength.value = on ? ADAPT_STRENGTH : 0;
    this.uniforms.adaptZero.value = adaptZero(floats);
    this.meterPass = new ViewMeter(floats, ADAPTATION_NAME);
    this.floats = floats;
    this.material = new RawShaderMaterial({
      name: ADAPTATION_NAME,
      uniforms: {
        probeSh0: probe.probeSh0,
        probeSh1: probe.probeSh1,
        probeWeight: probe.probeWeight,
        ...eye,
        tMeter: { value: this.meterPass.texture },
        ...this.uniforms,
      },
      glslVersion: GLSL3,
      vertexShader: ADAPTATION_VERTEX,
      fragmentShader: ADAPTATION_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = fullScreenTriangle(this.material);
  }

  get zero(): number {
    return this.uniforms.adaptZero.value;
  }

  get texture(): Texture {
    return this.targets[this.written].texture;
  }

  get pending(): boolean {
    return this.on && this.clock.pending;
  }

  meter(renderer: WebGLRenderer, frame: Texture, backdrop: Backdrop, exposure: number): void {
    if (this.on) this.meterPass.meter(renderer, frame, backdrop, exposure);
  }

  update(
    renderer: WebGLRenderer,
    exposure: number,
    now: number,
    {
      snap = false,
      moving = false,
      camera,
    }: { snap?: boolean; moving?: boolean; camera?: Camera } = {},
  ): void {
    const key = ADAPT_KEY / Math.max(exposure, 1e-4);
    this.uniforms.adaptKey.value = key;
    const view = camera ? viewKey(camera) : '';
    this.uniforms.adaptRate.value = this.clock.step(
      now,
      adaptationKey(this.probe, key, this.eye, view),
      snap,
      moving,
    );
    const before = this.targets[this.written];
    this.written = this.written === 0 ? 1 : 0;
    this.uniforms.adaptedBefore.value = before.texture;
    renderer.setRenderTarget(this.targets[this.written]);
    renderer.render(this.quad, this.camera);
  }

  readout(renderer: WebGLRenderer): AdaptationReadout | undefined {
    if (!this.on) return undefined;
    const target = this.targets[this.written];
    try {
      const values = this.floats ? new Uint16Array(4) : new Uint8Array(4);
      renderer.readRenderTargetPixels(target, 0, 0, 1, 1, values);
      const read = Array.from(values, (v) => (this.floats ? DataUtils.fromHalfFloat(v) : v / 255));
      return readoutOf(read, this.zero, this.uniforms.adaptKey.value);
    } catch {
      return undefined;
    }
  }

  compile(renderer: WebGLRenderer): Promise<unknown> {
    const metered = this.meterPass.compile(renderer);
    renderer.setRenderTarget(this.targets[0]);
    const ready = renderer.compileAsync(this.quad, this.camera);
    renderer.setRenderTarget(null);
    return Promise.all([metered, ready]);
  }

  dispose(): void {
    this.meterPass.dispose();
    for (const target of this.targets) target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
