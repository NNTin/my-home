import type { TypeAbout } from '../about';

export const wallsAbout: Readonly<Record<string, TypeAbout>> = {
  'decor.wall-art': {
    labels: {
      secondShare: 'Second colour, from the bottom',
      depth: 'Depth from the wall',
    },
    options: {
      frame: { thin: 'A thin frame', none: 'None (a canvas)' },
    },
  },
  'electric.wall-fitting': {
    labels: {
      width: 'Plate width',
      height: 'Plate height',
      depth: 'Depth from the wall',
    },
    options: {
      fitting: { switch: 'Light switch', double: 'Double socket' },
    },
  },
};
