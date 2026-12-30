import * as fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedArb } from '../../test-fixtures/arbitraries';
import { propertyConfig } from '../../test-fixtures/property';
import { HomeModel } from './home-model';
import type { SeedPlacement } from './home-seed';
import {
  createGeometryCheck,
  describeGeometryIssue,
  geometryErrors,
  needsSupport,
  type CheckedPiece,
  type GeometryIssue,
} from './placement-check';

const home = HomeModel.parse(
  JSON.parse(readFileSync(new URL('../../test-fixtures/mock-home.json', import.meta.url), 'utf8')),
);
const check = createGeometryCheck(home);

const pieceOf = (p: SeedPlacement): CheckedPiece => ({
  id: p.id,
  typeId: p.typeId,
  levelId: p.levelId,
  position: p.position,
  rotationY: p.rotationY,
  mounting: p.mounting,
  elevation: p.elevation,
  params: p.params,
});

const piecesArb = seedArb(home)
  .map((seed) => seed.placements.map(pieceOf))
  .filter((pieces) => pieces.length >= 2);

const key = (issue: GeometryIssue) =>
  `${issue.rule}:${[...issue.hits].sort().join(',')}:${issue.message}`;
const issuesOfPiece = (pieces: readonly CheckedPiece[], id: string) =>
  check
    .issues(pieces)
    .filter((issue) => issue.pieceId === id)
    .map(key)
    .sort();
const apart = (a: CheckedPiece, b: CheckedPiece) =>
  Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);

const errorKeys = (pieces: readonly CheckedPiece[]) =>
  new Set(
    geometryErrors(createGeometryCheck(home).issues(pieces)).flatMap((issue) =>
      (issue.hits.length > 0 ? issue.hits : ['']).map(
        (hit) => `${issue.pieceId}:${issue.rule}:${hit}`,
      ),
    ),
  );

const movedArb = piecesArb.chain((pieces) =>
  fc.record({
    pieces: fc.constant(pieces),
    index: fc.nat({ max: pieces.length - 1 }),
    onto: fc.option(fc.nat({ max: pieces.length - 1 }), { nil: undefined }),
    dx: fc.double({ min: -2, max: 2, noNaN: true }),
    dz: fc.double({ min: -2, max: 2, noNaN: true }),
  }),
);

describe('the geometry check', () => {
  it('asked for some pieces only, with the others prepared before, finds what the whole check finds for them', async () => {
    await fc.assert(
      fc.property(
        piecesArb.chain((pieces) =>
          fc.tuple(
            fc.constant(pieces),
            fc.subarray(
              pieces.map((piece) => piece.id),
              { minLength: 1 },
            ),
          ),
        ),
        ([pieces, only]) => {
          const whole = createGeometryCheck(home).issues(pieces);
          const warm = createGeometryCheck(home);
          const wanted = (issue: GeometryIssue) => only.includes(issue.pieceId);
          expect(warm.issues(pieces, { only })).toEqual(whole.filter(wanted));
          expect(warm.issues(pieces)).toEqual(whole);
          expect(warm.issues(pieces, { only })).toEqual(whole.filter(wanted));
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('finds a new error, when one piece moves, on that piece or on a piece that needs support', async () => {
    await fc.assert(
      fc.property(movedArb, ({ pieces, index, onto, dx, dz }) => {
        const piece = pieces[index];
        if (!piece) return;
        const from = pieces[onto ?? index]?.position ?? piece.position;
        const moved = { ...piece, position: { x: from.x + dx / 10, z: from.z + dz / 10 } };
        const after = pieces.map((other) => (other === piece ? moved : other));
        const had = errorKeys(pieces);
        const added = [...errorKeys(after)].filter((key) => !had.has(key));
        const judged = new Set([piece.id, ...pieces.filter(needsSupport).map((p) => p.id)]);
        for (const key of added) {
          const [pieceId = '', rule, hit] = key.split(':');
          if (judged.has(pieceId)) continue;
          expect([rule, hit]).toEqual(['overlap', piece.id]);
          expect(added).toContain(`${piece.id}:overlap:${pieceId}`);
        }
      }),
      propertyConfig('pure'),
    );
  });

  it('keeps a piece’s issues when a piece more than 5 m away goes', async () => {
    await fc.assert(
      fc.property(piecesArb, (pieces) => {
        for (const piece of pieces)
          for (const far of pieces.filter((other) => apart(piece, other) > 5)) {
            const without = pieces.filter((other) => other.id !== far.id);
            expect(issuesOfPiece(without, piece.id)).toEqual(issuesOfPiece(pieces, piece.id));
          }
      }),
      propertyConfig('pure'),
    );
  });

  it('describes every issue it finds, and any issue at all, in a sentence that is never empty', async () => {
    await fc.assert(
      fc.property(
        piecesArb,
        fc.record({
          pieceId: fc.string(),
          typeId: fc.string(),
          rule: fc.string(),
          message: fc.string(),
        }),
        (pieces, anything) => {
          for (const issue of [...check.issues(pieces), anything]) {
            const sentence = describeGeometryIssue(issue);
            expect(sentence.trim().length).toBeGreaterThan(0);
            expect(sentence).toContain(issue.message);
          }
        },
      ),
      propertyConfig('pure'),
    );
  });
});
