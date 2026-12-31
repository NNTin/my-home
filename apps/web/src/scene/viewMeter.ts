import {
  GLSL3,
  HalfFloatType,
  NearestFilter,
  OrthographicCamera,
  RawShaderMaterial,
  UnsignedByteType,
  WebGLRenderTarget,
  type Camera,
  type Mesh,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { fullScreenTriangle } from './fullScreen';

export const METER_CELLS = 32;
export const METER_TAPS = 4;
export const METER_LOW = -20;
export const METER_RANGE = 28;

const LUMA = '0.2126, 0.7152, 0.0722';

export const encodeLog = (stops: number): number =>
  Math.min(1, Math.max(0, (stops - METER_LOW) / METER_RANGE));

export const decodeLog = (value: number): number => value * METER_RANGE + METER_LOW;

export const METER_FRAGMENT = `
  precision highp float;
  uniform sampler2D tFrame;
  in vec2 vUv;
  out vec4 meterOut;
  const float CELLS = ${METER_CELLS}.0;
  const float TAPS = ${METER_TAPS}.0;
  void main() {
    vec2 cell = floor(vUv * CELLS) / CELLS;
    float sum = 0.0;
    for (int i = 0; i < ${METER_TAPS}; i++) {
      for (int j = 0; j < ${METER_TAPS}; j++) {
        vec2 uv = cell + (vec2(float(i), float(j)) + 0.5) / (CELLS * TAPS);
        sum += log2(max(dot(texture(tFrame, uv).rgb, vec3(${LUMA})), 1e-6));
      }
    }
    float stops = sum / (TAPS * TAPS);
    meterOut = vec4(clamp((stops - (${METER_LOW}.0)) / ${METER_RANGE}.0, 0.0, 1.0), 0.0, 0.0, 1.0);
  }`;

export const METER_PARS = `
  uniform sampler2D tMeter;
  float viewStops() {
    float sum = 0.0;
    for (int y = 0; y < ${METER_CELLS}; y++) {
      for (int x = 0; x < ${METER_CELLS}; x++) sum += texelFetch(tMeter, ivec2(x, y), 0).r;
    }
    return sum / ${METER_CELLS * METER_CELLS}.0 * ${METER_RANGE}.0 + (${METER_LOW}.0);
  }`;

export const ES3_VERTEX = `
  precision highp float;
  in vec3 position;
  in vec2 uv;
  out vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

export function viewKey(camera: Camera): string {
  return camera.matrixWorld.elements.map((n) => n.toFixed(3)).join(',');
}

export class ViewMeter {
  readonly target: WebGLRenderTarget;
  private readonly frame = { value: null as Texture | null };
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material: RawShaderMaterial;
  private readonly quad: Mesh;

  constructor(floats: boolean, name: string) {
    this.target = new WebGLRenderTarget(METER_CELLS, METER_CELLS, {
      type: floats ? HalfFloatType : UnsignedByteType,
      depthBuffer: false,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
    });
    this.material = new RawShaderMaterial({
      name,
      uniforms: { tFrame: this.frame },
      glslVersion: GLSL3,
      vertexShader: ES3_VERTEX,
      fragmentShader: METER_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = fullScreenTriangle(this.material);
  }

  get texture(): Texture {
    return this.target.texture;
  }

  meter(renderer: WebGLRenderer, frame: Texture): void {
    this.frame.value = frame;
    renderer.setRenderTarget(this.target);
    renderer.render(this.quad, this.camera);
  }

  compile(renderer: WebGLRenderer): Promise<unknown> {
    renderer.setRenderTarget(this.target);
    const ready = renderer.compileAsync(this.quad, this.camera);
    renderer.setRenderTarget(null);
    return ready;
  }

  dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
