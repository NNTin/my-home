import type { TypeAbout } from '../about';

export const fixturesAbout: Readonly<Record<string, TypeAbout>> = {
  'fixture.downlight': {
    labels: {
      light: 'Light colour',
      height: 'Housing depth',
    },
    options: {
      light: {
        warm: 'Warm white (2700 K)',
        neutral: 'Neutral white (3500 K)',
        daylight: 'Daylight (5000 K)',
      },
    },
    allowance:
      'The trim is under the ceiling; the light hangs lower, to light the ceiling around it softly.',
  },
  'fixture.ceiling-panel': {
    labels: {
      diameter: 'Size',
      light: 'Light colour',
      height: 'Thickness',
    },
    options: {
      light: {
        warm: 'Warm white (2700 K)',
        neutral: 'Neutral white (4000 K)',
        daylight: 'Daylight (5000 K)',
      },
    },
    allowance:
      'It is mounted on the ceiling and hangs below it; its light hangs lower, to light the ceiling around it softly.',
  },
  'fixture.smoke-detector': {
    labels: {
      height: 'Thickness',
    },
    allowance: 'It is mounted on the ceiling and hangs below it.',
  },
  'fixture.radiator': {
    labels: {
      depth: 'Depth from the wall',
      wallGap: 'Gap to the wall',
    },
    allowance: 'The valve is at one end, and its pipe goes down towards the floor.',
  },
  'fixture.door-canopy': {
    labels: {
      depth: 'Projection from the wall',
      height: 'Rise to the wall rail',
    },
  },
  'fixture.outdoor-lamp': {
    labels: {
      depth: 'Depth from the wall',
    },
  },
  'fixture.outdoor-tap': {
    labels: {
      width: 'Rosette diameter',
      depth: 'Reach from the wall',
    },
  },
};
