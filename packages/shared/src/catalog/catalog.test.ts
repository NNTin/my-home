import { describe, expect, it } from 'vitest';
import { finishes } from '../finishes/library';
import type { Polygon } from '../model/home-model';
import {
  basicOverridesSchema,
  catalog,
  createCatalog,
  defaultParams,
  effectiveParams,
  formatCm,
  formatIssues,
  furnitureFitIssues,
  isPlacedKind,
  openingFitIssues,
  parseCm,
  mountingsFor,
  defaultElevation,
  rgbLightParam,
  type CatalogType,
} from '../index';

const type = (id: string): CatalogType => {
  const t = catalog.get(id);
  if (!t) throw new Error(`no type ${id}`);
  return t;
};

const outline = (points: [number, number][]): Polygon =>
  points.map(([x, z]) => ({ x: { value: x, source: 'mock' }, z: { value: z, source: 'mock' } }));

describe('catalog', () => {
  it('declares the first-wave types, then the kitchen, corridor, fixture and garden types', () => {
    expect(catalog.types.map((t) => t.id)).toEqual([
      'window.casement',
      'window.tilt-turn',
      'window.roof',
      'door.interior',
      'door.exterior',
      'door.french',
      'door.garage',
      'gate.swing',
      'furniture.bed',
      'furniture.sofa',
      'furniture.table',
      'furniture.dining-table',
      'furniture.chair',
      'furniture.wardrobe',
      'furniture.chest-of-drawers',
      'furniture.armchair',
      'furniture.floor-lamp',
      'furniture.desk',
      'furniture.shoe-cabinet',
      'furniture.shoe-rack',
      'furniture.storage-shelf',
      'furniture.rug',
      'furniture.corner-sofa',
      'furniture.tv-lowboard',
      'furniture.coffee-table-pair',
      'furniture.display-cabinet',
      'furniture.hutch',
      'furniture.cube-tower-doors',
      'furniture.cube-tower-open',
      'furniture.printer-cabinet',
      'furniture.screen',
      'furniture.pc-tower',
      'furniture.printer-3d',
      'kitchen.base-cabinet',
      'kitchen.wall-cabinet',
      'kitchen.wall-shelf',
      'kitchen.tall-cabinet',
      'appliance.fridge-freezer',
      'appliance.microwave',
      'appliance.washing-machine',
      'appliance.satellite-dish',
      'bath.corner-tub',
      'bath.shower',
      'bath.toilet',
      'bath.vanity',
      'bath.ledge',
      'bath.corner-panel',
      'bath.trolley',
      'bath.mirror-cabinet',
      'bath.laundry-hamper',
      'fixture.downlight',
      'fixture.radiator',
      'garden.pergola',
      'garden.table',
      'garden.chair',
      'garden.bench',
      'garden.planter',
      'garden.shrub',
      'garden.grass',
      'garden.hedge',
      'garden.tree',
      'garden.rock-pile',
      'garden.stepping-stone',
      'garden.log',
      'garden.bird-house',
      'garden.bin',
      'garden.pillar',
      'garden.kerb',
    ]);
    expect(catalog.get('furniture.bed')?.category).toBe('Bed room');
    expect(catalog.get('window.fixed')).toBeUndefined();
  });

  it('keeps every id, kind and placement consistent', () => {
    for (const t of catalog.types) {
      expect(t.id.startsWith(`${t.family}.`), t.id).toBe(true);
      const kind = ['window', 'door', 'gate'].includes(t.family)
        ? 'openings'
        : t.family === 'fixture'
          ? 'fixtures'
          : t.family === 'garden'
            ? 'outdoor'
            : 'furniture';
      expect(t.kind, t.id).toBe(kind);
      expect(t.placement === 'floor', t.id).toBe(isPlacedKind(t));
      expect(t.mounting !== undefined, t.id).toBe(isPlacedKind(t));
      expect(t.openingTypes !== undefined, t.id).toBe(t.placement === 'wall');
    }
  });

  it('splits basic and design parameters as decided', () => {
    const basic = Object.fromEntries(
      catalog.types.map((t) => [
        t.id,
        Object.entries(t.params)
          .filter(([, s]) => s.tier === 'basic')
          .map(([k]) => k),
      ]),
    );
    expect(basic).toEqual({
      'window.casement': [
        'frameColor',
        'sashes',
        'handleSide',
        'glazing',
        'boardColor',
        'shutter',
        'shutterClosed',
        'shutterColor',
        'curtain',
        'curtainClosed',
        'curtainColor',
        'curtainHem',
      ],
      'window.tilt-turn': [
        'frameColor',
        'sashes',
        'handleSide',
        'glazing',
        'boardColor',
        'shutter',
        'shutterClosed',
        'shutterColor',
        'curtain',
        'curtainClosed',
        'curtainColor',
        'curtainHem',
      ],
      'window.roof': ['glassColor'],
      'door.interior': [
        'frameColor',
        'leaf',
        'leafColor',
        'hingeSide',
        'openAmount',
        'handleColor',
        'swingSide',
      ],
      'door.exterior': [
        'frameColor',
        'leaf',
        'leafColor',
        'hingeSide',
        'openAmount',
        'handleColor',
      ],
      'door.french': ['frameColor', 'leaves'],
      'door.garage': ['frameColor', 'panelColor'],
      'gate.swing': ['color', 'postColor'],
      'furniture.bed': ['color', 'width', 'length', 'headboard'],
      'furniture.sofa': ['color', 'width'],
      'furniture.table': ['color', 'diameter'],
      'furniture.chair': ['color', 'style'],
      'furniture.dining-table': ['color', 'legColor', 'legs', 'width', 'depth'],
      'furniture.wardrobe': 'color width height depth doors mirrorDoor mirrorWidth handles'.split(
        ' ',
      ),
      'furniture.chest-of-drawers': ['color', 'width', 'height', 'depth', 'drawers', 'fronts'],
      'furniture.armchair': ['color', 'style', 'width', 'depth', 'height'],
      'furniture.floor-lamp': ['color', 'head', 'diameter', 'height'],
      'furniture.desk': [
        'color',
        'width',
        'depth',
        'height',
        'base',
        'baseColor',
        'screenWidth',
        'pedestal',
      ],
      'furniture.shoe-cabinet': ['color', 'width', 'height', 'depth', 'doors'],
      'furniture.shoe-rack': ['color', 'barColor', 'width', 'depth', 'height', 'tiers'],
      'furniture.storage-shelf': [
        'color',
        'binColor',
        'width',
        'height',
        'depth',
        'columns',
        'rows',
      ],
      'furniture.rug': ['color', 'borderColor', 'width', 'depth'],
      'furniture.corner-sofa': ['color', 'width', 'depth', 'chaiseWidth', 'chaise', 'pullOut'],
      'furniture.tv-lowboard': ['color', 'width', 'depth', 'height', 'bay', 'baySide'],
      'furniture.display-cabinet': ['color', 'lightColor', 'width', 'height', 'depth', 'layout'],
      'furniture.coffee-table-pair': [
        'color',
        'width',
        'depth',
        'sideWidth',
        'sideDepth',
        'sideX',
        'sideZ',
        'sideTurn',
      ],
      'furniture.hutch': [
        'color',
        'woodColor',
        'lightColor',
        'width',
        'height',
        'depth',
        'worktop',
        'upperDepth',
        'upperHeight',
      ],
      'furniture.cube-tower-doors': [
        'color',
        'width',
        'height',
        'depth',
        'columns',
        'rows',
        'glassRows',
        'drawerRows',
        'doorRows',
      ],
      'furniture.cube-tower-open': ['color', 'width', 'height', 'depth', 'columns', 'rows'],
      'furniture.printer-cabinet': [
        'color',
        'lightColor',
        'width',
        'height',
        'depth',
        'openSide',
        'strip',
      ],
      'furniture.screen': ['color', 'width', 'height', 'depth', 'support'],
      'furniture.pc-tower': ['color', 'width', 'height', 'depth', 'glassSide'],
      'furniture.printer-3d': ['color', 'width', 'height', 'depth', 'spools'],
      'kitchen.base-cabinet': [
        'frontColor',
        'worktopColor',
        'width',
        'depth',
        'height',
        'unitWidth',
        'fronts',
        'sink',
        'sinkAt',
        'sinkWidth',
        'drainer',
        'tap',
        'hob',
        'hobAt',
        'oven',
        'ovenAt',
        'splash',
        'splashColor',
      ],
      'kitchen.wall-cabinet': [
        'frontColor',
        'carcassColor',
        'width',
        'height',
        'depth',
        'doors',
        'frontStyle',
        'shelf',
        'band',
      ],
      'kitchen.wall-shelf': [
        'color',
        'finish',
        'width',
        'depth',
        'height',
        'rail',
        'railLength',
        'railAt',
        'hooks',
      ],
      'kitchen.tall-cabinet': [
        'carcassColor',
        'door',
        'glassColor',
        'frontColor',
        'width',
        'height',
        'depth',
      ],
      'appliance.fridge-freezer': ['color', 'width', 'height', 'depth', 'doors'],
      'appliance.microwave': ['color', 'width', 'height', 'depth'],
      'appliance.washing-machine': ['color', 'width', 'height', 'depth'],
      'appliance.satellite-dish': ['color', 'diameter'],
      'bath.corner-tub': ['apronColor', 'width', 'depth', 'height', 'corner'],
      'bath.shower': ['width', 'depth', 'height', 'corner', 'step', 'entry', 'stepColor'],
      'bath.toilet': ['depth'],
      'bath.vanity': ['color', 'width', 'depth', 'height', 'drawers'],
      'bath.ledge': ['color', 'topColor', 'width', 'depth', 'height', 'ends'],
      'bath.corner-panel': ['color', 'width', 'depth', 'height', 'corner'],
      'bath.trolley': ['color', 'width', 'depth', 'height', 'shelves'],
      'bath.mirror-cabinet': ['color', 'width', 'height', 'depth', 'doors'],
      'bath.laundry-hamper': ['color', 'width', 'depth', 'height'],
      'fixture.downlight': ['trimColor', 'diameter', 'light'],
      'fixture.radiator': ['color', 'width', 'height', 'depth', 'valveSide'],
      'garden.pergola': [
        'woodColor',
        'roofColor',
        'width',
        'depth',
        'height',
        'frontHeight',
        'posts',
      ],
      'garden.table': ['frameColor', 'topColor', 'width', 'depth', 'height'],
      'garden.chair': ['color', 'width', 'depth', 'height'],
      'garden.bench': ['color', 'width', 'depth', 'height'],
      'garden.planter': ['color', 'plantColor', 'diameter', 'height', 'plantHeight', 'shape'],
      'garden.shrub': ['leafColor', 'flowers', 'flowerColor', 'diameter', 'height'],
      'garden.grass': ['color', 'diameter', 'height'],
      'garden.hedge': ['color', 'width', 'depth', 'height'],
      'garden.tree': ['leafColor', 'trunkColor', 'diameter', 'height', 'trunkHeight'],
      'garden.rock-pile': ['color', 'width', 'depth', 'height'],
      'garden.stepping-stone': ['color', 'diameter'],
      'garden.log': ['color', 'width', 'diameter'],
      'garden.bird-house': ['color', 'roofColor', 'height'],
      'garden.bin': ['color', 'width', 'depth', 'height'],
      'garden.pillar': ['color', 'capColor', 'diameter', 'height'],
      'garden.kerb': ['color', 'width', 'depth', 'height'],
    });
    expect(type('furniture.bed').params.width).toEqual({
      type: 'length',
      tier: 'basic',
      label: 'Width',
      default: 1.6,
      min: 0.8,
      max: 2.2,
      step: 0.001,
    });
  });

  it('declares where each placed type is mounted, and what the editor can place today', () => {
    const mounted = Object.fromEntries(
      catalog.types
        .filter(isPlacedKind)
        .filter((t) => t.mounting !== 'floor' || t.elevation !== undefined)
        .map((t) => [t.id, [t.mounting, t.elevation]]),
    );
    expect(mounted).toEqual({
      'furniture.screen': ['floor', 0.75],
      'furniture.pc-tower': ['floor', 0.75],
      'furniture.printer-3d': ['floor', 0.63],
      'kitchen.wall-cabinet': ['wall', 1.33],
      'kitchen.wall-shelf': ['wall', 1.52],
      'appliance.microwave': ['floor', 0.9],
      'bath.toilet': ['wall', 0.08],
      'bath.vanity': ['wall', 0.3],
      'bath.mirror-cabinet': ['wall', 1.34],
      'appliance.satellite-dish': ['wall', 2.4],
      'fixture.downlight': ['ceiling', undefined],
      'fixture.radiator': ['wall', 0.1],
    });
    expect(mountingsFor(type('furniture.shoe-cabinet'))).toEqual(['floor', 'wall']);
    expect(mountingsFor(type('kitchen.wall-cabinet'))).toEqual(['wall', 'floor']);
    expect(mountingsFor(type('fixture.downlight'))).toEqual(['ceiling']);
    expect(defaultElevation(type('appliance.microwave'), 'floor')).toBe(0.9);
    expect(defaultElevation(type('fixture.downlight'), 'ceiling')).toBe(0);
  });

  it('rejects a mounting outside a room and an elevation on the ceiling', () => {
    const door = type('door.interior');
    const light = type('fixture.downlight');
    expect(() => createCatalog([{ ...door, mounting: 'floor' }])).toThrow(
      /only placed pieces have a mounting/,
    );
    expect(() => createCatalog([{ ...light, placement: 'wall' }])).toThrow(/are placed/);
    const pergola = type('garden.pergola');
    expect(() => createCatalog([{ ...pergola, family: 'furniture' }])).toThrow(/garden family/);
    expect(() => createCatalog([{ ...pergola, mounting: 'wall' }])).toThrow(/on the ground/);
    expect(() => createCatalog([{ ...light, elevation: 2 }])).toThrow(
      /ceiling piece has no elevation/,
    );
    expect(() => createCatalog([{ ...type('fixture.radiator'), elevation: -1 }])).toThrow(
      /must not be negative/,
    );
  });

  it('marks a light as RGB by a basic colour parameter, and refuses any other', () => {
    const rgb = catalog.types.filter((t) => t.light).map((t) => [t.id, rgbLightParam(t)]);
    expect(rgb).toEqual([
      ['furniture.hutch', 'lightColor'],
      ['furniture.printer-cabinet', 'lightColor'],
    ]);
    const hutch = type('furniture.hutch');
    expect(() => createCatalog([{ ...hutch, light: { rgb: 'width' } }])).toThrow(
      /must name a basic colour parameter/,
    );
    expect(() => createCatalog([{ ...hutch, light: { rgb: 'handleColor' } }])).toThrow(
      /must name a basic colour parameter/,
    );
    expect(() => createCatalog([{ ...hutch, light: { rgb: 'missing' } }])).toThrow(
      /must name a basic colour parameter/,
    );
  });

  it('takes an allowance that says why and what, and refuses any other', () => {
    const bed = type('furniture.bed');
    const window = type('window.casement');
    expect(bed.allowance).toEqual({
      above: 0.4,
      why: 'The headboard and the pillows are above the mattress.',
    });
    expect(window.allowance?.toFloor).toBe(true);
    const allowed =
      (allowance: object, of = bed) =>
      () =>
        createCatalog([{ ...of, allowance: allowance as never }]);
    expect(allowed({ above: 0.4, why: ' ' })).toThrow(
      /Invalid catalogue type "furniture.bed".*why/,
    );
    expect(allowed({ why: 'Nothing.' })).toThrow(/allows something/);
    expect(allowed({ above: 0, why: 'None.' })).toThrow(/"above" must be a positive length/);
    expect(allowed({ front: Number.NaN, why: 'None.' })).toThrow(/"front" must be a positive/);
    expect(allowed({ nominal: 1, why: 'All of it.' })).toThrow(/"nominal" is a fraction/);
    expect(allowed({ clearance: -0.01, why: 'A gap.' })).toThrow(/"clearance" must be a positive/);
    expect(allowed({ toFloor: true, why: 'A drape.' })).toThrow(/only a piece in a wall opening/);
    expect(allowed({ toFloor: true, why: 'A drape.' }, window)).not.toThrow();
    expect(allowed({ swing: true, why: 'A leaf.' })).toThrow(
      /only a piece in a wall opening swings/,
    );
    expect(type('door.interior').allowance?.swing).toBe(true);
    expect(allowed({ nominal: 0.05, why: 'A grown shape.' })).not.toThrow();
  });

  it('throws on duplicate ids, min above max and defaults outside their limits', () => {
    const bed = type('furniture.bed');
    expect(() => createCatalog([bed, bed])).toThrow(/"furniture.bed": duplicate id/);
    const withWidth = (width: object) =>
      createCatalog([
        { ...bed, params: { ...bed.params, width: { ...bed.params.width!, ...width } } },
      ]);
    expect(() => withWidth({ min: 3 })).toThrow(/min 3 is above max 2.2/);
    expect(() => withWidth({ default: 2.5 })).toThrow(/default 2.5 is outside 0.8 to 2.2/);
    expect(() => createCatalog([{ ...bed, id: 'Bed' }])).toThrow(/family.name/);
    expect(() =>
      createCatalog([
        {
          ...bed,
          params: { color: { type: 'color', tier: 'basic', label: 'C', default: '#ABC' } },
        },
      ]),
    ).toThrow(/#rrggbb/);
    const withParam = (spec: object) =>
      createCatalog([{ ...bed, params: { x: { tier: 'basic', label: 'X', ...spec } as never } }]);
    expect(() => withParam({ type: 'fraction', default: 1.5, step: 0.05 })).toThrow(/from 0 to 1/);
    expect(() => withParam({ type: 'fraction', default: 0, step: 0 })).toThrow(/step 0/);
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ];
    expect(() => withParam({ type: 'choice', default: 'c', options })).toThrow(/not an option/);
    expect(() =>
      withParam({ type: 'choice', default: 'a', options: [options[0], options[0]] }),
    ).toThrow(/duplicate option/);
    expect(() => withParam({ type: 'choice', default: 'a', options: [options[0]] })).toThrow(
      /at least two/,
    );
  });

  it('a choice of finish offers only finishes of the library that a part may have (§5.7)', () => {
    const finishChoice = (...ids: string[]) =>
      createCatalog([
        {
          ...type('furniture.bed'),
          params: {
            finish: {
              type: 'choice',
              tier: 'basic',
              label: 'Finish',
              default: ids[0]!,
              options: ids.map((id) => ({ value: id, label: id })),
              finish: true,
            },
          },
        },
      ]);
    expect(() => finishChoice('wood.veneer', 'plastic.matt')).not.toThrow();
    expect(() => finishChoice('wood.veneer', 'wood.mahogany')).toThrow(
      /parameter "finish": "wood.mahogany" is not a finish of the library/,
    );
    expect(() => finishChoice('wood.oak-laminate', 'wood.veneer')).toThrow(
      /parameter "finish": the finish "wood.oak-laminate" is not for parts/,
    );
    expect(() => finishChoice('wood.veneer', 'cut.dark')).toThrow(/"cut.dark" is not for parts/);
    expect(() =>
      createCatalog([
        {
          ...type('furniture.bed'),
          params: {
            x: {
              type: 'choice',
              tier: 'basic',
              label: 'X',
              default: 'wood.mahogany',
              options: [
                { value: 'wood.mahogany', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
          },
        },
      ]),
    ).not.toThrow();
  });

  it('every choice of finish in the catalogue names its options as the library does', () => {
    const choices = catalog.types.flatMap((t) =>
      Object.values(t.params).filter((spec) => spec.type === 'choice' && spec.finish),
    );
    expect(choices.length).toBeGreaterThan(0);
    for (const spec of choices) {
      if (spec.type !== 'choice') continue;
      expect(spec.tier).toBe('basic');
      for (const o of spec.options) expect(o.label).toBe(finishes.get(o.value)?.name);
    }
    expect(type('kitchen.wall-shelf').params.finish).toMatchObject({
      default: 'plastic.matt',
      options: [
        { value: 'plastic.matt', label: 'Matt plastic' },
        { value: 'wood.veneer', label: 'Oak veneer' },
      ],
    });
    const shelf = type('kitchen.wall-shelf');
    expect(effectiveParams(shelf, { finish: 'wood.veneer' }).values.finish).toBe('wood.veneer');
    expect(effectiveParams(shelf, { finish: 'wood.oak-laminate' })).toMatchObject({
      values: { finish: 'plastic.matt' },
      ignored: ['finish'],
    });
    expect(basicOverridesSchema(shelf).safeParse({ finish: 'wood.veneer' }).success).toBe(true);
    expect(basicOverridesSchema(shelf).safeParse({ finish: 'cut.dark' }).success).toBe(false);
  });

  it('lets a placement of a type that takes one name a texture of the image store', () => {
    const texture = {
      textureImageId: 'ai-11111111-1111-4111-8111-111111111111',
      textureMetres: 0.4,
    };
    const taking = catalog.types.filter((t) => t.texture !== undefined).map((t) => t.id);
    expect(taking).toEqual(['furniture.sofa', 'furniture.rug', 'furniture.corner-sofa']);
    const rug = type('furniture.rug');
    expect(defaultParams(rug)).not.toHaveProperty('textureImageId');
    expect(basicOverridesSchema(rug).parse({ color: '#aa0000', ...texture })).toEqual({
      color: '#aa0000',
      ...texture,
    });
    expect(effectiveParams(rug, texture)).toMatchObject({ values: texture, ignored: [] });

    const half = basicOverridesSchema(rug).safeParse({ textureImageId: texture.textureImageId });
    expect(half.success).toBe(false);
    expect(formatIssues(half.error!)).toEqual([
      {
        path: 'textureMetres',
        message:
          '"textureImageId" and "textureMetres" go together: the image and the metres one tile covers',
      },
    ]);
    expect(effectiveParams(rug, { textureImageId: texture.textureImageId })).toMatchObject({
      ignored: ['textureImageId'],
    });
    expect(
      effectiveParams(rug, { ...texture, textureImageId: 'a-photo' }).values,
    ).not.toHaveProperty('textureImageId');
    expect(basicOverridesSchema(rug).safeParse({ ...texture, textureMetres: 0 }).success).toBe(
      false,
    );

    const bed = type('furniture.bed');
    expect(basicOverridesSchema(bed).safeParse(texture).success).toBe(false);
    expect(effectiveParams(bed, texture)).toMatchObject({
      ignored: ['textureImageId', 'textureMetres'],
    });
    expect(effectiveParams(bed, texture).values).not.toHaveProperty('textureImageId');
  });

  it('refuses a type whose texture names no surface or whose parameter takes its name', () => {
    const rug = type('furniture.rug');
    expect(() => createCatalog([{ ...rug, texture: ' ' }])).toThrow(
      /"texture" says which surface a custom texture covers/,
    );
    expect(() =>
      createCatalog([{ ...rug, params: { ...rug.params, textureMetres: rug.params.width! } }]),
    ).toThrow(/parameter "textureMetres" is the name of the custom texture's override/);
  });
});

describe('basic overrides', () => {
  it("accepts every type's defaults for its basic parameters", () => {
    for (const t of catalog.types) {
      const defaults = defaultParams(t);
      const basic = Object.fromEntries(
        Object.keys(t.params)
          .filter((k) => t.params[k]!.tier === 'basic')
          .map((k) => [k, defaults[k]!]),
      );
      expect(basicOverridesSchema(t).parse(basic), t.id).toEqual(basic);
      expect(basicOverridesSchema(t).parse({}), t.id).toEqual({});
    }
  });

  it('lower-cases colours', () => {
    expect(basicOverridesSchema(type('window.casement')).parse({ frameColor: '#383E42' })).toEqual({
      frameColor: '#383e42',
    });
  });

  it('rejects out-of-range, wrong-type, design and unknown keys with paths', () => {
    const schema = basicOverridesSchema(type('window.casement'));
    const issues = (input: unknown) => {
      const result = schema.safeParse(input);
      return result.success ? [] : formatIssues(result.error).map((i) => i.path);
    };
    expect(issues({ sashes: 5 })).toEqual(['sashes']);
    expect(issues({ sashes: 1.5 })).toEqual(['sashes']);
    expect(issues({ sashes: '2' })).toEqual(['sashes']);
    expect(issues({ frameColor: 'white' })).toEqual(['frameColor']);
    expect(issues({ glassOpacity: 0.5 })).toEqual(['']);
    expect(issues({ colour: '#ffffff' })).toEqual(['']);
    expect(issues({ shutterClosed: 1.2 })).toEqual(['shutterClosed']);
    expect(issues({ curtainClosed: -0.1 })).toEqual(['curtainClosed']);
    expect(issues({ shutter: 'half' })).toEqual(['shutter']);
    expect(issues({ curtain: 2 })).toEqual(['curtain']);
    expect(issues({ shutter: 'outside', shutterClosed: 0.4, curtain: 'both' })).toEqual([]);
    const bed = basicOverridesSchema(type('furniture.bed'));
    expect(bed.safeParse({ width: 0.79 }).success).toBe(false);
    expect(bed.safeParse({ width: 2.2, length: 1.9 }).success).toBe(true);
  });
});

describe('effectiveParams', () => {
  it('applies valid overrides over the defaults', () => {
    const { values, ignored } = effectiveParams(type('furniture.desk'), {
      width: 1.8,
      color: '#AABBCC',
    });
    expect(values).toEqual({
      ...defaultParams(type('furniture.desk')),
      color: '#aabbcc',
      width: 1.8,
    });
    expect(ignored).toEqual([]);
  });

  it('drops invalid, design and unknown keys into `ignored`', () => {
    const { values, ignored } = effectiveParams(type('furniture.desk'), {
      width: 9,
      height: 2,
      legs: 4,
      depth: 0.6,
    });
    expect(values).toEqual({ ...defaultParams(type('furniture.desk')), depth: 0.6 });
    expect(ignored).toEqual(['width', 'height', 'legs']);
  });

  it('treats missing or non-object overrides as none', () => {
    const defaults = defaultParams(type('gate.swing'));
    expect(effectiveParams(type('gate.swing'))).toEqual({ values: defaults, ignored: [] });
    expect(effectiveParams(type('gate.swing'), 'oops')).toEqual({ values: defaults, ignored: [] });
    expect(effectiveParams(type('gate.swing'), null).values).toEqual(defaults);
  });
});

describe('centimetres', () => {
  it('formats with one decimal', () => {
    expect(formatCm(0.925)).toBe('92.5 cm');
    expect(formatCm(2)).toBe('200.0 cm');
    expect(formatCm(0.0004)).toBe('0.0 cm');
  });

  it('parses a comma or a point, rounded to the millimetre', () => {
    expect(parseCm('92,5')).toBe(0.925);
    expect(parseCm('92.5')).toBe(0.925);
    expect(parseCm(' 160 cm ')).toBe(1.6);
    expect(parseCm('12.34')).toBe(0.123);
    for (const bad of ['', 'abc', '1,2,3', '9 m']) expect(parseCm(bad), bad).toBeUndefined();
  });

  it('round-trips', () => {
    for (const metres of [0.001, 0.06, 0.925, 1.6, 2.235]) {
      expect(parseCm(formatCm(metres))).toBe(metres);
    }
  });
});

describe('openingFitIssues', () => {
  const casement = type('window.casement');
  const fits = (sashes: number, width: number) =>
    openingFitIssues(casement, { ...defaultParams(casement), sashes }, { width, height: 1.2 });

  it.each([
    [0.6, [1, 2]],
    [1.0, [1, 2, 3, 4]],
    [2.3, [1, 2, 3, 4]],
  ])('fits the sashes that leave 25 cm each in a %s m hole', (width, ok) => {
    for (let sashes = 1; sashes <= 4; sashes++) {
      expect(fits(sashes, width).length === 0, `${sashes} sashes`).toBe(ok.includes(sashes));
    }
  });

  it('explains in centimetres', () => {
    expect(fits(3, 0.6)).toEqual(['3 sashes need at least 75.0 cm, the opening is 60.0 cm']);
    expect(fits(1, 0.2)).toEqual(['1 sash needs at least 25.0 cm, the opening is 20.0 cm']);
    const french = type('door.french');
    expect(openingFitIssues(french, { leaves: 3 }, { width: 1, height: 2.2 })).toEqual([
      '3 leaves need at least 120.0 cm, the opening is 100.0 cm',
    ]);
    expect(openingFitIssues(type('door.interior'), {}, { width: 0.1, height: 2 })).toEqual([]);
  });
});

describe('furnitureFitIssues', () => {
  const bed = type('furniture.bed');
  const values = defaultParams(bed);
  const square = {
    outline: outline([
      [0, 0],
      [3, 0],
      [3, 3],
      [0, 3],
    ]),
  };
  const ell = {
    outline: outline([
      [0, 0],
      [2, 0],
      [2, 2],
      [4, 2],
      [4, 4],
      [0, 4],
    ]),
  };

  it('fits a bed in a rectangular room, flush with the walls', () => {
    expect(furnitureFitIssues(bed, values, { x: 1.5, z: 1.5, rotationY: 0 }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 0.8, z: 1, rotationY: 0 }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 1, z: 1, rotationY: 0 })).toEqual([]);
  });

  it('checks the rotated footprint', () => {
    const turned = { rotationY: Math.PI / 2 };
    expect(furnitureFitIssues(bed, values, { x: 1.5, z: 1.5, ...turned }, square)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 0.5, z: 1.5, ...turned }, square)).toEqual([
      'The bed (160.0 cm × 200.0 cm) reaches outside the room',
    ]);
    expect(
      furnitureFitIssues(
        bed,
        { ...values, width: 2.2, length: 2.2 },
        { x: 1.5, z: 1.5, rotationY: Math.PI / 4 },
        square,
      ),
    ).toHaveLength(1);
  });

  it("catches a corner in an L-shaped room's missing quarter", () => {
    expect(furnitureFitIssues(bed, values, { x: 1, z: 2, rotationY: 0 }, ell)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 2.5, z: 2.9, rotationY: 0 }, ell)).toHaveLength(1);
    expect(
      furnitureFitIssues(bed, values, { x: 3, z: 2.5, rotationY: Math.PI / 2 }, ell),
    ).toHaveLength(1);
  });

  it('catches a corner of a concave room that pokes into the footprint', () => {
    const spiked = {
      outline: outline([
        [0, 0],
        [4, 0],
        [4, 4],
        [2.1, 4],
        [2, 2],
        [1.9, 4],
        [0, 4],
      ]),
    };
    expect(furnitureFitIssues(bed, values, { x: 2, z: 2.5, rotationY: 0 }, spiked)).toHaveLength(1);
    expect(furnitureFitIssues(bed, values, { x: 1, z: 1.2, rotationY: 0 }, spiked)).toEqual([]);
    expect(furnitureFitIssues(bed, values, { x: 2, z: 1, rotationY: 0 }, spiked)).toEqual([]);
  });

  it('samples a round table as an ellipse', () => {
    const table = type('furniture.table');
    const corner = {
      outline: outline([
        [0, 0],
        [1.2, 0],
        [0, 1.2],
      ]),
    };
    expect(
      furnitureFitIssues(table, defaultParams(table), { x: 0.6, z: 0.6, rotationY: 0 }, square),
    ).toEqual([]);
    expect(
      furnitureFitIssues(table, defaultParams(table), { x: 0.56, z: 0.56, rotationY: 0 }, corner),
    ).toHaveLength(1);
  });
});
