import { defineType } from '../types';
import { choice, color, length } from './specs';

const MAX_SPREAD = 0.8;
const MIN_POT = 0.08;

export const housePlant = defineType({
  id: 'furniture.house-plant',
  kind: 'furniture',
  family: 'furniture',
  name: 'House plant',
  description:
    'A plant in a pot: bushy, with upright leaves, a small tree on one stem, or a cactus. It stands on the floor, on a low stand of its own, or raised onto a shelf, a ledge or a window board.',
  icon: '🪴',
  category: 'Plants',
  placement: 'floor',
  mounting: 'floor',
  params: {
    shape: choice('Plant', {
      bush: 'Bushy',
      upright: 'Upright leaves',
      tree: 'Small tree on a stem',
      cactus: 'Cactus',
    }),
    leafColor: color('Leaf colour', '#3e6b3a'),
    potColor: color('Pot colour', '#e9e7e2'),
    standColor: color('Stand colour', '#262626'),
    diameter: length('Pot diameter', 0.17, MIN_POT, 0.5),
    potHeight: length('Pot height', 0.15, 0.05, 0.5),
    height: length('Height', 0.45, 0.1, 1.8),
    spread: length('Leaf spread', 0.3, 0.05, MAX_SPREAD),
    stand: length('Stand height', 0, 0, 0.8),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    sides: (MAX_SPREAD - MIN_POT) / 2,
    front: (MAX_SPREAD - MIN_POT) / 2,
    back: (MAX_SPREAD - MIN_POT) / 2,
    why: 'The leaves spread past the pot, as wide as their own parameter allows; the footprint is the pot.',
  },
});
