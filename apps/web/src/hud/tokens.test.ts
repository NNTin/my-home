import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(join(process.cwd(), 'src/hud/tokens.css'), 'utf8');
const hud = join(process.cwd(), '../../packages/sakuga-vfx');

const declared = new Map(
  [...tokens.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]),
);

function colour(name: string): string {
  const value = declared.get(name);
  const through = /^var\((--[\w-]+)\)$/.exec(value ?? '')?.[1];
  if (through) return colour(through);
  if (!value || !/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value))
    throw new Error(`${name} is not a colour of tokens.css: ${value}`);
  return value;
}

function luminance(hex: string): number {
  const digits = hex.slice(1);
  const six = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  const channel = (at: number) => {
    const c = parseInt(six.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const PAPER = ['--sk-card', '--hud-page', '--hud-tint', '--hud-gate-page'];
const BEHIND_A_CONTROL = [...PAPER, '--hud-backdrop', '--hud-camera', '--hud-piece-backdrop'];
const TEXT = 4.5;
const INDICATOR = 3;

describe('the contrast of the shared HUD colours', () => {
  it('measures as the usual formula does', () => {
    expect(contrast('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#fff')).toBe(1);
    expect(contrast('#767676', '#fff')).toBeCloseTo(4.54, 2);
    expect(contrast('#fff', '#767676')).toBeCloseTo(4.54, 2);
  });

  it.each(PAPER)('reads the secondary text on %s (4.5:1)', (surface) => {
    expect(contrast(colour('--sk-dim'), colour(surface))).toBeGreaterThanOrEqual(TEXT);
  });

  it.each(PAPER)('reads the text on %s (4.5:1)', (surface) => {
    expect(contrast(colour('--sk-ink'), colour(surface))).toBeGreaterThanOrEqual(TEXT);
  });

  it.each(BEHIND_A_CONTROL)('shows the focus ring on %s (3:1)', (surface) => {
    expect(contrast(colour('--sk-focus'), colour(surface))).toBeGreaterThanOrEqual(INDICATOR);
  });

  it('draws the focus ring of the page in the focus colour', () => {
    expect(declared.get('--hud-focus')).toMatch(/var\(--sk-focus\)$/);
  });
});

describe('the focus ring of the HUD elements', () => {
  const elements = readdirSync(hud, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(hud, entry.name, `${entry.name}.js`))
    .flatMap((file) => {
      try {
        return [{ file, source: readFileSync(file, 'utf8') }];
      } catch {
        return [];
      }
    });

  it('is drawn in the focus colour by every element, never in the accent', () => {
    expect(elements.length).toBeGreaterThan(20);
    const inAccent = elements
      .filter(({ source }) => /outline:[^;}]*var\(--sk-acc\)/.test(source))
      .map(({ file }) => file);
    expect(inAccent).toEqual([]);
    const stamped = elements.filter(({ source }) => source.includes('// >>> sakuga core'));
    expect(stamped.length).toBeGreaterThan(20);
    for (const { source } of stamped)
      expect(source).toMatch(/:focus-visible\{outline:2\.5px solid var\(--sk-focus\)/);
  });

  it('is the accent where a page names no focus colour', () => {
    const core = readFileSync(join(hud, 'core.js'), 'utf8');
    expect(core).toContain('--sk-focus:var(--sk-acc);');
  });

  it('is in the focus colour in every stylesheet of the app', () => {
    const sheets = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sheets(join(dir, entry.name))
          : entry.name.endsWith('.css')
            ? [join(dir, entry.name)]
            : [],
      );
    const inAccent = sheets(join(process.cwd(), 'src')).filter((file) =>
      /outline:[^;}]*var\(--sk-acc\)/.test(readFileSync(file, 'utf8')),
    );
    expect(inAccent).toEqual([]);
  });
});
