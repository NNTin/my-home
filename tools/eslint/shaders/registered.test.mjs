import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { shaderFiles } from '../../../apps/web/src/scene/shaders.ts';
import { linting, ROOT } from './testing.mjs';

const lint = linting('registered');
const OUTSIDE = 'apps/web/src/scene/glowPass.ts';
const REGISTERED = 'apps/web/src/scene/fxaa.ts';

const A_NEW_SHADER = `
import { ShaderMaterial } from 'three';
export const glow = new ShaderMaterial({ vertexShader: 'void main() {}', fragmentShader: 'void main() {}' });
`;

const A_HOOK = `
import type { Material } from 'three';
export function tint(material: Material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <dithering_fragment>', '');
  };
}
`;

const EVERY_OTHER_WAY = `
import * as THREE from 'three';
import { RawShaderMaterial, ShaderChunk } from 'three';
export const raw = new RawShaderMaterial({});
export const named = new THREE.ShaderMaterial({});
export class Glow extends RawShaderMaterial {}
export const keyed = (m: THREE.Material) => {
  m.customProgramCacheKey = () => 'glow';
};
ShaderChunk.dithering_fragment = '';
Object.assign(ShaderChunk, { fog_fragment: '' });
export const options = new THREE.MeshStandardMaterial({ onBeforeCompile: () => undefined });
export const program = (gl: WebGL2RenderingContext) => gl.createProgram();
`;

const AN_ELEMENT = `
export const Glow = () => <mesh><shaderMaterial fragmentShader="void main() {}" /></mesh>;
`;

const ORDINARY = `
import { MeshStandardMaterial, ShaderChunk } from 'three';
export const material = new MeshStandardMaterial({ color: 'red' });
export const chunk = ShaderChunk.dithering_fragment;
export const named = { fragmentShader: 'text', compile: () => material.customProgramCacheKey() };
`;

describe('shaders/registered', () => {
  it('fails a file outside the registry that writes new ShaderMaterial(...)', () => {
    const messages = lint(A_NEW_SHADER, OUTSIDE);
    assert.equal(messages.length, 1);
    assert.match(
      messages[0],
      /^new ShaderMaterial outside the registry of shaders: name this file in apps\/web\/src\/scene\/shaders\.ts/,
    );
  });

  it('fails one that assigns material.onBeforeCompile, and the rewrite of its shader', () => {
    const messages = lint(A_HOOK, OUTSIDE);
    assert.deepEqual(
      messages.map((m) => m.split(' outside')[0]),
      ['An assignment to onBeforeCompile', 'An assignment to fragmentShader'],
    );
  });

  it('fails every other way of writing a shader', () => {
    assert.deepEqual(
      lint(EVERY_OTHER_WAY, OUTSIDE).map((m) => m.split(' outside')[0]),
      [
        'new RawShaderMaterial',
        'new ShaderMaterial',
        'A class that extends RawShaderMaterial',
        'An assignment to customProgramCacheKey',
        'A write to ShaderChunk',
        'A write to ShaderChunk',
        "A material's onBeforeCompile",
        'A WebGL program',
      ],
    );
    assert.deepEqual(
      lint(AN_ELEMENT, 'apps/web/src/scene/Glow.tsx').map((m) => m.split(' outside')[0]),
      ['<shaderMaterial>'],
    );
  });

  it('passes the same code in a file the registry names', () => {
    for (const code of [A_NEW_SHADER, A_HOOK, EVERY_OTHER_WAY])
      assert.deepEqual(lint(code, REGISTERED), []);
  });

  it('passes a material, a read of a chunk and names that only look like a shader', () => {
    assert.deepEqual(lint(ORDINARY, OUTSIDE), []);
  });

  it('passes every file of the registry as it is', () => {
    for (const file of shaderFiles()) {
      const code = readFileSync(`${ROOT}${file}`, 'utf8');
      assert.deepEqual(lint(code, file), [], file);
    }
  });
});
