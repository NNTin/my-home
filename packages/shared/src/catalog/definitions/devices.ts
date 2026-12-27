import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, length } from './specs';

export const screen = defineType({
  id: 'furniture.screen',
  kind: 'furniture',
  family: 'furniture',
  name: 'Screen',
  icon: '🖥️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#1b1c1e'),
    width: length(0.61, 0.4, 2.2),
    height: length(0.5, 0.3, 1.6),
    depth: length(0.2, 0.1, 0.45),
    support: choice(['stand', 'feet', 'bracket']),
    screenColor: color('#0b0c10', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  status: (values) => {
    const size = (key: string) => (typeof values[key] === 'number' ? values[key] : 0);
    const bracket = values.support === 'bracket';
    const tall = bracket
      ? size('height')
      : Math.min(size('width') * (9 / 16) + 0.016, size('height') - 0.045);
    const front = bracket ? size('depth') / 2 : 0.02;
    return [{ id: 'screen', kind: 'screen', at: [0, size('height') - tall / 2, front - 0.0005] }];
  },
});

export const pcTower = defineType({
  id: 'furniture.pc-tower',
  kind: 'furniture',
  family: 'furniture',
  name: 'PC tower',
  icon: '🖥️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#17181a'),
    width: length(0.22, 0.15, 0.3),
    height: length(0.47, 0.3, 0.65),
    depth: length(0.45, 0.3, 0.6),
    glassSide: choice(['left', 'right', 'none']),
    fanColor: color('#35b1f0', 'design'),
    glassColor: color('#1c2a3a', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const printer3d = defineType({
  id: 'furniture.printer-3d',
  kind: 'furniture',
  family: 'furniture',
  name: '3D printer',
  icon: '🖨️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.63,
  params: {
    color: color('#1d1e20'),
    width: length(0.42, 0.3, 0.6),
    height: length(0.65, 0.4, 0.9),
    depth: length(0.42, 0.3, 0.6),
    spools: choice(['right', 'left', 'none']),
    glassColor: color('#16202b', 'design'),
    spoolColor: color('#e8e5dc', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'operate'),
  allowance: { sides: 0.07 },
});

export const monitorRiser = defineType({
  id: 'furniture.monitor-riser',
  kind: 'furniture',
  family: 'furniture',
  name: 'Monitor riser',
  icon: '🪵',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('#54443a'),
    width: length(0.7, 0.3, 1.4),
    height: length(0.09, 0.05, 0.2),
    depth: length(0.24, 0.15, 0.4),
    legColor: color('#1b1c1e', 'design'),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const devices = [screen, pcTower, printer3d, monitorRiser];
