import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OneFactor,
  OrthographicCamera,
  RawShaderMaterial,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';

export const BLOOM = {
  mips: 5,
  threshold: 1,
  knee: 0.5,
  strength: 0.06,
} as const;

const VERTEX = `
  precision highp float;
  attribute vec3 position;
  attribute vec2 uv;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

const PARS = `
  precision highp float;
  uniform sampler2D tSource;
  uniform vec2 halfTexel;
  varying vec2 vUv;
  vec3 tap(vec2 uv) { return texture2D(tSource, uv).rgb; }`;

export const PREFILTER_FRAGMENT = `${PARS}
  uniform float threshold;
  uniform float knee;
  vec3 bright(vec2 uv, out float weight) {
    vec3 c = tap(uv);
    float peak = max(c.r, max(c.g, c.b));
    float soft = clamp(peak - threshold + knee, 0.0, 2.0 * knee);
    soft = soft * soft / (4.0 * knee + 1e-4);
    vec3 kept = c * max(soft, peak - threshold) / max(peak, 1e-4);
    weight = 1.0 / (1.0 + max(kept.r, max(kept.g, kept.b)));
    return kept * weight;
  }
  void main() {
    vec2 o = halfTexel;
    float w0, w1, w2, w3, w4;
    vec3 sum = 4.0 * bright(vUv, w0) + bright(vUv - o, w1) + bright(vUv + o, w2)
      + bright(vUv + vec2(o.x, -o.y), w3) + bright(vUv - vec2(o.x, -o.y), w4);
    gl_FragColor = vec4(sum / max(4.0 * w0 + w1 + w2 + w3 + w4, 1e-4), 1.0);
  }`;

export const DOWN_FRAGMENT = `${PARS}
  void main() {
    vec2 o = halfTexel;
    vec3 sum = 4.0 * tap(vUv) + tap(vUv - o) + tap(vUv + o)
      + tap(vUv + vec2(o.x, -o.y)) + tap(vUv - vec2(o.x, -o.y));
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }`;

export const UP_FRAGMENT = `${PARS}
  void main() {
    vec2 o = halfTexel;
    vec3 sum = tap(vUv + vec2(-2.0 * o.x, 0.0)) + tap(vUv + vec2(2.0 * o.x, 0.0))
      + tap(vUv + vec2(0.0, -2.0 * o.y)) + tap(vUv + vec2(0.0, 2.0 * o.y))
      + 2.0 * (tap(vUv + o) + tap(vUv - o) + tap(vUv + vec2(o.x, -o.y)) + tap(vUv - vec2(o.x, -o.y)));
    gl_FragColor = vec4(sum / 12.0, 1.0);
  }`;

export interface Bloom {
  readonly strength: number;
  render(renderer: WebGLRenderer, frame: WebGLRenderTarget, exposure: number): Texture;
  dispose(): void;
}

export const mipSizes = (width: number, height: number, mips: number = BLOOM.mips): Vector2[] =>
  Array.from({ length: mips }, (_, i) => {
    const scale = 2 ** (i + 1);
    return new Vector2(
      Math.max(1, Math.ceil(width / scale)),
      Math.max(1, Math.ceil(height / scale)),
    );
  });

interface Pass {
  material: RawShaderMaterial;
  source: { value: Texture | null };
  halfTexel: { value: Vector2 };
  threshold: { value: number };
  knee: { value: number };
}

function pass(fragmentShader: string, additive: boolean): Pass {
  const uniforms = {
    source: { value: null as Texture | null },
    halfTexel: { value: new Vector2() },
    threshold: { value: BLOOM.threshold },
    knee: { value: BLOOM.knee },
  };
  const material = new RawShaderMaterial({
    name: 'my-home bloom',
    uniforms: {
      tSource: uniforms.source,
      halfTexel: uniforms.halfTexel,
      threshold: uniforms.threshold,
      knee: uniforms.knee,
    },
    vertexShader: VERTEX,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    blending: additive ? CustomBlending : NoBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneFactor,
  });
  return { material, ...uniforms };
}

function triangle(): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, 3, 0, -1, -1, 0, 3, -1, 0]), 3),
  );
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 2, 0, 0, 2, 0]), 2));
  const mesh = new Mesh(geometry);
  mesh.frustumCulled = false;
  return mesh;
}

const MIP_OPTIONS = {
  type: HalfFloatType,
  depthBuffer: false,
  minFilter: LinearFilter,
  magFilter: LinearFilter,
} as const;

export function createBloom(): Bloom {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = triangle();
  const prefilter = pass(PREFILTER_FRAGMENT, false);
  const down = pass(DOWN_FRAGMENT, false);
  const up = pass(UP_FRAGMENT, true);
  const mips: WebGLRenderTarget[] = [];

  const sized = (width: number, height: number) =>
    mipSizes(width, height).forEach((size, i) => {
      const mip = mips[i];
      if (!mip) mips.push(new WebGLRenderTarget(size.x, size.y, MIP_OPTIONS));
      else if (mip.width !== size.x || mip.height !== size.y) mip.setSize(size.x, size.y);
    });

  const draw = (
    renderer: WebGLRenderer,
    step: Pass,
    from: WebGLRenderTarget,
    into: WebGLRenderTarget,
  ) => {
    step.source.value = from.texture;
    step.halfTexel.value.set(0.5 / from.width, 0.5 / from.height);
    quad.material = step.material;
    renderer.setRenderTarget(into);
    renderer.render(quad, camera);
  };

  return {
    strength: BLOOM.strength,
    render(renderer, frame, exposure) {
      sized(frame.width, frame.height);
      const autoClear = renderer.autoClear;
      renderer.autoClear = false;
      const scale = 1 / Math.max(exposure, 1e-4);
      prefilter.threshold.value = BLOOM.threshold * scale;
      prefilter.knee.value = BLOOM.knee * scale;
      mips.forEach((mip, i) =>
        draw(renderer, i === 0 ? prefilter : down, mips[i - 1] ?? frame, mip),
      );
      for (let i = mips.length - 2; i >= 0; i -= 1) {
        const [mip, smaller] = [mips[i], mips[i + 1]];
        if (mip && smaller) draw(renderer, up, smaller, mip);
      }
      renderer.autoClear = autoClear;
      return mips[0]?.texture ?? frame.texture;
    },
    dispose() {
      for (const mip of mips) mip.dispose();
      for (const step of [prefilter, down, up]) step.material.dispose();
      quad.geometry.dispose();
    },
  };
}
