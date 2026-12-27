import type { TypeAbout } from '../about';

export const bathAbout: Readonly<Record<string, TypeAbout>> = {
  'bath.corner-tub': {
    description:
      'A bathtub for a corner, its back and one side at the walls, with a rounded apron in front. A mixer with a hand shower and its holder may hang on one of the two walls, over the rim.',
    labels: {
      apronColor: 'Apron colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Rim height',
      corner: 'Corner',
      mixer: 'Mixer with a hand shower',
      mixerFrom: 'Mixer from the corner',
      rim: 'Rim width',
      bowl: 'Bowl depth',
      mixerAbove: 'Mixer above the rim',
      metalColor: 'Fittings colour',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
      mixer: { none: 'None', back: 'On the back wall', side: 'On the side wall' },
    },
    allowance: 'The mixer and its hand shower hang on the wall over the rim.',
  },
  'bath.shower': {
    description:
      'A shower in a corner, level with the floor or on a tiled step with a metal edge trim: glass in front and on one side, entered by a door in the side or by two doors that meet at the free corner, and a rail with a head and a hand shower at the back wall. The drain is a channel along the back or the side wall, and a thermostat mixer on the side wall may hold the hand shower.',
    labels: {
      width: 'Width',
      depth: 'Depth',
      height: 'Top of the glass above the floor',
      corner: 'Corner',
      step: 'Step height',
      entry: 'Entry',
      stepColor: 'Step tile colour',
      drain: 'Drain',
      mixer: 'Mixer',
      mixerHeight: 'Mixer above the shower floor',
      glassColor: 'Glass colour',
      metalColor: 'Fittings colour',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
      entry: { side: 'A door in the side', corner: 'Two doors that meet at the free corner' },
      drain: { back: 'A channel along the back wall', side: 'A channel along the side wall' },
      mixer: { none: 'None', side: 'A thermostat on the side wall, with the hand shower' },
    },
    allowance: 'The door handles: on the side, and on the front door of a corner entry.',
  },
  'bath.toilet': {
    description: 'Hangs on a wall, clear of the floor, with its flush plate on the wall above it.',
    labels: {
      depth: 'Depth from the wall',
      width: 'Width',
      height: 'Height',
      plate: 'Flush plate above the seat',
      plateColor: 'Flush plate colour',
    },
    allowance: 'The flush plate is on the wall above the pan.',
  },
  'bath.vanity': {
    description: 'A wall-hung cabinet with drawers under a ceramic washbasin with its tap.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      drawers: 'Drawers',
      basin: 'Basin thickness',
      handleColor: 'Handle colour',
    },
    allowance: 'The tap stands on the basin; the drawer handles.',
  },
  'bath.ledge': {
    description:
      'A tiled wall in front of a wall, with a shelf on top: behind a bathtub, under a window, around pipes. Up to the ceiling it is a pre-wall, and an end that shows may take the tile of the top.',
    labels: {
      color: 'Tile colour',
      topColor: 'Top colour',
      width: 'Length',
      depth: 'Depth',
      height: 'Height',
      ends: 'Ends in the tile of the top (seen from the front)',
      top: 'Top thickness',
    },
    options: {
      ends: { none: 'None', left: 'The left end', right: 'The right end', both: 'Both ends' },
    },
  },
  'bath.corner-panel': {
    description:
      'A tiled panel across a corner, from the floor up, its back and one side at the walls: the boxing in front of a pipe.',
    labels: {
      color: 'Tile colour',
      width: 'Width along the back',
      depth: 'Depth along the side',
      height: 'Height',
      corner: 'Corner',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
    },
  },
  'bath.trolley': {
    description:
      'A freestanding wooden trolley on four castors: open sides, slatted shelves and a rail frame round the top.',
    labels: {
      color: 'Wood colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
      shelves: 'Shelves',
      casterColor: 'Castor colour',
    },
  },
  'bath.mirror-cabinet': {
    description: 'A shallow cabinet on the wall over a washbasin, with mirrored doors.',
    labels: {
      color: 'Body colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      doors: 'Doors',
      mirrorColor: 'Mirror colour',
    },
  },
  'bath.laundry-hamper': {
    description:
      'A tapered, rounded rectangular hamper with woven-look sides and a perforated lid.',
    labels: {
      color: 'Colour',
      width: 'Width',
      depth: 'Depth',
      height: 'Height',
    },
  },
};
