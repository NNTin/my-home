import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { gltfIO } from './build.mjs';
import {
  axisAngle,
  compose,
  multiply,
  nlerp,
  transformDirection,
  transformPoint,
} from './lib/mat.mjs';

const VIEWS = {
  side: [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
  front: [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ],
  top: [
    [0, 0, -1],
    [-1, 0, 0],
    [0, 1, 0],
  ],
  quarter: quarter([0.6, 0.35, -0.7]),
};
const CAT_FRAME = { span: 0.62, centre: [0, 0.19, 0] };
const LIGHT = normalize([0.4, 0.8, -0.45]);
const BACKGROUND = 245;

function normalize(v) {
  const length = Math.hypot(...v) || 1;
  return v.map((value) => value / length);
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function quarter(towards) {
  const forward = normalize(towards);
  const right = normalize(cross([0, 1, 0], forward));
  return [right, cross(forward, right), forward];
}

function sampleTrack(sampler, seconds) {
  const times = sampler.getInput().getArray();
  const output = sampler.getOutput();
  const last = times.length - 1;
  let key = 0;
  while (key < last - 1 && times[key + 1] <= seconds) key++;
  const span = times[key + 1] - times[key];
  const t = span > 0 ? Math.min(1, Math.max(0, (seconds - times[key]) / span)) : 0;
  const [a, b] = [output.getElement(key, []), output.getElement(key + 1, [])];
  return a.length === 4 ? nlerp(a, b, t) : a.map((value, i) => value * (1 - t) + b[i] * t);
}

export function posedVertices(document, poseName, clipName, seconds) {
  const root = document.getRoot();
  const moved = new Map();
  const animation = root.listAnimations().find((clip) => clip.getName() === clipName);
  for (const channel of animation?.listChannels() ?? []) {
    const node = channel.getTargetNode();
    moved.set(node, {
      ...moved.get(node),
      [channel.getTargetPath()]: sampleTrack(channel.getSampler(), seconds),
    });
  }
  const worlds = new Map();
  const world = (node) => {
    if (worlds.has(node)) return worlds.get(node);
    const change = moved.get(node) ?? {};
    const local = compose(
      change.translation ?? node.getTranslation(),
      change.rotation ?? node.getRotation(),
      change.scale ?? node.getScale(),
    );
    const parent = node.getParentNode();
    const matrix = parent ? multiply(world(parent), local) : local;
    worlds.set(node, matrix);
    return matrix;
  };
  const node = root.listNodes().find((candidate) => candidate.getName() === `pose_${poseName}`);
  if (!node) throw new Error(`no pose ${poseName}`);
  const primitive = node.getMesh().listPrimitives()[0];
  const skin = node.getSkin();
  const inverse = skin?.getInverseBindMatrices();
  const matrices = skin
    ? skin.listJoints().map((joint, i) => multiply(world(joint), inverse.getElement(i, [])))
    : [world(node)];
  const [P, N, U] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((name) =>
    primitive.getAttribute(name),
  );
  const [J, W] = [primitive.getAttribute('JOINTS_0'), primitive.getAttribute('WEIGHTS_0')];
  const positions = [];
  const normals = [];
  const uvs = [];
  for (let v = 0; v < P.getCount(); v++) {
    const [p, n] = [P.getElement(v, []), N.getElement(v, [])];
    const joints = skin ? J.getElement(v, []) : [0];
    const weights = skin ? W.getElement(v, []) : [1];
    const at = [0, 0, 0];
    const facing = [0, 0, 0];
    joints.forEach((joint, i) => {
      if (!weights[i]) return;
      const [tp, tn] = [transformPoint(matrices[joint], p), transformDirection(matrices[joint], n)];
      for (let axis = 0; axis < 3; axis++) {
        at[axis] += weights[i] * tp[axis];
        facing[axis] += weights[i] * tn[axis];
      }
    });
    positions.push(at);
    normals.push(normalize(facing));
    uvs.push(U.getElement(v, []));
  }
  return { positions, normals, uvs, indices: primitive.getIndices().getArray() };
}

export function turnedWorlds(turns = {}) {
  const worlds = new Map();
  const world = (node) => {
    if (worlds.has(node)) return worlds.get(node);
    const turn = turns[node.getName()];
    const rotation = turn ? axisAngle(turn[0], (turn[1] * Math.PI) / 180) : node.getRotation();
    const local = compose(node.getTranslation(), rotation, node.getScale());
    const parent = node.getParentNode();
    const matrix = parent ? multiply(world(parent), local) : local;
    worlds.set(node, matrix);
    return matrix;
  };
  return world;
}

export function rigidVertices(document, turns = {}) {
  const root = document.getRoot();
  const materials = root.listMaterials();
  const world = turnedWorlds(turns);
  const out = { positions: [], normals: [], uvs: [], indices: [] };
  for (const node of root.listNodes()) {
    for (const primitive of node.getMesh()?.listPrimitives() ?? []) {
      const matrix = world(node);
      const start = out.positions.length;
      const uv = [(materials.indexOf(primitive.getMaterial()) + 0.5) / materials.length, 0.5];
      const [P, N] = [primitive.getAttribute('POSITION'), primitive.getAttribute('NORMAL')];
      for (let v = 0; v < P.getCount(); v++) {
        out.positions.push(transformPoint(matrix, P.getElement(v, [])));
        out.normals.push(normalize(transformDirection(matrix, N.getElement(v, []))));
        out.uvs.push(uv);
      }
      for (const index of primitive.getIndices().getArray()) out.indices.push(start + index);
    }
  }
  const palette = Buffer.alloc(materials.length * 3);
  materials.forEach((material, i) => {
    const colour = material.getBaseColorFactor().slice(0, 3);
    const glow = material.getEmissiveFactor();
    palette.set(
      colour.map((value, k) => Math.min(255, Math.round(255 * (value + glow[k])))),
      i * 3,
    );
  });
  return { ...out, palette: { data: palette, width: materials.length, height: 1 } };
}

function draw(image, width, tile, column, row, mesh, texture, [right, up, forward], frame) {
  const depth = new Float32Array(tile * tile).fill(-Infinity);
  const scale = tile / frame.span;
  const projected = mesh.positions.map((p) => {
    const q = p.map((value, axis) => value - frame.centre[axis]);
    return [tile / 2 + dot(q, right) * scale, tile / 2 - dot(q, up) * scale, dot(q, forward)];
  });
  const { indices, uvs, normals } = mesh;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]];
    const [A, B, C] = [projected[a], projected[b], projected[c]];
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (area === 0) continue;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
    const x1 = Math.min(tile - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
    const y1 = Math.min(tile - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const w0 = ((B[0] - x) * (C[1] - y) - (B[1] - y) * (C[0] - x)) / area;
        const w1 = ((C[0] - x) * (A[1] - y) - (C[1] - y) * (A[0] - x)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-4 || w1 < -1e-4 || w2 < -1e-4) continue;
        const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
        if (z <= depth[y * tile + x]) continue;
        depth[y * tile + x] = z;
        const u = w0 * uvs[a][0] + w1 * uvs[b][0] + w2 * uvs[c][0];
        const v = w0 * uvs[a][1] + w1 * uvs[b][1] + w2 * uvs[c][1];
        const tx = Math.min(texture.width - 1, Math.max(0, Math.floor(u * texture.width)));
        const ty = Math.min(texture.height - 1, Math.max(0, Math.floor(v * texture.height)));
        const normal = normalize(
          [0, 1, 2].map((i) => w0 * normals[a][i] + w1 * normals[b][i] + w2 * normals[c][i]),
        );
        const shade = 0.5 + 0.5 * Math.max(0, dot(normal, LIGHT));
        const to = ((row * tile + y) * width + column * tile + x) * 3;
        const from = (ty * texture.width + tx) * 3;
        for (let i = 0; i < 3; i++)
          image[to + i] = Math.min(255, texture.data[from + i] * shade * 1.15);
      }
  }
}

async function atlas(document) {
  const source = document.getRoot().listTextures()[0];
  if (!source) return undefined;
  const decoded = sharp(Buffer.from(source.getImage())).removeAlpha();
  const { width, height } = await decoded.metadata();
  return { data: await decoded.raw().toBuffer(), width, height };
}

export async function renderSheet(document, rows, tile, frame = CAT_FRAME) {
  const texture = await atlas(document);
  const columns = Math.max(...rows.map((row) => row.length));
  const width = columns * tile;
  const image = Buffer.alloc(width * rows.length * tile * 3, BACKGROUND);
  rows.forEach((row, r) =>
    row.forEach(({ pose, clip, seconds = 0, turns, view }, c) => {
      const mesh = turns
        ? rigidVertices(document, turns)
        : posedVertices(document, pose, clip, seconds);
      draw(image, width, tile, c, r, mesh, mesh.palette ?? texture, VIEWS[view], frame);
    }),
  );
  return sharp(image, { raw: { width, height: rows.length * tile, channels: 3 } });
}

async function main([file, out, clip]) {
  if (!file || !out) {
    console.error('usage: node tools/models/preview.mjs <model.glb> <out.png> [clip]');
    process.exit(2);
  }
  const document = await (await gltfIO()).readBinary(readFileSync(file));
  const root = document.getRoot();
  let rows;
  let frame;
  const rigid = root.listNodes().some((node) => node.getName() === 'pan');
  if (rigid) {
    const { positions } = rigidVertices(document);
    const height = Math.max(...positions.map((p) => p[1]));
    frame = { span: height * 1.6, centre: [0, height / 2, 0] };
    const views = ['side', 'front', 'top', 'quarter'];
    rows = [{}, { pan: ['y', 90] }, { tilt: ['x', 45] }, { pan: ['y', -60], tilt: ['x', -30] }].map(
      (turns) => views.map((view) => ({ turns, view })),
    );
  } else if (clip) {
    const animation = root.listAnimations().find((candidate) => candidate.getName() === clip);
    const times = animation.listSamplers()[0].getInput().getArray();
    const seconds = times[times.length - 1];
    const node = animation.listChannels()[0].getTargetNode();
    const pose = root
      .listSkins()
      .find((skin) => skin.listJoints().includes(node))
      .listParents()
      .find((parent) => parent.getName?.().startsWith('pose_'))
      .getName()
      .slice('pose_'.length);
    const frames = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i / 8) * seconds);
    rows = ['side', 'quarter', 'front'].map((view) =>
      frames.map((at) => ({ pose, clip, seconds: at, view })),
    );
  } else {
    rows = root
      .listNodes()
      .filter((node) => node.getName().startsWith('pose_'))
      .map((node) =>
        ['side', 'front', 'top', 'quarter'].map((view) => ({
          pose: node.getName().slice('pose_'.length),
          view,
        })),
      );
  }
  if (!rigid) {
    const { positions } = posedVertices(document, rows[0][0].pose, undefined, 0);
    const height = Math.max(...positions.map((p) => p[1]));
    if (height > 1) frame = { span: height * 1.25, centre: [0, height / 2, 0] };
  }
  await (await renderSheet(document, rows, 320, frame)).png().toFile(out);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
