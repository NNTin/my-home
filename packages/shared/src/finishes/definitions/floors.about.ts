import type { FinishAbout } from '../types';
import { ambientCg, polyHaven } from './source';

export const floorsAbout: Record<string, FinishAbout> = {
  'tile.oak-look': {
    description:
      'Wood-look porcelain tiles of 22.5 by 90 cm, laid lengthwise along the floor’s x with each row shifted by its own amount, and 3.5 mm joints that are light grey under a warm oak tint such as #edd5b0. One repeat is two tiles along and eight rows across.',
    source: polyHaven('oak_veneer_01', '2026-12-27', {
      tiles: {
        sourceMetres: 1.83,
        length: 0.9,
        width: 0.225,
        joint: 0.0035,
        perRow: 2,
        rows: 8,
        jointColor: '#d1e3ff',
      },
    }),
  },
  'tile.light-60': {
    description:
      'Square white tiles of 60 cm with a thin joint, for floors and walls. One repeat is four tiles each way.',
    source: ambientCg('Tiles107', { crop: 0.5 }),
  },
  'concrete.screed': {
    description: 'Smooth grey concrete: a bare screed floor, and the default of embankments.',
    source: polyHaven('concrete_floor_worn_001'),
  },
  'floor.neutral': {
    description: 'A plain matt floor. The default of a room whose floor nobody has chosen yet.',
  },
};
