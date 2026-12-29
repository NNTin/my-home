import {
  DepthFormat,
  DepthStencilFormat,
  DepthTexture,
  UnsignedInt248Type,
  UnsignedIntType,
  BufferAttribute,
  BufferGeometry,
  Color,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  RawShaderMaterial,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type DirectionalLight,
  type Material,
  type Scene,
  type WebGLRenderer,
} from 'three';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import { createScope } from '../scope/scope';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import type { Tier } from '../quality/governor';
import { paced, warmedState, warmUp, type WarmSteps } from './warm-up';
import { frameFence, type FrameFence } from './frameFence';
import {
  CONTRAST_AMOUNT,
  GRADING_PARS,
  gradingDefines,
  sameDefines,
  toneMappingExposure,
  UNGRADED,
  whiteBalanceMatrix,
  type Grading,
  type GradingDefines,
} from './grading';

export type Antialiasing = 'best' | 'fxaa' | 'off';

export type TargetKind = Tier | 'moving';

export interface MovingShade {
  readonly shadesMoving: boolean;
  movingShaded(shaded: boolean): void;
}

export interface FrameLight {
  sun?: DirectionalLight | undefined;
  moving?: MovingShade | undefined;
}

interface Drawn {
  frame: WebGLRenderTarget;
  tier: Tier;
  shadedMoving: boolean;
}

export const targetSamples = (tier: Tier, antialiasing: Antialiasing = 'best'): number =>
  tier === 'beautiful' && antialiasing === 'best' ? 4 : 0;

export const outputSwitches = { fxaa: true, grading: true };

export const usesFxaa = (tier: Tier, antialiasing: Antialiasing = 'best'): boolean =>
  outputSwitches.fxaa && antialiasing !== 'off' && targetSamples(tier, antialiasing) === 0;

const OUTPUT_VERTEX = `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const OUTPUT_FRAGMENT = `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec3 backdropTop;
  uniform vec3 backdropBottom;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  ${GRADING_PARS}
  varying vec2 vUv;
  void main() {
    vec4 frame = texture2D(tDiffuse, vUv);
    float coverage = clamp(frame.a, 0.0, 1.0);
    vec3 color = coverage > 0.0 ? frame.rgb / coverage : vec3(0.0);
  #if WHITE_BALANCE
    color = whiteBalance * color;
  #endif
    color = toneMapped(color);
    color = sRGBTransferOETF(vec4(color, 1.0)).rgb;
  #if CONTRAST
    color = contrasted(color);
  #endif
    vec3 backdrop = mix(backdropBottom, backdropTop, clamp(vUv.y, 0.0, 1.0));
    vec3 shown = mix(backdrop, color, coverage);
  #if DITHER
    shown += coverage * ditherOffset();
  #endif
    gl_FragColor = vec4(shown, 1.0);
  }`;

const GPU_POLL_MS = 25;
export const DRAWN_WAIT_MS = 1000;
const WARM_UP_WAIT_MS = 10_000;

export type GpuFence = Pick<
  WebGL2RenderingContext,
  | 'fenceSync'
  | 'flush'
  | 'clientWaitSync'
  | 'deleteSync'
  | 'SYNC_GPU_COMMANDS_COMPLETE'
  | 'TIMEOUT_EXPIRED'
>;

export function gpuIdle(gl: WebGLRenderingContext | GpuFence, maxMs: number): Promise<void> {
  if (!('fenceSync' in gl)) return Promise.resolve();
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return Promise.resolve();
  gl.flush();
  const started = performance.now();
  const polls = createScope();
  return new Promise((resolve) => {
    const look = () => {
      const status = gl.clientWaitSync(sync, 0, 0);
      const waiting = status === gl.TIMEOUT_EXPIRED && performance.now() - started < maxMs;
      if (waiting) return void polls.after(GPU_POLL_MS, look);
      gl.deleteSync(sync);
      resolve();
    };
    look();
  });
}

function fullScreenTriangle(material: Material): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, 3, 0, -1, -1, 0, 3, -1, 0]), 3),
  );
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 2, 0, 0, 2, 0]), 2));
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}

export class FrameOutput {
  private readonly targets = new Map<TargetKind, WebGLRenderTarget>();
  private resolved: WebGLRenderTarget | undefined;
  private shaded: WebGLRenderTarget | undefined;
  private occlusion: AmbientOcclusion | undefined;
  private occlusionWarm = false;
  private movingWarm = false;
  private sun: DirectionalLight | undefined;
  private readonly warmed = warmedState();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly graded = {
    toneMappingExposure: { value: 1 },
    whiteBalance: { value: whiteBalanceMatrix(UNGRADED.whiteBalance) },
    contrastAmount: { value: 0 },
  };
  private defines: GradingDefines = gradingDefines(UNGRADED);
  private grading: Grading = UNGRADED;
  private rigExposure = 1;
  private applied = { grading: UNGRADED, switchedOn: true };
  private readonly outputMaterial = new RawShaderMaterial({
    name: 'my-home output',
    uniforms: {
      tDiffuse: { value: null },
      backdropTop: { value: new Color() },
      backdropBottom: { value: new Color() },
      ...this.graded,
    },
    defines: { ...this.defines },
    vertexShader: OUTPUT_VERTEX,
    fragmentShader: OUTPUT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  private readonly fxaaMaterial = new ShaderMaterial({
    name: 'my-home fxaa',
    uniforms: { tDiffuse: { value: null }, resolution: { value: new Vector2(1, 1) } },
    vertexShader: FXAAShader.vertexShader,
    fragmentShader: FXAAShader.fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly outputQuad = fullScreenTriangle(this.outputMaterial);
  private readonly fxaaQuad = fullScreenTriangle(this.fxaaMaterial);
  private readonly size = new Vector2();
  private stencil = false;
  private antialiasing: Antialiasing = 'best';

  private readonly targetType: typeof HalfFloatType | typeof UnsignedByteType;
  private readonly fence: FrameFence;

  constructor(private readonly renderer: WebGLRenderer) {
    this.fence = frameFence(renderer.getContext(), DRAWN_WAIT_MS);
    const floats =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');
    this.targetType = floats ? HalfFloatType : UnsignedByteType;
  }

  target(kind: TargetKind): WebGLRenderTarget {
    const { width, height } = this.renderer.getDrawingBufferSize(this.size);
    let target = this.targets.get(kind);
    if (!target) {
      const { stencil } = this;
      target = new WebGLRenderTarget(width, height, {
        type: this.targetType,
        samples: kind === 'moving' ? 0 : targetSamples(kind, this.antialiasing),
        depthBuffer: true,
        stencilBuffer: stencil,
      });
      if (kind !== 'fast') {
        const type = stencil ? UnsignedInt248Type : UnsignedIntType;
        target.depthTexture = new DepthTexture(width, height, type);
        target.depthTexture.format = stencil ? DepthStencilFormat : DepthFormat;
      }
      this.targets.set(kind, target);
    } else if (target.width !== width || target.height !== height) {
      target.setSize(width, height);
    }
    return target;
  }

  private resolvedTarget(): WebGLRenderTarget {
    const { width, height } = this.renderer.getDrawingBufferSize(this.size);
    if (!this.resolved) {
      this.resolved = new WebGLRenderTarget(width, height, {
        type: UnsignedByteType,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
      });
    } else if (this.resolved.width !== width || this.resolved.height !== height) {
      this.resolved.setSize(width, height);
    }
    return this.resolved;
  }

  private shadedTarget(): WebGLRenderTarget {
    const { width, height } = this.renderer.getDrawingBufferSize(this.size);
    if (!this.shaded) {
      this.shaded = new WebGLRenderTarget(width, height, {
        type: this.targetType,
        depthBuffer: false,
      });
    } else if (this.shaded.width !== width || this.shaded.height !== height) {
      this.shaded.setSize(width, height);
    }
    return this.shaded;
  }

  setAntialiasing(antialiasing: Antialiasing): boolean {
    if (antialiasing === this.antialiasing) return false;
    this.antialiasing = antialiasing;
    for (const target of this.targets.values()) target.dispose();
    this.targets.clear();
    return true;
  }

  useStencil() {
    if (this.stencil) return;
    this.stencil = true;
    for (const target of this.targets.values()) target.dispose();
    this.targets.clear();
  }

  get beautiful(): boolean {
    return this.occlusion !== undefined && this.occlusionWarm;
  }

  setAmbientOcclusion(occlusion: AmbientOcclusion) {
    this.occlusion?.dispose();
    this.occlusion = occlusion;
    this.occlusionWarm = false;
    this.movingWarm = false;
  }

  setExposure(exposure: number) {
    this.rigExposure = exposure;
    this.graded.toneMappingExposure.value = toneMappingExposure(exposure, this.shown());
  }

  setGrading(grading: Grading): boolean {
    this.grading = grading;
    return this.applyGrading();
  }

  private shown(): Grading {
    return outputSwitches.grading ? this.grading : UNGRADED;
  }

  private applyGrading(): boolean {
    const grading = this.shown();
    const { graded } = this;
    graded.toneMappingExposure.value = toneMappingExposure(this.rigExposure, grading);
    graded.contrastAmount.value = CONTRAST_AMOUNT[grading.contrast];
    if (grading.whiteBalance !== this.applied.grading.whiteBalance)
      graded.whiteBalance.value = whiteBalanceMatrix(grading.whiteBalance);
    this.applied = { grading, switchedOn: outputSwitches.grading };
    const defines = gradingDefines(grading);
    if (sameDefines(defines, this.defines)) return false;
    this.defines = defines;
    this.outputMaterial.defines = { ...defines };
    this.outputMaterial.needsUpdate = true;
    return true;
  }

  setBackdrop(top: string, bottom = top) {
    const set = (name: 'backdropTop' | 'backdropBottom', value: string) => {
      const color = this.outputMaterial.uniforms[name]!.value as Color;
      color.set(value).getRGB(color, SRGBColorSpace);
    };
    set('backdropTop', top);
    set('backdropBottom', bottom);
  }

  private draw(scene: Scene, camera: Camera, tier: Tier, moving = false): Drawn {
    const { renderer, occlusion } = this;
    const drawn: Tier = tier === 'beautiful' && occlusion ? 'beautiful' : 'fast';
    const shadesMoving = drawn === 'fast' && moving && occlusion?.shadesMoving === true;
    const target = this.target(shadesMoving ? 'moving' : drawn);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (!occlusion?.shades || (drawn === 'fast' && !shadesMoving))
      return { frame: target, tier: drawn, shadedMoving: false };
    const shaded = this.shadedTarget();
    occlusion.render(renderer, scene, camera, target, shaded, {
      sun: this.sun,
      moving: shadesMoving,
    });
    return { frame: shaded, tier: drawn, shadedMoving: shadesMoving };
  }

  private warmMoving(scene: Scene, camera: Camera, drawn: Tier, light: FrameLight) {
    if (light.moving?.shadesMoving !== true || this.movingWarm || drawn !== 'beautiful') return;
    if (!this.occlusion?.shadesMoving) return;
    this.movingWarm = true;
    this.draw(scene, camera, 'fast', true);
    this.renderer.setRenderTarget(null);
  }

  render(scene: Scene, camera: Camera, tier: Tier, light: FrameLight = {}) {
    const { renderer } = this;
    this.sun = light.sun;
    const moving = light.moving?.shadesMoving === true && this.movingWarm;
    const { frame, tier: drawn, shadedMoving } = this.draw(scene, camera, tier, moving);
    light.moving?.movingShaded(shadedMoving);
    tier = drawn;
    if (this.applied.switchedOn !== outputSwitches.grading) this.applyGrading();

    this.outputMaterial.uniforms.tDiffuse!.value = frame.texture;
    if (usesFxaa(tier, this.antialiasing)) {
      const resolved = this.resolvedTarget();
      renderer.setRenderTarget(resolved);
      renderer.render(this.outputQuad, this.camera);
      this.fxaaMaterial.uniforms.tDiffuse!.value = resolved.texture;
      (this.fxaaMaterial.uniforms.resolution!.value as Vector2).set(
        1 / resolved.width,
        1 / resolved.height,
      );
      renderer.setRenderTarget(null);
      renderer.render(this.fxaaQuad, this.camera);
    } else {
      renderer.setRenderTarget(null);
      renderer.render(this.outputQuad, this.camera);
    }
    this.warmMoving(scene, camera, drawn, light);
    this.fence.placed();
  }

  gpuBehind(): boolean {
    return !this.fence.clear();
  }

  async compile(scene: Scene, camera: Camera, steps?: WarmSteps): Promise<void> {
    const { renderer } = this;
    renderer.setRenderTarget(this.target('fast'));
    const sceneReady = renderer.compileAsync(scene, camera);
    const ready: Promise<unknown>[] = [sceneReady];
    if (usesFxaa('fast', this.antialiasing)) {
      renderer.setRenderTarget(this.resolvedTarget());
      ready.push(renderer.compileAsync(this.outputQuad, this.camera));
      renderer.setRenderTarget(null);
      ready.push(renderer.compileAsync(this.fxaaQuad, this.camera));
    }
    renderer.setRenderTarget(null);
    ready.push(renderer.compileAsync(this.outputQuad, this.camera));
    await Promise.all(ready);
    const finish = () => renderer.getContext().finish();
    if (steps) await warmUp(renderer, scene, camera, paced(steps, finish), this.warmed);
    if (this.occlusion && !this.occlusionWarm) {
      this.occlusionWarm = true;
      this.draw(scene, camera, 'beautiful');
      renderer.setRenderTarget(null);
      await gpuIdle(renderer.getContext(), WARM_UP_WAIT_MS);
    }
  }

  dispose() {
    for (const target of this.targets.values()) target.dispose();
    this.resolved?.dispose();
    this.shaded?.dispose();
    this.occlusion?.dispose();
    this.outputMaterial.dispose();
    this.fxaaMaterial.dispose();
    this.outputQuad.geometry.dispose();
    this.fxaaQuad.geometry.dispose();
    this.fence.dispose();
  }
}
