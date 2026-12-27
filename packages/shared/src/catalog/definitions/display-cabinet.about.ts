import type { TypeAbout } from '../about';

export const displayCabinetAbout: Readonly<Record<string, TypeAbout>> = {
  'furniture.display-cabinet': {
    description:
      'Lit display cabinet with glazed and solid fronts, or beside an open column of shelves, for floor or wall mounting.',
    labels: {
      color: 'Cabinet colour',
      lightColor: 'Shelf light colour',
      light: 'Shelf lights',
      width: 'Width',
      height: 'Height',
      depth: 'Depth',
      layout: 'Front layout',
      frames: 'Glazed door frames',
    },
    options: {
      light: { on: 'On', off: 'None' },
      layout: {
        'glazed-upper': 'Two glazed bays over solid doors',
        'glazed-lower': 'Solid door over a glazed bay',
        'glazed-left': 'Glazed column beside a solid door',
        'glazed-right': 'Solid door, its handle at the top, beside a glazed column',
        'glazed-open': 'Glazed doors over a drawer and doors, beside an open column over drawers',
        'glazed-doors': 'Two doors, glass over a panel in each, with a knob',
      },
      frames: { dark: 'Dark', body: 'The cabinet colour' },
    },
    allowance: 'The pull projects from the cabinet front.',
  },
};
