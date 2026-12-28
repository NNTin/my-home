import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

const corner = choice(['left', 'right']);

export const cornerTub = defineType({
  id: 'bath.corner-tub',
  kind: 'furniture',
  family: 'bath',
  name: 'Corner bathtub',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    apronColor: color('#5f6266'),
    width: length(1.4, 1.2, 1.7),
    depth: length(1.4, 1.2, 1.7),
    height: length(0.58, 0.45, 0.7),
    corner,
    mixer: choice(['none', 'back', 'side']),
    mixerFrom: length(0.7, 0.3, 1.5),
    rim: fixedLength(0.07),
    bowl: fixedLength(0.42),
    mixerAbove: fixedLength(0.17),
    metalColor: color('#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'corner',
  allowance: { above: 0.22 },
});

export const shower = defineType({
  id: 'bath.shower',
  kind: 'furniture',
  family: 'bath',
  name: 'Walk-in shower',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length(0.9, 0.7, 1.8),
    depth: length(0.9, 0.7, 1.8),
    height: length(2.0, 1.8, 2.2),
    corner,
    step: length(0, 0, 0.3),
    entry: choice(['side', 'corner']),
    stepColor: color('#c2b7a8'),
    drain: choice(['back', 'side']),
    mixer: choice(['none', 'side']),
    mixerHeight: length(1.1, 0.8, 1.5),
    rail: choice(['middle', 'side']),
    railFrom: length(0.25, 0.15, 0.6),
    glassColor: color('#dfeaf0', 'design'),
    metalColor: color('#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    sides: 0.037,
    front: 0.037,
  },
});

export const toilet = defineType({
  id: 'bath.toilet',
  kind: 'furniture',
  family: 'bath',
  name: 'Wall-hung toilet',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.08,
  params: {
    depth: length(0.54, 0.48, 0.6),
    width: fixedLength(0.36),
    height: fixedLength(0.35),
    plate: fixedLength(0.58),
    plateColor: color('#f2f2f0', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.6625 },
});

export const vanity = defineType({
  id: 'bath.vanity',
  kind: 'furniture',
  family: 'bath',
  name: 'Washbasin cabinet',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.3,
  params: {
    color: color('#f4f4f2'),
    width: length(0.6, 0.4, 1.4),
    depth: length(0.46, 0.35, 0.55),
    height: length(0.55, 0.35, 0.7),
    drawers: count(2, 1, 3),
    basin: fixedLength(0.05),
    handleColor: color('#b9bdc1', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.201, front: 0.01 },
});

export const ledge = defineType({
  id: 'bath.ledge',
  kind: 'furniture',
  family: 'bath',
  name: 'Tiled ledge',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#ded5cc'),
    topColor: color('#8f8b86'),
    width: length(2.0, 0.3, 4.0),
    depth: length(0.2, 0.08, 0.6),
    height: length(1.05, 0.2, 2.6),
    ends: choice(['none', 'left', 'right', 'both']),
    top: fixedLength(0.012),
    tiles: choice(['plain', 'joints']),
    holder: choice(['none', 'left', 'right']),
    holderFrom: length(0.05, 0.03, 2.0),
    holderHeight: length(1.0, 0.3, 1.4),
    metalColor: color('#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    front: 0.13,
  },
});

export const cornerPanel = defineType({
  id: 'bath.corner-panel',
  kind: 'furniture',
  family: 'bath',
  name: 'Tiled corner',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#97856f'),
    width: length(0.3, 0.1, 1.0),
    depth: length(0.3, 0.1, 1.0),
    height: length(2.15, 0.2, 2.6),
    corner,
    tiles: choice(['plain', 'joints']),
  },
  snapping: { wall: 'back' },
  footprint: 'chamfer',
});

export const trolley = defineType({
  id: 'bath.trolley',
  kind: 'furniture',
  family: 'bath',
  name: 'Wooden trolley',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#a07846'),
    width: length(0.48, 0.3, 0.8),
    depth: length(0.3, 0.2, 0.5),
    height: length(0.72, 0.5, 1.0),
    shelves: count(3, 2, 4),
    casterColor: color('#2b2b2b', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const mirrorCabinet = defineType({
  id: 'bath.mirror-cabinet',
  kind: 'furniture',
  family: 'bath',
  name: 'Mirror cabinet',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.34,
  params: {
    color: color('#ecebe8'),
    width: length(0.57, 0.4, 1.2),
    height: length(0.72, 0.4, 0.9),
    depth: length(0.15, 0.1, 0.22),
    doors: count(2, 1, 3),
    mirrorColor: color('#c9d1d5', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const laundryHamper = defineType({
  id: 'bath.laundry-hamper',
  kind: 'furniture',
  family: 'bath',
  name: 'Laundry hamper',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#e9e5d8'),
    width: length(0.33, 0.25, 0.55),
    depth: length(0.32, 0.24, 0.5),
    height: length(0.56, 0.35, 0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const fitting = defineType({
  id: 'bath.fitting',
  kind: 'furniture',
  family: 'bath',
  name: 'Wall fitting',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.5,
  params: {
    kind: choice(['round', 'hook']),
    color: color('#c3c7cb'),
    width: length(0.08, 0.03, 0.2),
    height: length(0.08, 0.03, 0.2),
    depth: length(0.02, 0.01, 0.1),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const bath = [
  cornerTub,
  shower,
  toilet,
  vanity,
  ledge,
  cornerPanel,
  trolley,
  mirrorCabinet,
  laundryHamper,
  fitting,
];
