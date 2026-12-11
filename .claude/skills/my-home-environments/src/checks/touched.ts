import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

export const EVERY_PIECE = '*';

const DEFINITIONS = 'packages/shared/src/catalog/definitions';
const NOT_CODE = /\.test\.tsx?$|\/__golden__\//;
const SHARED = [
  /^apps\/web\/src\/catalog\/[^/]+\.tsx?$/,
  /^apps\/web\/src\/(piece-page|catalog-page)\//,
  /^packages\/shared\/src\/catalog\/[^/]+\.ts$/,
  /^\.claude\/skills\/my-home-environments\/scripts\/catalog-smoke\.mjs$/,
];
const OPENINGS = /^apps\/web\/src\/catalog\/openings\//;
const PIECE = /^apps\/web\/src\/catalog\/([a-z-]+)\/([a-z0-9-]+)\//;
const FAMILY = /^apps\/web\/src\/catalog\/([a-z-]+)\/[^/]+\.tsx?$/;

export function definitionIds(text: string): string[] {
  return [...text.matchAll(/\bid: '([\w.-]+)'/g)].flatMap(([, id]) => (id ? [id] : []));
}

export function readDefinitions(repo: string): Record<string, string[]> {
  const dir = path.join(repo, DEFINITIONS);
  return Object.fromEntries(
    readdirSync(dir)
      .filter((file) => file.endsWith('.ts') && !NOT_CODE.test(file))
      .map((file) => [
        `${DEFINITIONS}/${file}`,
        definitionIds(readFileSync(path.join(dir, file), 'utf8')),
      ]),
  );
}

export function touchedPieces(
  files: readonly string[],
  definitions: Readonly<Record<string, readonly string[]>>,
): string[] {
  const touched = new Set<string>();
  for (const file of files) {
    if (NOT_CODE.test(file)) continue;
    if (SHARED.some((shared) => shared.test(file))) return [EVERY_PIECE];
    if (OPENINGS.test(file)) {
      touched.add('door.*').add('window.*');
      continue;
    }
    const piece = PIECE.exec(file);
    const family = FAMILY.exec(file);
    if (piece) touched.add(`${piece[1]}.${piece[2]}`);
    else if (family) touched.add(`${family[1]}.*`);
    for (const id of definitions[file] ?? []) touched.add(id);
  }
  return [...touched].sort();
}
