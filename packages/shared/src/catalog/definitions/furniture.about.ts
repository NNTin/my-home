import type { TypeAbout } from '../about';

export const furnitureAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.dining-table': {
    labels: {
      color: 'Top colour',
    },
    options: {
      legs: { corner: 'Four corner legs', frames: 'Two closed steel frames' },
    },
  },
  'furniture.chair': {
    labels: {
      seat: 'Seat height',
    },
    options: {
      style: {
        dining: 'Wooden dining chair',
        shell: 'Upholstered shell on splayed legs',
        round: 'Round seat and back on bent legs',
      },
    },
    shares: {
      'furniture.dining-table': 'A chair is pushed in under the table top.',
      'furniture.table': 'A chair is pushed in under the table top.',
      'furniture.desk': 'A chair is pushed in under the desk.',
      'furniture.conference-table': 'A chair is pushed in under the table top.',
    },
  },
  'furniture.shoe-cabinet': {
    labels: {
      shelf: 'Open shelf height',
    },
    allowance: 'The door knobs.',
  },
  'furniture.shoe-rack': {
    labels: {
      color: 'Frame colour',
    },
  },
  'furniture.storage-shelf': {
    labels: {
      color: 'Frame colour',
    },
    allowance: 'A bin hangs on its runners, clear of the board over it.',
  },
  'furniture.rug': {
    labels: {
      height: 'Thickness',
    },
  },
  'furniture.corner-sofa': {
    labels: {
      depth: 'Length with the chaise',
      chaise: 'Chaise (seen from the front)',
      pullOut: 'Bed pulled out',
      seat: 'Seat height',
    },
    options: {
      chaise: { left: 'On the left', right: 'On the right' },
    },
  },
  'furniture.tv-lowboard': {
    labels: {
      bay: 'Open bay width',
      baySide: 'Open bay (seen from the front)',
    },
    options: {
      baySide: { left: 'On the left', right: 'On the right' },
    },
    allowance: 'The handle on the flap.',
  },
  'furniture.coffee-table-pair': {
    labels: {
      color: 'Frame colour',
      width: 'Long table length',
      depth: 'Long table depth',
      height: 'Long table height',
      sideWidth: 'Square table width',
      sideDepth: 'Square table depth',
      sideHeight: 'Square table height',
      sideX: 'Square table across',
      sideZ: 'Square table forwards',
      sideTurn: 'Square table turn',
    },
  },
};
