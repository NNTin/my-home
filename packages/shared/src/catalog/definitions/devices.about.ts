import type { TypeAbout } from '../about';

export const devicesAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.screen': {
    description:
      'Flat screen, 16:9: a monitor on a central stand, a television on two feet, or either on a wall bracket. The height is the whole piece, its support included.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height with its support',
      depth: 'Depth of its support',
      support: 'Support',
      screenColor: 'Screen colour',
    },
    options: {
      support: { stand: 'A central stand', feet: 'Two feet', bracket: 'A wall bracket' },
    },
  },
  'furniture.pc-tower': {
    description:
      'Computer tower on short feet: three fans behind its front, and a glass panel on one side.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      glassSide: 'Glass side (seen from the front)',
      fanColor: 'Fan colour',
      glassColor: 'Glass colour',
    },
    options: {
      glassSide: { left: 'On the left', right: 'On the right', none: 'None' },
    },
  },
  'furniture.printer-3d': {
    description:
      'Enclosed 3D printer: a dark box with a glass door, a tinted hood on top, and filament spools on a holder on one side.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      spools: 'Spools (seen from the front)',
      glassColor: 'Glass colour',
      spoolColor: 'Filament colour',
    },
    options: {
      spools: { right: 'On the right', left: 'On the left', none: 'None' },
    },
    allowance: 'The spools hang on a holder on the side.',
  },
  'furniture.monitor-riser': {
    description:
      'Low shelf for a desk: a board on two thin metal frames, with room under it. A monitor stands on it.',
    labels: {
      color: 'Board colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      legColor: 'Frame colour',
    },
  },
};
