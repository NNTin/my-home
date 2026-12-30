import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { catalog } from '../catalog/catalog';
import { cubeCells, cubeInserts, cubeLayout, trayCells, type PieceCell } from '../catalog/cells';
import { effectiveParams } from '../catalog/effective';
import { furnitureSize } from './fit';
import { HomeModel } from './home-model';
import {
  createGeometryCheck,
  describeGeometryIssue,
  geometryErrors,
  reachesInto,
  type CheckedOverride,
  type CheckedPiece,
} from './placement-check';
import { centroid, rectangle, transform } from './plan-maths';
import { stairLayout } from './stair-layout';
import { windowBoards } from './window-boards';

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const mock = HomeModel.parse(json('../../test-fixtures/mock-home.json'));
const measured = (value: number) => ({ value, source: 'measured' as const });
const at = (x: number, z: number) => ({ x: measured(x), z: measured(z) });

const home = HomeModel.parse({
  ...mock,
  stairs: [
    {
      id: 'stair-hall',
      name: 'Stair in the hall',
      levelId: 'souterrain',
      toLevelId: 'ground-floor',
      path: [at(0, 3.5), at(0, 1.5), at(1, 1.5), at(1, 3.5)],
      width: measured(0.9),
    },
  ],
  ceilings: [
    {
      id: 'ceiling-kitchen',
      name: 'Kitchen · lowered ceiling',
      levelId: 'souterrain',
      outline: [at(1.5, -4), at(5, -4), at(5, 0.5), at(1.5, 0.5)],
      height: measured(2.1),
    },
  ],
  outdoorAreas: [
    ...mock.outdoorAreas,
    {
      id: 'street',
      name: 'Street',
      kind: 'road',
      outline: [at(-13, 14), at(13, 14), at(13, 17), at(-13, 17)],
      elevation: measured(1.55),
    },
  ],
  outbuildings: [
    {
      id: 'shed',
      name: 'Shed',
      kind: 'shed',
      footprint: [at(-4, -9), at(-2, -9), at(-2, -7), at(-4, -7)],
      floorElevation: measured(-1.2),
      height: measured(2.2),
      wallThickness: measured(0.1),
      roofThickness: measured(0.1),
    },
  ],
});

const check = createGeometryCheck(home);
const sizeOf = (typeId: string, params = {}) =>
  furnitureSize(effectiveParams(catalog.get(typeId)!, params).values);

let n = 0;
const piece = (
  typeId: string,
  x: number,
  z: number,
  rest: Partial<CheckedPiece> = {},
): CheckedPiece => ({
  id: `piece-${++n}`,
  typeId,
  levelId: 'souterrain',
  position: { x, z },
  rotationY: 0,
  params: {},
  ...rest,
});

const rulesOf = (pieces: CheckedPiece[], overrides: CheckedOverride[] = []) =>
  check.issues(pieces, { overrides }).map((i) => `${i.severity} ${i.rule} ${i.pieceId}`);

const WEST_FACE = -4.85;
const cabinetDepth = sizeOf('kitchen.wall-cabinet').depth;
const onWestWall = (typeId: string, z: number, rest: Partial<CheckedPiece> = {}) =>
  piece(typeId, WEST_FACE + sizeOf(typeId).depth / 2, z, {
    rotationY: Math.PI / 2,
    mounting: 'wall',
    ...rest,
  });

describe('the geometry check on the fixture home', () => {
  it('accepts a bed in the middle of a room', () => {
    expect(rulesOf([piece('furniture.bed', -2.8, -1.5)])).toEqual([]);
  });

  it('room: an indoor piece lies wholly inside a room of its level', () => {
    const outside = piece('furniture.chair', 7, 2);
    expect(rulesOf([outside])).toEqual([`error room ${outside.id}`]);
    expect(check.issues([outside])[0]).toMatchObject({
      pieceId: outside.id,
      typeId: 'furniture.chair',
      hits: [],
    });
    expect(rulesOf([piece('furniture.chair', -2.8, -1.5)])).toEqual([]);
  });

  it('wall: no footprint overlaps a wall beyond the tolerance', () => {
    const inWall = piece('furniture.chair', -2.8, 0.9);
    const issues = check.issues([inWall]);
    expect(issues.map((i) => i.rule)).toEqual(['wall']);
    expect(issues[0]!.hits).toEqual(['souterrain-wall-living-bedroom']);
    expect(describeGeometryIssue(issues[0]!)).toContain(`${inWall.id} (furniture.chair), wall`);
    const flush = piece('furniture.chair', -2.8, 0.94 - sizeOf('furniture.chair').depth / 2);
    expect(rulesOf([flush])).toEqual([]);
  });

  it('overlap: no two pieces overlap in plan and height', () => {
    const [a, b] = [piece('furniture.bed', -2.8, -1.5), piece('furniture.sofa', -2.8, -1.2)];
    const issues = check.issues([a, b]);
    expect(issues.map((i) => [i.rule, i.pieceId, i.hits])).toEqual([
      ['overlap', a.id, [b.id]],
      ['overlap', b.id, [a.id]],
    ]);
    expect(issues[0]!.message).toContain(`${b.id} (furniture.sofa)`);
  });

  it('overlap: a wall cabinet over a base cabinet passes by height', () => {
    const base = piece('kitchen.base-cabinet', WEST_FACE + 0.3, -1.5, { rotationY: Math.PI / 2 });
    const wall = onWestWall('kitchen.wall-cabinet', -1.5, { elevation: 1.33 });
    expect(rulesOf([base, wall])).toEqual([]);
    expect(rulesOf([base, { ...wall, elevation: 0.5 }])).toEqual([
      `error overlap ${base.id}`,
      `error overlap ${wall.id}`,
    ]);
  });

  it('overlap: a pair the catalogue declares shares its space', () => {
    const table = piece('furniture.dining-table', -2.8, -1.5);
    expect(rulesOf([table, piece('furniture.chair', -2.8, -1.2)])).toEqual([]);
    expect(rulesOf([table, piece('furniture.sofa', -2.8, -1.2)])).toHaveLength(2);
  });

  it('wall-mount: a wall piece lies against a wall within reach', () => {
    expect(rulesOf([onWestWall('kitchen.wall-cabinet', -1.5, { elevation: 1.33 })])).toEqual([]);
    const off = piece('kitchen.wall-cabinet', WEST_FACE + cabinetDepth / 2 + 0.2, -1.5, {
      rotationY: Math.PI / 2,
      mounting: 'wall',
      elevation: 1.33,
    });
    const near = check.issues([off]);
    expect(near.map((i) => i.rule)).toEqual(['wall-mount']);
    expect(near[0]!.hits).toEqual(['souterrain-wall-west']);
    expect(near[0]!.message).toContain('20.0 cm from its back');
    const far = check.issues([{ ...off, position: { x: -2.8, z: -1.5 } }]);
    expect(far[0]!.message).toContain('no wall is within');
    expect(far[0]!.hits).toEqual([]);
  });

  it('wall-mount: a piece on the outer face of the facade is in no room', () => {
    const depth = sizeOf('appliance.satellite-dish').depth;
    const dish = piece('appliance.satellite-dish', -5.15 - depth / 2, 0, {
      rotationY: -Math.PI / 2,
      mounting: 'wall',
      elevation: 2,
    });
    expect(rulesOf([dish])).toEqual([]);
  });

  it('ceiling-mount: a ceiling piece hangs under a ceiling', () => {
    expect(rulesOf([piece('fixture.downlight', -2.8, -1.5, { mounting: 'ceiling' })])).toEqual([]);
    const outside = piece('fixture.downlight', 7, 2, { mounting: 'ceiling' });
    expect(rulesOf([outside])).toEqual([
      `error room ${outside.id}`,
      `error ceiling-mount ${outside.id}`,
    ]);
  });

  it('support: a raised piece stands on a worktop, a piece or a stair', () => {
    const base = piece('kitchen.base-cabinet', WEST_FACE + 0.3, -1.5, { rotationY: Math.PI / 2 });
    const top = sizeOf('kitchen.base-cabinet').height;
    const microwave = piece('appliance.microwave', WEST_FACE + 0.3, -1.5, { elevation: top });
    expect(rulesOf([base, microwave])).toEqual([]);
    expect(rulesOf([microwave])).toEqual([`error support ${microwave.id}`]);
    expect(rulesOf([base, { ...microwave, elevation: top + 0.2 }])).toEqual([
      `error support ${microwave.id}`,
    ]);
  });

  it('support: a pot stands on a window board, in the window niche', () => {
    const [board] = windowBoards(home, 'souterrain');
    if (!board) throw new Error('the fixture home has a window board');
    const [x, z] = centroid(board.polygon);
    const pot = piece('furniture.house-plant', x, z, {
      elevation: board.top,
      params: { diameter: 0.1 },
    });
    expect(rulesOf([pot])).toEqual([]);
    expect(rulesOf([{ ...pot, elevation: board.top + 0.1 }])).toEqual([`error support ${pot.id}`]);
    expect(check.restingHeights([], pot)).toContain(board.top);
  });

  it('support: a piece on the stair landing stands at the landing height', () => {
    const top = stairLayout(home.stairs![0]!, 2.75).steps.find((s) => s.part === 'landing')!.top;
    const onLanding = (elevation: number) =>
      piece('furniture.shoe-rack', 0.5, 1.5, { elevation, params: { height: 0.4 } });
    expect(rulesOf([onLanding(top)])).toEqual([]);
    expect(check.issues([onLanding(top + 0.1)]).map((i) => i.rule)).toEqual(['support']);
    expect(check.issues([onLanding(0.05)]).map((i) => i.rule)).toEqual(['support']);
  });

  it('ceiling: no piece rises through the ceiling over it', () => {
    const tall = piece('furniture.wardrobe', 3.2, -1.5, { params: { height: 2.2 } });
    const issues = check.issues([tall]);
    expect(issues.map((i) => i.rule)).toEqual(['ceiling']);
    expect(issues[0]!.message).toContain('reaches above the ceiling at 210.0 cm');
    expect(rulesOf([piece('furniture.wardrobe', -2.8, -1.5, { params: { height: 2.2 } })])).toEqual(
      [],
    );
  });

  it('ground: an outdoor piece stands on the ground of an outdoor area', () => {
    expect(rulesOf([piece('garden.bench', 0, -7)])).toEqual([]);
    const nowhere = piece('garden.bench', 30, 30);
    expect(rulesOf([nowhere])).toEqual([`error ground ${nowhere.id}`]);
  });

  it('ground: a road is ground (a kerb on the street), what lies beyond every area is not', () => {
    const kerb = (z: number) => piece('garden.kerb', 0, z, { params: { length: 2 } });
    expect(rulesOf([kerb(15)])).toEqual([]);
    const over = kerb(16.99);
    expect(rulesOf([over])).toEqual([`error ground ${over.id}`]);
    const between = kerb(10);
    expect(rulesOf([between])).toEqual([`error ground ${between.id}`]);
  });

  it('building: an outdoor piece stands outside every building footprint', () => {
    const inHouse = piece('garden.bench', 0, -3.6);
    expect(rulesOf([inHouse])).toContain(`error building ${inHouse.id}`);
    const inShed = piece('garden.bench', -3, -8);
    const issues = check.issues([inShed]);
    expect(issues.map((i) => [i.rule, i.hits])).toEqual([['building', ['shed']]]);
  });

  it('opening and door-swing: warnings for a piece in a doorway or in the leaf’s way', () => {
    const leaf = (swingSide: 'left' | 'right'): CheckedOverride[] => [
      { useId: 'souterrain-living-door', params: { leaf: 'solid', swingSide, hingeSide: 'left' } },
    ];
    const inDoorway = piece('furniture.chair', -0.5, -1.05);
    expect(rulesOf([inDoorway])).toEqual([`warning opening ${inDoorway.id}`]);
    const inLiving = piece('furniture.chair', -1.1, -1.05);
    expect(rulesOf([inLiving])).toEqual([]);
    expect(rulesOf([inLiving], leaf('right'))).toEqual([`warning door-swing ${inLiving.id}`]);
    expect(rulesOf([inLiving], leaf('left'))).toEqual([]);
    expect(geometryErrors(check.issues([inLiving], { overrides: leaf('right') }))).toEqual([]);
  });

  it('checks one piece against the others when asked', () => {
    const [a, b] = [piece('furniture.bed', -2.8, -1.5), piece('furniture.sofa', -2.8, -1.2)];
    expect(check.issues([a, b], { only: [b.id] }).map((i) => i.pieceId)).toEqual([b.id]);
  });

  it('skips what the reference check reports: an unknown type or level', () => {
    expect(rulesOf([piece('furniture.nothing', 0, 0)])).toEqual([]);
    expect(rulesOf([piece('furniture.bed', 0, 0, { levelId: 'attic' })])).toEqual([]);
  });
});

describe("pieces standing in a cube tower's cell", () => {
  const TOWER = 'furniture.cube-tower-doors';
  const TRAY = 'furniture.storage-tray';
  const there = <T>(value: T | undefined, what: string): T => {
    if (value === undefined) throw new Error(`the fixture has ${what}`);
    return value;
  };
  const valuesOf = (typeId: string) =>
    effectiveParams(there(catalog.get(typeId), typeId), {}).values;
  const towerValues = valuesOf(TOWER);
  const cells = cubeCells(towerValues, cubeInserts(towerValues));
  const cell = (index: number) => there(cells[index], `cell ${index}`);
  const tower = piece(TOWER, -2.8, -1.5, { rotationY: Math.PI / 2 });
  const rightTopBelowShelf = cell(2);
  const towerHeight = sizeOf(TOWER).height;
  const inCell = (
    inside: PieceCell,
    typeId: string,
    rest: Partial<CheckedPiece> = {},
    [dx, dz] = [0, 0],
    holder = tower,
  ) => {
    const [x, z] = there(
      transform(
        [[inside.center[0] + dx, inside.center[1] + dz]],
        [holder.position.x, holder.position.z],
        holder.rotationY,
      )[0],
      'a point',
    );
    return piece(typeId, x, z, {
      rotationY: holder.rotationY,
      elevation: (holder.elevation ?? 0) + inside.floor,
      ...rest,
    });
  };
  const bothOverlap = (a: CheckedPiece, b: CheckedPiece) => [
    `error overlap ${a.id}`,
    `error overlap ${b.id}`,
  ];

  it('lays out two cells per glass cube, below and above its shelf, and none in a drawer or door row', () => {
    expect(cells).toHaveLength(8);
    expect(rightTopBelowShelf.center[0]).toBeGreaterThan(0);
    expect(rightTopBelowShelf.floor).toBeLessThan(cell(3).floor);
    expect(rulesOf([tower])).toEqual([]);
  });

  it("support: a tray stands on a cell's floor, one above it floats", () => {
    const tray = inCell(rightTopBelowShelf, TRAY);
    expect(rulesOf([tower, tray])).toEqual([]);
    const floating = { ...tray, elevation: (tray.elevation ?? 0) + 0.05 };
    expect(rulesOf([tower, floating])).toEqual([`error support ${tray.id}`]);
    expect(rulesOf([floating])).toEqual([`error support ${tray.id}`]);
  });

  it('support: a tray stands on the glass shelf, in the cell above it', () => {
    expect(rulesOf([tower, inCell(cell(3), TRAY)])).toEqual([]);
  });

  it('overlap: a tray within its cell overlaps nothing, one poking out of it overlaps the tower', () => {
    const sideways = inCell(rightTopBelowShelf, TRAY, {}, [0.05, 0]);
    expect(rulesOf([tower, sideways])).toEqual(bothOverlap(tower, sideways));
    const forwards = inCell(rightTopBelowShelf, TRAY, {}, [0, 0.06]);
    expect(rulesOf([tower, forwards])).toEqual(bothOverlap(tower, forwards));
    const throughShelf = inCell(rightTopBelowShelf, TRAY, { params: { height: 0.2 } });
    expect(rulesOf([tower, throughShelf])).toEqual(bothOverlap(tower, throughShelf));
  });

  it('overlap: a drawer row holds no piece', () => {
    const layout = cubeLayout(towerValues);
    const drawerFloor = layout.cellY(2) - layout.cellHeight / 2;
    const inDrawer = inCell({ ...rightTopBelowShelf, floor: drawerFloor }, TRAY);
    expect(rulesOf([tower, inDrawer]).filter((r) => r.includes('overlap'))).toEqual(
      bothOverlap(tower, inDrawer),
    );
  });

  it('a piece stands in a tray that stands in a cell', () => {
    const tray = inCell(rightTopBelowShelf, TRAY);
    const inside = there(trayCells(valuesOf(TRAY))[0], "the tray's inside");
    const small = { width: 0.1, depth: 0.1, height: 0.04 };
    const inTray = inCell(inside, TRAY, { params: small }, [0, 0], tray);
    expect(rulesOf([tower, tray, inTray])).toEqual([]);
    const onTheRim = inCell(inside, TRAY, { params: small }, [0.12, 0], tray);
    expect(rulesOf([tower, tray, onTheRim])).toEqual(bothOverlap(tray, onTheRim));
  });

  it('a piece taller than the tray stands in it, as long as it fits in the cube', () => {
    const tray = inCell(rightTopBelowShelf, TRAY);
    const inside = there(trayCells(valuesOf(TRAY))[0], "the tray's inside");
    const tall = (height: number) =>
      inCell(inside, TRAY, { params: { width: 0.1, depth: 0.1, height } }, [0, 0], tray);
    expect(rulesOf([tower, tray, tall(0.12)])).toEqual([]);
    const throughShelf = tall(0.17);
    expect(rulesOf([tower, tray, throughShelf])).toEqual(bothOverlap(tower, throughShelf));
  });

  it('restingHeights: a piece wider than the tray rests on its rim', () => {
    const tray = inCell(rightTopBelowShelf, TRAY);
    const rim = (tray.elevation ?? 0) + sizeOf(TRAY).height;
    const lid = {
      ...inCell(rightTopBelowShelf, TRAY, { params: { width: 0.32, depth: 0.32, height: 0.02 } }),
      elevation: rim,
    };
    expect(check.restingHeights([tower, tray], lid)).toContain(rim);
    expect(rulesOf([tower, tray, lid])).toEqual([]);
  });

  it("restingHeights: a piece in a cell rests on its floor, not on the tower's top", () => {
    const tray = inCell(rightTopBelowShelf, TRAY);
    const heights = check.restingHeights([tower], tray);
    expect(heights).toContain(tray.elevation);
    expect(heights).not.toContain(towerHeight);
    const onTop = { ...tray, elevation: towerHeight };
    expect(check.restingHeights([tower], onTop)).toEqual([towerHeight]);
  });

  it('restingHeights: a piece in the cell above does not lift one in the cell below', () => {
    const lower = inCell(rightTopBelowShelf, TRAY);
    const upper = inCell(cell(3), TRAY);
    const heights = check.restingHeights([tower, upper], lower);
    expect(Math.max(...heights)).toBeCloseTo(rightTopBelowShelf.floor);
    expect(check.restingHeights([tower, lower], upper)).toContain(cell(3).floor);
  });
});

describe('reachesInto', () => {
  const square = (x: number, z: number) => transform(rectangle(1, 1), [x, z], 0);
  const lShape = [
    [0, 0],
    [4, 0],
    [4, 2],
    [2, 2],
    [2, 4],
    [0, 4],
  ] as [number, number][];

  it('finds a footprint inside a footprint that is not convex, and not one in its notch', () => {
    expect(reachesInto(square(1, 3), lShape)).toBe(true);
    expect(reachesInto(square(3, 3), lShape)).toBe(false);
    expect(reachesInto(square(2.4, 2.4), lShape)).toBe(true);
    expect(reachesInto(square(4.5, 1), lShape, 0.01)).toBe(false);
  });
});

describe('the two rules corrected on the first run over the real seed', () => {
  const real = HomeModel.parse(json('../../../../data/homes/home.json'));
  const { kerb, rack } = json('../../test-fixtures/kerb-and-rack-as-placed.json') as {
    kerb: CheckedPiece;
    rack: CheckedPiece;
  };
  const rulesIn = (p: CheckedPiece) =>
    createGeometryCheck(real)
      .issues([p])
      .map((i) => i.rule);
  const moved = (p: CheckedPiece, dx: number, dz: number): CheckedPiece => ({
    ...p,
    position: { x: p.position.x + dx, z: p.position.z + dz },
  });

  it('ground: the kerb on the street’s edge stands, one beyond the home’s ground does not', () => {
    expect(rulesIn(kerb)).toEqual([]);
    expect(rulesIn(moved(kerb, 0, 60))).toEqual(['ground']);
  });

  it('ground and building: the same kerb as a solid piece pushed into the house is refused', () => {
    const pile = {
      ...kerb,
      typeId: 'garden.rock-pile',
      params: { width: 1.8, depth: 1, height: 0.6 },
    };
    expect(rulesIn({ ...pile, position: { x: 8, z: -5 } })).toEqual(
      expect.arrayContaining(['ground', 'building']),
    );
  });

  it('support: the rack on the stair landing stands, at the landing’s height only', () => {
    expect(rulesIn(rack)).toEqual([]);
    expect(rulesIn({ ...rack, elevation: 1.2 })).toEqual(['support']);
    expect(rulesIn({ ...rack, elevation: 1.8 })).toEqual(['support']);
  });

  it('support: the same rack at that height away from the landing floats', () => {
    expect(rulesIn(moved(rack, 0, 1.6))).toEqual(['support']);
    expect(rulesIn(moved(rack, 3, 2))).toEqual(['support']);
  });
});

describe('the real past mistake: the dry-stone pile in the east facade', () => {
  const real = HomeModel.parse(json('../../../../data/homes/home.json'));
  const { before, after } = json('../../test-fixtures/rock-pile-in-the-facade.json') as {
    before: CheckedPiece;
    after: CheckedPiece;
  };

  it('fails on the placement as it was, naming it, its type and the wall', () => {
    const errors = geometryErrors(createGeometryCheck(real).issues([before]));
    expect(errors.map(describeGeometryIssue).join('\n')).toContain(
      'souterrain-rock-pile-2 (garden.rock-pile), wall: The dry-stone pile stands in the wall souterrain-wall-east',
    );
  });

  it('passes on the placement as it was fixed', () => {
    expect(createGeometryCheck(real).issues([after])).toEqual([]);
  });
});
