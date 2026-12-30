import type { TypeAbout } from '../about';

export const devicesAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.screen': {
    labels: {
      height: 'Height with its support',
      depth: 'Depth of its support',
    },
    options: {
      support: { stand: 'A central stand', feet: 'Two feet', bracket: 'A wall bracket' },
    },
  },
  'furniture.pc-tower': {
    labels: {
      glassSide: 'Glass side (seen from the front)',
    },
    options: {
      glassSide: { left: 'On the left', right: 'On the right' },
    },
  },
  'furniture.printer-3d': {
    labels: {
      spools: 'Spools (seen from the front)',
      spoolColor: 'Filament colour',
    },
    options: {
      spools: { right: 'On the right', left: 'On the left' },
    },
    allowance: 'The spools hang on a holder on the side.',
  },
  'electric.emeet-pixy': {
    labels: {
      color: 'Colour of its box while the model loads',
    },
  },
  'furniture.monitor-riser': {
    labels: {
      color: 'Board colour',
      legColor: 'Frame colour',
    },
  },
};
