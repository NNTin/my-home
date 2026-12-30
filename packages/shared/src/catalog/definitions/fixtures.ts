import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

export const downlight = defineType({
  id: 'fixture.downlight',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Downlight',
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

export const ceilingPanel = defineType({
  id: 'fixture.ceiling-panel',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Ceiling panel light',
  category: 'Lighting',
  placement: 'floor',
  mounting: 'ceiling',
  params: {
    color: color('#f4f4f1'),
    shape: choice(['square', 'round']),
    diameter: length(0.3, 0.15, 1.2),
    light: choice(['neutral', 'warm', 'daylight']),
    height: fixedLength(0.05),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  allowance: {
    below: 0.05,
    emitter: 0.25,
  },
});

export const smokeDetector = defineType({
  id: 'fixture.smoke-detector',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Smoke detector',
  category: 'Safety',
  placement: 'floor',
  mounting: 'ceiling',
  params: {
    color: color('#f4f4f1'),
    diameter: length(0.1, 0.08, 0.16),
    height: fixedLength(0.05),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  allowance: {
    below: 0.05,
  },
});

export const radiator = defineType({
  id: 'fixture.radiator',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Panel radiator',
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

export const doorCanopy = defineType({
  id: 'fixture.door-canopy',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Door canopy',
  category: 'Facade',
  placement: 'floor',
  mounting: 'wall',
  elevation: 2.0,
  params: {
    frameColor: color('#d6d9dc'),
    panelColor: color('#e4e8e6'),
    width: length(1.4, 0.9, 2.4),
    depth: length(0.8, 0.5, 1.2),
    height: length(0.25, 0.12, 0.4),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const outdoorLamp = defineType({
  id: 'fixture.outdoor-lamp',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Outdoor wall lamp',
  category: 'Facade',
  placement: 'floor',
  mounting: 'wall',
  elevation: 2.1,
  params: {
    color: color('#3b3e41'),
    width: length(0.12, 0.08, 0.2),
    height: length(0.25, 0.15, 0.4),
    depth: length(0.1, 0.06, 0.15),
    slots: count(5, 3, 8),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const outdoorTap = defineType({
  id: 'fixture.outdoor-tap',
  kind: 'fixtures',
  family: 'fixture',
  name: 'Outdoor tap',
  category: 'Facade',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.86,
  params: {
    color: color('#cfd2d4'),
    knobColor: color('#f3f3f1'),
    width: fixedLength(0.08),
    height: fixedLength(0.11),
    depth: fixedLength(0.1),
  },
  snapping: { wall: 'back' },
  footprint: 'none',
});

export const fixtures = [
  downlight,
  ceilingPanel,
  smokeDetector,
  radiator,
  doorCanopy,
  outdoorLamp,
  outdoorTap,
];
