import { inFront } from '../spots';
import { defineType } from '../types';
import { choice, color, length } from './specs';

export const displayCabinet = defineType({
  id: 'furniture.display-cabinet',
  kind: 'furniture',
  family: 'furniture',
  name: 'Display cabinet',
  description:
    'Lit display cabinet with glazed and solid fronts, or beside an open column of shelves, for floor or wall mounting.',
  icon: '🗄️',
  category: 'Living room',
  placement: 'floor',
  mounting: 'floor',
  params: {
    color: color('Cabinet colour', '#f1f0eb'),
    lightColor: color('Shelf light colour', '#dfedca'),
    light: choice('Shelf lights', { on: 'On', off: 'None' }),
    width: length('Width', 1.15, 0.45, 1.8),
    height: length('Height', 2, 0.7, 2.25),
    depth: length('Depth', 0.36, 0.2, 0.55),
    layout: choice('Front layout', {
      'glazed-upper': 'Two glazed bays over solid doors',
      'glazed-lower': 'Solid door over a glazed bay',
      'glazed-left': 'Glazed column beside a solid door',
      'glazed-right': 'Solid door, its handle at the top, beside a glazed column',
      'glazed-open': 'Glazed doors over a drawer and doors, beside an open column over drawers',
      'glazed-doors': 'Two doors, glass over a panel in each, with a knob',
    }),
    frames: choice('Glazed door frames', { dark: 'Dark', body: 'The cabinet colour' }),
  },
  snapping: { wall: 'back' },
  footprint: 'rectangle',
  spots: inFront('stand', 'browse'),
  allowance: { front: 0.03, why: 'The pull projects from the cabinet front.' },
});
