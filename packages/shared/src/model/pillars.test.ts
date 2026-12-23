import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { HomeModel, roofOf, wallLength } from './home-model';
import { pillarWalls, solidWalls } from './pillar-walls';
import { formatIssues } from './issues';

type HomeInput = z.input<typeof HomeModel>;
const realHome = () =>
  structuredClone(
    JSON.parse(readFileSync(new URL('../../../../data/homes/home.json', import.meta.url), 'utf8')),
  ) as HomeInput;

const d = (value: number) => ({ value, source: 'mock' as const });
const must = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Error('expected a value');
  return value;
};
const pathsOf = (input: unknown) => {
  const result = HomeModel.safeParse(input);
  if (result.success) throw new Error('expected the model to be invalid');
  return formatIssues(result.error).map((i) => i.path);
};

const BREAST = 'souterrain-pillar-living-room-chimney';

describe('pillars', () => {
  it('the home has the chimney breast in the north-east corner of the Living room, under the roof chimney', () => {
    const home = HomeModel.parse(realHome());
    expect(home.pillars?.map((p) => p.id)).toEqual([BREAST]);
    const breast = must(home.pillars?.[0]);
    const side = (centre: number, size: number, sign: number) => centre + (sign * size) / 2;
    expect(side(breast.x.value, breast.width.value, 1)).toBeCloseTo(6.04 - 0.24 / 2);
    expect(side(breast.z.value, breast.depth.value, -1)).toBeCloseTo(-5.91 + 0.24 / 2);
    expect(side(breast.x.value, breast.width.value, -1)).toBeCloseTo(5.37);
    expect(side(breast.z.value, breast.depth.value, 1)).toBeCloseTo(-5.34);
    expect(breast.finish?.finish).toBe('brick.red');
    const roof = roofOf(home.building);
    const chimney = must(roof.type === 'gable' ? roof.chimneys?.[0] : undefined);
    expect(chimney.id).toBe('roof-chimney');
    expect(Math.abs(chimney.x.value - breast.x.value)).toBeLessThan(chimney.width.value / 2);
    expect(Math.abs(chimney.z.value - breast.z.value)).toBeLessThan(chimney.depth.value / 2);
  });

  it('a pillar is a wall stub: as thick as it is wide, from the floor to the ceiling', () => {
    const home = HomeModel.parse(realHome());
    const stubs = pillarWalls(home);
    expect(stubs).toHaveLength(1);
    const stub = must(stubs[0]);
    expect(stub).toMatchObject({
      id: BREAST,
      levelId: 'souterrain',
      apartmentId: 'apt-souterrain',
      kind: 'interior',
      thickness: { value: 0.55 },
      height: { value: 2.35 },
    });
    expect([stub.start.x.value, stub.end.x.value]).toEqual([5.645, 5.645]);
    expect(stub.start.z.value).toBeCloseTo(-5.79);
    expect(stub.end.z.value).toBeCloseTo(-5.34);
    expect(wallLength(stub)).toBeCloseTo(0.45);
    expect(solidWalls(home)).toEqual([...home.walls, stub]);
  });

  it('a home without pillars has no stubs, and a pillar on no level makes none', () => {
    const home = HomeModel.parse(realHome());
    expect(pillarWalls({ levels: home.levels })).toEqual([]);
    expect(pillarWalls({ levels: [], pillars: home.pillars })).toEqual([]);
    expect(solidWalls({ levels: home.levels, walls: [] })).toEqual([]);
    const free = { ...must(home.pillars?.[0]) };
    delete free.apartmentId;
    expect(must(pillarWalls({ levels: home.levels, pillars: [free] })[0])).not.toHaveProperty(
      'apartmentId',
    );
  });

  it('rejects one on an unknown level or apartment, with a taken id, no size or a finish not for walls', () => {
    const home = realHome();
    const pillar = must(home.pillars?.[0]);
    const copy = (change: Partial<typeof pillar>) => ({ ...structuredClone(pillar), ...change });
    home.pillars = [
      pillar,
      copy({ id: 'lost', levelId: 'nowhere' }),
      copy({ id: 'stray', apartmentId: 'nobody' }),
      copy({ id: 'souterrain-corridor' }),
      copy({ id: 'floored', finish: { finish: 'wood.oak-laminate', source: 'mock' } }),
      copy({ id: 'flat', depth: d(0) }),
    ];
    expect(pathsOf(home).sort()).toEqual([
      'pillars[1].levelId',
      'pillars[2].apartmentId',
      'pillars[3].id',
      'pillars[4].finish.finish',
      'pillars[5].depth.value',
    ]);
  });

  it('accepts a pillar without a finish or an apartment, and a home without pillars', () => {
    const home = realHome();
    const pillar = must(home.pillars?.[0]);
    delete pillar.finish;
    delete pillar.apartmentId;
    expect(HomeModel.safeParse(home).success).toBe(true);
    delete home.pillars;
    expect(HomeModel.safeParse(home).success).toBe(true);
  });
});
