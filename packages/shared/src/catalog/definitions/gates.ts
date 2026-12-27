import { defineType } from '../types';
import { color, fixedLength } from './specs';

export const swingGate = defineType({
  id: 'gate.swing',
  kind: 'openings',
  family: 'gate',
  name: 'Swing gate',
  icon: '⛩️',
  placement: 'fence',
  preview: { width: 1.0, height: 1.2, sill: 0, wallDepth: 0.1 },
  params: {
    color: color('#6c7176'),
    postColor: color('#3d4043'),
    postSize: fixedLength(0.1),
    postExtra: fixedLength(0.1),
    panelDepth: fixedLength(0.04),
    bay: fixedLength(2.5),
  },
  allowance: {
    sides: 0.06,
    above: 0.12,
    front: 0.01,
    back: 0.01,
  },
});

export const gates = [swingGate];
