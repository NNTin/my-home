import type { TypeAbout } from '../about';

export const displayCabinetAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.display-cabinet': {
    labels: {
      color: 'Cabinet colour',
      lightColor: 'Shelf light colour',
      light: 'Shelf lights',
      layout: 'Front layout',
      frames: 'Glazed door frames',
    },
    options: {
      light: { off: 'None' },
      layout: {
        'glazed-upper': 'Two glazed bays over solid doors',
        'glazed-lower': 'Solid door over a glazed bay',
        'glazed-left': 'Glazed column beside a solid door',
        'glazed-right': 'Solid door, its handle at the top, beside a glazed column',
        'glazed-open': 'Glazed doors over a drawer and doors, beside an open column over drawers',
        'glazed-doors': 'Two doors, glass over a panel in each, with a knob',
      },
      frames: { body: 'The cabinet colour' },
    },
    allowance: 'The pull projects from the cabinet front.',
  },
};
