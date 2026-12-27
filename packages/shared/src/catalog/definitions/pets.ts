import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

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

export const litterBox = defineType({
  id: 'furniture.litter-box',
  kind: 'furniture',
  family: 'furniture',
  name: 'Litter box',
  description:
    'Litter box: a dark tray with a pale high rim, lower at the front where the cat steps in, or covered by a hood with a round entrance at the front and a filter on top.',
  icon: '🐾',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length('Width', 0.55, 0.35, 0.75),
    depth: length('Depth', 0.42, 0.3, 0.6),
    height: length('Height', 0.4, 0.15, 0.6),
    style: choice('Style', { open: 'Open, with a high rim', covered: 'Covered, with a hood' }),
    color: color('Tray colour', '#30353b'),
    topColor: color('Rim or hood colour', '#d8dad8'),
    litterColor: color('Litter colour', '#c9b38a', 'design'),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
});

export const catBowls = defineType({
  id: 'furniture.cat-bowls',
  kind: 'furniture',
  family: 'furniture',
  name: 'Food bowls',
  description: 'Food bowls side by side, each a white flared bowl with food in it.',
  icon: '🥣',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length('Width', 0.29, 0.12, 0.6),
    depth: length('Bowl diameter', 0.13, 0.1, 0.25),
    height: length('Height', 0.055, 0.03, 0.12),
    bowls: count('Bowls', 2, 1, 3),
    color: color('Bowl colour', '#f1efea'),
    foodColor: color('Food colour', '#6e4d34', 'design'),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
});

export const catFountain = defineType({
  id: 'furniture.cat-fountain',
  kind: 'furniture',
  family: 'furniture',
  name: 'Drinking fountain',
  description:
    'Drinking fountain: a square steel-grey tank under a brushed lid, the pump standing on the lid at the back and a lit window on the front.',
  icon: '⛲',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length('Width', 0.2, 0.12, 0.35),
    depth: length('Depth', 0.2, 0.12, 0.35),
    height: length('Height', 0.15, 0.08, 0.3),
    color: color('Tank colour', '#5f6368'),
    lidColor: color('Lid colour', '#b8bbbd', 'design'),
    lightColor: color('Window colour', '#2f5bd8', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const radiatorBed = defineType({
  id: 'furniture.radiator-bed',
  kind: 'furniture',
  family: 'furniture',
  name: 'Radiator bed',
  description:
    'Radiator bed: a cradle of wooden slats between two side boards in front of a radiator, hung from two hooks that reach back over the radiator to the wall.',
  icon: '🛏️',
  category: 'Pets',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.4,
  params: {
    width: length('Width', 0.45, 0.3, 0.7),
    depth: length('Depth from the wall', 0.44, 0.3, 0.6),
    height: length('Height', 0.3, 0.15, 0.45),
    color: color('Wood colour', '#d8b98c'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  sharesSpaceWith: [
    { with: 'fixture.radiator', why: 'The bed hangs on the radiator, its hooks over the top.' },
  ],
});

export const scratchingMat = defineType({
  id: 'furniture.scratching-mat',
  kind: 'furniture',
  family: 'furniture',
  name: 'Wall scratching mat',
  description: 'A sisal scratching mat with a bound edge, fixed flat to a wall.',
  icon: '🧶',
  category: 'Pets',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.2,
  params: {
    width: length('Width', 0.25, 0.15, 0.6),
    height: length('Height', 0.55, 0.2, 1.0),
    depth: fixedLength('Thickness', 0.012),
    color: color('Sisal colour', '#cdb98e'),
    borderColor: color('Edge colour', '#6f665a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const pets = [catTree, litterBox, catBowls, catFountain, radiatorBed, scratchingMat];
