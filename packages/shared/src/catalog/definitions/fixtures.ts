import { defineType } from '../types';
import { choice, color, fixedLength, length } from './specs';

export const downlight = defineType({
  id: 'fixture.downlight',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Downlight',
  icon: '💡',
  category: 'Lighting',
  placement: 'floor',
  mounting: 'ceiling',
  params: {
    trimColor: color('#f4f4f1'),
    diameter: length(0.085, 0.05, 0.2),
    light: choice(['warm', 'neutral', 'daylight']),
    height: fixedLength(0.07),
    trim: fixedLength(0.006),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    below: 0.006,
    emitter: 0.25,
  },
});

export const radiator = defineType({
  id: 'fixture.radiator',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Panel radiator',
  icon: '♨️',
  category: 'Heating',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.1,
  params: {
    color: color('#f2f2ee'),
    width: length(0.75, 0.4, 2.0),
    height: length(0.6, 0.3, 0.9),
    depth: length(0.14, 0.09, 0.2),
    valveSide: choice(['right', 'left']),
    wallGap: fixedLength(0.04),
    valveColor: color('#ffffff', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    sides: 0.055,
    below: 0.08,
  },
});

export const fixtures = [downlight, radiator];
