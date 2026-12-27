import { inFront } from '../spots';
import { defineType, type TypeDefinition } from '../types';
import { choice, color, count, length } from './specs';

const WHITE = '#f2f1ec';
const BRASS = '#c9a04a';
const RGB_WHITE = '#ffffff';

const cubeFrame = {
  color: color('Colour', WHITE),
  width: length('Width', 0.77, 0.4, 1.5),
  height: length('Height', 1.47, 0.4, 2.0),
  depth: length('Depth', 0.39, 0.3, 0.45),
  columns: count('Columns', 2, 1, 4),
  rows: count('Rows', 4, 1, 5),
};

const tower = <const Id extends string>(
  type: Omit<TypeDefinition<Id>, 'kind' | 'family' | 'placement' | 'mounting'>,
) =>
  defineType({
    ...type,
    kind: 'furniture',
    family: 'furniture',
    placement: 'floor',
    mounting: 'floor',
    snapping: { wall: 'back' },
    footprint: 'rectangle',
  });

export const cubeTowerDoors = tower({
  id: 'furniture.cube-tower-doors',
  name: 'Cube tower with inserts',
  description:
    'Freestanding cube shelf, two columns by four rows, with inserts from the top down: glass doors with a glass shelf, then two drawers per cube, then a door per cube.',
  icon: '🗄️',
  category: 'Work room',
  params: {
    ...cubeFrame,
    glassRows: count('Rows with glass doors', 2, 0, 5),
    drawerRows: count('Rows with drawers', 1, 0, 5),
    doorRows: count('Rows with doors', 1, 0, 5),
    knobColor: color('Knob colour', '#c4c4c0', 'design'),
    glassColor: color('Glass colour', '#dcebea', 'design'),
  },
  allowance: { front: 0.02, why: 'The knobs on the drawers and doors.' },
});

export const cubeTowerOpen = tower({
  id: 'furniture.cube-tower-open',
  name: 'Open cube tower',
  description: 'Freestanding cube shelf, two columns by four rows, every cube open.',
  icon: '🔲',
  category: 'Work room',
  params: cubeFrame,
});

export const desk = defineType({
  id: 'furniture.desk',
  kind: 'furniture',
  family: 'furniture',
  name: 'Desk',
  description:
    'Work desk with panel sides or an adjustable T-base, a drawer pedestal at either end and an optional privacy panel.',
  icon: '🖥️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#c9b18f'),
    width: length('Width', 1.4, 0.8, 2.2),
    depth: length('Depth', 0.7, 0.5, 0.9),
    height: length('Worktop height', 0.75, 0.62, 1.25),
    base: choice('Base', { panels: 'Panel sides', 'sit-stand': 'Sit/stand T-base' }),
    baseColor: color('T-base colour', '#858889'),
    screenWidth: length('Privacy panel width', 0, 0, 1.8),
    use: choice('Use', { work: 'Work', reading: 'Reading' }),
    pedestal: choice('Drawer pedestal (seen from the front)', {
      right: 'On the right',
      left: 'On the left',
      none: 'None',
    }),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: (values) => inFront('sit', values.use === 'reading' ? 'read' : 'code')(values),
  allowance: { above: 0.34, why: 'The privacy panel sits above the worktop.' },
});

export const hutch = defineType({
  id: 'furniture.hutch',
  kind: 'furniture',
  family: 'furniture',
  name: 'Hutch with LED strip',
  description:
    'White hutch: a sideboard with glass-front bays and drawers under an oak worktop, an oak back panel, and an upper cabinet with a door between open shelves; an RGB LED strip under the upper cabinet lights the worktop.',
  icon: '🗃️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', WHITE),
    woodColor: color('Worktop and back colour', '#a07e56'),
    lightColor: color('LED strip colour', RGB_WHITE),
    width: length('Width', 1.08, 0.8, 1.6),
    height: length('Height', 1.8, 1.4, 2.2),
    depth: length('Depth (worktop)', 0.41, 0.32, 0.55),
    worktop: length('Worktop height', 0.9, 0.7, 1.0),
    upperDepth: length('Upper cabinet depth', 0.23, 0.15, 0.32),
    upperHeight: length('Upper cabinet height', 0.38, 0.25, 0.55),
    handleColor: color('Handle colour', BRASS, 'design'),
    glassColor: color('Glass colour', '#dcebea', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  light: { rgb: 'lightColor' },
});

export const printerCabinet = defineType({
  id: 'furniture.printer-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Low cabinet with LED strip',
  description:
    'Low white cabinet on short brass feet: two doors with arched panels and round knobs, and open compartments with a shelf beside them; an RGB LED strip along its back or under it.',
  icon: '🖨️',
  category: 'Work room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', WHITE),
    lightColor: color('LED strip colour', RGB_WHITE),
    width: length('Width', 0.9, 0.6, 1.2),
    height: length('Height', 0.63, 0.45, 0.9),
    depth: length('Depth', 0.42, 0.3, 0.6),
    openSide: choice('Open compartments (seen from the front)', {
      right: 'On the right',
      left: 'On the left',
    }),
    strip: choice('LED strip', {
      back: 'Along the back, lighting the wall',
      under: 'Under the cabinet, lighting the floor',
      none: 'None',
    }),
    knobColor: color('Knob and feet colour', BRASS, 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03, why: 'The round knobs on the doors.' },
  light: { rgb: 'lightColor' },
});

export const workRoom = [hutch, cubeTowerDoors, cubeTowerOpen, printerCabinet];
