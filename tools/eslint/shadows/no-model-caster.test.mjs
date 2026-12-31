import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linting } from './testing.mjs';

const lint = linting('no-model-caster');

const THE_CATS_CAST_ALL_THEIR_TRIANGLES = `
import { loadModel } from '../models/load';

export async function cat(device: DeviceClass) {
  const model = await loadModel('cat-black', device);
  model.scene.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh) mesh.castShadow = true;
  });
  return model;
}
`;

const THE_LOADER_KEEPS_THEM_DARK = `
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export async function parse(bytes: ArrayBuffer) {
  const gltf = await new GLTFLoader().parseAsync(bytes, '');
  gltf.scene.traverse((object) => {
    const mesh = object as Mesh;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
  });
  return gltf;
}
`;

const THE_PROXY_HELPER = `
import { Layers } from 'three';
import type { Part } from '../catalog/types';

export const shadowProps = (batch: Batch) => ({
  castShadow: batch.castShadow && batch.shadowCount !== 0,
  ...(isShadowProxy(batch) && { layers: SHADOW_PROXY_LAYERS }),
});
`;

const A_LAMP_IN_A_FILE_WITHOUT_MODELS = `
export function makeCaster(lamp: PointLight) {
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(512, 512);
}
`;

describe('shadows/no-model-caster', () => {
  it("fails a file that loads a model and sets its meshes' castShadow to true", () => {
    const messages = lint(THE_CATS_CAST_ALL_THEIR_TRIANGLES, 'apps/web/src/actors/cat.ts');
    assert.equal(messages.length, 1);
    assert.match(messages[0], /^castShadow set to something but false in a file that loads models/);
    assert.match(messages[0], /apps\/web\/src\/scene\/shadowProxies\.ts/);
  });

  it('fails the same through a model instance, drei, a computed key or a value that may be true', () => {
    const through = (from, body) =>
      lint(`import { a } from '${from}';\n${body}`, 'apps/web/src/x/y.tsx');
    assert.equal(through('../models/instance', 'mesh.castShadow = true;').length, 1);
    assert.equal(through('./piece-load', 'mesh.castShadow = on;').length, 0);
    assert.equal(
      lint(`import { a } from './piece-load';\nmesh.castShadow = on;`, 'apps/web/src/models/x.ts')
        .length,
      1,
    );
    assert.equal(
      lint(`import { useGLTF } from '@react-three/drei';\nmesh['castShadow'] = !hidden;`, 'a.tsx')
        .length,
      1,
    );
    assert.equal(
      lint(
        `import { useGLTF } from '@react-three/drei';\nexport const C = () => <primitive object={scene} castShadow />;`,
        'a.tsx',
      ).length,
      1,
    );
  });

  it('passes the loader that turns castShadow off, and the proxy helper', () => {
    assert.deepEqual(lint(THE_LOADER_KEEPS_THEM_DARK, 'apps/web/src/models/load.ts'), []);
    assert.deepEqual(lint(THE_PROXY_HELPER, 'apps/web/src/scene/shadowProxies.ts'), []);
  });

  it('passes a light that casts in a file that loads no model, and a light beside a model', () => {
    assert.deepEqual(lint(A_LAMP_IN_A_FILE_WITHOUT_MODELS, 'apps/web/src/lighting/l.ts'), []);
    assert.deepEqual(
      lint(
        `import { loadModel } from '../models/load';\nexport const C = () => <directionalLight castShadow />;`,
        'apps/web/src/x/c.tsx',
      ),
      [],
    );
    assert.deepEqual(
      lint(`import { load } from './load';\nlamp.castShadow = true;`, 'apps/web/src/finishes/t.ts'),
      [],
    );
  });
});
