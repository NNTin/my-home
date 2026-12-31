import { FACING_THE_PIECE, onTheSeat, sizeOfSpots } from '../spots';
import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

const LIE_FROM_FOOT = 0.25;

export const bed = defineType({
  id: 'furniture.bed',
  kind: 'furniture',
  family: 'furniture',
  name: 'Bed',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#8a6a4a'),
    width: length(1.6, 0.8, 2.2),
    length: length(2.0, 1.9, 2.2),
    height: fixedLength(0.5),
    headboard: choice(['panel', 'none']),
    mattressColor: color('#f2efe8'),
    pillowColor: color('#ffffff'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.4 },
  spots: (values) => [
    {
      at: [0, sizeOfSpots(values).depth / 2 - LIE_FROM_FOOT],
      yaw: FACING_THE_PIECE,
      posture: 'lie',
      activity: 'idle',
    },
  ],
});

export const wardrobe = defineType({
  id: 'furniture.wardrobe',
  kind: 'furniture',
  family: 'furniture',
  name: 'Wardrobe',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#d9cbb3'),
    width: length(1.2, 0.5, 3.5),
    height: length(2.0, 1.2, 2.6),
    depth: length(0.6, 0.35, 0.65),
    doors: count(2, 1, 8),
    mirrorDoor: count(0, 0, 8),
    mirrorWidth: length(0.5, 0.2, 0.6),
    handles: choice(['bar', 'none']),
    mirrorColor: color('#c5ced2', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.026 },
});

export const chestOfDrawers = defineType({
  id: 'furniture.chest-of-drawers',
  kind: 'furniture',
  family: 'furniture',
  name: 'Chest of drawers',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#f1f0eb'),
    width: length(0.78, 0.4, 1.6),
    height: length(0.95, 0.5, 1.4),
    depth: length(0.41, 0.3, 0.6),
    drawers: count(3, 1, 6),
    fronts: choice(['frosted', 'solid']),
    glassColor: color('#b4bcc1', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.02 },
});

export const armchair = defineType({
  id: 'furniture.armchair',
  kind: 'furniture',
  family: 'furniture',
  name: 'Armchair',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#7b7f86'),
    style: choice(['wing', 'stool']),
    width: length(0.82, 0.4, 1.1),
    depth: length(0.96, 0.35, 1.1),
    height: length(1.01, 0.35, 1.2),
    seat: fixedLength(0.44),
    legColor: color('#3b2d24', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: (values) => (values.style === 'stool' ? [] : onTheSeat('read')(values)),
});

export const floorLamp = defineType({
  id: 'furniture.floor-lamp',
  kind: 'furniture',
  family: 'furniture',
  name: 'Floor lamp',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#222224'),
    head: choice(['dome', 'ring']),
    diameter: length(0.28, 0.2, 0.4),
    height: length(1.75, 1.2, 2.0),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
});

export const deskLamp = defineType({
  id: 'furniture.desk-lamp',
  kind: 'furniture',
  family: 'furniture',
  name: 'Desk lamp',
  category: 'Bed room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.95,
  params: {
    color: color('#eeeeea'),
    diameter: length(0.12, 0.08, 0.2),
    height: length(0.5, 0.25, 0.8),
    reach: length(0.19, 0.05, 0.4),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: { front: 0.4 },
});
