import type { StatusOf } from '../status';

const BEZEL = 0.008;

export const devicesStatus: Readonly<Record<string, StatusOf>> = {
  'furniture.screen': (values) => {
    const size = (key: string) => (typeof values[key] === 'number' ? values[key] : 0);
    const bracket = values.support === 'bracket';
    const tall = bracket
      ? size('height')
      : Math.min(size('width') * (9 / 16) + 0.016, size('height') - 0.045);
    const front = bracket ? size('depth') / 2 : 0.02;
    return [
      {
        id: 'screen',
        kind: 'screen',
        at: [0, size('height') - tall / 2, front - 0.0005],
        size: [size('width') - 2 * BEZEL, tall - 2 * BEZEL],
      },
    ];
  },
};
