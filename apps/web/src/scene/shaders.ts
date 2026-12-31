export type ShaderWrite =
  | 'ShaderMaterial'
  | 'RawShaderMaterial'
  | 'onBeforeCompile'
  | 'customProgramCacheKey'
  | 'ShaderChunk'
  | 'shader source'
  | 'shader rewrite'
  | 'shader element'
  | 'raw WebGL';

export const BEFORE_FIRST_FRAME = ['scene', 'output'] as const;
export const IDLE_AFTER_FIRST_FRAME = [
  'section',
  'highlight',
  'finishes',
  'inset',
  'probe',
] as const;
export const UNSHOWN_BEAUTIFUL_FRAME = ['beautiful'] as const;
export const OUTSIDE_THE_VIEWER = ['own page', 'measure'] as const;

export type FirstStep = (typeof BEFORE_FIRST_FRAME)[number];
export type LaterStep = (typeof IDLE_AFTER_FIRST_FRAME)[number];
export type ShaderStep =
  | FirstStep
  | LaterStep
  | (typeof UNSHOWN_BEAUTIFUL_FRAME)[number]
  | (typeof OUTSIDE_THE_VIEWER)[number];

export interface ShaderEntry {
  readonly file: string;
  readonly writes: readonly ShaderWrite[];
  readonly steps: readonly ShaderStep[];
}

const SCENE_VARIANTS: readonly ShaderStep[] = ['scene', 'section', 'highlight', 'finishes'];

export const SHADERS: readonly ShaderEntry[] = [
  {
    file: 'finishes/surface.ts',
    writes: ['onBeforeCompile', 'customProgramCacheKey', 'shader source'],
    steps: SCENE_VARIANTS,
  },
  { file: 'finishes/bakedSurface.ts', writes: ['shader source'], steps: SCENE_VARIANTS },
  {
    file: 'graphics/roomBounds.ts',
    writes: ['ShaderChunk', 'shader source'],
    steps: SCENE_VARIANTS,
  },
  { file: 'lighting/contactShadow.ts', writes: ['ShaderChunk'], steps: SCENE_VARIANTS },
  { file: 'lighting/lampHalos.ts', writes: ['ShaderMaterial', 'shader source'], steps: ['scene'] },
  {
    file: 'lighting/shProjection.ts',
    writes: ['ShaderMaterial', 'shader source'],
    steps: ['probe'],
  },
  { file: 'scene/fullScreen.ts', writes: ['shader source'], steps: ['output', 'inset'] },
  { file: 'scene/outputFragment.ts', writes: ['shader source'], steps: ['output'] },
  { file: 'scene/output.ts', writes: ['RawShaderMaterial'], steps: ['output'] },
  { file: 'scene/fxaa.ts', writes: ['ShaderMaterial'], steps: ['output'] },
  { file: 'scene/still.ts', writes: ['RawShaderMaterial', 'shader source'], steps: ['output'] },
  {
    file: 'scene/adaptation.ts',
    writes: ['RawShaderMaterial', 'shader source'],
    steps: ['output'],
  },
  {
    file: 'scene/viewMeter.ts',
    writes: ['RawShaderMaterial', 'shader source'],
    steps: ['output'],
  },
  { file: 'scene/cameraInset.ts', writes: ['RawShaderMaterial'], steps: ['inset'] },
  {
    file: 'beautiful/bloom.ts',
    writes: ['RawShaderMaterial', 'shader source'],
    steps: ['beautiful'],
  },
  {
    file: 'beautiful/occlusion-shaders.ts',
    writes: ['shader rewrite', 'shader source'],
    steps: ['beautiful'],
  },
  { file: 'controls/elements.ts', writes: ['shader element'], steps: ['own page'] },
  {
    file: 'android-measure/xr.ts',
    writes: ['raw WebGL', 'shader source'],
    steps: ['own page'],
  },
  {
    file: 'android-measure/hands/readback.ts',
    writes: ['raw WebGL', 'shader source'],
    steps: ['own page'],
  },
  { file: 'android-measure/hands/draw.ts', writes: ['shader source'], steps: ['own page'] },
  {
    file: 'android-measure/locate/scene-renderer.ts',
    writes: ['shader source'],
    steps: ['own page'],
  },
  { file: 'perf-measure/counters.ts', writes: ['customProgramCacheKey'], steps: ['measure'] },
];

export const SHADER_ROOT = 'apps/web/src/';

export const shaderFiles = (): string[] => SHADERS.map(({ file }) => `${SHADER_ROOT}${file}`);
