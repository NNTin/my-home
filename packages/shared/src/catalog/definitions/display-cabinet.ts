import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, length } from './specs';

export const displayCabinet = defineType({
  id: 'furniture.display-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Display cabinet',
  icon: '🗄️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('#f1f0eb'),
    lightColor: color('#dfedca'),
    light: choice(['on', 'off']),
    width: length(1.15, 0.45, 1.8),
    height: length(2, 0.7, 2.25),
    depth: length(0.36, 0.2, 0.55),
    layout: choice([
      'glazed-upper',
      'glazed-lower',
      'glazed-left',
      'glazed-right',
      'glazed-open',
      'glazed-doors',
    ]),
    frames: choice(['dark', 'body']),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'browse'),
  allowance: { front: 0.03 },
});
