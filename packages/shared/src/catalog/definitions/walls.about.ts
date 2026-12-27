import type { TypeAbout } from '../about';

export const wallsAbout: Readonly<Record<string, TypeAbout>> = {
  'decor.wall-art': {
    description:
      'A picture on the wall: a print in a thin frame or a canvas without one, square-cornered or round, drawn as a plain field in one or two colours, never the picture itself.',
    labels: {
      width: 'Width',
      height: 'Height',
      shape: 'Shape',
      frame: 'Frame',
      frameColor: 'Frame colour',
      color: 'Colour',
      secondColor: 'Second colour',
      secondShare: 'Second colour, from the bottom',
      depth: 'Depth from the wall',
      frameWidth: 'Frame width',
    },
    options: {
      shape: { rectangle: 'Rectangle', round: 'Round' },
      frame: { thin: 'A thin frame', none: 'None (a canvas)' },
    },
  },
  'electric.wall-fitting': {
    description:
      'A flush light switch, socket or double socket on a square-cornered plate; a double socket is a plate of about twice the width.',
    labels: {
      fitting: 'Fitting',
      color: 'Colour',
      width: 'Plate width',
      height: 'Plate height',
      depth: 'Depth from the wall',
    },
    options: {
      fitting: { switch: 'Light switch', socket: 'Socket', double: 'Double socket' },
    },
  },
};
