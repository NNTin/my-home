import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { definitionIds, EVERY_PIECE, readDefinitions, touchedPieces } from './touched';

const definitions = {
  'packages/shared/src/catalog/definitions/bath.ts': ['bath.shower', 'bath.toilet'],
};

describe('the pieces a pull request touched', () => {
  it('names a piece by its folder, a family by a file beside the pieces, and a definition file by its types', () => {
    expect(
      touchedPieces(
        [
          'apps/web/src/catalog/furniture/bed/index.ts',
          'apps/web/src/catalog/kitchen/kitchen.ts',
          'packages/shared/src/catalog/definitions/bath.ts',
          'apps/web/src/scene/Scene.tsx',
        ],
        definitions,
      ),
    ).toEqual(['bath.shower', 'bath.toilet', 'furniture.bed', 'kitchen.*']);
  });

  it('takes every door and window for the openings, and no piece for tests or goldens', () => {
    expect(
      touchedPieces(
        [
          'apps/web/src/catalog/openings/frame.ts',
          'apps/web/src/catalog/bath/bath.test.ts',
          'apps/web/src/catalog/__golden__/furniture.json',
        ],
        definitions,
      ),
    ).toEqual(['door.*', 'window.*']);
  });

  it('takes every piece when code all piece pages share changed, or the check itself', () => {
    for (const shared of [
      'apps/web/src/catalog/parts.ts',
      'apps/web/src/piece-page/PiecePage.tsx',
      'packages/shared/src/catalog/catalog.ts',
      '.claude/skills/my-home-environments/scripts/catalog-smoke.mjs',
    ])
      expect(touchedPieces(['apps/web/src/catalog/furniture/bed/index.ts', shared], {})).toEqual([
        EVERY_PIECE,
      ]);
  });

  it('touches none for a pull request elsewhere', () => {
    expect(touchedPieces(['docs/deployment.md', 'apps/api/src/server.ts'], definitions)).toEqual(
      [],
    );
  });

  it('reads the type ids of the definitions in the repository', () => {
    expect(definitionIds("defineType({\n  id: 'door.interior',\n  kind: 'opening',")).toEqual([
      'door.interior',
    ]);
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');
    const read = readDefinitions(repo);
    expect(read['packages/shared/src/catalog/definitions/doors.ts']).toContain('door.interior');
  });
});
