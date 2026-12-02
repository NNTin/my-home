import { STAIR_MAX_RISER } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { box } from '../catalog/parts';
import type { Box } from '../geom/types';
import { bentFence, turnedOutbuilding, walkingLine } from '../test/builder/generated';
import { mockHome } from '../test/fixtures';
import { seedOf } from '../test/pieces/cases';
import { gapBetween, measured } from '../test/pieces/contact';
import { boundsOf } from '../test/pieces/extent';
import { buildFence, buildHome, buildOutbuilding, FENCE_BAY } from './buildHome';
import { buildStair } from './stair';

const CASES = 300;
const EXACT = 1e-9;
const TOUCH = 0.0001;
const SHOWN = 5;

const seeds = (of: string) => Array.from({ length: CASES }, (_, i) => seedOf(of) + i);
const solid = (b: Box) => ({ ...box(b.center, b.size, '#000000', 'body'), rotationY: b.rotationY });
const mm = (metres: number) => `${(metres * 1000).toFixed(1)} mm`;

function notFinite(value: unknown, path: string, into: string[]) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) into.push(`${path} is ${value}`);
  } else if (Array.isArray(value))
    value.forEach((item, i) => notFinite(item, `${path}[${i}]`, into));
  else if (value !== null && typeof value === 'object')
    for (const [key, item] of Object.entries(value)) notFinite(item, `${path}.${key}`, into);
}

const sized = (boxes: (Box & { id: string })[], into: string[]) =>
  boxes.forEach((b) => {
    if (!b.size.every((side) => side > 0)) into.push(`${b.id} has the size ${b.size.join(' × ')}`);
  });

function told(findings: { said: string; what: string[] }[]) {
  const broken = findings.filter((f) => f.what.length > 0);
  return [
    `${broken.length} of ${findings.length} generated cases break it, the first ${Math.min(SHOWN, broken.length)}:`,
    ...broken.slice(0, SHOWN).map((f) => `  ${f.said}\n    ${f.what.slice(0, 4).join('\n    ')}`),
  ].join('\n');
}

const holds = (findings: { said: string; what: string[] }[]) =>
  expect(findings.filter((f) => f.what.length > 0).length, told(findings)).toBe(0);

describe('a stair along any walking line', () => {
  const built = seeds('stair').map((seed) => {
    const line = walkingLine(seed);
    return { ...line, built: buildStair(line.stair, line.from, line.to) };
  });

  it('is built of finite numbers and of steps that have a size', () => {
    holds(
      built.map(({ said, built: stair }) => {
        const what: string[] = [];
        notFinite(stair, 'stair', what);
        sized(stair.steps, what);
        sized(stair.slabs, what);
        sized(stair.railing.posts, what);
        return { said, what };
      }),
    );
  });

  it('climbs in risers of one height, none over the maximum, the last one up to the floor', () => {
    holds(
      built.map(({ said, from, to, built: stair }) => {
        const what: string[] = [];
        if (stair.rise > STAIR_MAX_RISER + EXACT)
          what.push(`the riser is ${mm(stair.rise)}, over ${mm(STAIR_MAX_RISER)}`);
        const tops = stair.steps.map((s) => s.center[1] + s.size[1] / 2 - from);
        tops.forEach((top, i) => {
          const riser = top - (tops[i - 1] ?? 0);
          if (Math.abs(riser - stair.rise) > EXACT)
            what.push(`riser ${i + 1} is ${mm(riser)}, the others ${mm(stair.rise)}`);
        });
        const last = to - from - (tops.at(-1) ?? 0);
        if (Math.abs(last - stair.rise) > EXACT)
          what.push(`the last riser is ${mm(last)}, the others ${mm(stair.rise)}`);
        return { said, what };
      }),
    );
  });

  it('holds each end of a handrail in a post that is at least as high', () => {
    holds(
      built.map(({ said, from, built: stair }) => {
        const what: string[] = [];
        for (const rail of stair.railing.rails) {
          if (rail.part !== 'handrail') continue;
          const [low, high] = [rail.outline[0]!, rail.outline[1]!];
          const thick = rail.outline[2]![1] - high[1];
          const [dx, dz] = [Math.cos(rail.rotationY), -Math.sin(rail.rotationY)];
          for (const [along, y] of [low, high]) {
            const [x, z] = [rail.center[0] + dx * along, rail.center[2] + dz * along];
            const beside = stair.railing.posts.filter((p) => {
              const [px, pz] = [p.center[0] - x, p.center[2] - z];
              return (
                Math.abs(px * dx + pz * dz) <= p.size[0] / 2 + TOUCH &&
                Math.abs(px * dz - pz * dx) <= TOUCH
              );
            });
            if (beside.length === 0) {
              what.push(`${rail.id} ends at ${along.toFixed(3)} with no post beside it`);
              continue;
            }
            const misses = beside.map((post) => ({
              post,
              short: from + y + thick - (post.center[1] + post.size[1] / 2),
              hung: post.center[1] - post.size[1] / 2 - (from + y),
            }));
            if (misses.some(({ short, hung }) => short <= EXACT && hung <= EXACT)) continue;
            const { post, short, hung } = misses.reduce((best, miss) =>
              Math.max(miss.short, miss.hung) < Math.max(best.short, best.hung) ? miss : best,
            );
            if (short > EXACT) what.push(`${post.id} is ${mm(short)} shorter than ${rail.id}`);
            if (hung > EXACT) what.push(`${post.id} starts ${mm(hung)} over ${rail.id}`);
          }
        }
        return { said, what };
      }),
    );
  });

  it('gives every bar of the railing a height', () => {
    holds(
      built.map(({ said, built: stair }) => ({
        said,
        what: stair.railing.balusters
          .filter((bar) => !(bar.height > 0))
          .map((bar) => `${bar.id} is ${mm(bar.height)} high`),
      })),
    );
  });
});

describe('an outbuilding on any footprint, turned any way', () => {
  const built = seeds('outbuilding').map((seed) => {
    const made = turnedOutbuilding(seed);
    return { ...made, built: buildOutbuilding(made.outbuilding) };
  });

  it('is built of finite numbers and of walls that have a size', () => {
    holds(
      built.map(({ said, built: shed }) => {
        const what: string[] = [];
        notFinite(shed, 'outbuilding', what);
        sized(shed.walls, what);
        return { said, what };
      }),
    );
  });

  it('is inside the bounds of its scene, every corner of every wall', () => {
    holds(
      built.map(({ said, outbuilding, built: shed }) => {
        const { min, max } = buildHome({ ...mockHome, outbuildings: [outbuilding] }).bounds;
        const what: string[] = [];
        for (const wall of shed.walls)
          boundsOf(solid(wall)).forEach(([low, high], axis) => {
            const out = Math.max(min[axis]! - low, high - max[axis]!);
            if (out > EXACT)
              what.push(`${wall.id} is ${mm(out)} outside the bounds along ${'xyz'[axis]}`);
          });
        return { said, what };
      }),
    );
  });

  it('joins the walls of two edges that meet, and holds its door in the wall of its edge', () => {
    holds(
      built.map(({ said, outbuilding, built: shed }) => {
        const what: string[] = [];
        const edges = outbuilding.footprint.length;
        const walls = shed.walls.map((wall) => ({
          edge: Number(wall.id.split(':')[1]),
          ...measured([solid(wall)])[0]!,
        }));
        const of = (edge: number) => walls.filter((wall) => wall.edge === edge);
        for (let edge = 0; edge < edges; edge++) {
          const [here, next] = [of(edge), of((edge + 1) % edges)];
          if (here.length === 0 || next.length === 0) continue;
          const gap = Math.min(...here.flatMap((a) => next.map((b) => gapBetween(a, b))));
          if (gap > TOUCH)
            what.push(`the walls of edges ${edge} and ${(edge + 1) % edges} are ${mm(gap)} apart`);
        }
        for (const door of shed.openings) {
          const edge = outbuilding.openings!.find((o) => o.id === door.id)!.edge;
          const hole = measured([solid(door)])[0]!;
          const gap = Math.min(...of(edge).map((wall) => gapBetween(hole, wall)));
          if (gap > TOUCH) what.push(`${door.id} is ${mm(gap)} from the wall of its edge`);
        }
        return { said, what };
      }),
    );
  });
});

describe('a fence along any line, level or sloping', () => {
  const built = seeds('fence').map((seed) => {
    const made = bentFence(seed);
    return { ...made, built: buildFence(made.fence) };
  });

  it('is built of finite numbers, of posts and panels that have a size, in bays of at most 2.5 m', () => {
    holds(
      built.map(({ said, built: fence }) => {
        const what: string[] = [];
        notFinite(fence, 'fence', what);
        sized(fence.posts, what);
        sized(fence.panels, what);
        for (const panel of fence.panels)
          if (panel.size[0] > FENCE_BAY + EXACT) what.push(`${panel.id} is ${panel.size[0]} long`);
        return { said, what };
      }),
    );
  });

  it('holds each panel between two posts that are at least as high', () => {
    holds(
      built.map(({ said, built: fence }) => {
        const what: string[] = [];
        const posts = measured(fence.posts.map(solid));
        measured(fence.panels.map(solid)).forEach((panel, i) => {
          const held = posts.flatMap((post, j) =>
            gapBetween(panel, post) <= TOUCH ? [fence.posts[j]!] : [],
          );
          if (held.length < 2) what.push(`${fence.panels[i]!.id} touches ${held.length} posts`);
          for (const post of held) {
            const short = panel.bounds[1][1] - (post.center[1] + post.size[1] / 2);
            if (short > EXACT)
              what.push(`${post.id} is ${mm(short)} lower than ${fence.panels[i]!.id}`);
          }
        });
        return { said, what };
      }),
    );
  });

  it('keeps every board and lath inside its panel', () => {
    holds(
      built.map(({ said, built: fence }) => {
        const what: string[] = [];
        const panels = new Map(fence.panels.map((panel) => [panel.id, panel]));
        for (const slat of fence.slats) {
          const panel = panels.get(slat.id.split(':slat:')[0]!)!;
          const out = Math.max(
            ...slat.outline.map(([x, y]) =>
              Math.max(Math.abs(x) - panel.size[0] / 2, Math.abs(y) - panel.size[1] / 2),
            ),
          );
          if (out > EXACT) what.push(`${slat.id} is ${mm(out)} outside its panel`);
        }
        return { said, what };
      }),
    );
  });
});
