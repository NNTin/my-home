import { FACING_ITS_FRONT, inFront, seatsAround, sizeOfSpots, SPOT_REACH } from '../spots';
import { defineType } from '../types';
import { choice, color, count, fixedLength, length } from './specs';

export const PEGBOARD = 0.7;
export const COUNTER_DESK = 0.75;

export const laptop = defineType({
  id: 'furniture.laptop',
  kind: 'furniture',
  family: 'furniture',
  name: 'Laptop',
  description:
    'An open laptop: a thin base with its keyboard and a screen leaning back from its hinge. It stands on a desk or a table at their height.',
  icon: '💻',
  category: 'Office',
  placement: 'floor',
  mounting: 'floor',
  elevation: 0.75,
  params: {
    color: color('Colour', '#3a3d42'),
    screenColor: color('Screen colour', '#1d2a3a'),
    width: length('Width', 0.34, 0.28, 0.42),
    depth: length('Depth', 0.24, 0.2, 0.3),
    height: length('Height when open', 0.24, 0.18, 0.3),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
});

export const conferenceTable = defineType({
  id: 'furniture.conference-table',
  kind: 'furniture',
  family: 'furniture',
  name: 'Conference table',
  description:
    'A long meeting table for six to ten people: a top with rounded corners on two panel legs set in from its ends. Its seats are round all four sides.',
  icon: '🗂️',
  category: 'Meeting room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Top colour', '#b08a5e'),
    legColor: color('Leg colour', '#3b4048'),
    width: length('Length', 2.4, 1.6, 3.6),
    depth: length('Width', 1.1, 0.9, 1.4),
    height: fixedLength('Height', 0.75),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: seatsAround('meet'),
});

export const workbench = defineType({
  id: 'furniture.workbench',
  kind: 'furniture',
  family: 'furniture',
  name: 'Workbench',
  description:
    'A sturdy workbench: a thick wooden top on a steel frame with a shelf below, and a pegboard with tools on its back. A printer or a tool box stands on its top.',
  icon: '🛠️',
  category: 'Workshop',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Top colour', '#c49a6c'),
    frameColor: color('Frame colour', '#3b4048'),
    boardColor: color('Pegboard colour', '#d9cdb6'),
    width: length('Width', 1.6, 1.0, 2.4),
    depth: length('Depth', 0.7, 0.5, 0.9),
    height: length('Worktop height', 0.9, 0.8, 1.0),
    pegboard: choice('Pegboard', { back: 'On its back, with tools', none: 'None' }),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { above: PEGBOARD, why: 'The pegboard and its tools stand on the back of the top.' },
  spots: inFront('stand', 'build'),
});

export const toolCabinet = defineType({
  id: 'furniture.tool-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Tool cabinet',
  description:
    'A rolling tool cabinet: a steel carcass with shallow drawers, a bar handle on each, on four castors.',
  icon: '🧰',
  category: 'Workshop',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#b8322a'),
    width: length('Width', 0.7, 0.5, 1.0),
    depth: length('Depth', 0.46, 0.4, 0.6),
    height: length('Height', 0.9, 0.7, 1.1),
    drawers: count('Drawers', 6, 3, 8),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'build'),
});

export const coatRack = defineType({
  id: 'furniture.coat-rack',
  kind: 'furniture',
  family: 'furniture',
  name: 'Coat rack',
  description: 'A standing coat rack: a round foot, a pole and two crossed pegs at the top.',
  icon: '🧥',
  category: 'Reception',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#2b2b2b'),
    diameter: length('Foot diameter', 0.45, 0.35, 0.6),
    height: length('Height', 1.75, 1.5, 1.9),
  },
  snapping: { wall: 'none' },
  footprint: 'ellipse',
  spots: inFront('stand', 'arrive'),
});

export const receptionCounter = defineType({
  id: 'furniture.reception-counter',
  kind: 'furniture',
  family: 'furniture',
  name: 'Reception counter',
  description:
    'A reception counter: a closed front panel with a high ledge for visitors, and a desk-height worktop behind it for whoever receives them.',
  icon: '🛎️',
  category: 'Reception',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Front colour', '#e8e2d6'),
    topColor: color('Ledge colour', '#b08a5e'),
    width: length('Width', 1.8, 1.2, 2.6),
    depth: length('Depth', 0.7, 0.6, 0.9),
    height: length('Ledge height', 1.1, 1.0, 1.15),
  },
  snapping: { wall: 'none' },
  footprint: 'rectangle',
  spots: (values) => [
    ...inFront('stand', 'arrive')(values),
    {
      at: [0, -sizeOfSpots(values).depth / 2 - SPOT_REACH],
      yaw: FACING_ITS_FRONT,
      posture: 'sit',
      activity: 'operate',
    },
  ],
});

export const bookshelf = defineType({
  id: 'furniture.bookshelf',
  kind: 'furniture',
  family: 'furniture',
  name: 'Bookshelf',
  description:
    'An open bookshelf: sides, a back and evenly spaced shelves, each with rows of books leaning in groups.',
  icon: '📚',
  category: 'Library',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Colour', '#efe9df'),
    width: length('Width', 0.9, 0.4, 1.2),
    depth: length('Depth', 0.32, 0.25, 0.4),
    height: length('Height', 2.0, 0.8, 2.4),
    shelves: count('Shelves', 5, 2, 7),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'browse'),
});

export const agentHq = [
  laptop,
  conferenceTable,
  workbench,
  toolCabinet,
  coatRack,
  receptionCounter,
  bookshelf,
];
