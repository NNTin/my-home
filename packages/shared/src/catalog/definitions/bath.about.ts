import type { TypeAbout } from '../about';

export const bathAbout: Readonly<Record<string, TypeAbout>> = {
  'bath.corner-tub': {
    labels: {
      height: 'Rim height',
      mixer: 'Mixer with a hand shower',
      mixerFrom: 'Mixer from the corner',
      rim: 'Rim width',
      bowl: 'Bowl depth',
      mixerAbove: 'Mixer above the rim',
      metalColor: 'Fittings colour',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
      mixer: { back: 'On the back wall', side: 'On the side wall' },
    },
    allowance: 'The mixer and its hand shower hang on the wall over the rim.',
  },
  'bath.shower': {
    labels: {
      height: 'Top of the glass above the floor',
      step: 'Step height',
      stepColor: 'Step tile colour',
      mixerHeight: 'Mixer above the shower floor',
      railFrom: 'Riser from the side wall',
      metalColor: 'Fittings colour',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
      entry: { side: 'A door in the side', corner: 'Two doors that meet at the free corner' },
      drain: { back: 'A channel along the back wall', side: 'A channel along the side wall' },
      mixer: { side: 'A thermostat on the side wall, with the hand shower' },
      rail: {
        middle: 'In the middle of the back wall, with an arm and a head',
        side: 'Near the side wall, a riser with a slider and no head',
      },
    },
    allowance: 'The door handles: on the side, and on the front door of a corner entry.',
  },
  'bath.toilet': {
    labels: {
      depth: 'Depth from the wall',
      plate: 'Flush plate above the seat',
      plateColor: 'Flush plate colour',
    },
    allowance: 'The flush plate is on the wall above the pan.',
  },
  'bath.vanity': {
    labels: {
      basin: 'Basin thickness',
    },
    allowance: 'The tap stands on the basin; the drawer handles.',
  },
  'bath.ledge': {
    labels: {
      color: 'Tile colour',
      width: 'Length',
      ends: 'Ends in the tile of the top (seen from the front)',
      top: 'Top thickness',
      holder: 'Toilet-roll holder on the front',
      holderFrom: 'Holder from that end',
      holderHeight: 'Holder above the floor',
      metalColor: 'Holder colour',
    },
    options: {
      ends: { left: 'The left end', right: 'The right end', both: 'Both ends' },
      tiles: {
        plain: 'One colour, no joints',
        joints:
          'The joints of 20 x 50 cm tiles on the front, of 60 cm tiles on the top and the ends',
      },
      holder: { left: 'Measured from the left end', right: 'Measured from the right end' },
    },
    allowance: 'The toilet-roll holder and its roll, when the front carries one.',
  },
  'bath.corner-panel': {
    labels: {
      color: 'Tile colour',
      width: 'Width along the back',
      depth: 'Depth along the side',
    },
    options: {
      corner: { left: 'Wall on the left', right: 'Wall on the right' },
      tiles: { plain: 'One colour, no joints', joints: 'The joints of 60 cm tiles' },
    },
  },
  'bath.trolley': {
    labels: {
      color: 'Wood colour',
      casterColor: 'Castor colour',
    },
  },
  'bath.mirror-cabinet': {
    labels: {
      color: 'Body colour',
    },
  },
  'bath.fitting': {
    options: {
      kind: { round: 'A round cover', hook: 'A towel hook' },
    },
  },
};
