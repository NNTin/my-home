import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const shared = fileURLToPath(new URL('../../packages/shared/', import.meta.url));
const script = fileURLToPath(new URL('./fetch.mjs', import.meta.url));
const textures = fileURLToPath(new URL('../../apps/web/src/finishes/textures/', import.meta.url));

const normalMaps = readdirSync(textures).flatMap((set) =>
  readdirSync(`${textures}${set}`)
    .filter((file) => file.startsWith('normal-'))
    .map((file) => `${set}/${file}`),
);

async function shareNotFacingOut(file) {
  const { data } = await sharp(`${textures}${file}`)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  let tilted = 0;
  for (let blue = 2; blue < data.length; blue += 3) if (data[blue] <= 180) tilted += 1;
  return tilted / (data.length / 3);
}

describe('finishes fetch.mjs', () => {
  it('prints its usage with --help and exits 0', () => {
    const result = spawnSync('node_modules/.bin/tsx', [script, '--help'], {
      cwd: shared,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^ {2}pnpm finishes:fetch \[finish id \.\.\.\]/m);
  });

  it('measures each roughness map as definitions/roughness.ts has it: its mean and its fit on the colour map', () => {
    const result = spawnSync('node_modules/.bin/tsx', [script, 'roughness'], {
      cwd: shared,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
    assert.match(result.stdout, /^'tile-oak-look': \{ mean: 0\.531, /m);
  });

  it('finds the committed normal maps, the cut tile among them', () => {
    assert.ok(normalMaps.includes('tile-oak-look/normal-512.webp'));
    assert.ok(normalMaps.includes('tile-oak-look/normal-1024.webp'));
  });

  for (const file of normalMaps) {
    it(`${file} faces out of its surface nearly everywhere, inside the tiles too`, async () => {
      const share = await shareNotFacingOut(file);
      assert.ok(
        share < 0.15,
        `${(share * 100).toFixed(1)} % of its pixels have a blue of 180 or less`,
      );
    });
  }
});
