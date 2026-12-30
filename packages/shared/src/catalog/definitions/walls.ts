import { ARTWORK_IDS } from '../../finishes/artworks';
import { defineType } from '../types';
import { choice, color, fixedLength, fraction, length } from './specs';

export const wallArt = defineType({
  id: 'decor.wall-art',
  kind: 'furniture',
  family: 'decor',
  name: 'Picture',
  category: 'Walls',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.24,
  params: {
    width: length(0.52, 0.15, 2.0),
    height: length(0.71, 0.15, 1.5),
    shape: choice(['rectangle', 'round']),
    frame: choice(['thin', 'none']),
    frameColor: color('#232120'),
    color: color('#d9d4c7'),
    secondColor: color('#8b9aa0'),
    secondShare: fraction(0),
    depth: fixedLength(0.02),
    frameWidth: fixedLength(0.02),
    artwork: choice(['none', ...ARTWORK_IDS]),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const wallFitting = defineType({
  id: 'electric.wall-fitting',
  kind: 'furniture',
  family: 'electric',
  name: 'Switch or socket',
  category: 'Walls',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.06,
  params: {
    fitting: choice(['switch', 'socket', 'double']),
    color: color('#f2f1ec'),
    width: length(0.08, 0.07, 0.24),
    height: fixedLength(0.08),
    depth: fixedLength(0.012),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const walls = [wallArt, wallFitting];
