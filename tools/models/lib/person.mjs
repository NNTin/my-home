import { readFileSync } from 'node:fs';
import { Document, Logger } from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import { meshopt, prune, reorder, resample } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { sha256 } from './bake.mjs';
import { compose, invertAffine, multiplyQuaternions as mulQ } from './mat.mjs';
import { limitIssues, limitsFor } from './limits.mjs';
import {
  aroundAxis,
  forward,
  HOUSE_RIG,
  readClip,
  retargetPose,
  sampleClip,
  skeletonOf,
} from './humanoid.mjs';
import { goggleParts } from './goggles.mjs';
import {
  lieDownClip,
  nodClip,
  readClip as readingClip,
  typeClip,
  waveClip,
} from './desk-motion.mjs';
import { paletteImage, PALETTE_PIXELS, regionOfJoint } from './palette.mjs';
import {
  assemble,
  dominant,
  headMeasures,
  readPart,
  skinner,
  smoothNormals,
  triangleRegions,
  weldAndSimplify,
} from './person-mesh.mjs';

export { PERSON_REGIONS, paletteImage, paletteUv, regionOfJoint } from './palette.mjs';
export { fitSpeed, stanceOf } from './person-mesh.mjs';

const FLIP = aroundAxis([0, 1, 0], Math.PI);

function skeletonFromNodes(nodes, names, rootRotation) {
  const byName = new Map(nodes.map((node) => [node.getName(), node]));
  const joints = names.map((name) => {
    const node = byName.get(name);
    if (!node) throw new Error(`the source has no joint ${name}`);
    const parentName = node.getParentNode()?.getName();
    const parent = names.indexOf(parentName);
    return {
      name,
      parent,
      rotation: parent < 0 && rootRotation ? rootRotation(node.getRotation()) : node.getRotation(),
      translation: node.getTranslation(),
    };
  });
  joints.forEach((joint, i) => {
    if (joint.parent >= i) throw new Error(`the joint ${joint.name} comes before its parent`);
  });
  return skeletonOf(joints);
}

function topological(skin) {
  const joints = skin.listJoints();
  const set = new Set(joints);
  const depth = (node) => {
    let d = 0;
    for (let at = node.getParentNode(); at && set.has(at); at = at.getParentNode()) d++;
    return d;
  };
  return [...joints].sort((a, b) => depth(a) - depth(b)).map((node) => node.getName());
}

function addAnimation(document, buffer, clip, jointNodes) {
  const animation = document.createAnimation(clip.name);
  const times = new Float32Array(clip.frames.map(({ t }) => t));
  const input = document.createAccessor().setType('SCALAR').setArray(times).setBuffer(buffer);
  const channel = (joint, path, values) => {
    const sampler = document
      .createAnimationSampler()
      .setInterpolation('LINEAR')
      .setInput(input)
      .setOutput(
        document
          .createAccessor()
          .setType(path === 'rotation' ? 'VEC4' : 'VEC3')
          .setArray(new Float32Array(values))
          .setBuffer(buffer),
      );
    animation
      .addSampler(sampler)
      .addChannel(
        document
          .createAnimationChannel()
          .setTargetNode(jointNodes.get(joint))
          .setTargetPath(path)
          .setSampler(sampler),
      );
  };
  for (const name of HOUSE_RIG.slice(1)) {
    const values = [];
    let previous;
    for (const { pose } of clip.frames) {
      let q = pose[name]?.rotation;
      if (!q) throw new Error(`the clip ${clip.name} has no rotation for ${name}`);
      if (previous && q.reduce((sum, value, i) => sum + value * previous[i], 0) < 0)
        q = q.map((value) => -value);
      values.push(...q);
      previous = q;
    }
    channel(name, 'rotation', values);
  }
  channel(
    'pelvis',
    'translation',
    clip.frames.flatMap(({ pose }) => pose.pelvis.translation),
  );
}

const UAL_LOOP = /_Loop$/;

export async function buildPerson({ recipe, source, clipsPath, io }) {
  if (!clipsPath) throw new Error(`${recipe.id} needs the clip source: ${recipe.clips.file}`);
  const clipsSource = readFileSync(clipsPath);
  for (const [bytes, wanted, what] of [
    [source, recipe.source.sha256, 'source'],
    [clipsSource, recipe.clips.sha256, 'clip source'],
  ])
    if (sha256(bytes) !== wanted) throw new Error(`the ${what} is not the file the recipe names`);
  const quiet = new Logger(Logger.Verbosity.WARN);
  const ubc = await io.readBinary(source);
  const ual = await io.readBinary(clipsSource);
  ubc.setLogger(quiet);
  ual.setLogger(quiet);
  const ubcNodes = ubc.getRoot().listNodes();
  const meshNode = (name) => {
    const node = ubcNodes.find((candidate) => candidate.getName() === name && candidate.getMesh());
    if (!node) throw new Error(`the source has no mesh ${name}`);
    return node;
  };
  const bodyNode = meshNode(recipe.source.meshes.body);
  const jointNames = new Set(
    bodyNode
      .getSkin()
      .listJoints()
      .map((joint) => joint.getName()),
  );
  const parentOf = (name) => {
    const parent = ubcNodes
      .find((node) => node.getName() === name)
      ?.getParentNode()
      ?.getName();
    return jointNames.has(parent) ? parent : undefined;
  };
  const target = skeletonFromNodes(ubcNodes, HOUSE_RIG);
  const rig = skeletonFromNodes(ubcNodes, HOUSE_RIG, (rotation) => mulQ(FLIP, rotation));
  const ualSkin = ual.getRoot().listSkins()[0];
  const sourceRig = skeletonFromNodes(ual.getRoot().listNodes(), topological(ualSkin));
  const pelvisScale =
    target.joints[target.index.get('pelvis')].translation[2] /
    sourceRig.joints[sourceRig.index.get('pelvis')].translation[2];

  const body = weldAndSimplify(readPart(bodyNode, parentOf), recipe.triangles.body);
  const hair = weldAndSimplify(
    readPart(meshNode(recipe.source.meshes.hair), parentOf),
    recipe.triangles.hair,
  );
  const eyes = readPart(meshNode(recipe.source.meshes.eyes), parentOf);
  const head = HOUSE_RIG.indexOf('Head');
  const measures = headMeasures(body, hair, eyes);
  const goggles = goggleParts(measures).map(({ region, mesh }) => {
    const count = mesh.positions.length / 3;
    const joints = new Uint8Array(count * 4);
    const weights = new Float32Array(count * 4);
    for (let v = 0; v < count; v++) {
      joints[v * 4] = head;
      weights[v * 4] = 1;
    }
    return {
      positions: Float32Array.from(mesh.positions),
      normals: Float32Array.from(mesh.normals),
      joints,
      weights,
      indices: Uint32Array.from(mesh.indices),
      regions: Array.from({ length: mesh.indices.length / 3 }, () => region),
    };
  });
  body.normals = smoothNormals(body);
  const waist = forward(rig)[rig.index.get('pelvis')].position[1] + recipe.waistAbovePelvis;
  body.regions = triangleRegions(
    body,
    (v) => regionOfJoint(HOUSE_RIG[dominant(body, v)]) ?? 'skin',
  ).map((region, t) => {
    if (region !== 'top' && region !== 'trousers') return region;
    const y =
      [0, 1, 2].reduce((sum, k) => sum + body.positions[body.indices[t * 3 + k] * 3 + 1], 0) / 3;
    return y >= waist ? 'top' : 'trousers';
  });
  hair.normals = smoothNormals(hair);
  hair.regions = Array.from({ length: hair.indices.length / 3 }, () => 'hair');
  const mesh = assemble([body, hair, ...goggles]);

  const clipOf = (name) => {
    const animation = ual
      .getRoot()
      .listAnimations()
      .find((candidate) => candidate.getName() === name);
    if (!animation) throw new Error(`the clip source has no clip ${name}`);
    return readClip(animation);
  };
  const retarget = (clip, t) =>
    retargetPose({ source: sourceRig, target, sourcePose: sampleClip(clip, t), pelvisScale });
  const clips = Object.entries(recipe.clips.from).map(([name, from]) => {
    const clip = clipOf(from);
    return {
      name,
      from,
      loop: UAL_LOOP.test(from),
      seconds: Math.round(clip.duration * 1000) / 1000,
      frames: clip.times.map((t) => ({ t, pose: retarget(clip, t) })),
    };
  });
  const standing = retarget(clipOf(recipe.clips.standing), 0);
  const seated = retarget(clipOf(recipe.clips.seated), 0);
  const skinBody = skinner(rig, body);
  const hips = new Set(['pelvis', 'thigh_l', 'thigh_r'].map((name) => HOUSE_RIG.indexOf(name)));
  const lowest = (points) => Math.min(...points.map((p) => p[1]));
  const seatMetres =
    Math.round(lowest(skinBody(seated, (v) => hips.has(dominant(body, v)))) * 1000) / 1000;
  const lowestY = (pose) => lowest(skinBody(pose));
  const ours = [
    typeClip({ skeleton: rig, seated, seatMetres }),
    readingClip({ skeleton: rig, seated }),
    nodClip({ skeleton: rig, seated }),
    lieDownClip({ skeleton: rig, standing, seated, seatMetres, lowestY }),
    waveClip({ skeleton: rig, standing }),
  ].map((clip) => ({ ...clip, from: 'ours' }));
  const all = [...clips, ...ours];
  const seatedClips = new Set(recipe.clips.seatedClips);

  const document = new Document().setLogger(quiet);
  const buffer = document.createBuffer();
  const scene = document.createScene('model');
  document.createExtension(EXTTextureWebP).setRequired(true);
  const palette = await paletteImage(recipe.palette);
  const material = document
    .createMaterial(recipe.id)
    .setRoughnessFactor(1)
    .setMetallicFactor(0)
    .setBaseColorTexture(
      document.createTexture(recipe.id).setImage(new Uint8Array(palette)).setMimeType('image/webp'),
    );
  const accessor = (type, array) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(mesh.positions)))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(mesh.normals)))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(mesh.uvs)))
    .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(mesh.joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', new Float32Array(mesh.weights)))
    .setIndices(accessor('SCALAR', new Uint32Array(mesh.indices)))
    .setMaterial(material);
  const node = document
    .createNode('pose_stand')
    .setMesh(document.createMesh('stand').addPrimitive(primitive));
  scene.addChild(node);
  const jointNodes = new Map();
  const restWorlds = forward(rig);
  const inverse = new Float32Array(rig.joints.length * 16);
  rig.joints.forEach((joint, i) => {
    const made = document
      .createNode(`rig_stand_${joint.name}`)
      .setTranslation(joint.translation)
      .setRotation(joint.rotation);
    jointNodes.set(joint.name, made);
    if (joint.parent < 0) scene.addChild(made);
    else jointNodes.get(rig.joints[joint.parent].name).addChild(made);
    inverse.set(
      invertAffine(compose(restWorlds[i].position, restWorlds[i].rotation, [1, 1, 1])),
      i * 16,
    );
  });
  const skin = document
    .createSkin('rig_stand')
    .setSkeleton(jointNodes.get('root'))
    .setInverseBindMatrices(accessor('MAT4', inverse));
  for (const joint of rig.joints) skin.addJoint(jointNodes.get(joint.name));
  node.setSkin(skin);

  const row = {
    file: recipe.file,
    kind: recipe.kind,
    name: recipe.name,
    poses: {},
    clips: {},
    states: recipe.states,
    collision: recipe.collision,
    texture: { width: PALETTE_PIXELS, height: PALETTE_PIXELS, mimeType: 'image/webp' },
    joints: rig.joints.length,
    provenance: {
      ...recipe.provenance,
      sourceSha256: sha256(source),
      clipSourceSha256: sha256(clipsSource),
    },
  };
  for (const clip of all) {
    addAnimation(document, buffer, clip, jointNodes);
    row.clips[clip.name] = {
      pose: 'stand',
      loop: clip.loop,
      seconds: clip.seconds,
      from: clip.from,
      ...(clip.name === 'walk' && {
        strideMetres: Math.round(recipe.clips.walkStrideMetres * pelvisScale * 1000) / 1000,
      }),
      ...(seatedClips.has(clip.name) && { seatMetres }),
      ...(clip.seatMetres !== undefined && { seatMetres: clip.seatMetres }),
      ...(clip.keyboardMetres !== undefined && {
        keyboardMetres: Math.round(clip.keyboardMetres * 1000) / 1000,
      }),
    };
  }
  const positions = mesh.positions;
  const axis = (k) => positions.filter((_, i) => i % 3 === k);
  const size = [0, 1, 2].map(
    (k) => Math.round((Math.max(...axis(k)) - Math.min(...axis(k))) * 1000) / 1000,
  );
  row.poses.stand = { triangles: mesh.indices.length / 3, size };
  await document.transform(
    resample({ tolerance: 1e-4 }),
    prune(),
    reorder({ encoder: MeshoptEncoder }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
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
  return { glb, row, measures };
}
