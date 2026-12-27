// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = fileURLToPath(new URL('..', import.meta.url));
const OWN_LIST = ['controls', 'mcp-app'];
const FIBER = /import\s*\{([^}]*)\}\s*from\s*'@react-three\/fiber'/g;

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(file);
    return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [file] : [];
  });

const takes = (file: string, name: string) =>
  [...readFileSync(file, 'utf8').matchAll(FIBER)].some(([, names = '']) =>
    names.split(',').some((taken) => taken.trim() === name),
  );

describe('the canvas of a 3D view', () => {
  const files = sources(src).filter(
    (file) => !OWN_LIST.includes(path.relative(src, file).split(path.sep)[0] ?? ''),
  );

  it('is controls/Canvas, which registers the elements the app draws: fiber registers none in the build', () => {
    expect(files.filter((file) => takes(file, 'Canvas')).map((f) => path.relative(src, f))).toEqual(
      [],
    );
  });

  it('is the only root of fiber but the one that registers the same list', () => {
    const roots = files.filter((file) => takes(file, 'createRoot'));
    expect(roots.map((file) => path.relative(src, file))).toEqual([
      path.join('android-measure', 'locate', 'ar-root.ts'),
    ]);
    for (const file of roots) expect(readFileSync(file, 'utf8')).toContain('extend(WEB_THREE)');
  });
});
