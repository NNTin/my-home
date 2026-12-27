import type { TypeAbout } from '../about';

export const fixturesAbout: Readonly<Record<string, TypeAbout>> = {
  'fixture.downlight': {
    description: 'Round recessed ceiling light; flush with the ceiling, its housing above it.',
    labels: {
      trimColor: 'Trim colour',
      diameter: 'Diameter',
      light: 'Light colour',
      height: 'Housing depth',
      trim: 'Trim',
    },
    options: {
      light: {
        warm: 'Warm white (2700 K)',
        neutral: 'Neutral white (4000 K)',
        daylight: 'Daylight (6500 K)',
      },
    },
    allowance:
      'The trim is under the ceiling; the light hangs lower, to light the ceiling around it softly.',
  },
  'fixture.radiator': {
    description:
      'Compact panel radiator on wall brackets, with a top grille and a thermostat valve; one, two or three panels by its depth.',
    labels: {
      color: 'Colour',
      width: 'Width',
      height: 'Height',
      depth: 'Depth from the wall',
      valveSide: 'Valve side',
      wallGap: 'Gap to the wall',
      valveColor: 'Valve colour',
    },
    options: {
      valveSide: { right: 'Right', left: 'Left' },
    },
    allowance: 'The valve is at one end, and its pipe goes down towards the floor.',
  },
};
