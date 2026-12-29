import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { graphicsDefaults, graphicsNow, GRAPHICS_KEY, type Graphics } from '../graphics/settings';
import { ColourSettings, kelvinText, stopsText } from './ColourSettings';

const show = (graphics: Graphics) => render(<ColourSettings graphics={graphics} phone={false} />);

const element = (selector: string) => {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`no ${selector}`);
  return found;
};

const slide = (label: string, value: number) => {
  const slider = element(`sakuga-slider[label^="${label}"]`);
  Object.defineProperty(slider, 'valueAsNumber', { value, configurable: true });
  fireEvent.change(slider);
};

const pick = (label: string, value: string) =>
  fireEvent(
    element(`sakuga-segmented[label="${label}"]`),
    new CustomEvent('change', { detail: { value } }),
  );

afterEach(() => localStorage.clear());

describe("the Rendering tab's colour group", () => {
  it('shows the stops of exposure and the kelvin of the white balance with their direction', () => {
    expect([stopsText(0), stopsText(0.75), stopsText(-1.5)]).toEqual([
      '0 EV',
      '+0.75 EV',
      '−1.5 EV',
    ]);
    expect([kelvinText(6500), kelvinText(8000), kelvinText(5000)]).toEqual([
      '6500 K, neutral',
      '8000 K, warmer',
      '5000 K, cooler',
    ]);
    show({ ...graphicsDefaults(false), exposure: -0.5, whiteBalance: 7200 });
    expect(element('sakuga-slider[label="Exposure, −0.5 EV"]')).toBeTruthy();
    expect(element('sakuga-slider[label="White balance, 7200 K, warmer"]')).toBeTruthy();
    expect(screen.getByText('−0.5 EV')).toBeInTheDocument();
    expect(screen.getByText('7200 K, warmer')).toBeInTheDocument();
    expect(screen.getByText('Exposure')).toBeInTheDocument();
  });

  it('stores the tone mapping, exposure, white balance, contrast and dithering on the device', () => {
    show(graphicsDefaults(false));
    pick('Tone mapping', 'agx');
    slide('Exposure', 1.25);
    slide('White balance', 5400);
    pick('Contrast', 'high');
    fireEvent.click(screen.getByRole('switch', { name: 'Dithering' }));
    expect(graphicsNow(false)).toMatchObject({
      toneMapping: 'agx',
      exposure: 1.25,
      whiteBalance: 5400,
      contrast: 'high',
      dither: false,
    });
    expect(JSON.parse(localStorage.getItem(GRAPHICS_KEY) ?? 'null')).toEqual({
      v: 1,
      value: {
        toneMapping: 'agx',
        exposure: 1.25,
        whiteBalance: 5400,
        contrast: 'high',
        dither: false,
      },
    });
  });
});
