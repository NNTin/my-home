import type { TypeAbout } from '../about';

export const fixturesAbout: Readonly<Record<string, TypeAbout>> = {
  'fixture.downlight': {
    description: 'Round recessed ceiling light; flush with the ceiling, its housing above it.',
    labels: {
      light: 'Light colour',
      height: 'Housing depth',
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
      depth: 'Depth from the wall',
      wallGap: 'Gap to the wall',
    },
    allowance: 'The valve is at one end, and its pipe goes down towards the floor.',
  },
};
