import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ASSETS, gltfIO, readManifest, RECIPES, sha256 } from './build.mjs';
import { ALL_ASSETS_BYTES, limitIssues } from './lib/limits.mjs';
import { posedVertices } from './preview.mjs';

const manifest = readManifest();
const rows = Object.entries(manifest);

test('the manifest and the folder name the same files', () => {
  const files = readdirSync(ASSETS)
    .filter((file) => file.endsWith('.glb'))
    .sort();
  assert.deepEqual(files, rows.map(([, row]) => row.file).sort());
  assert.ok(rows.length > 0);
});

test('all models in git stay under their sum', () => {
  const sum = rows.reduce((total, [, row]) => total + row.bytes, 0);
  assert.ok(sum <= ALL_ASSETS_BYTES, `${sum} bytes of models, over ${ALL_ASSETS_BYTES}`);
});

for (const [id, row] of rows)
  test(`${id} is the file of its row and keeps its limits`, async () => {
    const bytes = readFileSync(path.join(ASSETS, row.file));
    assert.equal(bytes.length, row.bytes);
    assert.equal(sha256(bytes), row.sha256);
    assert.deepEqual(limitIssues(row), []);
    assert.match(row.provenance.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(row.provenance.tool && row.provenance.licence);
    const recipeFile = path.join(RECIPES, `${row.file.replace(/\.glb$/, '')}.json`);
    assert.ok(existsSync(recipeFile), `${id} has its recipe`);
    assert.equal(JSON.parse(readFileSync(recipeFile, 'utf8')).id, id);

    const document = await (await gltfIO()).readBinary(new Uint8Array(bytes));
    const root = document.getRoot();
    assert.deepEqual(
      root
        .listExtensionsUsed()
        .map((extension) => extension.extensionName)
        .sort(),
      row.extensions,
    );
    assert.equal(root.listTextures().length, 1);
    assert.deepEqual(root.listTextures()[0].getSize(), [row.texture.width, row.texture.height]);
    assert.deepEqual(
      root
        .listAnimations()
        .map((clip) => clip.getName())
        .sort(),
      Object.keys(row.clips).sort(),
    );
    assert.equal(Math.max(...root.listSkins().map((skin) => skin.listJoints().length)), row.joints);
    for (const [pose, { triangles, size }] of Object.entries(row.poses)) {
      const node = root.listNodes().find((candidate) => candidate.getName() === `pose_${pose}`);
      assert.ok(node?.getSkin(), `${pose} is there and skinned`);
      const { positions, indices } = posedVertices(document, pose, undefined, 0);
      assert.equal(indices.length / 3, triangles);
      const min = [0, 1, 2].map((axis) => Math.min(...positions.map((p) => p[axis])));
      const max = [0, 1, 2].map((axis) => Math.max(...positions.map((p) => p[axis])));
      max.forEach((value, axis) => {
        assert.ok(
          Math.abs(value - min[axis] - size[axis]) < 5e-3,
          `${pose} is ${size[axis]} m on axis ${axis}`,
        );
      });
      assert.ok(Math.abs(min[1]) < 5e-3, `${pose} stands on the floor`);
      assert.ok(
        Math.abs(min[0] + max[0]) < 0.02 && Math.abs(min[2] + max[2]) < 0.02,
        `${pose} is over its pivot`,
      );
    }
    assert.ok(row.collision.radius > 0 && row.collision.height > 0);
  });
