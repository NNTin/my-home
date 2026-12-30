import { describe, expect, it } from 'vitest';
import { EMEET_PIXY_CAMERA } from './camera';
import { catalog, createCatalog } from './catalog';
import { angle, length } from './definitions/specs';
import { defaultParams } from './effective';
import type { CatalogType } from './types';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

describe('a type drawn from a model', () => {
  it('takes a model type at its model’s size and refuses an unknown model or a free size', () => {
    const pixy = type('electric.emeet-pixy');
    expect(pixy.model).toBe('electric.emeet-pixy');
    expect(createCatalog([pixy]).get(pixy.id)?.model).toBe('electric.emeet-pixy');
    expect(() => createCatalog([Object.assign({}, pixy, { model: 'electric.nothing' })])).toThrow(
      /"model" electric.nothing is not a model of the assets/,
    );
    expect(() => createCatalog([Object.assign({}, pixy, { model: 'cat.chili' })])).toThrow(
      /is not a model of the assets/,
    );
    const free = {
      ...pixy,
      params: { ...pixy.params, height: length(0.092, 0.05, 0.2) },
    };
    expect(() => createCatalog([free])).toThrow(/"height" is the model's 0.092 m, fixed/);
    expect(() =>
      createCatalog([{ ...type('window.casement'), model: 'electric.emeet-pixy' }]),
    ).toThrow(/only a placed piece names a model/);
  });

  it('takes a camera with its limits and a home position within them, and refuses others', () => {
    const pixy = type('electric.emeet-pixy');
    expect(pixy.camera?.pan).toEqual([-150, 150]);
    expect(pixy.camera?.tilt).toEqual([-80, 90]);
    expect(pixy.camera?.zoom).toEqual([1, 1.5]);
    expect(defaultParams(pixy)).toMatchObject({ homePan: 0, homeTilt: 0, homeZoom: 1 });
    const camera = EMEET_PIXY_CAMERA;
    const refused: [Partial<CatalogType>, RegExp][] = [
      [{ camera: { ...camera, fovDiagonal: 180 } }, /field of view 180° is not between/],
      [{ camera: { ...camera, tilt: [10, 10] } }, /tilt 10 to 10 is no range/],
      [{ camera: { ...camera, zoom: [0.5, 1.5] } }, /zoom starts at 1 or more/],
      [
        { params: { ...pixy.params, homePan: angle(0, -170, 170) } },
        /"homePan" goes from -150 to 150/,
      ],
      [
        { params: { ...pixy.params, homeZoom: angle(1, 1, 2) } },
        /a basic factor parameter "homeZoom"/,
      ],
    ];
    for (const [change, message] of refused) {
      expect(() => createCatalog([{ ...pixy, ...change }]), String(message)).toThrow(message);
    }
    const { model, ...unmodelled } = pixy;
    expect(model).toBe('electric.emeet-pixy');
    expect(() => createCatalog([unmodelled])).toThrow(/a camera is drawn from a model/);
  });
});
