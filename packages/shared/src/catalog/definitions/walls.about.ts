import type { TypeAbout } from '../about';

export const wallsAbout: Readonly<Record<string, TypeAbout>> = {
  'decor.wall-art': {
    labels: {
      secondShare: 'Second colour, from the bottom',
      depth: 'Depth from the wall',
    },
    options: {
      frame: { thin: 'A thin frame', none: 'None (a canvas)' },
      artwork: {
        none: 'None: its colours',
        'living-room-print': "The living room's framed print",
        'living-room-pair-south': "The living room's two-panel canvas, south panel",
        'living-room-pair-north': "The living room's two-panel canvas, north panel",
      },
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
