import { defineType } from '../types';
import { choice, color, fixedLength, fraction, length } from './specs';

export const wallArt = defineType({
  id: 'decor.wall-art',
  kind: 'furniture',
  family: 'decor',
  name: 'Picture',
  description:
    'A picture on the wall: a print in a thin frame or a canvas without one, square-cornered or round, drawn as a plain field in one or two colours, never the picture itself.',
  icon: '🖼️',
  category: 'Walls',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.24,
  params: {
    width: length('Width', 0.52, 0.15, 2.0),
    height: length('Height', 0.71, 0.15, 1.5),
    shape: choice('Shape', { rectangle: 'Rectangle', round: 'Round' }),
    frame: choice('Frame', { thin: 'A thin frame', none: 'None (a canvas)' }),
    frameColor: color('Frame colour', '#232120'),
    color: color('Colour', '#d9d4c7'),
    secondColor: color('Second colour', '#8b9aa0'),
    secondShare: fraction('Second colour, from the bottom', 0),
    depth: fixedLength('Depth from the wall', 0.02),
    frameWidth: fixedLength('Frame width', 0.02),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const wallFitting = defineType({
  id: 'electric.wall-fitting',
  kind: 'furniture',
  family: 'electric',
  name: 'Switch or socket',
  description:
    'A flush light switch, socket or double socket on a square-cornered plate; a double socket is a plate of about twice the width.',
  icon: '🔌',
  category: 'Walls',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.06,
  params: {
    fitting: choice('Fitting', {
      switch: 'Light switch',
      socket: 'Socket',
      double: 'Double socket',
    }),
    color: color('Colour', '#f2f1ec'),
    width: length('Plate width', 0.08, 0.07, 0.24),
    height: fixedLength('Plate height', 0.08),
    depth: fixedLength('Depth from the wall', 0.012),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const walls = [wallArt, wallFitting];
