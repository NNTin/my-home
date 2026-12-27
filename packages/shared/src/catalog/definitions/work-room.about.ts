import type { TypeAbout } from '../about';

export const workRoomAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.desk': {
    labels: {
      height: 'Worktop height',
      baseColor: 'T-base colour',
      screenWidth: 'Privacy panel width',
      pedestal: 'Drawer pedestal (seen from the front)',
    },
    options: {
      base: { panels: 'Panel sides', 'sit-stand': 'Sit/stand T-base' },
      pedestal: { right: 'On the right', left: 'On the left' },
      use: { console: 'Operator console' },
    },
    allowance: 'The privacy panel sits above the worktop.',
  },
  'furniture.hutch': {
    labels: {
      woodColor: 'Worktop and back colour',
      lightColor: 'LED strip colour',
      depth: 'Depth (worktop)',
      worktop: 'Worktop height',
      upperDepth: 'Upper cabinet depth',
      upperHeight: 'Upper cabinet height',
    },
  },
  'furniture.cube-tower-doors': {
    labels: {
      glassRows: 'Rows with glass doors',
      drawerRows: 'Rows with drawers',
      doorRows: 'Rows with doors',
    },
    allowance: 'The knobs on the drawers and doors.',
  },
  'furniture.printer-cabinet': {
    labels: {
      lightColor: 'LED strip colour',
      openSide: 'Open compartments (seen from the front)',
      strip: 'LED strip',
      knobColor: 'Knob and feet colour',
    },
    options: {
      openSide: { right: 'On the right', left: 'On the left' },
      strip: {
        back: 'Along the back, lighting the wall',
        under: 'Under the cabinet, lighting the floor',
      },
    },
    allowance: 'The round knobs on the doors.',
  },
};
