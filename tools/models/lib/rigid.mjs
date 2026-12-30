import { Document, Logger } from '@gltf-transform/core';
import { meshopt, prune, reorder, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { floats, gltfIO, rounded } from '../build.mjs';
import { sha256 } from './bake.mjs';
import { limitIssues, limitsFor } from './limits.mjs';
import { transformDirection, transformPoint } from './mat.mjs';
import { bounds } from './rig.mjs';

function worldPrimitive(world, primitive) {
  const positions = floats(primitive.getAttribute('POSITION'));
  const normals = floats(primitive.getAttribute('NORMAL'));
  for (let v = 0; v < positions.length; v += 3) {
    positions.set(transformPoint(world, positions.subarray(v, v + 3)), v);
    const normal = transformDirection(world, normals.subarray(v, v + 3));
    const length = Math.hypot(...normal) || 1;
    normals.set(
      normal.map((value) => value / length),
      v,
    );
  }
  return {
    positions,
    normals,
    indices: primitive.getIndices().getArray(),
    material: primitive.getMaterial(),
  };
}

function sourceParts(document) {
  const parts = new Map();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (parts.has(node.getName())) throw new Error(`two parts of the source are ${node.getName()}`);
    const world = node.getWorldMatrix();
    parts.set(
      node.getName(),
      mesh.listPrimitives().map((primitive) => worldPrimitive(world, primitive)),
    );
  }
  return parts;
}

function checkNodes(nodes, parts) {
  const named = nodes.flatMap((node) => node.parts);
  for (const name of named)
    if (!parts.has(name))
      throw new Error(`the recipe names the part ${name}, which the source lacks`);
  if (new Set(named).size !== named.length) throw new Error('the recipe names a part twice');
  for (const name of parts.keys())
    if (!named.includes(name)) throw new Error(`no node of the recipe takes the part ${name}`);
  const [root, ...rest] = nodes;
  if (root.parent !== undefined || rest.some((node) => node.parent === undefined))
    throw new Error('the first node is the root and the only one without a parent');
  nodes.forEach((node, i) => {
    if (node.parent !== undefined && !nodes.slice(0, i).some(({ name }) => name === node.parent))
      throw new Error(
        `${node.name} names the parent ${node.parent}, which comes later or not at all`,
      );
  });
}

function partBounds(parts) {
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const primitives of parts.values())
    for (const { positions } of primitives) {
      const found = bounds(positions);
      min = min.map((value, axis) => Math.min(value, found.min[axis]));
      max = max.map((value, axis) => Math.max(value, found.max[axis]));
    }
  return { min, max };
}

function copyMaterial(document, source) {
  return document
    .createMaterial(source.getName())
    .setBaseColorFactor(source.getBaseColorFactor())
    .setEmissiveFactor(source.getEmissiveFactor())
    .setRoughnessFactor(source.getRoughnessFactor())
    .setMetallicFactor(source.getMetallicFactor());
}

function mergedPrimitive(document, buffer, list, offsetBy) {
  const count = list.reduce((n, { positions }) => n + positions.length / 3, 0);
  const corners = list.reduce((n, { indices }) => n + indices.length, 0);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const indices = new Uint32Array(corners);
  let offset = 0;
  let corner = 0;
  for (const part of list) {
    for (let i = 0; i < part.positions.length; i++)
      positions[offset * 3 + i] = part.positions[i] - offsetBy[i % 3];
    normals.set(part.normals, offset * 3);
    for (const index of part.indices) indices[corner++] = index + offset;
    offset += part.positions.length / 3;
  }
  const accessor = (type, array) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', positions))
    .setAttribute('NORMAL', accessor('VEC3', normals))
    .setIndices(accessor('SCALAR', indices));
  weldPrimitive(primitive);
  return { primitive, triangles: corners / 3 };
}

function byMaterial(names, parts) {
  const groups = new Map();
  for (const name of names)
    for (const primitive of parts.get(name)) {
      const list = groups.get(primitive.material) ?? [];
      list.push(primitive);
      groups.set(primitive.material, list);
    }
  return groups;
}

function addNodes(document, recipe, parts, origin) {
  const buffer = document.createBuffer();
  const scene = document.createScene('model');
  const materials = new Map();
  const nodes = new Map();
  const pivots = new Map(
    recipe.nodes.map((node) => [node.name, node.pivot.map((value, axis) => value - origin[axis])]),
  );
  let triangles = 0;
  for (const spec of recipe.nodes) {
    const pivot = pivots.get(spec.name);
    const parentPivot = spec.parent === undefined ? [0, 0, 0] : pivots.get(spec.parent);
    const node = document
      .createNode(spec.name)
      .setTranslation(pivot.map((value, axis) => value - parentPivot[axis]));
    (spec.parent === undefined ? scene : nodes.get(spec.parent)).addChild(node);
    nodes.set(spec.name, node);
    const groups = byMaterial(spec.parts, parts);
    if (groups.size === 0) continue;
    const mesh = document.createMesh(spec.name);
    for (const [source, list] of groups) {
      if (!materials.has(source)) materials.set(source, copyMaterial(document, source));
      const made = mergedPrimitive(
        document,
        buffer,
        list,
        pivot.map((value, axis) => value + origin[axis]),
      );
      mesh.addPrimitive(made.primitive.setMaterial(materials.get(source)));
      triangles += made.triangles;
    }
    node.addChild(document.createNode(`${spec.name}-mesh`).setMesh(mesh));
  }
  return { pivots, triangles, materials: [...materials.values()] };
}

export async function buildRigidModel({ recipe, source }) {
  const io = await gltfIO();
  const quiet = new Logger(Logger.Verbosity.WARN);
  const input = await io.readBinary(source);
  input.setLogger(quiet);
  const parts = sourceParts(input);
  checkNodes(recipe.nodes, parts);
  const { min, max } = partBounds(parts);
  const origin = [recipe.nodes[0].pivot[0], min[1], recipe.nodes[0].pivot[2]];
  const document = new Document().setLogger(quiet);
  const { pivots, triangles, materials } = addNodes(document, recipe, parts, origin);
  const row = {
    file: recipe.file,
    kind: recipe.kind,
    name: recipe.name,
    poses: { rest: { triangles, size: rounded(max.map((value, axis) => value - min[axis])) } },
    clips: {},
    states: {},
    collision: recipe.collision,
    nodes: Object.fromEntries(
      recipe.nodes.map((node) => [
        node.name,
        {
          ...(node.parent !== undefined && { parent: node.parent }),
          pivot: pivots.get(node.name).map((value) => Math.round(value * 1e5) / 1e5),
        },
      ]),
    ),
    materials: materials.map((material) => material.getName()),
    joints: 0,
    provenance: { ...recipe.provenance, sourceSha256: sha256(source) },
  };
  await document.transform(
    prune({ keepLeaves: true }),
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
  return { glb, row };
}
