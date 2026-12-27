import { defineType } from '../types';
import { choice, color, length } from './specs';

const MAX_SPREAD = 0.8;
const MIN_POT = 0.08;

export const housePlant = defineType({
  id: 'furniture.house-plant',
  kind: 'furniture',
  family: 'furniture',
  name: 'House plant',
  icon: '🪴',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    shape: choice(['bush', 'upright', 'tree', 'cactus']),
    leafColor: color('#3e6b3a'),
    potColor: color('#e9e7e2'),
    standColor: color('#262626'),
    diameter: length(0.17, MIN_POT, 0.5),
    potHeight: length(0.15, 0.05, 0.5),
    height: length(0.45, 0.1, 1.8),
    spread: length(0.3, 0.05, MAX_SPREAD),
    stand: length(0, 0, 0.8),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    sides: (MAX_SPREAD - MIN_POT) / 2,
    front: (MAX_SPREAD - MIN_POT) / 2,
    back: (MAX_SPREAD - MIN_POT) / 2,
  },
});
