import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { seedArb } from '../../test-fixtures/arbitraries';
import { propertyConfig } from '../../test-fixtures/property';
import { HomeModel } from './home-model';
import type { SeedPlacement } from './home-seed';
import {
  createGeometryCheck,
  describeGeometryIssue,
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

describe('the geometry check', () => {
  it('keeps a piece’s issues when a piece more than 5 m away goes', () => {
    fc.assert(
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

  it('describes every issue it finds, and any issue at all, in a sentence that is never empty', () => {
    fc.assert(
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
