import type { TypeAbout } from '../about';

export const furnitureAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.sofa': {
    description: 'Three-seater; the backrest is its back.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
    },
  },
  'furniture.table': {
    description: 'Round dining table on a single leg.',
    labels: {
      color: 'Colour',
      diameter: 'Diameter',
      height: 'Height',
    },
  },
  'furniture.dining-table': {
    description: 'Rectangular table top on four slim legs or on two closed steel frames.',
    labels: {
      color: 'Top colour',
      legColor: 'Leg colour',
      legs: 'Legs',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
    },
    options: {
      legs: { corner: 'Four corner legs', frames: 'Two closed steel frames' },
    },
  },
  'furniture.chair': {
    description:
      'Wooden dining chair, upholstered shell chair on four splayed legs, or round chair on four bent legs; the backrest is its back.',
    labels: {
      color: 'Colour',
      style: 'Style',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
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
    },
  },
  'furniture.shoe-cabinet': {
    description: 'Low cabinet with doors over an open shelf; stands with its back to a wall.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      doors: 'Doors',
      shelf: 'Open shelf height',
      handleColor: 'Handle colour',
    },
    allowance: 'The door knobs.',
  },
  'furniture.shoe-rack': {
    description:
      'Open rack: tiers of two bars each between two end frames; stands with its back to a wall.',
    labels: {
      color: 'Frame colour',
      barColor: 'Bar colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      tiers: 'Tiers',
    },
  },
  'furniture.storage-shelf': {
    description: 'Open wooden frame holding rows and columns of pull-out bins.',
    labels: {
      color: 'Frame colour',
      binColor: 'Bin colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      columns: 'Columns',
      rows: 'Rows',
    },
    allowance: 'A bin hangs on its runners, clear of the board over it.',
  },
  'furniture.rug': {
    description: 'A rug or a doormat lying on the floor; walked over, it takes no floor space.',
    labels: {
      color: 'Colour',
      borderColor: 'Border colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Thickness',
    },
  },
  'furniture.corner-sofa': {
    description:
      'Sectional with a chaise at one end, a padded arm at the other and a bed that pulls out in front of the seat; the backrest is its back.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Length with the chaise',
      chaiseWidth: 'Chaise width',
      chaise: 'Chaise (seen from the front)',
      pullOut: 'Bed pulled out',
      height: 'Height',
      seat: 'Seat height',
      footColor: 'Foot colour',
    },
    options: {
      chaise: { left: 'On the left', right: 'On the right' },
    },
  },
  'furniture.tv-lowboard': {
    description:
      'Low sideboard for a television: an open bay with a shelf at one end and a wide flap with a long handle; its back stands against the wall.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      bay: 'Open bay width',
      baySide: 'Open bay (seen from the front)',
      handleColor: 'Handle colour',
    },
    options: {
      baySide: { left: 'On the left', right: 'On the right' },
    },
    allowance: 'The handle on the flap.',
  },
  'furniture.coffee-table-pair': {
    description:
      'Two glass-topped coffee tables on dark metal frames: a long low one with a shelf and a taller square one that stands over it or beside it. One piece of furniture whose second table moves on its own.',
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
      glassColor: 'Glass colour',
      shelfColor: 'Shelf colour',
    },
  },
};
