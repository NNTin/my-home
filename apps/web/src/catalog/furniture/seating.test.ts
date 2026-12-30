import { catalog, effectiveParams, furnitureSize } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { partShape } from '../../builder/partShape';
import { boundsOf } from '../../piece-page/Inspector';
import { BUDGETS } from '../../quality/perfReport';
import { partBatches } from '../../scene/PartsMesh';
import { pieces } from '../registry';

function draw(id: string, overrides: Record<string, unknown> = {}) {
  const type = catalog.get(id)!;
  const { values } = effectiveParams(type, overrides);
  const size = furnitureSize(values);
  const ctx = { width: size.width, height: size.height, wallDepth: size.depth };
  return { parts: pieces.get(id)!.parts(values, ctx), size };
}

function the<T>(part: T | undefined): T {
  if (part === undefined) throw new Error('the part is missing');
  return part;
}

const CASES: [string, Record<string, unknown>, number][] = [
  ['furniture.sofa', {}, 2],
  ['furniture.sofa', { width: 3.2 }, 2],
  ['furniture.sofa', { width: 1.2 }, 2],
  ['furniture.chair', {}, 1],
  ['furniture.chair', { style: 'shell', color: '#3b3d40' }, 2],
  ['furniture.chair', { style: 'round', color: '#26272b' }, 2],
  ['furniture.table', {}, 1],
  ['furniture.table', { diameter: 1.6, color: '#6b4a2b' }, 2],
  ['furniture.desk', {}, 2],
  ['furniture.desk', { width: 0.8 }, 1],
  ['furniture.desk', { width: 2.2, depth: 0.9, color: '#6b4a2b' }, 2],
  ['furniture.desk', { base: 'sit-stand', pedestal: 'left', width: 1.2, depth: 0.76 }, 2],
  ['furniture.desk', { base: 'sit-stand', height: 0.62, depth: 0.5, width: 1 }, 2],
  ['furniture.bed', {}, 2],
  ['furniture.bed', { width: 2.2, length: 2.2 }, 2],
];

describe('seating and tables', () => {
  it.each(CASES)(
    '%s %j: a finish on every part, %i mesh(es), in its footprint and a piece’s triangles',
    (id, overrides, meshCount) => {
      const { parts, size } = draw(id, overrides);
      expect(parts.filter((p) => !p.material?.finish)).toEqual([]);
      const meshes = partBatches(parts);
      expect(meshes).toHaveLength(meshCount);
      expect(meshes.reduce((n, m) => n + m.triangles, 0)).toBeLessThanOrEqual(
        BUDGETS.trianglesPerPiece,
      );
      const { min, max } = boundsOf(parts);
      expect(min[1]).toBeCloseTo(0);
      expect(min[0]).toBeGreaterThanOrEqual(-size.width / 2 - 1e-6);
      expect(max[0]).toBeLessThanOrEqual(size.width / 2 + 1e-6);
      expect(min[2]).toBeGreaterThanOrEqual(-size.depth / 2 - 1e-6);
      expect(max[2]).toBeLessThanOrEqual(size.depth / 2 + 1e-6);
    },
  );

  it('nothing floats: rails under the chair\u2019s seat, the desk\u2019s panel under its top, the bed\u2019s mattress on its slats', () => {
    const chair = draw('furniture.chair').parts;
    const seat = boundsOf([
      chair.find((p) => p.shape === 'extrude' && p.rotationX === Math.PI / 2)!,
    ]);
    const rails = chair.filter((p) => p.shape === 'box' && p.size[1] === 0.05 && !p.rotationX);
    expect(rails).toHaveLength(3);
    for (const rail of rails) expect(rail.center[1] + rail.size[1] / 2).toBeCloseTo(seat.min[1]);
    const desk = draw('furniture.desk').parts;
    const top = boundsOf([desk[0]!]);
    for (const part of desk.slice(1, 5))
      expect(part.center[1] + part.size[1] / 2).toBeCloseTo(top.min[1]);
    const bed = draw('furniture.bed').parts;
    const mattress = bed.find((p) => p.shape === 'roundedBox')!;
    const slats = bed.find((p) => p.size[1] === 0.03)!;
    expect(slats.center[1] + slats.size[1] / 2).toBeCloseTo(
      mattress.center[1] - mattress.size[1] / 2,
    );
    const table = draw('furniture.table').parts;
    expect(table[1]!.center[1] + table[1]!.size[1] / 2).toBeCloseTo(
      table[0]!.center[1] - table[0]!.size[1] / 2,
    );
  });

  it('a sofa has a seat and a back cushion for each 70 cm between its arms', () => {
    for (const [width, seats] of [
      [1.2, 1],
      [2, 2],
      [3.2, 4],
    ] as const) {
      const { parts, size } = draw('furniture.sofa', { width });
      const soft = parts.filter((p) => p.shape === 'roundedBox');
      expect(soft).toHaveLength(3 + 2 * seats);
      expect(soft.every((p) => p.material?.finish === 'fabric.weave')).toBe(true);
      expect(parts.filter((p) => p.role === 'detail')).toHaveLength(4);
      expect(boundsOf(parts).max[1]).toBeCloseTo(size.height);
    }
  });

  it('a sofa\u2019s back cushions rest on its seat cushions and against its back', () => {
    for (const width of [1.2, 2, 3.2]) {
      const { parts, size } = draw('furniture.sofa', { width });
      const back = parts.find((p) => p.shape === 'roundedBox' && p.size[0] === width)!;
      const leaning = parts.filter((p) => p.rotationX !== undefined);
      const seats = parts.filter((p) => p.shape === 'roundedBox' && p.size[1] === 0.16);
      expect(leaning).toHaveLength(seats.length);
      const face = back.center[2] + back.size[2] / 2;
      leaning.forEach((cushion, i) => {
        const seatTop = seats[i]!.center[1] + seats[i]!.size[1] / 2;
        const [sin, cos] = [Math.sin(cushion.rotationX!), Math.cos(cushion.rotationX!)];
        const corner = (z: number) => {
          const [y0, z0] = [-cushion.size[1] / 2, (z * cushion.size[2]) / 2];
          return [cushion.center[1] + y0 * cos - z0 * sin, cushion.center[2] + y0 * sin + z0 * cos];
        };
        const [front, rear] = [corner(1), corner(-1)];
        for (const edge of [front, rear]) {
          expect(edge[0]!).toBeLessThanOrEqual(seatTop - 0.004);
          expect(edge[0]!).toBeGreaterThan(seatTop - 0.03);
        }
        expect(rear[1]!).toBeCloseTo(face);
        expect(cushion.rotationX).toBeLessThan(0);
        expect(boundsOf([cushion]).max[1]).toBeLessThanOrEqual(size.height);
        expect(front[1]!).toBeLessThan(seats[i]!.center[2] + seats[i]!.size[2] / 2);
      });
    }
  });

  it('a chair’s back legs run on as the posts of its back, which leans', () => {
    const { parts, size } = draw('furniture.chair');
    const posts = parts.filter((p) => p.shape === 'extrude' && p.rotationY !== 0);
    expect(posts).toHaveLength(2);
    for (const post of posts) {
      const { min, max } = boundsOf([post]);
      expect(min[1]).toBeCloseTo(0);
      expect(max[1]).toBeCloseTo(size.height, 2);
      expect(max[1]).toBeLessThanOrEqual(size.height);
      expect(min[2]).toBeCloseTo(-size.depth / 2, 2);
    }
    const seat = parts.find((p) => p.shape === 'extrude' && p.rotationX === Math.PI / 2)!;
    expect(seat.center[1] + seat.size[2] / 2).toBeCloseTo(0.46);
    expect(parts.filter((p) => p.rotationX !== undefined && p.shape === 'box')).toHaveLength(2);
  });

  it('a table’s top is veneer where its colour can be, on a turned pedestal that is a solid', () => {
    const { parts, size } = draw('furniture.table', { color: '#6b4a2b' });
    const [top, pedestal] = parts;
    expect(top!.material).toEqual({ finish: 'wood.veneer' });
    expect(top!.center[1] + top!.size[1] / 2).toBeCloseTo(size.height);
    expect(top!.size[0]).toBeCloseTo(size.width);
    expect(pedestal!.shape).toBe('lathe');
    expect(partShape(pedestal!).closed).toBe(true);
    expect(pedestal!.center[1] + pedestal!.size[1] / 2).toBeCloseTo(size.height - 0.04);
    expect(pedestal!.material).toEqual({ finish: 'plastic.matt' });
  });

  it('a desk has a pedestal of three drawers where it leaves 75 cm of knee room', () => {
    const wide = draw('furniture.desk').parts;
    expect(wide.filter((p) => p.role === 'leaf')).toHaveLength(3);
    expect(wide.filter((p) => p.role === 'handle')).toHaveLength(3);
    const narrow = draw('furniture.desk', { width: 1.1 }).parts;
    expect(narrow.filter((p) => p.role === 'leaf')).toHaveLength(0);
    expect(wide[0]!.rotationY).toBe(Math.PI / 2);
  });

  it('a desk’s pedestal stands at the end asked for, or nowhere', () => {
    const leaves = (pedestal: string) =>
      draw('furniture.desk', { pedestal }).parts.filter((p) => p.role === 'leaf');
    expect(leaves('none')).toHaveLength(0);
    expect(leaves('left')).toHaveLength(3);
    expect(leaves('left').map((p) => p.center[0])).toEqual(
      leaves('right').map((p) => -p.center[0]),
    );
    expect(the(leaves('right')[0]).center[0]).toBeGreaterThan(0);
  });

  it('a sit/stand desk’s pedestal is a container of two drawers on the floor, inside the leg and under the top', () => {
    const desk = (overrides: Record<string, unknown>) =>
      draw('furniture.desk', { base: 'sit-stand', width: 1.2, depth: 0.76, ...overrides });
    const drawn = (overrides: Record<string, unknown>) => {
      const { parts, size } = desk(overrides);
      const fronts = parts.filter((p) => p.role === 'leaf');
      const body = () => the(parts[parts.indexOf(the(fronts[0])) - 1]);
      return { parts, size, fronts, body, grips: parts.filter((p) => p.role === 'handle') };
    };
    const left = drawn({ pedestal: 'left' });
    expect(left.fronts).toHaveLength(2);
    expect(left.grips).toHaveLength(2);
    const { min, max } = boundsOf([left.body(), ...left.fronts]);
    expect(min[1]).toBeCloseTo(0);
    expect(max[1]).toBeCloseTo(0.6);
    expect(max[0] - min[0]).toBeCloseTo(0.4);
    const foot = boundsOf([the(left.parts[1])]);
    expect(foot.max[0]).toBeLessThan(0);
    expect(min[0] - foot.max[0]).toBeCloseTo(0.02);
    expect(max[2]).toBeLessThan(left.size.depth / 2 - 0.15);
    for (const grip of left.grips) expect(grip.center[2]).toBeGreaterThan(max[2]);
    const right = drawn({ pedestal: 'right' });
    expect(right.body().center[0]).toBeCloseTo(-left.body().center[0]);
    expect(drawn({ pedestal: 'none' }).fronts).toHaveLength(0);
    expect(drawn({ pedestal: 'left', width: 0.9 }).fronts).toHaveLength(0);
    const low = drawn({ pedestal: 'left', height: 0.62 });
    expect(boundsOf([low.body()]).max[1]).toBeCloseTo(0.62 - 0.03 - 0.08);
    const shallow = drawn({ pedestal: 'left', depth: 0.5 });
    const box = boundsOf([shallow.body(), ...shallow.fronts]);
    expect(box.max[2] - box.min[2]).toBeCloseTo(0.3);
    expect(box.min[2]).toBeCloseTo(-0.25 + 0.02);
  });

  it('an upholstered shell chair stands on four splayed legs, its seat at the seat height, its back leaning back and wider at the shoulders than at the seat', () => {
    const { parts, size } = draw('furniture.chair', { style: 'shell', color: '#3b3d40' });
    const legs = parts.filter((p) => p.role === 'post');
    expect(legs).toHaveLength(4);
    const [seat, waist, back] = parts.filter((p) => p.role === 'body').map((p) => boundsOf([p]));
    for (const leg of legs) {
      const { min, max } = boundsOf([leg]);
      expect(min[1]).toBeCloseTo(0);
      expect(max[1]).toBeCloseTo(the(seat).min[1]);
      expect(Math.abs(leg.center[0])).toBeGreaterThan(0.1);
      expect(Math.abs(leg.center[2])).toBeGreaterThan(0.1);
      expect(leg.center[2]).toBeGreaterThan(the(seat).min[2]);
    }
    expect(the(seat).max[1]).toBeCloseTo(0.46);
    expect(the(waist).min[1]).toBeCloseTo(the(seat).min[1]);
    expect(the(waist).min[2]).toBeLessThan(the(seat).min[2]);
    expect(the(waist).max[0] - the(waist).min[0]).toBeCloseTo(0.35);
    expect(the(back).max[0] - the(back).min[0]).toBeCloseTo(0.4);
    expect(the(back).max[1]).toBeCloseTo(size.height);
    expect(the(back).min[1]).toBeLessThan(the(waist).max[1]);
    expect(the(back).max[2]).toBeLessThan(0);
    const shell = parts.filter((p) => p.role === 'body').slice(1);
    for (const part of shell)
      expect(part.rotationX).toBeCloseTo(Math.PI / 2 - (10 * Math.PI) / 180);
    const rear = (y: number) =>
      Math.min(
        ...shell.filter((p) => Math.abs(p.center[1] - y) < 0.2).map((p) => boundsOf([p]).min[2]),
      );
    expect(rear(0.4) - rear(0.8)).toBeGreaterThan(0.05);
    const line = the(parts.find((p) => p.role === 'detail'));
    const seam = boundsOf([line]);
    expect(line.rotationX).toBeCloseTo((-10 * Math.PI) / 180);
    expect(seam.min[2]).toBeCloseTo(-size.depth / 2);
    expect(seam.min[2]).toBeLessThan(the(back).min[2]);
    expect(seam.max[1]).toBeGreaterThan(the(back).max[1] - 0.05);
    expect((seam.min[0] + seam.max[0]) / 2).toBeCloseTo(0);
  });

  it('a round chair has a round seat with its cushion at the seat height, a round back at its height and four bent legs on small feet', () => {
    const { parts, size } = draw('furniture.chair', { style: 'round', color: '#26272b' });
    const legs = parts.filter((p) => p.role === 'post');
    const feet = parts.filter((p) => p.role === 'detail');
    expect(legs).toHaveLength(4);
    expect(feet).toHaveLength(4);
    const discs = parts.filter((p) => p.shape === 'cylinder' && p.role === 'body');
    const [base, cushion] = discs.filter((p) => p.rotationX === undefined);
    const back = the(discs.find((p) => p.rotationX !== undefined));
    expect(boundsOf([the(cushion)]).max[1]).toBeCloseTo(0.46);
    expect(boundsOf([the(cushion)]).min[1]).toBeCloseTo(boundsOf([the(base)]).max[1]);
    expect(the(cushion).color).not.toBe('#26272b');
    expect(the(base).color).toBe('#26272b');
    expect(back.color).toBe('#26272b');
    expect(boundsOf([back]).max[1]).toBeCloseTo(size.height);
    expect(boundsOf([back]).min[2]).toBeCloseTo(-size.depth / 2);
    expect(boundsOf([back]).max[2]).toBeCloseTo(boundsOf([the(cushion)]).min[2]);
    expect(boundsOf([the(cushion)]).max[0]).toBeCloseTo(size.width / 2);
    const under = boundsOf([the(base)]).min[1];
    legs.forEach((leg, i) => {
      const foot = boundsOf([the(feet[i])]);
      const drawn = boundsOf([leg]);
      expect(foot.min[1]).toBeCloseTo(0);
      expect(drawn.min[1]).toBeCloseTo(foot.max[1]);
      expect(drawn.max[1]).toBeGreaterThanOrEqual(under);
      expect(leg.shape === 'extrude' && leg.profile.length).toBe(8);
    });
    expect(draw('furniture.chair', { style: 'dining' }).parts).toEqual(
      draw('furniture.chair').parts,
    );
  });

  it('raises the sit/stand worktop and its privacy panel together', () => {
    const sitStand = { base: 'sit-stand', pedestal: 'none', screenWidth: 0.52 };
    const low = draw('furniture.desk', { ...sitStand, height: 0.62 });
    const high = draw('furniture.desk', { ...sitStand, height: 1.2 });
    expect(boundsOf(low.parts).min[1]).toBeCloseTo(0);
    expect(boundsOf(high.parts).min[1]).toBeCloseTo(0);
    expect(boundsOf(high.parts).max[1] - boundsOf(low.parts).max[1]).toBeCloseTo(1.2 - 0.62);
    expect(high.parts.some((part) => part.role === 'leaf')).toBe(false);
  });

  it('a bed’s mattress ends at its height, under two pillows and a duvet; the headboard is 1.8 times as high', () => {
    const { parts, size } = draw('furniture.bed');
    const soft = parts.filter((p) => p.shape === 'roundedBox');
    expect(soft).toHaveLength(4);
    const [mattress, , , duvet] = soft;
    expect(mattress!.center[1] + mattress!.size[1] / 2).toBeCloseTo(size.height);
    expect(duvet!.center[1] + duvet!.size[1] / 2).toBeGreaterThan(size.height);
    expect(boundsOf(parts).max[1]).toBeCloseTo(size.height * 1.8);
    const headboard = parts[0]!;
    const pillow = soft[1]!;
    expect(mattress!.center[2] - mattress!.size[2] / 2).toBeCloseTo(
      headboard.center[2] + headboard.size[2] / 2,
    );
    expect(mattress!.center[2] + mattress!.size[2] / 2).toBeCloseTo(size.depth / 2 - 0.03);
    expect(duvet!.center[2] - duvet!.size[2] / 2).toBeCloseTo(
      pillow.center[2] + pillow.size[2] / 2,
    );
    expect(duvet!.center[2] + duvet!.size[2] / 2).toBeLessThanOrEqual(size.depth / 2);
    expect(parts[0]!.material).toEqual({ finish: 'wood.veneer' });
  });
});
