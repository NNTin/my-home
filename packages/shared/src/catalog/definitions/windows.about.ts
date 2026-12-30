import type { TypeAbout } from '../about';

export const windowsAbout: Readonly<Record<string, TypeAbout>> = {
  'window.casement': {
    labels: {
      handleSide: 'Handle',
      boardColor: 'Window board colour',
      shutter: 'Roller shutter',
      curtainHem: 'Curtain hem above the floor',
      curtainFabric: 'Curtain width, laid flat',
      curtainLining: 'Curtain lining colour',
      frameSetback: 'Frame set back from the outside',
      glassDepth: 'Glass thickness',
      frostedColor: 'Frosted glass colour',
      frostedOpacity: 'Frosted glass opacity',
      boardThickness: 'Window board thickness',
      boardOverhang: 'Window board overhang',
      sillColor: 'Outside sill colour',
      sillOverhang: 'Outside sill overhang',
      curtainRodHeight: 'Curtain rod above the opening',
      curtainRodReach: 'Curtain rod beyond the opening',
    },
    options: {
      shutter: { outside: 'Box outside', inside: 'Box inside' },
      curtain: { both: 'Both sides' },
    },
    allowance:
      'The curtain, its folds and its rod on the room side, the rod past the opening by its reach, down to the floor, in front of a lowered box over the window; the shutter box above and outside; the window board and the outside sill.',
  },
  'window.tilt-turn': {
    labels: {
      handleSide: 'Handle',
      boardColor: 'Window board colour',
      shutter: 'Roller shutter',
      curtainHem: 'Curtain hem above the floor',
      curtainFabric: 'Curtain width, laid flat',
      curtainLining: 'Curtain lining colour',
      frameSetback: 'Frame set back from the outside',
      glassDepth: 'Glass thickness',
      frostedColor: 'Frosted glass colour',
      frostedOpacity: 'Frosted glass opacity',
      boardThickness: 'Window board thickness',
      boardOverhang: 'Window board overhang',
      sillColor: 'Outside sill colour',
      sillOverhang: 'Outside sill overhang',
      curtainRodHeight: 'Curtain rod above the opening',
      curtainRodReach: 'Curtain rod beyond the opening',
    },
    options: {
      shutter: { outside: 'Box outside', inside: 'Box inside' },
      curtain: { both: 'Both sides' },
    },
    allowance:
      'The curtain, its folds and its rod on the room side, the rod past the opening by its reach, down to the floor, in front of a lowered box over the window; the shutter box above and outside; the window board and the outside sill.',
  },
  'window.roof': {
    allowance: 'The cladding frame stands proud of the roof.',
  },
};
