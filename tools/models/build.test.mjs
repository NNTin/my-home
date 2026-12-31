import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { buildModel, gltfIO } from './build.mjs';
import { addFarNode, FAR_PREFIX } from './lib/far.mjs';
import { buildRigidModel } from './lib/rigid.mjs';
import { atlasLayout, atlasTexture, bakeAtlas, sha256 } from './lib/bake.mjs';
import { limitIssues, LIMITS, limitsFor } from './lib/limits.mjs';
import { LEGS, quadrupedJoints, skinWeights } from './lib/rig.mjs';
import { extrude, lathe, moved, roundedBox, roundedRect } from './lib/primitives.mjs';
import { partAt, splitParts } from './lib/split.mjs';
import { posedVertices, rigidVertices, turnedWorlds } from './preview.mjs';

const RIG = {
  type: 'quadruped',
  legHalfWidth: 0.08,
  chest: [0.3, 0.6],
  neck: [0.27, 0.62],
  head: [0.14, 0.77],
  ear: [0.11, 0.88],
  tail: [
    [0.755, 0.54],
    [0.84, 0.37],
    [0.9, 0.2],
  ],
  frontLeg: {
    centre: 0,
    points: [
      [0.27, 0.57],
      [0.315, 0.31],
      [0.252, 0.089],
    ],
  },
  hindLeg: {
    centre: 0,
    points: [
      [0.69, 0.57],
      [0.62, 0.31],
      [0.695, 0.089],
    ],
  },
  walk: { seconds: 0.72, strideMetres: 0.5, lift: 0.037, bob: 0.003 },
  run: { seconds: 0.3, strideMetres: 0.6, lift: 0.06, bob: 0.012 },
  turn: { seconds: 0.4 },
  idle: { seconds: 4 },
  jump: { seconds: 0.8 },
  rest: { seconds: 0.6 },
  fold: { seconds: 0.9 },
  lounge: { seconds: 0.8 },
  groom: { seconds: 2.4 },
};
const CLIPS = [
  'fold',
  'groom',
  'idle',
  'jump-down',
  'jump-up',
  'lie',
  'lounge',
  'run',
  'sit',
  'turn',
  'walk',
];

function box(min, max) {
  const positions = [];
  const normals = [];
  const uvs = [];
  for (let corner = 0; corner < 8; corner++) {
    const at = [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? max[axis] : min[axis]));
    const out = [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? 1 : -1) / Math.sqrt(3));
    positions.push(...at);
    normals.push(...out);
    uvs.push(((corner >> 0) & 1) * 0.4 + ((corner >> 2) & 1) * 0.5, ((corner >> 1) & 1) * 0.9);
  }
  const indices = [
    0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3,
    5, 3, 7, 5,
  ];
  return { positions, normals, uvs, indices };
}

async function sheet() {
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene();
  const pixels = Buffer.alloc(64 * 64 * 3);
  for (let i = 0; i < 64 * 64; i++) pixels.set([200, 120, 40], i * 3);
  const image = await sharp(pixels, { raw: { width: 64, height: 64, channels: 3 } })
    .png()
    .toBuffer();
  const material = document
    .createMaterial()
    .setBaseColorTexture(
      document.createTexture().setImage(new Uint8Array(image)).setMimeType('image/png'),
    );
  const parts = [box([-0.05, 0, -0.4], [0.05, 0.2, -0.1]), box([-0.05, 0, 0.1], [0.05, 0.3, 0.3])];
  for (const part of parts) {
    const accessor = (type, array) =>
      document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(part.positions)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(part.normals)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(part.uvs)))
      .setIndices(accessor('SCALAR', new Uint32Array(part.indices)))
      .setMaterial(material);
    scene.addChild(document.createNode().setMesh(document.createMesh().addPrimitive(primitive)));
  }
  return (await gltfIO()).writeBinary(document);
}

const recipe = {
  id: 'cat.test',
  file: 'test.glb',
  kind: 'pet',
  name: 'Test',
  cell: 0.02,
  atlas: { size: 64, padding: 2, quality: 80 },
  collision: { radius: 0.1, height: 0.3 },
  provenance: { tool: 'a test', licence: 'ours' },
  states: {
    idle: { pose: 'stand', clip: 'idle' },
    walk: { pose: 'stand', clip: 'walk' },
    sit: { pose: 'sit' },
  },
  poses: [
    {
      name: 'stand',
      at: [0, 0.1, -0.25],
      metres: { axis: 'y', value: 0.3 },
      triangles: 100,
      rig: RIG,
    },
    {
      name: 'sit',
      at: [0, 0.15, 0.2],
      turns: [['y', 90]],
      metres: { axis: 'y', value: 0.4 },
      triangles: 100,
    },
  ],
};

test('the split finds the parts that do not touch, and a recipe names one by a point in it', () => {
  const a = box([0, 0, 0], [1, 1, 1]);
  const b = box([3, 0, 0], [4, 1, 1]);
  const positions = new Float32Array([...a.positions, ...b.positions]);
  const indices = new Uint32Array([...a.indices, ...b.indices.map((index) => index + 8)]);
  const { parts, triangleParts } = splitParts(positions, indices, 0.5);
  assert.equal(parts.length, 2);
  assert.deepEqual([...new Set(triangleParts)].sort(), [0, 1]);
  assert.equal(parts[partAt(parts, [3.5, 0.5, 0.5])].min[0], 3);
  assert.throws(() => partAt(parts, [2, 0.5, 0.5]), /0 parts contain/);
});

test('parts that touch are one part', () => {
  const a = box([0, 0, 0], [1, 1, 1]);
  const b = box([1.2, 0, 0], [2, 1, 1]);
  const positions = new Float32Array([...a.positions, ...b.positions]);
  const indices = new Uint32Array([...a.indices, ...b.indices.map((index) => index + 8)]);
  assert.equal(splitParts(positions, indices, 0.5).parts.length, 1);
});

test('the bake carries the source colour to the new coordinates and pads the charts', () => {
  const data = new Uint8Array(4 * 4 * 3);
  for (let i = 0; i < 16; i++) data.set(i % 4 < 2 ? [255, 0, 0] : [0, 0, 255], i * 3);
  const { pixels, used } = bakeAtlas({
    meshes: [
      {
        from: new Float32Array([0.8, 0.1, 0.9, 0.1, 0.8, 0.9]),
        to: new Float32Array([0, 0, 0.5, 0, 0, 0.5]),
        indices: new Uint32Array([0, 1, 2]),
      },
    ],
    source: { data, width: 4, height: 4 },
    size: 16,
    padding: 2,
  });
  assert.deepEqual([...pixels.subarray(0, 3)], [0, 0, 255]);
  assert.ok(used > 0.08 && used < 0.2);
  const outside = (9 * 16 + 1) * 3;
  assert.deepEqual([...pixels.subarray(outside, outside + 3)], [0, 0, 255]);
  const far = (15 * 16 + 15) * 3;
  assert.deepEqual([...pixels.subarray(far, far + 3)], [0, 0, 0]);
});

test('every vertex has weights that sum to one, and a leg moves only its own side', () => {
  const positions = new Float32Array([
    -0.05, 0.02, -0.1, 0.05, 0.02, -0.1, 0, 0.2, 0, 0, 0.02, 0.15, 0, 0.3, -0.2,
  ]);
  const skeleton = quadrupedJoints(RIG, positions);
  const { indices, weights } = skinWeights(
    positions,
    skeleton,
    new Uint32Array([0, 2, 4, 1, 2, 4]),
  );
  for (let v = 0; v < positions.length / 3; v++) {
    const sum = weights.subarray(v * 4, v * 4 + 4).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-5, `vertex ${v} sums to ${sum}`);
  }
  const names = (v) =>
    [0, 1, 2, 3]
      .filter((i) => weights[v * 4 + i] > 0)
      .map((i) => skeleton.joints[indices[v * 4 + i]].name);
  assert.ok(
    names(0).every((name) => !name.includes('Right')),
    names(0).join(),
  );
  assert.ok(
    names(1).every((name) => !name.includes('Left')),
    names(1).join(),
  );
  assert.equal(skeleton.joints.length, 9 + LEGS.length * 3);
});

test('a painted atlas fits only its original UV layout and texture size', async () => {
  const uv = new Float32Array([0, 0, 1, 0, 0, 1]);
  const meshes = [{ from: uv, to: uv.slice(), indices: new Uint16Array([0, 1, 2]) }];
  const bytes = await sharp({
    create: { width: 16, height: 16, channels: 3, background: 'orange' },
  })
    .webp()
    .toBuffer();
  const paint = { file: 'coat.webp', sha256: sha256(bytes), layoutSha256: atlasLayout(meshes) };
  const atlas = { size: 16, paint };
  const { webp, used } = await atlasTexture(atlas, meshes, undefined, bytes);
  assert.deepEqual(webp, bytes);
  assert.ok(used > 0.4 && used < 0.6);
  await assert.rejects(
    atlasTexture(atlas, meshes, undefined, Buffer.alloc(1)),
    /incorrect painted atlas/,
  );
  await assert.rejects(atlasTexture({ ...atlas, size: 32 }, meshes, undefined, bytes), /32 × 32/);
  meshes[0].to[0] = 0.1;
  await assert.rejects(atlasTexture(atlas, meshes, undefined, bytes), /UV layout/);
});

test('the larger coat and mesh budgets apply only to Chili', () => {
  const cat = limitsFor('cat.chili');
  const row = {
    bytes: 950000,
    poses: { stand: { triangles: 18000 } },
    texture: { width: 2048, height: 2048 },
    joints: 21,
    extensions: [],
    clips: {},
    states: {},
  };
  assert.deepEqual(limitIssues(row, cat), []);
  assert.equal(limitIssues(row, limitsFor('cat.test')).length, 3);
  assert.equal(limitIssues({ ...row, bytes: cat.bytes + 1 }, cat).length, 1);
  assert.equal(cat.joints, LIMITS.joints);
});

test('the limits name what is over them', () => {
  const row = {
    bytes: LIMITS.bytes + 1,
    poses: {
      stand: { triangles: LIMITS.trianglesInPose + 1 },
      sit: { triangles: 100, far: { triangles: 21 } },
    },
    texture: { width: 2048, height: 1024 },
    joints: 25,
    extensions: ['KHR_draco_mesh_compression'],
    clips: {},
    states: {
      idle: { pose: 'stand' },
      sit: { pose: 'gone' },
      walk: { pose: 'stand', clip: 'walk' },
    },
    kind: 'pet',
  };
  const issues = limitIssues(row);
  for (const part of [
    'bytes',
    'triangles',
    'texture',
    'joints',
    'KHR_draco',
    'pose gone',
    'clip walk',
    'clip for idle',
    'the clip groom',
    'the clip fold',
    'the far mesh of sit has 21 triangles',
  ])
    assert.ok(
      issues.some((issue) => issue.includes(part)),
      `${part} in ${issues.join(' | ')}`,
    );
});

test('a sheet of two parts becomes a model with poses, a skin and clips within the limits', async () => {
  const source = await sheet();
  const { glb, row, parts } = await buildModel({ recipe, source });
  assert.equal(parts.length, 2);
  assert.deepEqual(Object.keys(row.poses), ['stand', 'sit']);
  assert.deepEqual(row.poses.stand.size, [0.15, 0.3, 0.45]);
  assert.deepEqual(row.poses.sit.size, [0.267, 0.4, 0.133]);
  assert.deepEqual(Object.keys(row.clips).sort(), CLIPS);
  assert.equal(row.clips.walk.strideMetres, 0.5);
  assert.equal(row.bytes, glb.length);
  assert.deepEqual(limitIssues(row), []);
  assert.ok(row.atlasUsed > 0.2, `the atlas is ${row.atlasUsed} full`);

  const document = await (await gltfIO()).readBinary(glb);
  const root = document.getRoot();
  assert.deepEqual(
    root
      .listAnimations()
      .map((clip) => clip.getName())
      .sort(),
    CLIPS,
  );
  assert.equal(root.listTextures().length, 1);
  assert.equal(root.listMaterials().length, 1);
  for (const pose of ['stand', 'sit']) {
    const rest = posedVertices(document, pose, undefined, 0);
    const lowest = Math.min(...rest.positions.map((p) => p[1]));
    assert.ok(Math.abs(lowest) < 2e-3, `${pose} stands on the floor: ${lowest}`);
    const node = root.listNodes().find((candidate) => candidate.getName() === `pose_${pose}`);
    assert.ok(node.getSkin(), `${pose} is skinned`);
  }
  const rest = posedVertices(document, 'stand', undefined, 0).positions;
  const stepping = posedVertices(document, 'stand', 'walk', 0.18).positions;
  const moved = rest.filter(
    (p, i) => Math.hypot(...p.map((value, axis) => value - stepping[i][axis])) > 0.01,
  );
  assert.ok(moved.length > 0, 'the walk moves vertices');
  const baked = await sharp(Buffer.from(root.listTextures()[0].getImage()))
    .removeAlpha()
    .raw()
    .toBuffer();
  let warm = 0;
  for (let i = 0; i < baked.length; i += 3) if (baked[i] > 150 && baked[i + 2] < 100) warm++;
  assert.ok(warm > 64 * 64 * 0.2, `the atlas carries the source colour: ${warm} pixels`);
});

test('the build adds a far mesh to a pose that asks for one, and refuses one over its share', async () => {
  const [stand, sit] = recipe.poses;
  const farRecipe = { ...recipe, poses: [{ ...stand, far: { share: 0.5, error: 1 } }, sit] };
  await assert.rejects(
    buildModel({ recipe: farRecipe, source: await sheet() }),
    /the far mesh of stand has \d+ triangles, over 0.2 of its pose/,
  );
});

test('a far mesh draws its pose’s own vertices with a share of the triangles, and replaces an older one', () => {
  const document = new Document();
  const buffer = document.createBuffer();
  const ball = { positions: [0, 0, 0], indices: [] };
  const [rings, around] = [16, 32];
  for (let ring = 1; ring < rings; ring++)
    for (let s = 0; s < around; s++) {
      const [polar, azimuth] = [(ring / rings) * Math.PI, (s / around) * Math.PI * 2];
      const r = 0.1 * Math.sin(polar);
      ball.positions.push(
        r * Math.sin(azimuth),
        0.1 - 0.1 * Math.cos(polar),
        r * Math.cos(azimuth),
      );
    }
  ball.positions.push(0, 0.2, 0);
  const at = (ring, s) => 1 + (ring - 1) * around + (s % around);
  const top = ball.positions.length / 3 - 1;
  for (let s = 0; s < around; s++) {
    ball.indices.push(0, at(1, s + 1), at(1, s));
    ball.indices.push(top, at(rings - 1, s), at(rings - 1, s + 1));
    for (let ring = 1; ring < rings - 1; ring++)
      ball.indices.push(
        ...[at(ring, s), at(ring, s + 1), at(ring + 1, s)],
        ...[at(ring + 1, s), at(ring, s + 1), at(ring + 1, s + 1)],
      );
  }
  const accessor = (type, array) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const near = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(ball.positions)))
    .setIndices(accessor('SCALAR', new Uint32Array(ball.indices)));
  const pose = document.createNode('pose_stand').setMesh(document.createMesh().addPrimitive(near));
  document.createScene().addChild(pose);
  const metres = [];
  for (let i = 0; i < ball.positions.length; i += 3) metres.push(ball.positions.slice(i, i + 3));
  const triangles = ball.indices.length / 3;
  addFarNode(document, pose, metres, { share: 0.5, error: 1 });
  const far = addFarNode(document, pose, metres, { share: 0.15, error: 1 });
  const lights = document
    .getRoot()
    .listNodes()
    .filter((node) => node.getName() === `${FAR_PREFIX}stand`);
  assert.equal(lights.length, 1);
  const [primitive] = lights[0].getMesh().listPrimitives();
  assert.equal(primitive.getAttribute('POSITION'), near.getAttribute('POSITION'));
  assert.equal(primitive.getIndices().getCount() / 3, far.triangles);
  assert.ok(far.triangles <= triangles * 0.15 && far.triangles > 20, `${far.triangles}`);
  assert.ok(far.error > 0 && far.error < 0.02, `${far.error} m`);
  assert.deepEqual(lights[0].getExtras(), { farError: far.error });
  assert.equal(document.getRoot().listAccessors().length, 2 + 1, 'the older indices are gone');
});

async function namedBoxes(parts) {
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene();
  const material = document.createMaterial('paint').setBaseColorFactor([0.2, 0.4, 0.6, 1]);
  for (const [name, min, max] of parts) {
    const part = box(min, max);
    const accessor = (type, array) =>
      document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', new Float32Array(part.positions)))
      .setAttribute('NORMAL', accessor('VEC3', new Float32Array(part.normals)))
      .setIndices(accessor('SCALAR', new Uint32Array(part.indices)))
      .setMaterial(material);
    scene.addChild(
      document.createNode(name).setMesh(document.createMesh().addPrimitive(primitive)),
    );
  }
  return (await gltfIO()).writeBinary(document);
}

const rigid = {
  id: 'electric.test',
  file: 'test.glb',
  kind: 'object',
  name: 'Test',
  collision: { radius: 0.1, height: 0.5 },
  provenance: { tool: 'a test', licence: 'ours' },
  nodes: [
    { name: 'base', pivot: [1, 0, 2], parts: ['foot'] },
    { name: 'arm', parent: 'base', pivot: [1, 0.2, 2], parts: ['upper'] },
    { name: 'tip', parent: 'arm', pivot: [1, 0.4, 1.9], parts: [] },
  ],
};

test('a rigid recipe keeps its named nodes with their pivots, on the floor over the root', async () => {
  const source = await namedBoxes([
    ['foot', [0.9, 0.1, 1.9], [1.1, 0.2, 2.1]],
    ['upper', [0.95, 0.2, 1.9], [1.05, 0.5, 2.1]],
  ]);
  const { glb, row } = await buildRigidModel({ recipe: rigid, source });
  assert.deepEqual(limitIssues(row), []);
  assert.equal(row.texture, undefined);
  assert.deepEqual(row.poses.rest, { triangles: 24, size: [0.2, 0.4, 0.2] });
  assert.deepEqual(row.nodes, {
    base: { pivot: [0, -0.1, 0] },
    arm: { parent: 'base', pivot: [0, 0.1, 0] },
    tip: { parent: 'arm', pivot: [0, 0.3, -0.1] },
  });
  assert.deepEqual(row.materials, ['paint']);
  assert.ok(!row.extensions.includes('EXT_texture_webp'));

  const document = await (await gltfIO()).readBinary(glb);
  const root = document.getRoot();
  assert.equal(root.listTextures().length, 0);
  const nodes = Object.fromEntries(root.listNodes().map((node) => [node.getName(), node]));
  assert.deepEqual(Object.keys(nodes).sort(), ['arm', 'arm-mesh', 'base', 'base-mesh', 'tip']);
  assert.equal(nodes.tip.getParentNode(), nodes.arm);
  assert.equal(nodes['arm-mesh'].getParentNode(), nodes.arm);
  const rest = rigidVertices(document);
  assert.ok(Math.abs(Math.min(...rest.positions.map((p) => p[1]))) < 1e-4, 'on the floor');
  const world = turnedWorlds({ arm: ['y', 180] });
  const tip = world(nodes.tip).slice(12, 15);
  [0, 0.3, 0.1].forEach((value, axis) => assert.ok(Math.abs(tip[axis] - value) < 1e-6));
  assert.deepEqual(world(nodes['base-mesh']), turnedWorlds()(nodes['base-mesh']));
});

test('a rigid recipe names every part of its source once', async () => {
  const source = await namedBoxes([
    ['foot', [0, 0, 0], [0.1, 0.1, 0.1]],
    ['upper', [0, 0.1, 0], [0.1, 0.2, 0.1]],
    ['spare', [0, 0.3, 0], [0.1, 0.4, 0.1]],
  ]);
  await assert.rejects(
    buildRigidModel({ recipe: rigid, source }),
    /no node .* takes the part spare/,
  );
  const missing = { ...rigid, nodes: [{ ...rigid.nodes[0], parts: ['foot', 'gone'] }] };
  await assert.rejects(buildRigidModel({ recipe: missing, source }), /names the part gone/);
  const orphan = { ...rigid, nodes: [rigid.nodes[0], { ...rigid.nodes[1], parent: 'nowhere' }] };
  await assert.rejects(
    buildRigidModel({
      recipe: {
        ...orphan,
        nodes: [orphan.nodes[0], { ...orphan.nodes[1], parts: ['upper', 'spare'] }],
      },
      source,
    }),
    /parent nowhere/,
  );
});

test('every primitive winds its triangles towards its normals', () => {
  const meshes = {
    lathe: lathe(
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0.5, 1.5],
        [0, 1.5],
      ],
      12,
    ),
    ring: lathe(
      [
        [0.5, 1],
        [0.5, 0],
        [1, 0],
        [1, 1],
        [0.5, 1],
      ],
      12,
    ),
    extrude: extrude(roundedRect(2, 1, 0.3), 0, 0.5),
    roundedBox: roundedBox([2, 1, 1], 0.4, 4),
    movedX: moved(roundedBox([2, 1, 1], 0.2, 2), [1, 2, 3], 'x'),
    movedMinusZ: moved(extrude(roundedRect(1, 1, 0.2), 0, 1), [0, 0, 0], '-z'),
  };
  for (const [name, { positions: P, normals: N, indices: I }] of Object.entries(meshes)) {
    let volume = 0;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t], I[t + 1], I[t + 2]].map((i) => [
        P[i * 3],
        P[i * 3 + 1],
        P[i * 3 + 2],
      ]);
      const u = b.map((value, k) => value - a[k]);
      const w = c.map((value, k) => value - a[k]);
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const along = [I[t], I[t + 1], I[t + 2]].reduce(
        (sum, i) => sum + n[0] * N[i * 3] + n[1] * N[i * 3 + 1] + n[2] * N[i * 3 + 2],
        0,
      );
      assert.ok(Math.hypot(...n) < 1e-12 || along > 0, `${name}: triangle ${t / 3} faces inwards`);
      volume +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) -
          a[1] * (b[0] * c[2] - b[2] * c[0]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6;
    }
    assert.ok(volume > 0, `${name} encloses a positive volume`);
  }
});
