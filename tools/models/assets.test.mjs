import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ASSETS, coatRow, gltfIO, readManifest, RECIPES } from './build.mjs';
import { sha256 } from './lib/bake.mjs';
import { FAR_PREFIX } from './lib/far.mjs';
import { farModel } from './far.mjs';
import { ALL_ASSETS_BYTES, FAR_SHARE, limitIssues, limitsFor } from './lib/limits.mjs';
import { posedVertices, rigidVertices, turnedWorlds } from './preview.mjs';
import { transformPoint } from './lib/mat.mjs';

const manifest = readManifest();
const rows = Object.entries(manifest);

test('the manifest and the folder name the same files', () => {
  const files = readdirSync(ASSETS)
    .filter((file) => /\.(glb|webp)$/.test(file))
    .sort();
  assert.deepEqual(files, rows.map(([, row]) => row.file).sort());
  assert.ok(rows.length > 0);
});

test('Chili fits the viewer’s download budget for the complete GLB', () => {
  const file = new URL('../../apps/web/bundle-budget.json', import.meta.url);
  const { maxGzipBytes, ext } = JSON.parse(readFileSync(file, 'utf8')).lazy.chili;
  const bytes = readFileSync(path.join(ASSETS, 'chili' + ext)).length;
  assert.ok(bytes <= maxGzipBytes, `Chili is ${bytes} bytes, over ${maxGzipBytes}`);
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
    if (row.base) {
      const recipe = JSON.parse(
        readFileSync(path.join(RECIPES, `${id.split('.')[1]}.json`), 'utf8'),
      );
      assert.equal(recipe.id, id);
      assert.deepEqual(await coatRow(recipe, manifest[row.base], bytes), row);
      recipe.atlas.paint.layoutSha256 = '0'.repeat(64);
      await assert.rejects(coatRow(recipe, manifest[row.base], bytes), /new projection/);
      const file = new URL('../../apps/web/bundle-budget.json', import.meta.url);
      const budget = JSON.parse(readFileSync(file, 'utf8')).lazy[path.parse(row.file).name];
      assert.ok(row.bytes <= budget.maxGzipBytes);
      return;
    }
    assert.deepEqual(limitIssues(row, limitsFor(id)), []);
    assert.match(row.provenance.sourceSha256, /^[0-9a-f]{64}$/);
    assert.ok(row.provenance.tool && row.provenance.licence);
    const recipeFile = path.join(RECIPES, `${row.file.replace(/\.glb$/, '')}.json`);
    assert.ok(existsSync(recipeFile), `${id} has its recipe`);
    const recipe = JSON.parse(readFileSync(recipeFile, 'utf8'));
    assert.equal(recipe.id, id);

    const document = await (await gltfIO()).readBinary(new Uint8Array(bytes));
    const root = document.getRoot();
    assert.deepEqual(
      root
        .listExtensionsUsed()
        .map((extension) => extension.extensionName)
        .sort(),
      row.extensions,
    );
    if (row.nodes) {
      rigidModel(document, row);
      return;
    }
    assert.equal(root.listTextures().length, 1);
    if (recipe.atlas?.paint)
      assert.equal(sha256(root.listTextures()[0].getImage()), recipe.atlas.paint.sha256);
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
      if (row.kind !== 'person')
        assert.ok(
          Math.abs(min[0] + max[0]) < 0.02 && Math.abs(min[2] + max[2]) < 0.02,
          `${pose} is over its pivot`,
        );
    }
    assert.ok(row.collision.radius > 0 && row.collision.height > 0);
  });

test('a far mesh draws the vertices of its pose with fewer triangles, made by far.mjs', async () => {
  const farRows = rows.filter(([, row]) => Object.values(row.poses ?? {}).some((p) => p.far));
  assert.deepEqual(
    farRows.map(([id]) => id),
    ['cat.chili'],
  );
  for (const [id, row] of farRows) {
    const bytes = readFileSync(path.join(ASSETS, row.file));
    const document = await (await gltfIO()).readBinary(new Uint8Array(bytes));
    const nodes = document.getRoot().listNodes();
    for (const [pose, { triangles, size, far }] of Object.entries(row.poses)) {
      if (!far) continue;
      const near = nodes.find((node) => node.getName() === `pose_${pose}`);
      const light = nodes.find((node) => node.getName() === `${FAR_PREFIX}${pose}`);
      assert.ok(near && light, `${id} has its pose ${pose} and its far mesh`);
      const [full] = near.getMesh().listPrimitives();
      const [primitive, ...more] = light.getMesh().listPrimitives();
      assert.equal(more.length, 0);
      assert.equal(light.getSkin(), null, 'the far mesh borrows the skin of its pose');
      assert.equal(
        primitive.getAttribute('POSITION'),
        full.getAttribute('POSITION'),
        'the same vertices: the same pivots, joints and clips',
      );
      const indices = primitive.getIndices().getArray();
      assert.equal(indices.length / 3, far.triangles);
      assert.ok(far.triangles <= triangles * FAR_SHARE, `${far.triangles} of ${triangles}`);
      assert.ok(far.triangles >= triangles * 0.05, 'still a cat');
      assert.ok(far.error > 0 && far.error < 0.01, `${far.error} m`);
      assert.deepEqual(light.getExtras(), { farError: far.error });
      const count = full.getAttribute('POSITION').getCount();
      assert.ok(indices.every((index) => index < count));
      const { positions } = posedVertices(document, pose, undefined, 0);
      const used = [...new Set(indices)].map((index) => positions[index]);
      const extent = [0, 1, 2].map(
        (axis) => Math.max(...used.map((p) => p[axis])) - Math.min(...used.map((p) => p[axis])),
      );
      extent.forEach((value, axis) =>
        assert.ok(Math.abs(value - size[axis]) < 0.01, `as large as the pose on axis ${axis}`),
      );
    }
    const recipe = JSON.parse(
      readFileSync(path.join(RECIPES, row.file.replace(/\.glb$/, '.json')), 'utf8'),
    );
    const again = await farModel(recipe, bytes, row);
    assert.deepEqual(again.row, row, 'far.mjs makes the committed row again');
  }
});

function rigidModel(document, row) {
  const root = document.getRoot();
  assert.equal(row.texture, undefined);
  assert.equal(root.listTextures().length, 0);
  assert.equal(root.listSkins().length, 0);
  assert.equal(root.listAnimations().length, 0);
  assert.deepEqual(
    root
      .listMaterials()
      .map((material) => material.getName())
      .sort(),
    [...row.materials].sort(),
  );
  const world = turnedWorlds();
  for (const [name, { parent, pivot }] of Object.entries(row.nodes)) {
    const node = root.listNodes().find((candidate) => candidate.getName() === name);
    assert.ok(node, `${name} is there`);
    assert.equal(node.getParentNode()?.getName(), parent, `${name} hangs from ${parent}`);
    assert.deepEqual(node.getRotation(), [0, 0, 0, 1], `${name} is not turned at rest`);
    const at = world(node).slice(12, 15);
    at.forEach((value, axis) => assert.ok(Math.abs(value - pivot[axis]) < 1e-5, `${name} pivot`));
  }
  const { positions, indices } = rigidVertices(document);
  assert.equal(indices.length / 3, row.poses.rest.triangles);
  const min = [0, 1, 2].map((axis) => Math.min(...positions.map((p) => p[axis])));
  const max = [0, 1, 2].map((axis) => Math.max(...positions.map((p) => p[axis])));
  max.forEach((value, axis) =>
    assert.ok(
      Math.abs(value - min[axis] - row.poses.rest.size[axis]) < 1e-3,
      `size on axis ${axis}`,
    ),
  );
  assert.ok(Math.abs(min[1]) < 2e-4, 'it stands on the floor');
  assert.ok(Math.abs(min[0] + max[0]) < 0.02 && Math.abs(min[2] + max[2]) < 0.02, 'over its pivot');
}

const pixyRow = manifest['electric.emeet-pixy'];

async function pixy() {
  const document = await (await gltfIO()).read(path.join(ASSETS, pixyRow.file));
  const nodes = Object.fromEntries(
    document
      .getRoot()
      .listNodes()
      .map((node) => [node.getName(), node]),
  );
  const at = (name, turns) => turnedWorlds(turns)(nodes[name]).slice(12, 15);
  const meshBounds = (name, material) => {
    const primitive = nodes[`${name}-mesh`]
      .getMesh()
      .listPrimitives()
      .find((candidate) => candidate.getMaterial().getName() === material);
    const matrix = turnedWorlds()(nodes[`${name}-mesh`]);
    const points = [];
    const P = primitive.getAttribute('POSITION');
    for (let v = 0; v < P.getCount(); v++) points.push(transformPoint(matrix, P.getElement(v, [])));
    const min = [0, 1, 2].map((axis) => Math.min(...points.map((p) => p[axis])));
    const max = [0, 1, 2].map((axis) => Math.max(...points.map((p) => p[axis])));
    return { min, max, centre: min.map((value, axis) => (value + max[axis]) / 2) };
  };
  return { document, nodes, at, meshBounds };
}

test('the PIXY pans about the vertical through its base and tilts about its head’s long axis', async () => {
  const { at, meshBounds } = await pixy();
  const base = meshBounds('base', 'body');
  const pan = at('pan');
  assert.ok(Math.abs(base.centre[0] - pan[0]) < 5e-4 && Math.abs(base.centre[2] - pan[2]) < 5e-4);
  assert.ok(Math.abs(pan[0]) < 1e-6 && Math.abs(pan[2]) < 1e-6, 'the pan axis is the y axis');
  const head = meshBounds('tilt', 'body');
  const disc = meshBounds('pan', 'disc');
  const tilt = at('tilt');
  for (const axis of [1, 2]) {
    assert.ok(
      Math.abs(head.centre[axis] - tilt[axis]) < 5e-4,
      `the head is centred on the axis (${axis})`,
    );
    assert.ok(
      Math.abs(disc.centre[axis] - tilt[axis]) < 5e-4,
      `the disc is centred on the axis (${axis})`,
    );
  }
  assert.ok(head.max[0] - head.min[0] > head.max[1] - head.min[1], 'the head lies along x');
});

test('the PIXY’s lens faces -z at rest and follows the pan and the tilt', async () => {
  const { at, nodes } = await pixy();
  const rest = at('lens');
  const facing = turnedWorlds()(nodes.lens)
    .slice(8, 11)
    .map((value) => -value);
  assert.deepEqual(
    facing.map((value) => Math.round(value * 1e6) / 1e6 + 0),
    [0, 0, -1],
  );
  const front = Math.min(...rigidVertices((await pixy()).document).positions.map((p) => p[2]));
  assert.ok(rest[2] - front < 0.001, 'the lens is on the front of the face');

  const panned = at('lens', { pan: ['y', 90] });
  const radius = (p) => Math.hypot(p[0], p[2]);
  assert.ok(Math.abs(radius(panned) - radius(rest)) < 1e-6 && Math.abs(panned[1] - rest[1]) < 1e-6);
  const difference = Math.atan2(panned[0], panned[2]) - Math.atan2(rest[0], rest[2]);
  const turned = Math.atan2(Math.sin(difference), Math.cos(difference));
  assert.ok(Math.abs(Math.abs(turned) - Math.PI / 2) < 1e-6, 'panning 90° turns the lens by 90°');
  assert.deepEqual(at('base-mesh', { pan: ['y', 90] }), at('base-mesh'), 'the base stays');

  const tilt = at('tilt');
  const fromAxis = (p) => Math.hypot(p[1] - tilt[1], p[2] - tilt[2]);
  const tilted = at('lens', { tilt: ['x', 40] });
  assert.ok(Math.abs(fromAxis(tilted) - fromAxis(rest)) < 1e-6, 'the lens keeps its distance');
  assert.ok(tilted[1] > rest[1] + 0.005, 'tilting up lifts the lens');
  assert.deepEqual(at('pan-mesh', { tilt: ['x', 40] }), at('pan-mesh'), 'the arm stays');
});

test('the PIXY’s source script still makes the source of the committed model', async () => {
  const { pixySource } = await import('./sources/emeet-pixy.mjs');
  const bytes = await (await gltfIO()).writeBinary(pixySource());
  assert.equal(sha256(bytes), pixyRow.provenance.sourceSha256, 'rebuild it: docs/models.md');
});

test('the PIXY has its measured size', async () => {
  const { meshBounds } = await pixy();
  const recipe = JSON.parse(readFileSync(path.join(RECIPES, 'emeet-pixy.json'), 'utf8'));
  const { baseDiameter, headLength, height } = recipe.provenance.sizes;
  const base = meshBounds('base', 'body');
  const [width, tall] = pixyRow.poses.rest.size;
  assert.ok(Math.abs(base.max[0] - base.min[0] - baseDiameter.metres) < 0.001);
  assert.ok(Math.abs(width - headLength.metres) < 0.001);
  assert.ok(Math.abs(tall - height.metres) < 0.001);
});

function edgeGrowth({ positions, indices }, frame, below = Infinity) {
  const length = (points, a, b) => Math.hypot(...points[a].map((x, k) => x - points[b][k]));
  let growth = 0;
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1];
    if (positions[a][1] < below && positions[b][1] < below)
      growth = Math.max(growth, length(frame, a, b) - length(positions, a, b));
  }
  return growth;
}

test('Chili plants each paw on the floor for the support part of a stride', async () => {
  const row = manifest['cat.chili'];
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  const { seconds, strideMetres } = row.clips.walk;
  const bind = posedVertices(doc, 'stand', undefined, 0);
  const { positions } = bind;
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
  for (let k = 0; k < samples; k++) {
    const { positions: frame } = posedVertices(doc, 'stand', 'walk', (seconds * k) / samples);
    const floor = Math.min(...frame.map((p) => p[1]));
    penetration = Math.max(penetration, -floor);
    clearance = Math.max(clearance, floor);
    for (const [leg, i] of feet.entries()) marks[leg].push(frame[i]);
    stretch = Math.max(stretch, edgeGrowth(bind, frame, 0.04));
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

test('Chili gallops with each paw planted for its stance and lifted between', async () => {
  const row = manifest['cat.chili'];
  assert.deepEqual(row.states.run, { pose: 'stand', clip: 'run' });
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  const { seconds, strideMetres, loop } = row.clips.run;
  assert.ok(loop);
  assert.ok(strideMetres / seconds > 1.5 * (row.clips.walk.strideMetres / row.clips.walk.seconds));
  const bind = posedVertices(doc, 'stand', undefined, 0);
  const { positions } = bind;
  const feet = [
    [-1, 1, 0],
    [-1, -1, 0.5],
    [1, 1, 0.12],
    [1, -1, 0.62],
  ].map(([side, end, phase]) => {
    const candidates = positions
      .map(([x, y, z], i) => ({ x, y, z, i }))
      .filter(({ x, y, z }) => x * side > 0.006 && z * end > 0 && z < 0.13 && y < 0.01);
    assert.ok(candidates.length);
    return { i: candidates.sort((a, b) => a.y - b.y)[0].i, phase };
  });
  const samples = 100;
  const frames = [];
  let penetration = 0,
    stretch = 0;
  for (let k = 0; k < samples; k++) {
    const { positions: frame } = posedVertices(doc, 'stand', 'run', (seconds * k) / samples);
    frames.push(frame);
    penetration = Math.max(penetration, -Math.min(...frame.map((p) => p[1])));
    stretch = Math.max(stretch, edgeGrowth(bind, frame, 0.04));
  }
  assert.ok(penetration < 0.002, `penetration ${penetration}`);
  assert.ok(stretch < 0.007, `an edge of a paw stretched by ${stretch} m`);
  for (const { i, phase } of feet) {
    const start = Math.round(phase * samples);
    const support = Array.from({ length: 30 }, (_, k) => frames[(start + k) % samples][i]);
    const slip = Math.max(
      ...support.map(([, , z], k) => Math.abs(z - support[0][2] - (strideMetres * k) / samples)),
    );
    assert.ok(slip < 0.005, `paw ${i} slipped ${slip} m`);
    assert.ok(
      support.every((p) => Math.abs(p[1]) < 0.002),
      `paw ${i} lost contact`,
    );
    assert.ok(Math.max(...frames.map((frame) => frame[i][1])) > 0.04, `paw ${i} never lifted`);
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

test('Chili plants three paws to groom and changes posture through matching frames', async () => {
  const row = manifest['cat.chili'];
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  const frame = (name, phase) =>
    posedVertices(doc, 'stand', name, row.clips[name].seconds * phase).positions;
  const sit = frame('sit', 1);
  const lie = frame('lie', 1);
  const same = (a, b) =>
    assert.ok(a.every((p, i) => p.every((v, k) => Math.abs(v - b[i][k]) < 0.001)));
  same(sit, frame('groom', 0));
  same(sit, frame('groom', 1));
  same(sit, frame('fold', 0));
  same(lie, frame('fold', 1));
  same(lie, frame('lounge', 0));

  const bind = posedVertices(doc, 'stand', undefined, 0);
  const rest = bind.positions;
  const feet = [-1, 1].flatMap((side) =>
    [-1, 1].map((end) => {
      const sole = rest
        .map(([x, y, z], i) => ({ x, y, z, i }))
        .filter(({ x, y, z }) => x * side > 0.006 && z * end > 0 && z < 0.13 && y < 0.01);
      return sole.sort((a, b) => a.y - b.y)[0].i;
    }),
  );
  for (const name of ['groom', 'fold', 'lounge']) {
    for (let k = 0; k <= 48; k++) {
      const current = frame(name, k / 48);
      if (k % 12 === 0) {
        const growth = edgeGrowth(bind, current);
        assert.ok(growth < 0.024, name + ' stretched an edge by ' + growth + ' m at ' + k);
      }
      assert.ok(Math.min(...current.map((p) => p[1])) > -0.002, name + ' went through the floor');
      assert.ok(
        feet.filter((i) => Math.abs(current[i][1]) < 0.002).length >= 3,
        name + ' lost support at ' + k,
      );
      if (name === 'groom')
        for (const i of feet.slice(1)) {
          assert.ok(
            Math.hypot(...current[i].map((v, j) => v - sit[i][j])) < 0.002,
            'a supporting paw slid',
          );
        }
    }
  }
  assert.ok(frame('groom', 0.5)[feet[0]][1] > 0.12);
  assert.ok(frame('lounge', 1)[feet[0]][2] < lie[feet[0]][2] - 0.08);
});

test('the blink only moves the eyelids of the shared skinned mesh', async () => {
  const doc = await (await gltfIO()).read(path.join(ASSETS, manifest['cat.chili'].file));
  const mesh = doc.getRoot().listMeshes()[0];
  assert.deepEqual(mesh.getExtras().targetNames, ['blink']);
  const deltas = mesh.listPrimitives()[0].listTargets()[0].getAttribute('POSITION');
  const rest = posedVertices(doc, 'stand', undefined, 0).positions;
  const sides = new Set();
  for (let i = 0; i < deltas.getCount(); i++) {
    const [dx, dy, dz] = deltas.getElement(i, []);
    if (Math.hypot(dx, dy, dz) < 0.0001) continue;
    const [x, y, z] = rest[i];
    assert.ok(y > 0.23 && y < 0.3 && z < -0.185 && Math.abs(x) < 0.05);
    sides.add(Math.sign(x));
  }
  assert.equal(sides.size, 2);
});

test('both fans of whiskers follow the muzzle through a wash', async () => {
  const row = manifest['cat.chili'];
  const doc = await (await gltfIO()).read(path.join(ASSETS, row.file));
  const { positions: rest } = posedVertices(doc, 'stand', undefined, 0);
  const wash = posedVertices(doc, 'stand', 'groom', row.clips.groom.seconds / 2).positions;
  const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
  for (const sign of [-1, 1]) {
    const pad = [0.003 + sign * 0.014, 0.234, -0.218];
    const anchor = rest.reduce(
      (best, p, i) => (distance(p, pad) < distance(rest[best], pad) ? i : best),
      0,
    );
    const tips = rest.flatMap(([x, y, z], i) =>
      sign * (x - 0.003) > 0.052 && y < 0.24 && z < -0.19 ? [i] : [],
    );
    assert.ok(tips.length > 0);
    for (const i of tips) {
      const drift = Math.abs(distance(rest[i], rest[anchor]) - distance(wash[i], wash[anchor]));
      assert.ok(drift < 0.002, 'whisker drifted by ' + drift + ' m');
    }
  }
});
