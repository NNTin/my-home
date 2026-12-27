import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { androidMeasureRequested } from '../routing/androidMeasureRequested';
import { perfMeasureRequested } from '../routing/perfMeasureRequested';
import { HomeBack } from './HomeBack';
import { MeasureLinks } from './MeasureLinks';

describe('the measurement pages in Tools', () => {
  it('links the Android measurement page, which an app without an address bar cannot type', () => {
    render(<MeasureLinks />);
    const link = screen.getByRole('link', { name: 'Measure the Android app' });
    const address = new URL(link.getAttribute('href') ?? '', 'https://home.example');
    expect(address.pathname).toBe('/');
    expect(androidMeasureRequested(address.search)).toBe(true);
  });

  it('links the frame time measurement, which the phone and the app open from here', () => {
    render(<MeasureLinks />);
    const link = screen.getByRole('link', { name: 'Measure frame time' });
    const address = new URL(link.getAttribute('href') ?? '', 'https://home.example');
    expect(address.pathname).toBe('/');
    expect(perfMeasureRequested(address.search)).toBe(true);
  });

  it('keeps the links to the HUD and render mode measurements', () => {
    render(<MeasureLinks />);
    expect(screen.getByRole('link', { name: 'Measure the HUD' })).toHaveAttribute(
      'href',
      '/?hud=measure',
    );
    expect(screen.getByRole('link', { name: 'Measure render mode' })).toHaveAttribute(
      'href',
      '/?render=measure',
    );
  });

  it('leads to measuring pages that each have the paper "← Home"', () => {
    const PAGES: Record<string, string> = {
      '?android=measure': 'android-measure/android-measure.tsx',
      '?perf=measure': 'perf-measure/perf-measure.tsx',
      '?hud=measure': 'hud-measure/hud-measure.tsx',
      '?render=measure': 'render-mode/Gate.tsx',
    };
    render(<MeasureLinks />);
    const asked = screen
      .getAllByRole('link')
      .map((link) => new URL(link.getAttribute('href') ?? '', 'https://home.example').search)
      .sort();
    expect(asked).toEqual(Object.keys(PAGES).sort());
    for (const file of Object.values(PAGES)) {
      const page = readFileSync(join(process.cwd(), 'src', file), 'utf8');
      expect(page, file).toContain('<HomeBack />');
      expect(page, file).not.toContain('Back to the viewer');
    }
  });

  it('"← Home" is a paper button back to the viewer, keeping the home', () => {
    window.history.replaceState(null, '', '/?perf=measure&home=flat');
    render(<HomeBack />);
    expect(screen.getByRole('link', { name: '← Home' })).toHaveAttribute('href', '/?home=flat');
    window.history.replaceState(null, '', '/');
  });
});
