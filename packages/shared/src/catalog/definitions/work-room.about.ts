import type { TypeAbout } from '../about';

export const workRoomAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.desk': {
    description:
      'Work desk with panel sides or an adjustable T-base, a drawer pedestal at either end and an optional privacy panel.',
    labels: {
      height: 'Worktop height',
      baseColor: 'T-base colour',
      screenWidth: 'Privacy panel width',
      pedestal: 'Drawer pedestal (seen from the front)',
    },
    options: {
      base: { panels: 'Panel sides', 'sit-stand': 'Sit/stand T-base' },
      pedestal: { right: 'On the right', left: 'On the left' },
    },
    allowance: 'The privacy panel sits above the worktop.',
  },
  'furniture.hutch': {
    description:
      'White hutch: a sideboard with glass-front bays and drawers under an oak worktop, an oak back panel, and an upper cabinet with a door between open shelves; an RGB LED strip under the upper cabinet lights the worktop.',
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
    description:
      'Freestanding cube shelf, two columns by four rows, with inserts from the top down: glass doors with a glass shelf, then two drawers per cube, then a door per cube.',
    labels: {
      glassRows: 'Rows with glass doors',
      drawerRows: 'Rows with drawers',
      doorRows: 'Rows with doors',
    },
    allowance: 'The knobs on the drawers and doors.',
  },
  'furniture.cube-tower-open': {
    description: 'Freestanding cube shelf, two columns by four rows, every cube open.',
  },
  'furniture.printer-cabinet': {
    description:
      'Low white cabinet on short brass feet: two doors with arched panels and round knobs, and open compartments with a shelf beside them; an RGB LED strip along its back or under it.',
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
