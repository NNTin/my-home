import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions';
import {
  meshopt,
  prune,
  reorder,
  simplifyPrimitive,
  unwrap,
  weld,
  weldPrimitive,
} from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import * as watlas from 'watlas';
import { atlasTexture, paintedAtlas, sha256 } from './lib/bake.mjs';
import { limitIssues, limitsFor } from './lib/limits.mjs';
import { rotationMatrix, transformDirection, transformPoint } from './lib/mat.mjs';
import { bounds, closeEyes, levelPaws, quadrupedJoints, skinWeights } from './lib/rig.mjs';
import { addWhiskers } from './lib/whiskers.mjs';
import { quadrupedClips } from './lib/motion.mjs';
import { addFarNode } from './lib/far.mjs';
import { buildRigidModel } from './lib/rigid.mjs';
import { buildPerson } from './lib/person.mjs';
import { partAt, splitParts, takePart } from './lib/split.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ASSETS = path.join(ROOT, 'apps/web/src/models/assets');
export const RECIPES = path.join(ROOT, 'tools/models/recipes');
const AXES = { x: 0, y: 1, z: 2 };

export async function gltfIO() {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });
}

export function floats(accessor) {
  const size = accessor.getElementSize();
  const count = accessor.getCount();
  const out = new Float32Array(count * size);
  const element = [];
  for (let i = 0; i < count; i++) {
    accessor.getElement(i, element);
    out.set(element, i * size);
  }
  return out;
}

function readSource(document) {
  const found = [];
  const textures = new Set();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const primitive of mesh.listPrimitives()) {
      const texture = primitive.getMaterial()?.getBaseColorTexture();
      if (!texture) throw new Error('a primitive of the source has no base colour texture');
      textures.add(texture);
      found.push({ world: node.getWorldMatrix(), primitive });
    }
  }
  if (textures.size !== 1)
    throw new Error(`the source has ${textures.size} base colour textures; the pipeline takes one`);
  const vertices = found.reduce(
    (n, { primitive }) => n + primitive.getAttribute('POSITION').getCount(),
    0,
  );
  const corners = found.reduce((n, { primitive }) => n + primitive.getIndices().getCount(), 0);
  const all = {
    positions: new Float32Array(vertices * 3),
    normals: new Float32Array(vertices * 3),
    uvs: new Float32Array(vertices * 2),
    indices: new Uint32Array(corners),
    texture: [...textures][0],
  };
  let offset = 0;
  let corner = 0;
  for (const { world, primitive } of found) {
    const positions = floats(primitive.getAttribute('POSITION'));
    const normals = floats(primitive.getAttribute('NORMAL'));
    const count = positions.length / 3;
    for (let v = 0; v < count; v++) {
      all.positions.set(
        transformPoint(world, positions.subarray(v * 3, v * 3 + 3)),
        (offset + v) * 3,
      );
      all.normals.set(
        transformDirection(world, normals.subarray(v * 3, v * 3 + 3)),
        (offset + v) * 3,
      );
    }
    all.uvs.set(floats(primitive.getAttribute('TEXCOORD_0')), offset * 2);
    const indices = primitive.getIndices().getArray();
    for (let i = 0; i < indices.length; i++) all.indices[corner++] = indices[i] + offset;
    offset += count;
  }
  return all;
}

function place(part, pose) {
  const turn = rotationMatrix(pose.turns ?? []);
  const count = part.positions.length / 3;
  for (let v = 0; v < count; v++) {
    part.positions.set(transformPoint(turn, part.positions.subarray(v * 3, v * 3 + 3)), v * 3);
    const normal = transformDirection(turn, part.normals.subarray(v * 3, v * 3 + 3));
    const length = Math.hypot(...normal) || 1;
    part.normals.set(
      normal.map((value) => value / length),
      v * 3,
    );
  }
  const { min, max } = bounds(part.positions);
  const axis = AXES[pose.metres.axis];
  const factor = pose.metres.value / (max[axis] - min[axis]);
  const shift = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (let i = 0; i < part.positions.length; i++)
    part.positions[i] = (part.positions[i] - shift[i % 3]) * factor;
}

function addPose(document, buffer, material, name, part) {
  const accessor = (type, array) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', part.positions))
    .setAttribute('NORMAL', accessor('VEC3', part.normals))
    .setAttribute('TEXCOORD_0', accessor('VEC2', part.uvs))
    .setIndices(accessor('SCALAR', part.indices))
    .setMaterial(material);
  const node = document
    .createNode(`pose_${name}`)
    .setMesh(document.createMesh(name).addPrimitive(primitive));
  document.getRoot().listScenes()[0].addChild(node);
  return { node, primitive };
}

function addSkin(document, buffer, name, { node, primitive }, skeleton, skin) {
  const scene = document.getRoot().listScenes()[0];
  const nodes = skeleton.joints.map((joint) => document.createNode(`${name}_${joint.name}`));
  const inverse = new Float32Array(skeleton.joints.length * 16);
  skeleton.joints.forEach((joint, i) => {
    const parent = skeleton.joints[joint.parent];
    nodes[i].setTranslation(
      joint.position.map((value, axis) => value - (parent?.position[axis] ?? 0)),
    );
    if (parent) nodes[joint.parent].addChild(nodes[i]);
    else scene.addChild(nodes[i]);
    inverse.set(
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...joint.position.map((value) => -value), 1],
      i * 16,
    );
  });
  const made = document
    .createSkin(name)
    .setSkeleton(nodes[0])
    .setInverseBindMatrices(
      document.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer),
    );
  for (const joint of nodes) made.addJoint(joint);
  node.setSkin(made);
  primitive
    .setAttribute(
      'JOINTS_0',
      document.createAccessor().setType('VEC4').setArray(skin.indices).setBuffer(buffer),
    )
    .setAttribute(
      'WEIGHTS_0',
      document.createAccessor().setType('VEC4').setArray(skin.weights).setBuffer(buffer),
    );
  return new Map(skeleton.joints.map((joint, i) => [joint.name, nodes[i]]));
}

function addClip(document, buffer, clip, jointNodes) {
  const animation = document.createAnimation(clip.name);
  for (const track of clip.tracks) {
    const sampler = document
      .createAnimationSampler()
      .setInterpolation('LINEAR')
      .setInput(
        document
          .createAccessor()
          .setType('SCALAR')
          .setArray(new Float32Array(track.times))
          .setBuffer(buffer),
      )
      .setOutput(
        document
          .createAccessor()
          .setType(track.path === 'rotation' ? 'VEC4' : 'VEC3')
          .setArray(new Float32Array(track.values))
          .setBuffer(buffer),
      );
    animation
      .addSampler(sampler)
      .addChannel(
        document
          .createAnimationChannel()
          .setTargetNode(jointNodes.get(track.joint))
          .setTargetPath(track.path)
          .setSampler(sampler),
      );
  }
}

const stillSkeleton = { joints: [{ name: 'root', parent: -1, position: [0, 0, 0] }] };

function stillSkin(positions) {
  const count = positions.length / 3;
  const weights = new Float32Array(count * 4);
  for (let v = 0; v < count; v++) weights[v * 4] = 1;
  return { indices: new Uint8Array(count * 4), weights };
}

export const rounded = (values) => values.map((value) => Math.round(value * 1000) / 1000);

export async function buildModel({ recipe, source, paint }) {
  const io = await gltfIO();
  await watlas.Initialize();
  const input = await io.readBinary(source);
  const quiet = new Logger(Logger.Verbosity.WARN);
  input.setLogger(quiet);
  await input.transform(weld());
  const arrays = readSource(input);
  const { parts, triangleParts } = splitParts(arrays.positions, arrays.indices, recipe.cell);
  const document = new Document().setLogger(quiet);
  const buffer = document.createBuffer();
  document.createScene('model');
  const material = document.createMaterial(recipe.id).setRoughnessFactor(1).setMetallicFactor(0);
  const poses = [];
  for (const pose of recipe.poses) {
    const part = takePart(arrays, triangleParts, partAt(parts, pose.at));
    place(part, pose);
    const made = addPose(document, buffer, material, pose.name, part);
    weldPrimitive(made.primitive);
    const before = made.primitive.getIndices().getCount() / 3;
    if (before > pose.triangles)
      simplifyPrimitive(made.primitive, {
        simplifier: MeshoptSimplifier,
        ratio: pose.triangles / before,
        error: 1,
        lockBorder: false,
      });
    poses.push({ pose, ...made });
  }
  await document.transform(unwrap({ watlas, texcoord: 1, overwrite: true, groupBy: 'scene' }));
  const meshes = poses.map(({ primitive }) => ({
    from: floats(primitive.getAttribute('TEXCOORD_0')),
    to: floats(primitive.getAttribute('TEXCOORD_1')),
    indices: primitive.getIndices().getArray(),
  }));
  const { webp, used } = await atlasTexture(recipe.atlas, meshes, arrays.texture.getImage(), paint);
  document.createExtension(EXTTextureWebP).setRequired(true);
  material.setBaseColorTexture(
    document.createTexture(recipe.id).setImage(new Uint8Array(webp)).setMimeType('image/webp'),
  );
  for (const { primitive } of poses) {
    primitive.setAttribute('TEXCOORD_0', primitive.getAttribute('TEXCOORD_1'));
    primitive.setAttribute('TEXCOORD_1', null);
  }
  await document.transform(prune(), weld());

  const row = {
    file: `${recipe.file}`,
    kind: recipe.kind,
    name: recipe.name,
    poses: {},
    clips: {},
    states: recipe.states,
    collision: recipe.collision,
    texture: { width: recipe.atlas.size, height: recipe.atlas.size, mimeType: 'image/webp' },
    atlasUsed: Math.round(used * 100) / 100,
    joints: 0,
    provenance: { ...recipe.provenance, sourceSha256: sha256(source) },
  };
  for (const { pose, node, primitive } of poses) {
    const positions = floats(primitive.getAttribute('POSITION'));
    if (pose.rig === undefined) {
      addSkin(
        document,
        buffer,
        `rig_${pose.name}`,
        { node, primitive },
        stillSkeleton,
        stillSkin(positions),
      );
      continue;
    }
    const skeleton = quadrupedJoints(pose.rig, positions);
    levelPaws(positions, skeleton);
    primitive.getAttribute('POSITION').setArray(positions);
    if (pose.rig.eyes) {
      const blink = document
        .createAccessor()
        .setType('VEC3')
        .setArray(closeEyes(positions, pose.rig.eyes))
        .setBuffer(buffer);
      primitive.addTarget(document.createPrimitiveTarget('blink').setAttribute('POSITION', blink));
      node.getMesh().setWeights([0]);
    }
    const jointNodes = addSkin(
      document,
      buffer,
      `rig_${pose.name}`,
      { node, primitive },
      skeleton,
      skinWeights(positions, skeleton, primitive.getIndices().getArray()),
    );
    if (pose.rig.muzzle) addWhiskers(primitive, pose.rig.muzzle);
    row.joints = Math.max(row.joints, skeleton.joints.length);
    for (const clip of quadrupedClips(pose.rig, skeleton)) {
      addClip(document, buffer, clip, jointNodes);
      row.clips[clip.name] = {
        pose: pose.name,
        loop: clip.loop,
        seconds: clip.seconds,
        ...(clip.strideMetres !== undefined && { strideMetres: clip.strideMetres }),
      };
    }
  }
  for (const { pose, primitive } of poses) {
    const { min, max } = bounds(primitive.getAttribute('POSITION').getArray());
    row.poses[pose.name] = {
      triangles: primitive.getIndices().getCount() / 3,
      size: rounded(max.map((value, axis) => value - min[axis])),
    };
  }
  row.joints = Math.max(row.joints, 1);
  await document.transform(
    prune(),
    reorder({ encoder: MeshoptEncoder }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  const { posedVertices } = await import('./preview.mjs');
  for (const { pose, node } of poses) {
    if (!pose.far) continue;
    const { positions } = posedVertices(document, pose.name, undefined, 0);
    row.poses[pose.name].far = addFarNode(document, node, positions, pose.far);
  }
  const glb = await io.writeBinary(document);
  row.bytes = glb.length;
  row.sha256 = sha256(glb);
  row.extensions = document
    .getRoot()
    .listExtensionsUsed()
    .map((extension) => extension.extensionName)
    .sort();
  const issues = limitIssues(row, limitsFor(recipe.id));
  if (issues.length) throw new Error(`${recipe.id} is over its limits:\n- ${issues.join('\n- ')}`);
  return { glb, row, parts };
}

export const readManifest = () =>
  existsSync(path.join(ASSETS, 'manifest.json'))
    ? JSON.parse(readFileSync(path.join(ASSETS, 'manifest.json'), 'utf8'))
    : {};

export async function coatRow(recipe, base, bytes) {
  const mesh = readRecipe(path.basename(base.file, '.glb'));
  if (mesh.id !== recipe.base || recipe.kind !== mesh.kind || recipe.atlas.size !== mesh.atlas.size)
    throw new Error('Coat does not match ' + recipe.base);
  await paintedAtlas(recipe.atlas, mesh.atlas.paint.layoutSha256, bytes);
  return {
    base: recipe.base,
    file: recipe.atlas.paint.file,
    kind: recipe.kind,
    name: recipe.name,
    bytes: bytes.length,
    sha256: recipe.atlas.paint.sha256,
    provenance: recipe.provenance,
  };
}

function readRecipe(id) {
  return JSON.parse(readFileSync(path.join(RECIPES, `${id}.json`), 'utf8'));
}

async function main([id, sourcePath, clipsPath]) {
  if (!id || !sourcePath) {
    console.error('usage: node tools/models/build.mjs <recipe> <source.glb|coat.webp> [clips.glb]');
    process.exit(2);
  }
  const recipe = readRecipe(id);
  const manifest = readManifest();
  const source = readFileSync(sourcePath);
  if (recipe.kind === 'person') {
    const { glb, row } = await buildPerson({ recipe, source, clipsPath, io: await gltfIO() });
    writeFileSync(path.join(ASSETS, recipe.file), glb);
    manifest[recipe.id] = row;
  } else if (recipe.base) {
    const row = await coatRow(recipe, manifest[recipe.base], source);
    writeFileSync(path.join(ASSETS, row.file), source);
    manifest[recipe.id] = row;
  } else if (recipe.nodes) {
    const { glb, row } = await buildRigidModel({ recipe, source });
    writeFileSync(path.join(ASSETS, recipe.file), glb);
    manifest[recipe.id] = row;
  } else {
    const paint = recipe.atlas.paint
      ? readFileSync(path.join(path.dirname(sourcePath), recipe.atlas.paint.file))
      : undefined;
    const { glb, row } = await buildModel({ recipe, source, paint });
    writeFileSync(path.join(ASSETS, recipe.file), glb);
    manifest[recipe.id] = row;
  }
  const sorted = Object.fromEntries(
    Object.entries(manifest).sort(([a], [b]) => a.localeCompare(b)),
  );
  writeFileSync(path.join(ASSETS, 'manifest.json'), `${JSON.stringify(sorted, null, 2)}\n`);
  const row = manifest[recipe.id];
  console.log(`${recipe.id}: ${row.bytes} bytes`, row.poses ?? row.file);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
