import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

export const catTree = defineType({
  id: 'furniture.cat-tree',
  kind: 'furniture',
  family: 'furniture',
  name: 'Cat tree',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length(0.76, 0.5, 1.2),
    depth: length(0.62, 0.4, 1.0),
    height: length(0.82, 0.5, 1.8),
    layout: choice(['compact', 'tower']),
    bed: length(0.52, 0.3, 0.7),
    cave: choice(['round', 'cube', 'none']),
    basket: choice(['right', 'left', 'none']),
    woodColor: color('#dccaa6'),
    sisalColor: color('#d2c4a0', 'design'),
    fabricColor: color('#66694e'),
    plushColor: color('#efebe2', 'design'),
    cushionColor: color('#d4cab8', 'design'),
  },
  snapping: { wall: 'any' },
});

export const litterBox = defineType({
  id: 'furniture.litter-box',
  kind: 'furniture',
  family: 'furniture',
  name: 'Litter box',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length(0.55, 0.35, 0.75),
    depth: length(0.42, 0.3, 0.6),
    height: length(0.4, 0.15, 0.6),
    style: choice(['open', 'covered']),
    color: color('#30353b'),
    topColor: color('#d8dad8'),
    litterColor: color('#c9b38a', 'design'),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
});

export const catBowls = defineType({
  id: 'furniture.cat-bowls',
  kind: 'furniture',
  family: 'furniture',
  name: 'Food bowls',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length(0.29, 0.12, 0.6),
    depth: length(0.13, 0.1, 0.25),
    height: length(0.055, 0.03, 0.12),
    bowls: count(2, 1, 3),
    color: color('#f1efea'),
    foodColor: color('#6e4d34', 'design'),
  },
  snapping: { wall: 'any' },
  footprint: 'rectangle',
});

export const catFountain = defineType({
  id: 'furniture.cat-fountain',
  kind: 'furniture',
  family: 'furniture',
  name: 'Drinking fountain',
  category: 'Pets',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length(0.2, 0.12, 0.35),
    depth: length(0.2, 0.12, 0.35),
    height: length(0.15, 0.08, 0.3),
    color: color('#5f6368'),
    lidColor: color('#b8bbbd', 'design'),
    lightColor: color('#2f5bd8', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const radiatorBed = defineType({
  id: 'furniture.radiator-bed',
  kind: 'furniture',
  family: 'furniture',
  name: 'Radiator bed',
  category: 'Pets',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.4,
  params: {
    width: length(0.45, 0.3, 0.7),
    depth: length(0.44, 0.3, 0.6),
    height: length(0.3, 0.15, 0.45),
    style: choice(['cradle', 'tube']),
    color: color('#d8b98c'),
    rimColor: color('#3a2e2a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  sharesSpaceWith: [{ with: 'fixture.radiator' }],
});

export const scratchingMat = defineType({
  id: 'furniture.scratching-mat',
  kind: 'furniture',
  family: 'furniture',
  name: 'Wall scratching mat',
  category: 'Pets',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.2,
  params: {
    width: length(0.25, 0.15, 0.6),
    height: length(0.55, 0.2, 1.0),
    depth: fixedLength(0.012),
    color: color('#cdb98e'),
    borderColor: color('#6f665a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const pets = [catTree, litterBox, catBowls, catFountain, radiatorBed, scratchingMat];
