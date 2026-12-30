import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Document } from '@gltf-transform/core';
import { gltfIO } from '../build.mjs';
import { extrude, lathe, moved, roundedBox, roundedRect } from '../lib/primitives.mjs';

export const CLIP = 13;
export const PAN_AT = CLIP + 27.8;
export const TILT_AT = { y: CLIP + 64.9, z: -10.3 };
export const LENS_AT = { y: CLIP + 64.2, z: -26.9 };
const LENS_X = 7.5;

export const MATERIALS = {
  body: { color: [0.18, 0.188, 0.2], roughness: 0.75 },
  face: { color: [0.03, 0.035, 0.04], roughness: 0.12 },
  glass: { color: [0.08, 0.1, 0.14], roughness: 0.05, metallic: 0.2 },
  ring: { color: [0.91, 0.91, 0.9], roughness: 0.35 },
  disc: { color: [0.42, 0.43, 0.45], roughness: 0.3, metallic: 0.7 },
  led: { color: [0.12, 0.75, 0.29], roughness: 0.4, emissive: [0.15, 0.95, 0.35] },
};

const ROUND = 40;

export function pixyParts() {
  const base = lathe(
    [
      [0, CLIP],
      [12.5, CLIP],
      [17, CLIP + 0.25],
      [19.2, CLIP + 1.9],
      [22.7, CLIP + 3.4],
      [24.4, CLIP + 4.9],
      [25.4, CLIP + 6.4],
      [26, CLIP + 7.9],
      [26.5, CLIP + 10.9],
      [26.3, CLIP + 16.9],
      [25.9, CLIP + 22.9],
      [25.6, PAN_AT - 0.2],
      [0, PAN_AT - 0.2],
    ],
    ROUND,
  );
  const cap = lathe(
    [
      [0, PAN_AT],
      [25.3, PAN_AT],
      [25.6, PAN_AT + 1.2],
      [25, PAN_AT + 2.6],
      [23.3, PAN_AT + 4.1],
      [21.5, PAN_AT + 5.5],
      [19, PAN_AT + 6.2],
      [0, PAN_AT + 6.2],
    ],
    ROUND,
  );
  const disc = (radius, from, to) =>
    lathe(
      [
        [0, from],
        [radius, from],
        [radius, to],
        [0, to],
      ],
      ROUND,
    );
  const ring = (inner, outer, from, to) =>
    lathe(
      [
        [inner, to],
        [inner, from],
        [outer, from],
        [outer, to],
        [inner, to],
      ],
      28,
    );
  const lens = (x) => [
    {
      name: `ring-${x > 0 ? 'right' : 'left'}`,
      material: 'ring',
      mesh: moved(ring(3.4, 4.7, 0, 0.45), [x, LENS_AT.y, LENS_AT.z + 0.25], '-z'),
    },
    {
      name: `glass-${x > 0 ? 'right' : 'left'}`,
      material: 'glass',
      mesh: moved(disc(3.4, 0, 0.3), [x, LENS_AT.y, LENS_AT.z + 0.3], '-z'),
    },
  ];
  return {
    base: [
      { name: 'base-body', material: 'body', mesh: base },
      {
        name: 'clip-top',
        material: 'body',
        mesh: moved(roundedBox([50, 7.5, 42], 1.5, 3), [0, CLIP - 3.75, 0]),
      },
      {
        name: 'clip-leg',
        material: 'body',
        mesh: moved(roundedBox([46, 5.6, 39], 1.5, 3), [0, 2.8, 1]),
      },
    ],
    pan: [
      { name: 'cap', material: 'body', mesh: cap },
      {
        name: 'post',
        material: 'body',
        mesh: moved(extrude(roundedRect(26, 8, 3), PAN_AT + 5, CLIP + 66), [0, 0, 21.5]),
      },
      {
        name: 'boss',
        material: 'body',
        mesh: moved(disc(12.5, 0, 10.5), [0, CLIP + 64, 17.5], 'z'),
      },
      {
        name: 'yoke',
        material: 'body',
        mesh: moved(roundedBox([7, 20, 30], 3, 4), [-23.6, CLIP + 65, 4.5]),
      },
      {
        name: 'disc',
        material: 'disc',
        mesh: moved(disc(12.75, 0, 1.6), [-26.4, TILT_AT.y, TILT_AT.z], '-x'),
      },
    ],
    tilt: [
      {
        name: 'head',
        material: 'body',
        mesh: moved(roundedBox([49.6, 27.8, 27.8], 11, 8), [3.1, TILT_AT.y, TILT_AT.z]),
      },
      {
        name: 'face-plate',
        material: 'face',
        mesh: moved(
          extrude(roundedRect(41.7, 26.6, 11, 8), 0, 3.5),
          [0.3, CLIP + 64, LENS_AT.z + 0.2],
          'z',
        ),
      },
      ...lens(LENS_X),
      ...lens(-LENS_X),
      {
        name: 'led',
        material: 'led',
        mesh: moved(
          extrude(roundedRect(3, 1.35, 0.6, 3), 0, 0.3),
          [0, CLIP + 54.4, LENS_AT.z + 0.25],
          '-z',
        ),
      },
    ],
  };
}

const metres = (values) => new Float32Array(values.map((value) => value / 1000));

export function pixySource() {
  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene('source');
  const materials = Object.fromEntries(
    Object.entries(MATERIALS).map(([name, { color, roughness, metallic = 0, emissive }]) => {
      const material = document
        .createMaterial(name)
        .setBaseColorFactor([...color, 1])
        .setRoughnessFactor(roughness)
        .setMetallicFactor(metallic);
      if (emissive) material.setEmissiveFactor(emissive);
      return [name, material];
    }),
  );
  for (const parts of Object.values(pixyParts()))
    for (const { name, material, mesh } of parts) {
      const accessor = (type, array) =>
        document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
      const primitive = document
        .createPrimitive()
        .setAttribute('POSITION', accessor('VEC3', metres(mesh.positions)))
        .setAttribute('NORMAL', accessor('VEC3', new Float32Array(mesh.normals)))
        .setIndices(accessor('SCALAR', new Uint32Array(mesh.indices)))
        .setMaterial(materials[material]);
      scene.addChild(
        document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive)),
      );
    }
  return document;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2];
  if (!out) {
    console.error('usage: node tools/models/sources/emeet-pixy.mjs <out.glb>');
    process.exit(2);
  }
  writeFileSync(out, await (await gltfIO()).writeBinary(pixySource()));
}
