import { FACING_ITS_FRONT, inFront, seatsAround, sizeOfSpots, SPOT_REACH } from '../spots';
import { defineType } from '../types';
import { PEGBOARD } from './furniture-sizes';
import { choice, color, count, fixedLength, length } from './specs';

export const laptop = defineType({
  id: 'furniture.laptop',
  kind: 'furniture',
  family: 'furniture',
  name: 'Laptop',
  icon: '💻',
  category: 'Office',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#3a3d42'),
    screenColor: color('#1d2a3a'),
    width: length(0.34, 0.28, 0.42),
    depth: length(0.24, 0.2, 0.3),
    height: length(0.24, 0.18, 0.3),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const conferenceTable = defineType({
  id: 'furniture.conference-table',
  kind: 'furniture',
  family: 'furniture',
  name: 'Conference table',
  icon: '🗂️',
  category: 'Meeting room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b08a5e'),
    legColor: color('#3b4048'),
    width: length(2.4, 1.6, 3.6),
    depth: length(1.1, 0.9, 1.4),
    height: fixedLength(0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: seatsAround('meet'),
});

export const workbench = defineType({
  id: 'furniture.workbench',
  kind: 'furniture',
  family: 'furniture',
  name: 'Workbench',
  icon: '🛠️',
  category: 'Workshop',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#c49a6c'),
    frameColor: color('#3b4048'),
    boardColor: color('#d9cdb6'),
    width: length(1.6, 1.0, 2.4),
    depth: length(0.7, 0.5, 0.9),
    height: length(0.9, 0.8, 1.0),
    pegboard: choice(['back', 'none']),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: PEGBOARD },
  spots: inFront('stand', 'build'),
});

export const toolCabinet = defineType({
  id: 'furniture.tool-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Tool cabinet',
  icon: '🧰',
  category: 'Workshop',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#b8322a'),
    width: length(0.7, 0.5, 1.0),
    depth: length(0.46, 0.4, 0.6),
    height: length(0.9, 0.7, 1.1),
    drawers: count(6, 3, 8),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'build'),
});

export const coatRack = defineType({
  id: 'furniture.coat-rack',
  kind: 'furniture',
  family: 'furniture',
  name: 'Coat rack',
  icon: '🧥',
  category: 'Reception',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#2b2b2b'),
    diameter: length(0.45, 0.35, 0.6),
    height: length(1.75, 1.5, 1.9),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  spots: inFront('stand', 'arrive'),
});

export const receptionCounter = defineType({
  id: 'furniture.reception-counter',
  kind: 'furniture',
  family: 'furniture',
  name: 'Reception counter',
  icon: '🛎️',
  category: 'Reception',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#e8e2d6'),
    topColor: color('#b08a5e'),
    width: length(1.8, 1.2, 2.6),
    depth: length(0.7, 0.6, 0.9),
    height: length(1.1, 1.0, 1.15),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: (values) => [
    ...inFront('stand', 'arrive')(values),
    {
      at: [0, -sizeOfSpots(values).depth / 2 - SPOT_REACH],
      yaw: FACING_ITS_FRONT,
      posture: 'sit',
      activity: 'operate',
    },
  ],
});

export const bookshelf = defineType({
  id: 'furniture.bookshelf',
  kind: 'furniture',
  family: 'furniture',
  name: 'Bookshelf',
  icon: '📚',
  category: 'Library',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#efe9df'),
    width: length(0.9, 0.4, 1.2),
    depth: length(0.32, 0.25, 0.4),
    height: length(2.0, 0.8, 2.4),
    shelves: count(5, 2, 7),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'browse'),
});

export const agentHq = [
  laptop,
  conferenceTable,
  workbench,
  toolCabinet,
  coatRack,
  receptionCounter,
  bookshelf,
];
