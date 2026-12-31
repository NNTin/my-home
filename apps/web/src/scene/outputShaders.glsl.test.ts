import { beforeAll, describe, expect, it } from 'vitest';
import { DOWN_FRAGMENT, PREFILTER_FRAGMENT, UP_FRAGMENT } from '../beautiful/bloom';
import { type Glslang, glslang, resolvedIncludes } from '../test/glslang';
import { ADAPTATION_FRAGMENT, ADAPTATION_VERTEX } from './adaptation';
import { FULL_SCREEN_VERTEX } from './fullScreen';
import { METER_FRAGMENT } from './viewMeter';
import type { GradingDefines } from './grading';
import { OUTPUT_FRAGMENT } from './outputFragment';

const raw = (name: string, source: string, defines: object = {}): string =>
  [
    '#define SHADER_TYPE RawShaderMaterial',
    `#define SHADER_NAME ${name}`,
    ...Object.entries(defines).map(([key, value]) => `#define ${key} ${String(value)}`),
    resolvedIncludes(source),
  ].join('\n');

const GRADINGS: GradingDefines[] = [0, 1, 2].flatMap((tone) =>
  [0, 1].map((on) => ({ TONE_MAPPER: tone, WHITE_BALANCE: on, CONTRAST: on, DITHER: on })),
);

let validator: Glslang;

beforeAll(() => {
  validator = glslang();
});

describe('the bloom and output shaders as three compiles raw shaders, checked by glslang', () => {
  it('compiles the full-screen vertex shader', () => {
    expect(validator.compiles(raw('my-home bloom', FULL_SCREEN_VERTEX), 'full.vert')).toBe('');
  });

  it.each([
    ['prefilter', PREFILTER_FRAGMENT],
    ['down', DOWN_FRAGMENT],
    ['up', UP_FRAGMENT],
  ])('compiles the bloom %s pass', (name, source) => {
    expect(validator.compiles(raw('my-home bloom', source), `${name}.frag`)).toBe('');
  });

  it('compiles the output pass with its bloom for every grading', () => {
    for (const defines of GRADINGS) {
      const file = `output-${Object.values(defines).join('')}.frag`;
      const source = raw('my-home output', OUTPUT_FRAGMENT, defines);
      expect(source).toContain('bloomStrength * texture2D(tBloom, vUv)');
      expect(source).toContain('color *= adaptedGain();');
      expect(validator.compiles(source, file), JSON.stringify(defines)).toBe('');
    }
  });

  it('compiles the eye adaptation pass', () => {
    const es3 = (source: string) => `#version 300 es\n${raw('my-home eye adaptation', source)}`;
    expect(validator.compiles(es3(ADAPTATION_VERTEX), 'adaptation.vert')).toBe('');
    expect(validator.compiles(es3(ADAPTATION_FRAGMENT), 'adaptation.frag')).toBe('');
    expect(validator.compiles(es3(METER_FRAGMENT), 'meter.frag')).toBe('');
  });

  it('reports a broken pass, so a pass means the shader is valid', () => {
    const broken = UP_FRAGMENT.replace('sum / 12.0', 'total / 12.0');
    expect(validator.compiles(raw('my-home bloom', broken), 'broken.frag')).toMatch(
      /undeclared identifier/,
    );
  });
});
