import {
  AddEquation,
  CustomBlending,
  Matrix4,
  OneFactor,
  RawShaderMaterial,
  WebGLRenderTarget,
  type Camera,
  type Mesh,
  type OrthographicCamera,
  type Texture,
  type TextureDataType,
  type WebGLRenderer,
} from 'three';
import { FULL_SCREEN_VERTEX, fullScreenTriangle } from './fullScreen';

export const STILL_SAMPLES = 16;

const SUM_FRAGMENT = `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform float weight;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(tDiffuse, vUv) * weight;
  }`;

function halton(index: number, base: number): number {
  let fraction = 1;
  let result = 0;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    fraction /= base;
    result += fraction * (i % base);
  }
  return result;
}

function jitterSequence(count: number): readonly (readonly [number, number])[] {
  const points = Array.from(
    { length: count },
    (_, i) => [halton(i + 1, 2), halton(i + 1, 3)] as const,
  );
  const x = points.reduce((sum, [px]) => sum + px, 0) / count;
  const y = points.reduce((sum, [, py]) => sum + py, 0) / count;
  return points.map(([px, py]) => [px - x, py - y] as const);
}

export const STILL_JITTER = jitterSequence(STILL_SAMPLES);

export interface StillSize {
  width: number;
  height: number;
  type: TextureDataType;
}

export class StillSamples {
  private sum: WebGLRenderTarget | undefined;
  private owed = false;
  private shown = false;
  private readonly offset = new Matrix4();
  private readonly base = new Matrix4();
  private readonly baseInverse = new Matrix4();
  private readonly source: { value: Texture | null } = { value: null };
  private readonly material = new RawShaderMaterial({
    name: 'my-home still sum',
    uniforms: { tDiffuse: this.source, weight: { value: 1 / STILL_SAMPLES } },
    vertexShader: FULL_SCREEN_VERTEX,
    fragmentShader: SUM_FRAGMENT,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendEquationAlpha: AddEquation,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneFactor,
    depthTest: false,
    depthWrite: false,
  });
  readonly quad: Mesh = fullScreenTriangle(this.material);

  constructor(private readonly renderer: WebGLRenderer) {}

  owe(beautifulShown: boolean): boolean {
    this.owed = beautifulShown && !this.shown;
    return this.owed;
  }

  take(asked: boolean): boolean {
    const wanted = asked || this.owed;
    this.owed = false;
    return wanted;
  }

  showing(still: boolean) {
    this.shown = still;
  }

  draw(
    camera: Camera,
    size: StillSize,
    quadCamera: OrthographicCamera,
    sample: () => WebGLRenderTarget,
  ): WebGLRenderTarget {
    const { renderer } = this;
    const sum = this.target(size);
    renderer.setRenderTarget(sum);
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, false, false);
    this.base.copy(camera.projectionMatrix);
    this.baseInverse.copy(camera.projectionMatrixInverse);
    const { autoClear } = renderer;
    try {
      for (const [x, y] of STILL_JITTER) {
        this.offset.makeTranslation((2 * x) / size.width, (2 * y) / size.height, 0);
        camera.projectionMatrix.multiplyMatrices(this.offset, this.base);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
        this.source.value = sample().texture;
        renderer.setRenderTarget(sum);
        renderer.autoClear = false;
        renderer.render(this.quad, quadCamera);
        renderer.autoClear = autoClear;
      }
    } finally {
      renderer.autoClear = autoClear;
      camera.projectionMatrix.copy(this.base);
      camera.projectionMatrixInverse.copy(this.baseInverse);
    }
    return sum;
  }

  private target({ width, height, type }: StillSize): WebGLRenderTarget {
    if (!this.sum) this.sum = new WebGLRenderTarget(width, height, { type, depthBuffer: false });
    else if (this.sum.width !== width || this.sum.height !== height)
      this.sum.setSize(width, height);
    return this.sum;
  }

  dispose() {
    this.sum?.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
