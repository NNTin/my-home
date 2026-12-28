import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');

const rules = [...styles.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
  selectors: (selectors ?? '').split(',').map((selector) => selector.trim()),
  body: body ?? '',
}));

const bodiesOf = (pattern: RegExp) =>
  rules.filter(({ selectors }) => selectors.some((s) => pattern.test(s))).map((r) => r.body);

describe('the frame of Edit', () => {
  it('is a border on a layer over the canvas, not an inset shadow the canvas paints over', () => {
    const [frame, ...more] = bodiesOf(/^\.viewer\.editing \.stage::after$/);
    expect(more).toEqual([]);
    expect(frame).toMatch(/content:\s*''/);
    expect(frame).toMatch(/position:\s*absolute/);
    expect(frame).toMatch(/inset:\s*0/);
    expect(frame).toMatch(/border:\s*3px solid var\(--sk-acc\)/);
    expect(frame).toMatch(/box-sizing:\s*border-box/);
    expect(frame).toMatch(/pointer-events:\s*none/);
    expect(Number(/z-index:\s*(\d+)/.exec(frame ?? '')?.[1])).toBeGreaterThan(0);
  });

  it('is not drawn on the stage itself, under its canvas', () => {
    for (const body of bodiesOf(/^\.viewer\.editing \.stage$/))
      expect(body).not.toMatch(/box-shadow|outline|border/);
  });
});
