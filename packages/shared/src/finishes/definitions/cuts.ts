import type { FinishCut } from '../types';

export const finishCuts: Readonly<Record<string, FinishCut>> = {
  'tile.oak-look': {
    tiles: {
      sourceMetres: 1.83,
      length: 0.9,
      width: 0.225,
      joint: 0.0035,
      perRow: 2,
      rows: 8,
      jointColor: '#d1e3ff',
    },
    phoneColorQuality: 60,
  },
};
