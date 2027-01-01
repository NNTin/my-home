import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import sharp from 'sharp';
import { ASSETS, gltfIO, readManifest, RECIPES } from './build.mjs';
import { posedVertices } from './preview.mjs';
import { CHAIR_SEAT, DAYBED, DESK, KEYBOARD_ABOVE_DESK } from './lib/desk-motion.mjs';
import { goggleParts } from './lib/goggles.mjs';
import {
  aroundAxis,
  forward,
  HOUSE_RIG,
  keptJointOf,
  reach,
  retargetPose,
  skeletonOf,
} from './lib/humanoid.mjs';
import { multiplyQuaternions } from './lib/mat.mjs';
import {
  fitSpeed,
  paletteImage,
  paletteUv,
  PERSON_REGIONS,
  regionOfJoint,
  stanceOf,
} from './lib/person.mjs';

const close = (a, b, tolerance, what) =>
  assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a} is not within ${tolerance} of ${b}`);

test('the house rig keeps 27 joints and merges each finger chain into one finger and the thumb', () => {
  assert.equal(HOUSE_RIG.length, 27);
  const parents = { ball_leaf_l: 'ball_l', ball_l: 'foot_l', index_04_leaf_r: 'index_03_r' };
  const parentOf = (name) => parents[name];
  assert.equal(keptJointOf('pinky_03_l', parentOf), 'index_01_l');
  assert.equal(keptJointOf('middle_04_leaf_r', parentOf), 'index_01_r');
  assert.equal(keptJointOf('thumb_03_r', parentOf), 'thumb_01_r');
  assert.equal(keptJointOf('ball_leaf_l', parentOf), 'ball_l');
  assert.equal(keptJointOf('Head', parentOf), 'Head');
  assert.throws(() => keptJointOf('tail_01', () => undefined), /no kept ancestor/);
});

test('every joint of the house rig paints a region, and each region has its own palette cell', async () => {
  for (const name of HOUSE_RIG.slice(1)) assert.ok(regionOfJoint(name), name);
  const cells = new Set(PERSON_REGIONS.map((region) => paletteUv(region).join()));
  assert.equal(cells.size, PERSON_REGIONS.length);
  const palette = Object.fromEntries(
    PERSON_REGIONS.map((region, i) => [
      region,
      `#${(i * 20 + 10).toString(16).padStart(2, '0')}4080`,
    ]),
  );
  const image = await paletteImage(palette);
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  for (const region of PERSON_REGIONS) {
    const [u, v] = paletteUv(region);
    const at =
      (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * info.channels;
    assert.equal(data[at], parseInt(palette[region].slice(1, 3), 16), region);
  }
  await assert.rejects(paletteImage({ ...palette, lens: 'black' }), /no colour for lens/);
});

const arm = skeletonOf([
  { name: 'root', parent: -1, rotation: [0, 0, 0, 1], translation: [0, 0, 0] },
  { name: 'upper', parent: 0, rotation: [0, 0, 0, 1], translation: [0, 1.4, 0] },
  { name: 'lower', parent: 1, rotation: [0, 0, 0, 1], translation: [0.3, 0, 0] },
  { name: 'hand', parent: 2, rotation: [0, 0, 0, 1], translation: [0.25, 0, 0] },
]);

test('the two-bone reach puts the hand on a target it can reach, the elbow towards the pole', () => {
  const target = [0.2, 1.1, -0.3];
  const pose = reach(arm, {}, ['upper', 'lower', 'hand'], target, [0, -1, 1]);
  const worlds = forward(arm, pose);
  worlds[3].position.forEach((value, i) => close(value, target[i], 1e-6, `hand axis ${i}`));
  assert.ok(worlds[2].position[2] > -0.15, 'the elbow bends towards +z, the pole');
  const far = reach(arm, {}, ['upper', 'lower', 'hand'], [3, 1.4, 0], [0, -1, 0]);
  close(forward(arm, far)[3].position[0], 0.55, 1e-3, 'an arm stretched to a target out of reach');
});

test('a retargeted pose moves each joint from its own rest as the source joint moved from its rest', () => {
  const source = skeletonOf([
    { name: 'root', parent: -1, rotation: [0, 0, 0, 1], translation: [0, 0, 0] },
    { name: 'pelvis', parent: 0, rotation: [0, 0, 0, 1], translation: [0, 0, 1] },
    { name: 'thigh', parent: 1, rotation: aroundAxis([1, 0, 0], 0.2), translation: [0, -0.1, 0] },
  ]);
  const target = skeletonOf([
    { name: 'root', parent: -1, rotation: [0, 0, 0, 1], translation: [0, 0, 0] },
    { name: 'pelvis', parent: 0, rotation: [0, 0, 0, 1], translation: [0, 0, 0.9] },
    { name: 'thigh', parent: 1, rotation: aroundAxis([1, 0, 0], 0.3), translation: [0, -0.1, 0] },
  ]);
  const still = retargetPose({ source, target, sourcePose: {}, pelvisScale: 0.9 });
  still.thigh.rotation.forEach((value, i) =>
    close(value, target.joints[2].rotation[i], 1e-9, 'rest stays rest'),
  );
  close(still.pelvis.translation[2], 0.9, 1e-9, 'the pelvis scaled to the body');
  const kick = aroundAxis([1, 0, 0], 0.5);
  const moved = retargetPose({
    source,
    target,
    sourcePose: { thigh: { rotation: multiplyQuaternions(kick, source.joints[2].rotation) } },
    pelvisScale: 0.9,
  });
  const wanted = multiplyQuaternions(kick, target.joints[2].rotation);
  moved.thigh.rotation.forEach((value, i) => close(value, wanted[i], 1e-9, 'the same turn'));
});

test('the goggles wind towards their normals and sit in front of the eyes', () => {
  const measures = {
    eyeY: 1.6,
    faceZ: -0.09,
    halfWidth: 0.08,
    headCentreZ: 0,
    headHalfDepth: 0.1,
    topY: 1.74,
  };
  const parts = goggleParts(measures);
  assert.deepEqual([...new Set(parts.map((part) => part.region))].sort(), [
    'accent',
    'lens',
    'shell',
    'strap',
  ]);
  let triangles = 0;
  for (const { mesh } of parts) {
    const { positions, normals, indices } = mesh;
    const at = (v) => [0, 1, 2].map((k) => positions[v * 3 + k]);
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map(at);
      const [u, w] = [b.map((x, i) => x - a[i]), c.map((x, i) => x - a[i])];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      const normal = [0, 1, 2].map((k) => normals[indices[t] * 3 + k]);
      if (Math.hypot(...n) > 1e-12)
        assert.ok(n[0] * normal[0] + n[1] * normal[1] + n[2] * normal[2] > 0, 'outward');
    }
    triangles += indices.length / 3;
  }
  assert.ok(triangles <= 300, `${triangles} triangles of goggles`);
  const lights = parts.filter((part) => part.region === 'accent');
  for (const { mesh } of lights)
    for (let i = 2; i < mesh.positions.length; i += 3)
      assert.ok(mesh.positions[i] < measures.faceZ);
});

const row = readManifest()['person.ada'];
const recipe = JSON.parse(readFileSync(path.join(RECIPES, 'person.ada.json'), 'utf8'));
const document = await (await gltfIO()).readBinary(readFileSync(path.join(ASSETS, row.file)));
const regionOf = (uv) => PERSON_REGIONS[Math.floor(uv[1] * 4) * 4 + Math.floor(uv[0] * 4)];
const posed = (clip, seconds) => {
  const { positions, uvs } = posedVertices(document, 'stand', clip, seconds);
  return positions.map((p, i) => ({ p, region: regionOf(uvs[i]) }));
};
const lowest = (points) => Math.min(...points.map(({ p }) => p[1]));

test('Ada is made of CC0 sources only, named with their URL, version and checksums', () => {
  assert.equal(row.kind, 'person');
  assert.equal(row.provenance.licence, 'CC0 1.0');
  assert.equal(row.provenance.sources.length, 2);
  for (const source of row.provenance.sources) {
    assert.equal(source.licence, 'CC0 1.0');
    assert.match(source.url, /^https:\/\/quaternius\.itch\.io\//);
    assert.match(source.zipSha256, /^[0-9a-f]{64}$/);
    assert.ok(source.version && source.file);
  }
  assert.equal(row.provenance.sourceSha256, recipe.source.sha256);
  assert.equal(row.provenance.clipSourceSha256, recipe.clips.sha256);
});

test('Ada has one material, one lossless palette image and the 27 joints of the house rig', async () => {
  const root = document.getRoot();
  assert.equal(root.listMaterials().length, 1);
  assert.equal(root.listMeshes().length, 1);
  assert.equal(root.listMeshes()[0].listPrimitives().length, 1);
  const [texture] = root.listTextures();
  assert.equal(root.listTextures().length, 1);
  assert.equal(texture.getMimeType(), 'image/webp');
  const { data, info } = await sharp(Buffer.from(texture.getImage()))
    .raw()
    .toBuffer({ resolveWithObject: true });
  for (const region of PERSON_REGIONS) {
    const [u, v] = paletteUv(region);
    const at =
      (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * info.channels;
    const hex = `#${[0, 1, 2].map((k) => data[at + k].toString(16).padStart(2, '0')).join('')}`;
    assert.equal(hex, recipe.palette[region], region);
  }
  assert.deepEqual(
    root
      .listSkins()[0]
      .listJoints()
      .map((joint) => joint.getName()),
    HOUSE_RIG.map((name) => `rig_stand_${name}`),
  );
});

test('Ada stands on her feet over her pivot, facing -z with the goggles in front', () => {
  const rest = posed(undefined, 0);
  close(lowest(rest), 0, 5e-3, 'the soles on the floor');
  const shoes = rest.filter(({ region }) => region === 'shoes');
  for (const axis of [0, 2])
    close(
      shoes.reduce((sum, { p }) => sum + p[axis], 0) / shoes.length,
      0,
      0.03,
      `feet on axis ${axis}`,
    );
  const lens = rest.filter(({ region }) => region === 'lens');
  const skin = rest.filter(({ region, p }) => region === 'skin' && p[1] > 1.5);
  assert.ok(Math.max(...lens.map(({ p }) => p[2])) < Math.min(...skin.map(({ p }) => p[2])) + 0.05);
  assert.ok(Math.min(...lens.map(({ p }) => p[2])) < Math.min(...skin.map(({ p }) => p[2])));
});

test('Ada keeps her feet on the floor while standing, and her walk plants each foot', () => {
  for (const t of [0, 0.8, 1.6, 2.4]) close(lowest(posed('idle', t)), 0, 0.01, `idle at ${t}`);
  const { seconds, strideMetres } = row.clips.walk;
  const speed = strideMetres / seconds;
  const samples = Array.from({ length: 97 }, (_, i) => {
    const t = (i / 96) * seconds;
    const points = posed('walk', t);
    return {
      t,
      low: lowest(points.filter(({ region }) => region === 'shoes')),
      feet: [-1, 1].map((side) => {
        const foot = points.filter(
          ({ region, p }) => region === 'shoes' && Math.sign(p[0]) === side,
        );
        return {
          y: Math.min(...foot.map(({ p }) => p[1])),
          z: foot.reduce((sum, { p }) => sum + p[2], 0) / foot.length,
        };
      }),
    };
  });
  for (const { low, t } of samples) close(low, 0, 0.02, `a foot on the floor at ${t}`);
  for (const side of [0, 1]) {
    const stance = stanceOf(samples, seconds, (sample) => sample.feet[side].y);
    assert.ok(stance.length >= 30, `foot ${side} is planted for ${stance.length} of 97 samples`);
    const track = stance.map(({ t, feet }) => [t, feet[side].z]);
    close(
      fitSpeed(track) * seconds,
      strideMetres,
      strideMetres * 0.06,
      `the stride of foot ${side}`,
    );
    const [mt, mz] = [0, 1].map((k) => track.reduce((sum, p) => sum + p[k], 0) / track.length);
    const stray = Math.max(...track.map(([t, z]) => Math.abs(z - mz - speed * (t - mt))));
    assert.ok(stray < 0.05, `foot ${side} strays ${stray} m from the ground it stands on`);
  }
});

test('Ada sits on a seat of her seat height, types at the desk and lies on the daybed', () => {
  const { seatMetres } = row.clips['sit-idle'];
  const hips = posed('sit-idle', 0).filter(({ region, p }) => region === 'trousers' && p[2] > 0.1);
  close(lowest(hips), seatMetres, 0.01, 'the seated hips');
  for (const clip of ['sit-down', 'stand-up', 'meet', 'type', 'read', 'nod'])
    assert.equal(row.clips[clip].seatMetres, seatMetres, clip);
  const { keyboardMetres } = row.clips.type;
  close(keyboardMetres + (CHAIR_SEAT - seatMetres), DESK + KEYBOARD_ABOVE_DESK, 0.005, 'the keys');
  for (const t of [0, 0.4]) {
    const palms = posed('type', t).filter(
      ({ region, p }) => region === 'skin' && p[1] < 1.1 && p[2] < -0.15,
    );
    assert.ok(palms.length > 20, 'both hands are forward');
    close(lowest(palms), keyboardMetres, 0.02, `the hands at ${t}`);
  }
  const lying = posed('lie-down', row.clips['lie-down'].seconds);
  close(lowest(lying), DAYBED, 0.01, 'the back on the daybed');
  const ys = lying.map(({ p }) => p[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) < 0.45, 'lying flat');
});

test('Ada’s loops join at their ends and her one-off clips start and end where the next one begins', () => {
  const distance = (a, b) =>
    Math.max(...a.map(({ p }, i) => Math.hypot(...p.map((value, k) => value - b[i].p[k]))));
  for (const [name, clip] of Object.entries(row.clips))
    if (clip.loop) assert.ok(distance(posed(name, 0), posed(name, clip.seconds)) < 0.005, name);
  const standing = posed('idle', 0);
  const seated = posed('sit-idle', 0);
  assert.ok(distance(posed('wave', 0), standing) < 0.005, 'the wave starts standing');
  assert.ok(distance(posed('wave', row.clips.wave.seconds), standing) < 0.005, 'and ends so');
  assert.ok(distance(posed('lie-down', 0), standing) < 0.005, 'lying down starts standing');
  assert.ok(
    distance(posed('sit-down', row.clips['sit-down'].seconds), seated) < 0.03,
    'sitting down',
  );
  assert.ok(distance(posed('stand-up', 0), seated) < 0.03, 'standing up');
});

test('the goggles keep a person under the triangle budget after the body and hair are simplified', () => {
  assert.ok(row.poses.stand.triangles <= 5000);
  assert.ok(recipe.triangles.body + recipe.triangles.hair + 300 <= 5000);
});
