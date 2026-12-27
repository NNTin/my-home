import { defineType } from '../types';
import { choice, color, length } from './specs';

export const catTree = defineType({
  id: 'furniture.cat-tree',
  kind: 'furniture',
  family: 'furniture',
  name: 'Cat tree',
  description:
    'Cat tree: a plywood base with a sisal mat, a sisal post at the back left carrying a round bed with a fabric rim, and a round cave with a cushion on top hung from the post beside it.',
  icon: '🐈',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length('Width', 0.76, 0.5, 1.2),
    depth: length('Depth', 0.62, 0.4, 1.0),
    height: length('Height', 0.82, 0.5, 1.8),
    bed: length('Top bed diameter', 0.52, 0.3, 0.7),
    cave: choice('Cave', { round: 'Round cave', none: 'None' }),
    woodColor: color('Plywood colour', '#dccaa6'),
    sisalColor: color('Sisal colour', '#d2c4a0', 'design'),
    fabricColor: color('Fabric colour', '#66694e'),
    plushColor: color('Plush colour', '#efebe2', 'design'),
    cushionColor: color('Cushion colour', '#d4cab8', 'design'),
  },
  snapping: { wall: 'any' },
});

export const pets = [catTree];
