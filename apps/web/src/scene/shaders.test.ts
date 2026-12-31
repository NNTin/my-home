import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BEFORE_FIRST_FRAME,
  IDLE_AFTER_FIRST_FRAME,
  OUTSIDE_THE_VIEWER,
  SHADERS,
  UNSHOWN_BEAUTIFUL_FRAME,
  type ShaderEntry,
  type ShaderWrite,
} from './shaders';

const SOURCE = join(process.cwd(), 'src/');

const WRITTEN: Record<ShaderWrite, RegExp> = {
  ShaderMaterial: /new ShaderMaterial\(/,
  RawShaderMaterial: /new RawShaderMaterial\(/,
  onBeforeCompile: /\.onBeforeCompile\s*=/,
  customProgramCacheKey: /\.customProgramCacheKey\s*=/,
  ShaderChunk: /ShaderChunk\.\w+\s*=/,
  'shader source': /void main\(|#include <|#if defined|gl_FragColor|ShaderChunk\./,
  'shader rewrite': /\.fragmentShader\s*=|\.vertexShader\s*=/,
  'shader element': /\bShaderMaterial,/,
  'raw WebGL': /\.createProgram\(\)/,
};

function missing(entry: ShaderEntry): string[] {
  const path = `${SOURCE}${entry.file}`;
  if (!existsSync(path)) return [`${entry.file} does not exist`];
  const source = readFileSync(path, 'utf8');
  return entry.writes
    .filter((write) => !WRITTEN[write].test(source))
    .map((write) => `${entry.file} writes no ${write}`);
}

describe('the registry of shaders', () => {
  it('names files that each write what the registry says they write', () => {
    expect(SHADERS.flatMap(missing)).toEqual([]);
  });

  it('fails an entry that no file defines, and one whose file writes no such shader', () => {
    expect(
      missing({ file: 'scene/no-such-shader.ts', writes: ['ShaderMaterial'], steps: ['scene'] }),
    ).toEqual(['scene/no-such-shader.ts does not exist']);
    expect(
      missing({ file: 'scene/Frame.tsx', writes: ['RawShaderMaterial'], steps: ['output'] }),
    ).toEqual(['scene/Frame.tsx writes no RawShaderMaterial']);
  });

  it('names each file once', () => {
    const files = SHADERS.map(({ file }) => file);
    expect(new Set(files).size).toBe(files.length);
  });

  it('gives every entry a step of the warm-up, and uses every step', () => {
    const steps = [
      ...BEFORE_FIRST_FRAME,
      ...IDLE_AFTER_FIRST_FRAME,
      ...UNSHOWN_BEAUTIFUL_FRAME,
      ...OUTSIDE_THE_VIEWER,
    ];
    const used = new Set(SHADERS.flatMap((entry) => entry.steps));
    for (const entry of SHADERS) expect(entry.steps.length, entry.file).toBeGreaterThan(0);
    expect(steps.filter((step) => !used.has(step))).toEqual([]);
  });
});
