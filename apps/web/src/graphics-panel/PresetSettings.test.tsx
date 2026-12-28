import { fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  graphicsDefaults,
  graphicsNow,
  GRAPHICS_KEY,
  presetDefaults,
  resetGraphicsForTests,
  type Graphics,
} from '../graphics/settings';
import { PresetSettings } from './PresetSettings';

const show = (graphics: Graphics, phone = false) =>
  render(<PresetSettings graphics={graphics} phone={phone} />);

const element = (selector: string) => {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};

afterEach(() => {
  localStorage.clear();
  resetGraphicsForTests();
});

describe("the Rendering tab's preset", () => {
  it('shows the device’s preset and says it is the default', () => {
    show(graphicsDefaults(true), true);
    expect(element('sakuga-segmented[label="Preset"]').getAttribute('value')).toBe('balanced');
    expect(document.body.textContent).toContain('Balanced is this device’s default.');
  });

  it('shows Custom, never to be picked, and counts what differs from the preset', () => {
    show({ ...presetDefaults('cinematic'), lamps: 6, shadows: false });
    expect(element('sakuga-segmented[label="Preset"]').getAttribute('value')).toBe('custom');
    expect(element('option[value="custom"]').hasAttribute('disabled')).toBe(true);
    expect(document.body.textContent).toContain('2 options differ from Cinematic.');
  });

  it('stores a picked preset and draws its options', () => {
    show(graphicsDefaults(false));
    fireEvent(
      element('sakuga-segmented[label="Preset"]'),
      new CustomEvent('change', { detail: { value: 'performance' } }),
    );
    expect(graphicsNow(false)).toEqual(presetDefaults('performance'));
    expect(JSON.parse(localStorage.getItem(GRAPHICS_KEY) ?? 'null')).toEqual({
      v: 1,
      value: { preset: 'performance' },
    });
  });
});
