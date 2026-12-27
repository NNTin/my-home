import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

const corner = choice('Corner', { left: 'Wall on the left', right: 'Wall on the right' });

export const cornerTub = defineType({
  id: 'bath.corner-tub',
  kind: 'furniture',
  family: 'bath',
  name: 'Corner bathtub',
  description:
    'A bathtub for a corner, its back and one side at the walls, with a rounded apron in front. A mixer with a hand shower and its holder may hang on one of the two walls, over the rim.',
  icon: '🛁',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    apronColor: color('Apron colour', '#5f6266'),
    width: length('Width', 1.4, 1.2, 1.7),
    depth: length('Depth', 1.4, 1.2, 1.7),
    height: length('Rim height', 0.58, 0.45, 0.7),
    corner,
    mixer: choice('Mixer with a hand shower', {
      none: 'None',
      back: 'On the back wall',
      side: 'On the side wall',
    }),
    mixerFrom: length('Mixer from the corner', 0.7, 0.3, 1.5),
    rim: fixedLength('Rim width', 0.07),
    bowl: fixedLength('Bowl depth', 0.42),
    mixerAbove: fixedLength('Mixer above the rim', 0.17),
    metalColor: color('Fittings colour', '#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'corner',
  allowance: { above: 0.22, why: 'The mixer and its hand shower hang on the wall over the rim.' },
});

export const shower = defineType({
  id: 'bath.shower',
  kind: 'furniture',
  family: 'bath',
  name: 'Walk-in shower',
  description:
    'A shower in a corner, level with the floor or on a tiled step with a metal edge trim: glass in front and on one side, entered by a door in the side or by two doors that meet at the free corner, and a rail at the back wall: in its middle with a head and a hand shower, or near the side wall as a plain riser with a slider. The drain is a channel along the back or the side wall, and a thermostat mixer on the side wall may hold the hand shower.',
  icon: '🚿',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    width: length('Width', 0.9, 0.7, 1.8),
    depth: length('Depth', 0.9, 0.7, 1.8),
    height: length('Top of the glass above the floor', 2.0, 1.8, 2.2),
    corner,
    step: length('Step height', 0, 0, 0.3),
    entry: choice('Entry', {
      side: 'A door in the side',
      corner: 'Two doors that meet at the free corner',
    }),
    stepColor: color('Step tile colour', '#c2b7a8'),
    drain: choice('Drain', {
      back: 'A channel along the back wall',
      side: 'A channel along the side wall',
    }),
    mixer: choice('Mixer', {
      none: 'None',
      side: 'A thermostat on the side wall, with the hand shower',
    }),
    mixerHeight: length('Mixer above the shower floor', 1.1, 0.8, 1.5),
    rail: choice('Rail', {
      middle: 'In the middle of the back wall, with an arm and a head',
      side: 'Near the side wall, a riser with a slider and no head',
    }),
    railFrom: length('Riser from the side wall', 0.25, 0.15, 0.6),
    glassColor: color('Glass colour', '#dfeaf0', 'design'),
    metalColor: color('Fittings colour', '#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    sides: 0.037,
    front: 0.037,
    why: 'The door handles: on the side, and on the front door of a corner entry.',
  },
});

export const toilet = defineType({
  id: 'bath.toilet',
  kind: 'furniture',
  family: 'bath',
  name: 'Wall-hung toilet',
  description: 'Hangs on a wall, clear of the floor, with its flush plate on the wall above it.',
  icon: '🚽',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.08,
  params: {
    depth: length('Depth from the wall', 0.54, 0.48, 0.6),
    width: fixedLength('Width', 0.36),
    height: fixedLength('Height', 0.35),
    plate: fixedLength('Flush plate above the seat', 0.58),
    plateColor: color('Flush plate colour', '#f2f2f0', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.6625, why: 'The flush plate is on the wall above the pan.' },
});

export const vanity = defineType({
  id: 'bath.vanity',
  kind: 'furniture',
  family: 'bath',
  name: 'Washbasin cabinet',
  description: 'A wall-hung cabinet with drawers under a ceramic washbasin with its tap.',
  icon: '🚰',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 0.3,
  params: {
    color: color('Colour', '#f4f4f2'),
    width: length('Width', 0.6, 0.4, 1.4),
    depth: length('Depth', 0.46, 0.35, 0.55),
    height: length('Height', 0.55, 0.35, 0.7),
    drawers: count('Drawers', 2, 1, 3),
    basin: fixedLength('Basin thickness', 0.05),
    handleColor: color('Handle colour', '#b9bdc1', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: 0.201, front: 0.01, why: 'The tap stands on the basin; the drawer handles.' },
});

export const ledge = defineType({
  id: 'bath.ledge',
  kind: 'furniture',
  family: 'bath',
  name: 'Tiled ledge',
  description:
    'A tiled wall in front of a wall, with a shelf on top: behind a bathtub, under a window, around pipes. Up to the ceiling it is a pre-wall, and an end that shows may take the tile of the top. Its front is one colour or shows the joints of 20 x 50 cm tiles laid flat, the courses counted from the floor, and a toilet-roll holder may hang on it.',
  icon: '🧱',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Tile colour', '#ded5cc'),
    topColor: color('Top colour', '#8f8b86'),
    width: length('Length', 2.0, 0.3, 4.0),
    depth: length('Depth', 0.2, 0.08, 0.6),
    height: length('Height', 1.05, 0.2, 2.6),
    ends: choice('Ends in the tile of the top (seen from the front)', {
      none: 'None',
      left: 'The left end',
      right: 'The right end',
      both: 'Both ends',
    }),
    top: fixedLength('Top thickness', 0.012),
    tiles: choice('Tiles', {
      plain: 'One colour, no joints',
      joints: 'The joints of 20 x 50 cm tiles on the front, of 60 cm tiles on the top and the ends',
    }),
    holder: choice('Toilet-roll holder on the front', {
      none: 'None',
      left: 'Measured from the left end',
      right: 'Measured from the right end',
    }),
    holderFrom: length('Holder from that end', 0.05, 0.03, 2.0),
    holderHeight: length('Holder above the floor', 1.0, 0.3, 1.4),
    metalColor: color('Holder colour', '#c3c7cb', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    front: 0.13,
    why: 'The toilet-roll holder and its roll, when the front carries one.',
  },
});

export const cornerPanel = defineType({
  id: 'bath.corner-panel',
  kind: 'furniture',
  family: 'bath',
  name: 'Tiled corner',
  description:
    'A tiled panel across a corner, from the floor up, its back and one side at the walls: the boxing in front of a pipe. It is one colour or shows the joints of 60 cm tiles, counted from the floor.',
  icon: '📐',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Tile colour', '#97856f'),
    width: length('Width along the back', 0.3, 0.1, 1.0),
    depth: length('Depth along the side', 0.3, 0.1, 1.0),
    height: length('Height', 2.15, 0.2, 2.6),
    corner,
    tiles: choice('Tiles', {
      plain: 'One colour, no joints',
      joints: 'The joints of 60 cm tiles',
    }),
  },
  snapping: { wall: 'back' },
  footprint: 'chamfer',
});

export const trolley = defineType({
  id: 'bath.trolley',
  kind: 'furniture',
  family: 'bath',
  name: 'Wooden trolley',
  description:
    'A freestanding wooden trolley on four castors: open sides, slatted shelves and a rail frame round the top.',
  icon: '🛒',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Wood colour', '#a07846'),
    width: length('Width', 0.48, 0.3, 0.8),
    depth: length('Depth', 0.3, 0.2, 0.5),
    height: length('Height', 0.72, 0.5, 1.0),
    shelves: count('Shelves', 3, 2, 4),
    casterColor: color('Castor colour', '#2b2b2b', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const mirrorCabinet = defineType({
  id: 'bath.mirror-cabinet',
  kind: 'furniture',
  family: 'bath',
  name: 'Mirror cabinet',
  description: 'A shallow cabinet on the wall over a washbasin, with mirrored doors.',
  icon: '🪞',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.34,
  params: {
    color: color('Body colour', '#ecebe8'),
    width: length('Width', 0.57, 0.4, 1.2),
    height: length('Height', 0.72, 0.4, 0.9),
    depth: length('Depth', 0.15, 0.1, 0.22),
    doors: count('Doors', 2, 1, 3),
    mirrorColor: color('Mirror colour', '#c9d1d5', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const laundryHamper = defineType({
  id: 'bath.laundry-hamper',
  kind: 'furniture',
  family: 'bath',
  name: 'Laundry hamper',
  description: 'A tapered, rounded rectangular hamper with woven-look sides and a perforated lid.',
  icon: '🧺',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#e9e5d8'),
    width: length('Width', 0.33, 0.25, 0.55),
    depth: length('Depth', 0.32, 0.24, 0.5),
    height: length('Height', 0.56, 0.35, 0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const fitting = defineType({
  id: 'bath.fitting',
  kind: 'furniture',
  family: 'bath',
  name: 'Wall fitting',
  description:
    'A small chrome fitting on a tiled wall: a round or oval cover over a valve or a pipe, or a hook: a rose with a peg that turns up at its tip.',
  icon: '🔘',
  category: 'Bath room',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.5,
  params: {
    kind: choice('Kind', { round: 'A round cover', hook: 'A towel hook' }),
    color: color('Colour', '#c3c7cb'),
    width: length('Width', 0.08, 0.03, 0.2),
    height: length('Height', 0.08, 0.03, 0.2),
    depth: length('Depth', 0.02, 0.01, 0.1),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
});

export const bath = [
  cornerTub,
  shower,
  toilet,
  vanity,
  ledge,
  cornerPanel,
  trolley,
  mirrorCabinet,
  laundryHamper,
  fitting,
];
