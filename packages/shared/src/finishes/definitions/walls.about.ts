import type { FinishAbout } from '../types';
import { ambientCg, polyHaven } from './source';

export const wallsAbout: Record<string, FinishAbout> = {
  'plaster.fine': {
    description: 'Painted fine plaster: a colour with a light relief, for walls and ceilings.',
    source: polyHaven('white_plaster_02'),
  },
  'paint.plain': {
    description:
      'A plain painted surface. The default of walls and ceilings nobody has chosen yet, and of painted outbuildings.',
  },
  'tile.light-20x50': {
    description:
      'Light wall tiles of 20 by 50 cm laid flat, joint over joint: the tile of the 60 cm one in another format. One repeat is four tiles each way.',
    source: ambientCg('Tiles107', { crop: 0.5 }),
  },
  'brick.red': {
    description:
      'Red facing brick in a running bond with light joints: a brick-clad chimney breast or pillar indoors.',
    source: ambientCg('Bricks059', {}, '2026-12-24'),
  },
  'shell.neutral': {
    description:
      'A muted plain surface for what is not modelled inside: every inner surface of the upper floors.',
  },
};
