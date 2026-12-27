import type { TypeAbout } from '../about';

export const kitchenAbout: Readonly<Record<string, TypeAbout>> = {
  'kitchen.base-cabinet': {
    description:
      'A run of base units under one worktop, on a plinth; doors or drawers, with an optional sink, hob, oven, dishwasher and splashback. The units may end before the worktop does, which then stands on a leg.',
    labels: {
      width: 'Run length',
      height: 'Worktop height',
      sinkAt: 'Sink centre from the left end',
      hobAt: 'Hob centre from the left end',
      ovenAt: 'Oven centre from the left end',
      hobUnit: 'Drawer unit under the hob, width',
      sinkUnit: 'Door unit under the sink, width',
      dishwasherAt: 'Dishwasher centre from the left end',
      open: 'Open stretch at the right end, without units',
      leg: 'Leg under the worktop',
      legAt: 'Leg centre from the left end',
      legInset: 'Leg centre from the front edge',
      plinth: 'Plinth height',
      worktop: 'Worktop thickness',
      splash: 'Splashback height',
      splashColor: 'Splashback colour',
      hobColor: 'Hob glass colour',
    },
    options: {
      fronts: { 'drawer-door': 'Drawer over a door', drawers: 'Three drawers' },
      sink: { single: 'Bowl with drainer' },
      drainer: { tray: 'Recessed tray with an outlet and a waste knob' },
      tap: { arc: 'Arc, behind the bowl', angular: 'Angular, between bowl and drainer' },
      hob: { downdraft: 'Induction, downdraft' },
      oven: { 'built-in': 'Built-in' },
      dishwasher: { integrated: 'Integrated, behind a front' },
      leg: { steel: 'Round steel leg' },
    },
    allowance: 'The tap stands on the worktop; the handles are in front of the fronts.',
  },
  'kitchen.wall-cabinet': {
    description:
      'Hangs on a wall; flat push-open doors or doors with bar handles, an optional band over them and an open shelf under them.',
    labels: {
      shelf: 'Open shelf under the doors',
      band: 'Band over the doors',
    },
    options: {
      frontStyle: {
        push: 'Push to open',
        handle: 'Bar handles',
        'bottom-bar': 'Bar handles along the bottom',
      },
    },
    allowance: 'The door handles.',
  },
  'kitchen.wall-shelf': {
    description:
      'An open shelf board on a wall, with an optional rail and hooks below it and an optional low back panel on it.',
    labels: {
      width: 'Length',
      height: 'Thickness',
      back: 'Back panel height',
      railAt: 'Rail centre from the left end',
      railDrop: 'Rail below the board',
    },
    options: {
      rail: { hooks: 'Rail with hooks' },
    },
    allowance: 'The rail and its hooks hang under the board; the back panel stands on it.',
  },
  'kitchen.tall-cabinet': {
    description:
      'Floor-to-head cabinet with one door, solid or smoked glass, and shelves inside, or all of glass with two doors.',
    labels: {
      frontColor: 'Door colour',
    },
    options: {
      door: { 'all-glass': 'All glass, two doors' },
    },
    allowance: 'The door handle, or the knobs of two glass doors.',
  },
};
