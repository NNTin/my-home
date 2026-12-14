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

test('Chili plants each paw on the floor for the support part of a stride', async () => {
  const row = manifest['cat.chili'];
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  const { seconds, strideMetres } = row.clips.walk;
  const { positions, indices } = posedVertices(doc, 'stand', undefined, 0);
  const feet = [
    [-1, 1],
    [-1, -1],
    [1, 1],
    [1, -1],
  ].map(([side, end]) => {
    const candidates = positions
      .map(([x, y, z], i) => ({ x, y, z, i }))
      .filter(({ x, y, z }) => x * side > 0.006 && z * end > 0 && z < 0.13 && y < 0.01);
    assert.ok(candidates.length);
    return candidates.sort((a, b) => a.y - b.y)[0].i;
  });
  const samples = 96;
  const marks = feet.map(() => []);
  let penetration = 0,
    clearance = 0,
    stretch = 0;
  const length = (points, a, b) => Math.hypot(...points[a].map((x, k) => x - points[b][k]));
  for (let k = 0; k < samples; k++) {
    const { positions: frame } = posedVertices(doc, 'stand', 'walk', (seconds * k) / samples);
    const floor = Math.min(...frame.map((p) => p[1]));
    penetration = Math.max(penetration, -floor);
    clearance = Math.max(clearance, floor);
    for (const [leg, i] of feet.entries()) marks[leg].push(frame[i]);
    for (let i = 0; i < indices.length; i++) {
      const a = indices[i],
        b = indices[i % 3 === 2 ? i - 2 : i + 1];
      if (positions[a][1] < 0.04 && positions[b][1] < 0.04)
        stretch = Math.max(stretch, length(frame, a, b) - length(positions, a, b));
    }
  }
  assert.ok(
    penetration < 0.002 && clearance < 0.002,
    `penetration ${penetration}, clearance ${clearance}`,
  );
  assert.ok(stretch < 0.005, `an edge of a paw stretched by ${stretch} m`);
  for (const [leg, points] of marks.entries()) {
    const support = Array.from(
      { length: 57 },
      (_, k) => points[(k + (leg * samples) / 4) % samples],
    );
    const slip = Math.max(
      ...support.map(([, , z], k) => Math.abs(z - support[0][2] - (strideMetres * k) / samples)),
    );
    assert.ok(slip < 0.005, `paw ${leg} slipped ${slip} m`);
    assert.ok(
      support.every((p) => Math.abs(p[1]) < 0.002),
      `paw ${leg} lost contact`,
    );
    assert.ok(Math.max(...points.map((p) => p[1])) > 0.02, `paw ${leg} never lifted`);
  }
});

test('Chili turns and settles on the same grounded mesh, and only leaves the ground mid-jump', async () => {
  const row = manifest['cat.chili'];
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  assert.equal(Object.keys(row.poses).length, 1);
  for (const name of ['idle', 'turn', 'sit', 'lie', 'jump-up', 'jump-down']) {
    const { pose, seconds } = row.clips[name];
    const jump = name.startsWith('jump');
    for (let i = 0; i <= 16; i++) {
      const { positions } = posedVertices(doc, pose, name, (seconds * i) / 16);
      const y = Math.min(...positions.map((p) => p[1]));
      assert.ok(y > -0.002, `${name} clipped at ${i} by ${-y} m`);
      if (!jump || i <= 3 || i >= 13) assert.ok(y < 0.002, `${name} floated at ${i}`);
      if (jump && i === 8) assert.ok(y > 0.02);
    }
  }
});
