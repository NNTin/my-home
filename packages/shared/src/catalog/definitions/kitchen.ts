import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, count, finishChoice, fixedLength, length, number } from './specs';

const MAX_RUN = 4.2;

export const baseCabinet = defineType({
  id: 'kitchen.base-cabinet',
  kind: 'furniture',
  family: 'kitchen',
  name: 'Base cabinet run',
  description:
    'A run of base units under one worktop, on a plinth; doors or drawers, with an optional sink, hob, oven, dishwasher and splashback. The units may end before the worktop does, which then stands on a leg.',
  icon: '🗄️',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  params: {
    frontColor: color('Front colour', '#c4c1ba'),
    worktopColor: color('Worktop colour', '#4b3a2d'),
    width: length('Run length', 2.4, 0.2, MAX_RUN),
    depth: length('Depth', 0.6, 0.45, 0.7),
    height: length('Worktop height', 0.9, 0.8, 0.96),
    unitWidth: length('Unit width', 0.6, 0.3, 1.2),
    fronts: choice('Fronts', {
      'drawer-door': 'Drawer over a door',
      doors: 'Doors',
      drawers: 'Three drawers',
    }),
    sink: choice('Sink', { none: 'None', single: 'Bowl with drainer' }),
    sinkAt: length('Sink centre from the left end', 0.9, 0.2, MAX_RUN),
    sinkWidth: length('Sink width', 0.78, 0.45, 1.2),
    drainer: choice('Drainer', {
      grooved: 'Grooved',
      tray: 'Recessed tray with an outlet and a waste knob',
    }),
    tap: choice('Tap', {
      arc: 'Arc, behind the bowl',
      angular: 'Angular, between bowl and drainer',
    }),
    hob: choice('Hob', { none: 'None', induction: 'Induction', downdraft: 'Induction, downdraft' }),
    hobAt: length('Hob centre from the left end', 1.5, 0.2, MAX_RUN),
    oven: choice('Oven', { none: 'None', 'built-in': 'Built-in' }),
    ovenAt: length('Oven centre from the left end', 1.5, 0.3, MAX_RUN),
    hobUnit: length('Drawer unit under the hob, width', 0, 0, 1.2),
    sinkUnit: length('Door unit under the sink, width', 0, 0, 1.2),
    dishwasher: choice('Dishwasher', { none: 'None', integrated: 'Integrated, behind a front' }),
    dishwasherAt: length('Dishwasher centre from the left end', 0.9, 0.3, MAX_RUN),
    open: length('Open stretch at the right end, without units', 0, 0, MAX_RUN),
    leg: choice('Leg under the worktop', { none: 'None', steel: 'Round steel leg' }),
    legAt: length('Leg centre from the left end', 0.1, 0.04, MAX_RUN),
    legInset: length('Leg centre from the front edge', 0.08, 0.04, 0.66),
    plinth: fixedLength('Plinth height', 0.1),
    worktop: fixedLength('Worktop thickness', 0.04),
    splash: length('Splashback height', 0, 0, 0.36),
    splashColor: color('Splashback colour', '#d6d3cc'),
    carcassColor: color('Carcass colour', '#efeee9', 'design'),
    handleColor: color('Handle colour', '#3a3a3a', 'design'),
    sinkColor: color('Sink colour', '#2e2e2e', 'design'),
    hobColor: color('Hob glass colour', '#141414', 'design'),
    ovenColor: color('Oven colour', '#26282a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'cook', 0.3),
  allowance: {
    above: 0.362,
    front: 0.016,
    why: 'The tap stands on the worktop; the handles are in front of the fronts.',
  },
});

export const wallCabinet = defineType({
  id: 'kitchen.wall-cabinet',
  kind: 'furniture',
  family: 'kitchen',
  name: 'Wall cabinet',
  description:
    'Hangs on a wall; flat push-open doors or doors with bar handles, an optional band over them and an open shelf under them.',
  icon: '🗃️',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.33,
  params: {
    frontColor: color('Front colour', '#b9b5ad'),
    carcassColor: color('Carcass colour', '#efeee9'),
    width: length('Width', 0.68, 0.3, 1.8),
    height: length('Height', 0.68, 0.3, 1.0),
    depth: length('Depth', 0.35, 0.15, 0.45),
    doors: count('Doors', 1, 1, 4),
    frontStyle: choice('Front style', {
      push: 'Push to open',
      handle: 'Bar handles',
      'bottom-bar': 'Bar handles along the bottom',
    }),
    shelf: length('Open shelf under the doors', 0, 0, 0.4),
    band: length('Band over the doors', 0, 0, 0.1),
    handleColor: color('Handle colour', '#3a3a3a', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03, why: 'The door handles.' },
});

const BACK_MAX = 0.3;

export const wallShelf = defineType({
  id: 'kitchen.wall-shelf',
  kind: 'furniture',
  family: 'kitchen',
  name: 'Wall shelf',
  description:
    'An open shelf board on a wall, with an optional rail and hooks below it and an optional low back panel on it.',
  icon: '🪵',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'wall',
  elevation: 1.52,
  params: {
    color: color('Colour', '#3d2c20'),
    finish: finishChoice('Finish', ['plastic.matt', 'wood.veneer']),
    width: length('Length', 3.0, 0.3, MAX_RUN),
    depth: length('Depth', 0.25, 0.12, 0.4),
    height: length('Thickness', 0.03, 0.018, 0.06),
    back: length('Back panel height', 0, 0, BACK_MAX),
    rail: choice('Rail', { none: 'None', hooks: 'Rail with hooks' }),
    railLength: length('Rail length', 0.6, 0.2, MAX_RUN),
    railAt: length('Rail centre from the left end', 1.5, 0.1, MAX_RUN),
    hooks: count('Hooks', 4, 0, 28),
    railDrop: fixedLength('Rail below the board', 0.12),
    railColor: color('Rail colour', '#1f1f1f', 'design'),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: {
    below: 0.175,
    above: BACK_MAX,
    why: 'The rail and its hooks hang under the board; the back panel stands on it.',
  },
});

export const tallCabinet = defineType({
  id: 'kitchen.tall-cabinet',
  kind: 'furniture',
  family: 'kitchen',
  name: 'Tall cabinet',
  description:
    'Floor-to-head cabinet with one door, solid or smoked glass, and shelves inside, or all of glass with two doors.',
  icon: '🍷',
  category: 'Kitchen',
  placement: 'floor',
  mounting: 'floor',
  params: {
    carcassColor: color('Carcass colour', '#efeee9'),
    door: choice('Door', { glass: 'Glass', solid: 'Solid', 'all-glass': 'All glass, two doors' }),
    glassColor: color('Glass colour', '#2b2f33'),
    frontColor: color('Door colour', '#efeee9'),
    width: length('Width', 0.5, 0.3, 0.9),
    height: length('Height', 1.99, 1.2, 2.4),
    depth: length('Depth', 0.48, 0.3, 0.65),
    shelves: count('Shelves', 4, 1, 6),
    glassOpacity: number('Glass opacity', 0.55),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  allowance: { front: 0.03, why: 'The door handle, or the knobs of two glass doors.' },
});

export const kitchen = [baseCabinet, wallCabinet, wallShelf, tallCabinet];
