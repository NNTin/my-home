import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');

const rules = [...styles.matchAll(/([^{}@]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
  selectors: (selectors ?? '').split(',').map((selector) => selector.trim()),
  body: body ?? '',
}));

const layerOf = (selector: string) => {
  const rule = rules.find(
    ({ selectors, body }) => selectors.includes(selector) && /z-index/.test(body),
  );
  return Number(/z-index:\s*(-?\d+)/.exec(rule?.body ?? '')?.[1]);
};

describe('the phone sheet’s place among the layers', () => {
  it('lies over the top bar, so a full sheet covers it', () => {
    expect(layerOf('.sheet')).toBeGreaterThan(layerOf('.topbar'));
  });

  it('keeps the top bar over the controls on the 3D view', () => {
    for (const under of ['.hud-corner', '.hud-surface', '.compass', '.viewer-toast'])
      expect(layerOf('.topbar')).toBeGreaterThan(layerOf(under));
  });

  it('has only the floor overview and the signed-out page over it', () => {
    const over = rules
      .filter(({ body }) => Number(/z-index:\s*(\d+)/.exec(body)?.[1] ?? 0) > layerOf('.sheet'))
      .flatMap(({ selectors }) => selectors);
    expect(over.sort()).toEqual(['.signed-out', '.viewer.mobile .orbit-map-slot']);
  });

  it('keeps the top bar beside a sheet at the side, held across', () => {
    const rule = rules.find(({ selectors }) =>
      selectors.includes('.viewer.mobile.landscape .topbar'),
    );
    expect(rule?.body).toMatch(/right:\s*max\([^;]*var\(--sheet-size/);
  });
});

describe('words in a panel', () => {
  const breaking = rules.filter(({ body }) =>
    /overflow-wrap:\s*anywhere|word-break:\s*break-(all|word)|hyphens:\s*auto/.test(body),
  );

  it('break inside only where free text stands, never across a whole panel or its fields', () => {
    const selectors = breaking.flatMap((rule) => rule.selectors);
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors)
      expect(selector).not.toMatch(/(panel|sheet|overlay|field|toggle|label|legend|fieldset|\*)$/);
  });

  it('lets the photos panel break a long word only when it does not fit a line of its own', () => {
    const panel = rules.find(({ selectors }) => selectors.join() === '.photos-panel');
    expect(panel?.body).toMatch(/overflow-wrap:\s*break-word/);
  });
});

describe('the top centre of the view', () => {
  const top = (selector: string) => {
    const rule = rules.find(
      ({ selectors, body }) => selectors.includes(selector) && /top:/.test(body),
    );
    return Number(/top:\s*([\d.]+)rem/.exec(rule?.body ?? '')?.[1]);
  };

  it('has the perf readout below the Edit mode badge, not over it', () => {
    expect(top('.edit-badge')).toBeLessThan(1);
    expect(top('.perf-readout')).toBeGreaterThanOrEqual(top('.edit-badge') + 2.5);
  });
});
