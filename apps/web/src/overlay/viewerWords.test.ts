import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { QUALITIES, QUALITY_LABEL } from '../quality/setting';

const repo = join(process.cwd(), '../..');
const ROOTS = ['apps/web/src', '.claude/skills/my-home-environments', 'docs'];
const TEXT = /\.(ts|tsx|mjs|js|json|md|css)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name.startsWith('.')) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return TEXT.test(name) ? [path] : [];
  });
}

const sources = ROOTS.flatMap((root) => files(join(repo, root)))
  .filter((path) => !path.endsWith('viewerWords.test.ts'))
  .map((path) => ({ path: relative(repo, path), text: readFileSync(path, 'utf8') }));

const saying = (words: RegExp) =>
  sources.filter(({ text }) => words.test(text)).map(({ path }) => path);

describe('the viewer’s controls have one name each', () => {
  it('calls the view panel "Views" everywhere: no "View controls" in the app, the smokes or the docs', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(saying(/View controls/)).toEqual([]);
  });

  it('has one wording for Quality, on a phone and a desktop', () => {
    expect(QUALITIES.map((q) => QUALITY_LABEL[q])).toEqual(['Fast', 'Auto', 'Beautiful']);
    expect(saying(/Always beautiful/i)).toEqual([]);
    expect(saying(/quality[^\n]{0,80}['"]Automatic['"]/i)).toEqual([]);
    const smoke = sources.find(({ path }) => path.endsWith('scripts/mobile-smoke.mjs'));
    expect(smoke?.text).toContain(`'${QUALITIES.map((q) => QUALITY_LABEL[q]).join(', ')}'`);
  });
});

describe('the review of a draft has one name', () => {
  it('is "Review changes", button and dialog: no other name in the app, the smokes or the docs', () => {
    expect(saying(/Review unsaved changes/)).toEqual([]);
    expect(saying(/Review layout changes/)).toEqual([]);
    expect(saying(/Continue editing/)).toEqual([]);
  });
});
