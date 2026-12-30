import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

export const pergola = defineType({
  id: 'garden.pergola',
  kind: 'outdoor',
  family: 'garden',
  name: 'Lean-to pergola',
  category: 'Patio',
  placement: 'floor',
  mounting: 'floor',
  params: {
    woodColor: color('#b8915f'),
    roofColor: color('#dfe5e4'),
    width: length(3.2, 1.2, 6),
    depth: length(2.6, 1, 4),
    height: length(2.45, 1.9, 3.2),
    frontHeight: length(2.15, 1.8, 3),
    posts: count(2, 2, 4),
    post: fixedLength(0.09),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
  allowance: {
    sides: 0.051,
    above: 0.108,
    front: 0.033,
    back: 0.033,
  },
});

export const table = defineType({
  id: 'garden.table',
  kind: 'outdoor',
  family: 'garden',
  name: 'Garden table',
  category: 'Patio',
  placement: 'floor',
  mounting: 'floor',
  params: {
    frameColor: color('#2f3234'),
    topColor: color('#8f9a9b'),
    width: length(1.4, 0.6, 2.4),
    depth: length(0.8, 0.6, 1.2),
    height: length(0.74, 0.65, 0.8),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const chair = defineType({
  id: 'garden.chair',
  kind: 'outdoor',
  family: 'garden',
  name: 'Garden chair',
  category: 'Patio',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#2f3234'),
    width: length(0.58, 0.45, 0.7),
    depth: length(0.62, 0.5, 0.75),
    height: length(1.05, 0.8, 1.2),
    seat: fixedLength(0.45),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  sharesSpaceWith: [{ with: 'garden.table' }],
});

export const bench = defineType({
  id: 'garden.bench',
  kind: 'outdoor',
  family: 'garden',
  name: 'Garden bench',
  category: 'Patio',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8e8a82'),
    width: length(1.2, 0.8, 2.4),
    depth: length(0.55, 0.4, 0.7),
    height: length(0.85, 0.7, 1),
    seat: fixedLength(0.45),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const planter = defineType({
  id: 'garden.planter',
  kind: 'outdoor',
  family: 'garden',
  name: 'Planter',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8c9295'),
    plantColor: color('#7e8e6c'),
    diameter: length(0.38, 0.2, 1),
    height: length(0.5, 0.15, 1),
    plantHeight: length(0.4, 0, 1.2),
    shape: choice(['round', 'square']),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: { above: 1.2 },
});

export const shrub = defineType({
  id: 'garden.shrub',
  kind: 'outdoor',
  family: 'garden',
  name: 'Shrub',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    leafColor: color('#4c6b3b'),
    flowers: choice(['none', 'roses']),
    flowerColor: color('#c23b4e'),
    diameter: length(0.9, 0.3, 3),
    height: length(1.1, 0.3, 3),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    nominal: 0.07,
  },
});

export const grass = defineType({
  id: 'garden.grass',
  kind: 'outdoor',
  family: 'garden',
  name: 'Ornamental grass',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#9aa66b'),
    diameter: length(0.6, 0.2, 1.5),
    height: length(1.2, 0.3, 2.5),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    nominal: 0.15,
  },
});

export const hedge = defineType({
  id: 'garden.hedge',
  kind: 'outdoor',
  family: 'garden',
  name: 'Hedge',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#3f5f35'),
    width: length(2, 0.5, 12),
    depth: length(0.6, 0.3, 1.5),
    height: length(1.5, 0.4, 3),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  allowance: {
    nominal: 0.04,
  },
});

export const tree = defineType({
  id: 'garden.tree',
  kind: 'outdoor',
  family: 'garden',
  name: 'Tree',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    leafColor: color('#4f7038'),
    trunkColor: color('#5b4a3a'),
    diameter: length(3.5, 1, 8),
    height: length(5, 2, 12),
    trunkHeight: length(1.8, 0.3, 4),
  },
  snapping: { wall: 'none' },
  footprint: 'none',
  allowance: {
    nominal: 0.02,
  },
});

export const rockPile = defineType({
  id: 'garden.rock-pile',
  kind: 'outdoor',
  family: 'garden',
  name: 'Dry-stone pile',
  category: 'Stone & wood',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#9b9a93'),
    width: length(1.6, 0.4, 6),
    depth: length(0.8, 0.3, 3),
    height: length(0.6, 0.2, 1.5),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
  allowance: {
    nominal: 0.15,
  },
});

export const steppingStone = defineType({
  id: 'garden.stepping-stone',
  kind: 'outdoor',
  family: 'garden',
  name: 'Stepping stone',
  category: 'Stone & wood',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b9b5ac'),
    diameter: length(0.45, 0.25, 1),
    height: fixedLength(0.03),
  },
  snapping: { wall: 'none' },
  footprint: 'none',
});

export const log = defineType({
  id: 'garden.log',
  kind: 'outdoor',
  family: 'garden',
  name: 'Log',
  category: 'Stone & wood',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#7d6d5b'),
    width: length(0.8, 0.3, 2),
    diameter: length(0.35, 0.15, 0.8),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
});

export const birdHouse = defineType({
  id: 'garden.bird-house',
  kind: 'outdoor',
  family: 'garden',
  name: 'Bird house',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#c9773c'),
    roofColor: color('#6e7377'),
    height: length(1.5, 0.8, 2),
    diameter: fixedLength(0.6),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

export const bin = defineType({
  id: 'garden.bin',
  kind: 'outdoor',
  family: 'garden',
  name: 'Wheelie bin',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#232325'),
    width: length(0.58, 0.45, 0.8),
    depth: length(0.73, 0.5, 1.1),
    height: length(1.07, 0.85, 1.3),
    wheelColor: color('#1a1a1b', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const binEnclosure = defineType({
  id: 'garden.bin-enclosure',
  kind: 'outdoor',
  family: 'garden',
  name: 'Bin enclosure',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#2b2522'),
    bays: count(3, 1, 4),
    width: length(2.2, 0.7, 3.4),
    depth: length(0.8, 0.6, 1.1),
    height: length(1.15, 0.9, 1.5),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const dustbin = defineType({
  id: 'garden.dustbin',
  kind: 'outdoor',
  family: 'garden',
  name: 'Dustbin',
  category: 'Garden',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#a3a7a6'),
    diameter: length(0.36, 0.25, 0.6),
    height: length(0.62, 0.4, 0.9),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

export const pillar = defineType({
  id: 'garden.pillar',
  kind: 'outdoor',
  family: 'garden',
  name: 'Brick pillar',
  category: 'Stone & wood',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#634539'),
    capColor: color('#9b928e'),
    diameter: length(0.49, 0.24, 1),
    height: length(1.2, 0.4, 2.5),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
  allowance: { sides: 0.03, front: 0.03, back: 0.03 },
});

export const kerb = defineType({
  id: 'garden.kerb',
  kind: 'outdoor',
  family: 'garden',
  name: 'Concrete kerb',
  category: 'Stone & wood',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#a89e8c'),
    width: length(1, 0.3, 15),
    depth: length(0.15, 0.06, 0.4),
    height: length(0.25, 0.08, 0.8),
  },
  snapping: { wall: 'none' },
  footprint: 'none',
});

export const garden = [
  pergola,
  table,
  chair,
  bench,
  planter,
  shrub,
  grass,
  hedge,
  tree,
  rockPile,
  steppingStone,
  log,
  birdHouse,
  bin,
  binEnclosure,
  dustbin,
  pillar,
  kerb,
];
