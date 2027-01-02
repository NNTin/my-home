import {
  DepthFormat,
  DepthStencilFormat,
  DepthTexture,
  UnsignedInt248Type,
  UnsignedIntType,
  Color,
  HalfFloatType,
  OrthographicCamera,
  RawShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type DirectionalLight,
  type Scene,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { AmbientOcclusion } from '../beautiful/render-beautiful';
import type { Tier } from '../quality/governor';
import { realClock } from '../scope/scope';
import { paced, warmedState, warmUp, type PacedSteps } from './warm-up';
import { frameFence, FRAMES_IN_FLIGHT, type FrameFence, type FramePlaced } from './frameFence';
import { FULL_SCREEN_VERTEX, fullScreenTriangle } from './fullScreen';
import { FxaaPass } from './fxaa';
import { outputSwitches } from './outputSwitches';
import { STILL_SAMPLES, STILL_SAMPLES_PER_FRAME, StillSamples } from './still';
import { stillDrawn } from '../quality/stillReport';
import { gpuIdle, GPU_WAIT_MS } from './gpuIdle';
import { cameraInset } from './cameraInset';
import { NO_BLOOM, OUTPUT_FRAGMENT } from './outputFragment';
import { EyeAdaptation, type AdaptationReadout } from './adaptation';
import {
  CONTRAST_AMOUNT,
  gradingDefines,
  sameDefines,
  toneMappingExposure,
  UNGRADED,
  whiteBalanceMatrix,
  type Grading,
  type GradingDefines,
} from './grading';

export { gpuIdle, type GpuFence } from './gpuIdle';

export type Antialiasing = 'supersampled' | 'best' | 'fxaa' | 'off';

export type TargetKind = Tier | 'moving';

export interface MovingShade extends FramePlaced {
  readonly moving?: boolean;
  readonly shadesMoving: boolean;
  movingShaded(shaded: boolean): void;
}

export interface FrameLight {
  sun?: DirectionalLight | undefined;
  moving?: MovingShade | undefined;
  still?: boolean;
  invalidate?: () => void;
}

interface Drawn {
  frame: WebGLRenderTarget;
  tier: Tier;
  shadedMoving: boolean;
}

export const targetSamples = (tier: Tier, antialiasing: Antialiasing = 'best'): number =>
  tier === 'beautiful' && (antialiasing === 'best' || antialiasing === 'supersampled') ? 4 : 0;

export const usesFxaa = (tier: Tier, antialiasing: Antialiasing = 'best'): boolean =>
  outputSwitches.fxaa && antialiasing !== 'off' && targetSamples(tier, antialiasing) === 0;

export class FrameOutput {
  private readonly targets = new Map<TargetKind, WebGLRenderTarget>();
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
  private readonly bloomed = {
    tBloom: { value: NO_BLOOM as Texture },
    bloomStrength: { value: 0 },
  };
  private readonly adapted = {
    tAdapted: { value: null as Texture | null },
    adaptZero: { value: 0.5 },
  };
  private defines: GradingDefines = gradingDefines(UNGRADED);
  private grading: Grading = UNGRADED;
  private rigExposure = 1;
  private readonly backdrop = { top: new Color(), bottom: new Color() };
  private applied = { grading: UNGRADED, switchedOn: true };
  private readonly outputMaterial = new RawShaderMaterial({
    name: 'my-home output',
    uniforms: {
      tDiffuse: { value: null },
      backdropTop: { value: new Color() },
      backdropBottom: { value: new Color() },
      ...this.graded,
      ...this.bloomed,
      ...this.adapted,
    },
    defines: { ...this.defines },
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader: OUTPUT_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
  private readonly outputQuad = fullScreenTriangle(this.outputMaterial);
  private readonly fxaa = new FxaaPass();
  private readonly size = new Vector2();
  private stencil = false;
  private antialiasing: Antialiasing = 'best';
  private renderScale = 1;
  private movingFactor = 1;
  private readonly still: StillSamples;
  private stillStarted = 0;
  private shownTier: Tier = 'fast';
  private afterDraw: ((camera: Camera, tier: Tier) => void) | undefined;

  private readonly targetType: typeof HalfFloatType | typeof UnsignedByteType;
  readonly fence: FrameFence;
  private readonly adaptation: EyeAdaptation;

  constructor(
    private readonly renderer: WebGLRenderer,
    { adapts = true, now = () => performance.now() }: { adapts?: boolean; now?: () => number } = {},
  ) {
    this.fence = frameFence(renderer.getContext(), GPU_WAIT_MS, now, FRAMES_IN_FLIGHT, realClock);
    const floats =
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float');
    this.targetType = floats ? HalfFloatType : UnsignedByteType;
    this.still = new StillSamples(renderer);
    this.adaptation = new EyeAdaptation(floats, adapts);
    this.adapted.adaptZero.value = this.adaptation.zero;
    this.now = now;
  }

  private readonly now: () => number;

  adaptationReadout(): AdaptationReadout | undefined {
    return this.adaptation.readout(this.renderer);
  }

  owesSettle(): boolean {
    return this.owesStill() || this.adaptation.pending || this.movingFactor !== 1;
  }

  private adaptExposure(): number {
    return toneMappingExposure(this.rigExposure, { ...this.shown(), exposure: 0 });
  }

  private adapt(snap: boolean, moving: boolean, camera: Camera) {
    const exposure = this.adaptExposure();
    this.adaptation.update(this.renderer, exposure, this.now(), { snap, moving, camera });
    this.adapted.tAdapted.value = this.adaptation.texture;
  }

  private drawingSize(): Vector2 {
    const size = this.renderer.getDrawingBufferSize(this.size);
    const scale = this.renderScale * outputSwitches.scale * this.movingFactor;
    if (scale === 1) return size;
    return size.set(
      Math.max(1, Math.round(size.x * scale)),
      Math.max(1, Math.round(size.y * scale)),
    );
  }

  target(kind: TargetKind): WebGLRenderTarget {
    const { width, height } = this.drawingSize();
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

  private shadedTarget(): WebGLRenderTarget {
    const { width, height } = this.drawingSize();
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

  setRenderScale(scale: number): boolean {
    if (scale === this.renderScale) return false;
    this.renderScale = scale;
    return true;
  }

  private get supersamples(): boolean {
    return this.antialiasing === 'supersampled' && this.targetType === HalfFloatType;
  }

  owesStill(): boolean {
    return this.supersamples && this.still.owe(this.shownTier === 'beautiful');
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
    this.backdrop.top.set(top);
    this.backdrop.bottom.set(bottom);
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

  onDrawn(after: ((camera: Camera, tier: Tier) => void) | undefined) {
    this.afterDraw = after;
  }

  render(scene: Scene, camera: Camera, tier: Tier, light: FrameLight = {}) {
    const { renderer } = this;
    this.sun = light.sun;
    this.movingFactor = light.moving?.moving === true ? outputSwitches.movingScale : 1;
    const moving = light.moving?.shadesMoving === true && this.movingWarm;
    const still = this.drawsStill(tier, light);
    if (!still) this.still.drop();
    const drawnStill = still ? this.drawStill(scene, camera, light.still === true) : undefined;
    if (drawnStill?.done === false) {
      light.moving?.movingShaded(false);
      this.fence.placed(light.still === true ? undefined : light.moving);
      return light.invalidate?.();
    }
    const {
      frame,
      tier: drawn,
      shadedMoving,
    } = drawnStill ?? this.draw(scene, camera, tier, moving);
    light.moving?.movingShaded(shadedMoving);
    this.adaptation.meter(renderer, frame.texture, this.backdrop, this.adaptExposure());
    cameraInset.draw(renderer, scene, frame);
    this.addBloom(frame, drawn === 'beautiful' || shadedMoving);
    this.still.showing(still);
    this.shownTier = tier = drawn;
    if (this.applied.switchedOn !== outputSwitches.grading) this.applyGrading();
    this.adapt(light.still === true, light.moving?.moving === true, camera);

    this.outputMaterial.uniforms.tDiffuse!.value = frame.texture;
    if (usesFxaa(tier, this.antialiasing)) {
      this.fxaa.draw(renderer, this.outputQuad, this.camera, this.drawingSize());
    } else {
      renderer.setRenderTarget(null);
      renderer.render(this.outputQuad, this.camera);
    }
    this.warmMoving(scene, camera, drawn, light);
    this.afterDraw?.(camera, drawn);
    if (this.adaptation.pending) light.invalidate?.();
    this.fence.placed(light.still === true ? undefined : light.moving);
  }

  private addBloom(frame: WebGLRenderTarget, shaded: boolean) {
    const floats = this.targetType === HalfFloatType;
    const bloom = shaded && floats && outputSwitches.bloom ? this.occlusion?.bloom : undefined;
    const exposure = this.graded.toneMappingExposure.value;
    this.bloomed.tBloom.value = bloom ? bloom.render(this.renderer, frame, exposure) : NO_BLOOM;
    this.bloomed.bloomStrength.value = bloom?.strength ?? 0;
  }

  gpuBehind(background = false): boolean {
    return !this.fence.clear(background);
  }

  private drawsStill(tier: Tier, light: FrameLight): boolean {
    const asked = this.still.take(light.still === true);
    const beautiful = tier === 'beautiful' && this.occlusion !== undefined;
    return asked && beautiful && this.supersamples && light.moving?.moving !== true;
  }

  stillPending(): boolean {
    return this.still.pending;
  }

  private drawStill(scene: Scene, camera: Camera, whole: boolean): Drawn & { done: boolean } {
    if (whole) this.still.drop();
    if (!this.still.pending) this.stillStarted = performance.now();
    const started = this.stillStarted;
    const { width, height } = this.drawingSize();
    const size = { width, height, type: this.targetType };
    const sample = () => this.draw(scene, camera, 'beautiful').frame;
    const count = whole ? STILL_SAMPLES : STILL_SAMPLES_PER_FRAME;
    const { sum: frame, done } = this.still.draw(camera, size, this.camera, sample, count);
    if (!done) return { frame, tier: 'beautiful', shadedMoving: false, done };
    const measured = async () => {
      await gpuIdle(this.renderer.getContext());
      stillDrawn(STILL_SAMPLES, performance.now() - started);
    };
    void measured();
    return { frame, tier: 'beautiful', shadedMoving: false, done };
  }

  async compile(scene: Scene, camera: Camera, steps?: PacedSteps): Promise<void> {
    const { renderer } = this;
    renderer.setRenderTarget(this.target('fast'));
    const sceneReady = renderer.compileAsync(scene, camera);
    const ready: Promise<unknown>[] = [sceneReady];
    if (usesFxaa('fast', this.antialiasing))
      ready.push(...this.fxaa.compile(renderer, this.outputQuad, this.camera, this.drawingSize()));
    if (this.supersamples) ready.push(renderer.compileAsync(this.still.quad, this.camera));
    ready.push(this.adaptation.compile(renderer));
    renderer.setRenderTarget(null);
    ready.push(renderer.compileAsync(this.outputQuad, this.camera));
    await Promise.all(ready);
    const idle = () => gpuIdle(renderer.getContext());
    if (steps) await warmUp(renderer, scene, camera, paced(steps, idle), this.warmed);
    if (this.occlusion && !this.occlusionWarm) {
      this.occlusionWarm = true;
      this.addBloom(this.draw(scene, camera, 'beautiful').frame, true);
      renderer.setRenderTarget(null);
      await gpuIdle(renderer.getContext());
    }
  }

  dispose() {
    for (const target of this.targets.values()) target.dispose();
    this.shaded?.dispose();
    this.occlusion?.dispose();
    this.still.dispose();
    this.outputMaterial.dispose();
    this.outputQuad.geometry.dispose();
    this.fxaa.dispose();
    this.fence.dispose();
    this.adaptation.dispose();
  }
}
