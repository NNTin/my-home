import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, length } from './specs';

export const screen = defineType({
  id: 'furniture.screen',
  kind: 'furniture',
  family: 'furniture',
  name: 'Screen',
  description:
    'Flat screen, 16:9: a monitor on a central stand, a television on two feet, or either on a wall bracket. The height is the whole piece, its support included.',
  icon: '🖥️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('Colour', '#1b1c1e'),
    width: length('Width', 0.61, 0.4, 2.2),
    height: length('Height with its support', 0.5, 0.3, 1.6),
    depth: length('Depth of its support', 0.2, 0.1, 0.45),
    support: choice('Support', {
      stand: 'A central stand',
      feet: 'Two feet',
      bracket: 'A wall bracket',
    }),
    screenColor: color('Screen colour', '#0b0c10', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const pcTower = defineType({
  id: 'furniture.pc-tower',
  kind: 'furniture',
  family: 'furniture',
  name: 'PC tower',
  description:
    'Computer tower on short feet: three fans behind its front, and a glass panel on one side.',
  icon: '🖥️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('Colour', '#17181a'),
    width: length('Width', 0.22, 0.15, 0.3),
    height: length('Height', 0.47, 0.3, 0.65),
    depth: length('Depth', 0.45, 0.3, 0.6),
    glassSide: choice('Glass side (seen from the front)', {
      left: 'On the left',
      right: 'On the right',
      none: 'None',
    }),
    fanColor: color('Fan colour', '#35b1f0', 'design'),
    glassColor: color('Glass colour', '#1c2a3a', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const printer3d = defineType({
  id: 'furniture.printer-3d',
  kind: 'furniture',
  family: 'furniture',
  name: '3D printer',
  description:
    'Enclosed 3D printer: a dark box with a glass door, a tinted hood on top, and filament spools on a holder on one side.',
  icon: '🖨️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.63,
  params: {
    color: color('Colour', '#1d1e20'),
    width: length('Width', 0.42, 0.3, 0.6),
    height: length('Height', 0.65, 0.4, 0.9),
    depth: length('Depth', 0.42, 0.3, 0.6),
    spools: choice('Spools (seen from the front)', {
      right: 'On the right',
      left: 'On the left',
      none: 'None',
    }),
    glassColor: color('Glass colour', '#16202b', 'design'),
    spoolColor: color('Filament colour', '#e8e5dc', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'operate'),
  allowance: { sides: 0.07, why: 'The spools hang on a holder on the side.' },
});

export const monitorRiser = defineType({
  id: 'furniture.monitor-riser',
  kind: 'furniture',
  family: 'furniture',
  name: 'Monitor riser',
  description:
    'Low shelf for a desk: a board on two thin metal frames, with room under it. A monitor stands on it.',
  icon: '🪵',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('Board colour', '#54443a'),
    width: length('Width', 0.7, 0.3, 1.4),
    height: length('Height', 0.09, 0.05, 0.2),
    depth: length('Depth', 0.24, 0.15, 0.4),
    legColor: color('Frame colour', '#1b1c1e', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const devices = [screen, pcTower, printer3d, monitorRiser];
