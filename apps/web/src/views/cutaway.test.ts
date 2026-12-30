import { HomeModel } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import mockHomeJson from '../../../../packages/shared/test-fixtures/mock-home.json';
import { buildHome } from '../builder/buildHome';
import { shellItems } from '../builder/drawList';
import { batches, shapeGeometry } from '../scene/batches';

const home = buildHome(HomeModel.parse(structuredClone(realHomeJson)));
const mock = buildHome(HomeModel.parse(structuredClone(mockHomeJson)));

describe('the tops of cut walls', () => {
  it.each([
    ['home', home],
    ['mock-home', mock],
  ])('in %s the top of every wall is a cut face, and a sill is not', (_name, scene) => {
    const items = new Map(shellItems(scene).map((i) => [i.id, i]));
    const tops = scene.wallFaces.filter((f) => f.part === 'top');
    expect(tops.length).toBeGreaterThan(0);
    for (const f of tops) {
      const top = items.get(f.id)!;
      expect(top, f.id).toMatchObject({ finish: 'cut.dark', closed: false });
      expect(top.group, f.id).toMatchObject({ kind: 'cut', levelId: f.levelId });
      const normal = shapeGeometry(top.shape).getAttribute('normal');
      for (let i = 0; i < normal.count; i++) expect(normal.getY(i)).toBeGreaterThan(0.5);
    }
    for (const f of scene.wallFaces.filter((x) => x.part !== 'top'))
      expect(f.finish.finish, f.id).not.toBe('cut.dark');
    expect(scene.wallFaces.some((f) => f.id.includes(':sill-'))).toBe(true);
  });

  it('costs one more mesh per level and apartment, not one per wall', () => {
    const caps = batches(shellItems(home)).filter((b) => b.finish === 'cut.dark');
    expect(caps.length).toBeGreaterThan(0);
    expect(caps.length).toBeLessThanOrEqual(home.levels.length * (home.apartments.length + 1));
    expect(caps.reduce((n, b) => n + b.items, 0)).toBe(
      home.wallFaces.filter((f) => f.part === 'top').length,
    );
  });
});

describe('an upper level not modelled inside', () => {
  type Json = {
    rooms: { levelId: string; finishes?: unknown }[];
    apartments: { id: string; kind?: string }[];
  };
  const real = () => {
    const json = structuredClone(realHomeJson) as Json;
    for (const a of json.apartments) if (a.id === 'apt-first-floor') delete a.kind;
    return json;
  };

  it('is a neutral shell: every inner surface draws shell.neutral', () => {
    const json = real();
    for (const r of json.rooms) if (r.levelId === 'first-floor') delete r.finishes;
    const shell = buildHome(HomeModel.parse(json));
    for (const f of [...shell.roomFloors, ...shell.roomCeilings, ...shell.ceilings])
      if (f.levelId === 'first-floor') expect(f.finish.finish, f.id).toBe('shell.neutral');
    const inner = shell.wallFaces.filter((f) => f.levelId === 'first-floor' && f.roomId);
    expect(inner.length).toBeGreaterThan(10);
    for (const face of inner) expect(face.finish.finish, face.id).toBe('shell.neutral');
  });

  it('takes no finishes in the model: the schema rejects them', () => {
    const result = HomeModel.safeParse(real());
    expect(result.success).toBe(false);
    expect(JSON.stringify(result.error?.issues)).toContain('not modelled inside');
  });
});

describe('the attic of the real home, a designed digital floor', () => {
  it('draws its rooms in their own finishes, no surface a neutral shell', () => {
    const designed = (roomId: string | undefined) =>
      roomId !== undefined && roomId !== 'first-floor-stairwell';
    const attic = home.wallFaces.filter((f) => f.levelId === 'first-floor' && designed(f.roomId));
    expect(attic.length).toBeGreaterThan(10);
    for (const face of attic) expect(face.finish.finish, face.id).not.toBe('shell.neutral');
    for (const f of home.roomFloors.filter(
      (r) => r.levelId === 'first-floor' && designed(r.roomId),
    ))
      expect(f.finish.finish, f.id).not.toBe('shell.neutral');
  });
});
