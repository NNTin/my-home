import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { type Assertion, assertionsIn } from './assertions';
import { readInventory } from './inventory';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const SOURCES = ['scripts', 'src/commands'];

const sources = () =>
  SOURCES.flatMap((dir) =>
    readdirSync(path.join(root, dir))
      .filter((file) => /\.(mjs|ts)$/.test(file) && !file.includes('.test.'))
      .map((file) => path.join(root, dir, file)),
  );
const key = ({ file, name }: Assertion) => `${file}: ${name}`;
const counts = (list: readonly Assertion[]) => {
  const counted = new Map<string, number>();
  for (const assertion of list) counted.set(key(assertion), (counted.get(key(assertion)) ?? 0) + 1);
  return counted;
};
const short = (of: Map<string, number>, against: Map<string, number>) =>
  [...of].filter(([name, n]) => (against.get(name) ?? 0) < n).map(([name]) => name);

describe('the inventory of the checks', () => {
  const inventory = readInventory(path.join(here, 'inventory.json'));
  const listed = counts(inventory.filter((entry) => !entry.by && !entry.now));
  const asserted = counts(
    sources().flatMap((file) => assertionsIn(path.basename(file), readFileSync(file, 'utf8'))),
  );

  it('lists every assertion of the checks with its home, so none is dropped', () => {
    expect(short(asserted, listed)).toEqual([]);
  });

  it('lists nothing the checks no longer assert, besides the entries written by hand', () => {
    expect(short(listed, asserted)).toEqual([]);
  });

  it('points an assertion that moved to vitest at a test that says it', () => {
    const repo = path.resolve(root, '../../..');
    const missing = inventory
      .filter((entry) => entry.now)
      .filter((entry) => {
        const [file = '', title = ''] = (entry.now ?? '').split(/: (.*)/s);
        const full = path.join(repo, file);
        return (
          !entry.home.includes('vitest') ||
          !existsSync(full) ||
          !readFileSync(full, 'utf8').includes(title)
        );
      })
      .map((entry) => `${entry.file}: ${entry.name} -> ${entry.now}`);
    expect(missing).toEqual([]);
  });

  it('finds a check over several lines, as a template, through on(), and a step', () => {
    const text = [
      "check(\n    'the sheet starts collapsed',\n    ok,\n  );",
      'check(`${where}: within ${MS} ms`, ok);',
      "check(on('the frame made no request'), ok);",
      "await step('get_home answers the home', async () => true);",
      'checkFeed(base);',
    ].join('\n');
    expect(assertionsIn('a.mjs', text).map(({ name }) => name)).toEqual([
      'the sheet starts collapsed',
      '${where}: within ${MS} ms',
      'the frame made no request',
      'get_home answers the home',
    ]);
  });
});
