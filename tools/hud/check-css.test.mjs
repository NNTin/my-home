import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { check } from './check-css.mjs';
import { colourIn, cssFindings } from './colour.mjs';
import { scrollbarFindings } from './scrollbars.mjs';
import { readFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const found = (css) => cssFindings(css).map(({ line, property }) => `${line} ${property}`);

describe('a colour in a stylesheet', () => {
  it('is a hex value, a colour function or a named colour', () => {
    for (const value of [
      '#fff',
      '#ECEBFF',
      '#1d1a4a80',
      'rgb(1 2 3)',
      'hsla(1, 2%, 3%, 0.5)',
      'oklch(0.7 0.1 250)',
      'white',
    ])
      assert.ok(colourIn(` ${value};`), value);
    for (const value of [
      'var(--sk-ink)',
      'transparent',
      'currentColor',
      'nowrap',
      '12px solid',
      'inherit',
    ])
      assert.equal(colourIn(` ${value};`), undefined, value);
  });

  it('passes as a :root value, and fails anywhere else, with its line', () => {
    const css = [
      ':root {',
      '  --sk-ink: #1d1a4a;',
      '  --hud-tint: #ecebff;',
      '}',
      '.map-request {',
      '  fill: rgb(255 95 168 / 0.15);',
      '}',
      '.hud-measure {',
      '  color: var(--sk-ink, #1d1a4a);',
      '  --local: #fff;',
      '}',
      '@media (min-width: 40rem) {',
      '  :root { --hud-wide: #000; }',
      '}',
    ].join('\n');
    assert.deepEqual(found(css), ['6 fill', '9 color', '10 --local', '13 --hud-wide']);
  });

  it('is not a property name, a selector, a comment or a value built from tokens', () => {
    const css = [
      '#root .label { white-space: nowrap; }',
      '/* background: #fff; */',
      '.map-request { fill: color-mix(in srgb, var(--sk-acc) 15%, transparent); }',
      '.a { border: var(--hud-line); }',
    ].join('\n');
    assert.deepEqual(found(css), []);
  });
});

describe('the stylesheets of apps/web', () => {
  it('name every colour through a :root value', () => {
    const { files, problems } = check(root);
    assert.ok(files >= 5);
    assert.deepEqual(problems, []);
  });
});

describe('shared scrollbars', () => {
  const css = readFileSync(new URL('../../apps/web/src/styles.css', import.meta.url), 'utf8');

  it('allows new scroll containers to use the shared theme', () => {
    assert.deepEqual(scrollbarFindings('.drawer { overflow: auto; }'), []);
    assert.deepEqual(scrollbarFindings(css, true), []);
  });

  it('rejects scrollbar resets and browser-specific overrides', () => {
    assert.deepEqual(
      scrollbarFindings(
        [
          '.drawer { scrollbar-color: auto; }',
          '@media (max-width: 40rem) { .drawer { scrollbar-width: auto; } }',
          '.drawer::-webkit-scrollbar-thumb { background: transparent; }',
          '.drawer { --hud-scroll-thumb: transparent; }',
        ].join('\n'),
      ),
      [
        '1  scrollbar-color: use the shared HUD scrollbar theme',
        '2  scrollbar-width: use the shared HUD scrollbar theme',
        '3  background: use the shared HUD scrollbar theme',
        '4  --hud-scroll-thumb: use the shared HUD scrollbar theme',
      ],
    );
  });

  it('fails when a shared scrollbar rule or the fallback is removed', () => {
    const missingWidth = css.replace('  scrollbar-width: thin;', '');
    const missingThumb = css.replace('  background: var(--hud-scroll-thumb);', '');
    assert.ok(
      scrollbarFindings(missingWidth, true).some((problem) =>
        problem.includes('missing shared scrollbar style :where(*) scrollbar-width'),
      ),
    );
    assert.ok(
      scrollbarFindings(missingThumb, true).some((problem) =>
        problem.includes('missing shared scrollbar style ::-webkit-scrollbar-thumb background'),
      ),
    );
  });
});
