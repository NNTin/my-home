import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { androidMeasureRequested } from '../routing/androidMeasureRequested';
import { perfMeasureRequested } from '../routing/perfMeasureRequested';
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
});
