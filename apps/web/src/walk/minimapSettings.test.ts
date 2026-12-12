import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_MINIMAP,
  MINIMAP_KEY,
  MINIMAP_VERSION,
  readMinimapSettings,
  writeMinimapSettings,
} from './minimapSettings';

describe('the minimap settings', () => {
  afterEach(() => localStorage.clear());

  it('keeps north-up and the photos through a reload', () => {
    writeMinimapSettings({ orientation: 'north', photos: true });
    expect(JSON.parse(localStorage.getItem(MINIMAP_KEY) ?? 'null')).toEqual({
      v: MINIMAP_VERSION,
      value: { orientation: 'north', photos: true },
    });
    expect(readMinimapSettings()).toEqual({ orientation: 'north', photos: true });
  });

  it('migrates the settings stored before they had a version', () => {
    localStorage.setItem(MINIMAP_KEY, JSON.stringify({ orientation: 'north', photos: true }));
    expect(readMinimapSettings()).toEqual({ orientation: 'north', photos: true });
    localStorage.setItem(MINIMAP_KEY, JSON.stringify({ orientation: 'sideways' }));
    expect(readMinimapSettings()).toEqual(DEFAULT_MINIMAP);
  });

  it('falls back to heading-up without photos on anything else', () => {
    expect(readMinimapSettings()).toEqual(DEFAULT_MINIMAP);
    for (const raw of [
      'not json',
      JSON.stringify({ v: MINIMAP_VERSION + 1, value: { orientation: 'north', photos: true } }),
      JSON.stringify({ v: MINIMAP_VERSION, value: { orientation: 'north' } }),
      JSON.stringify({ photos: 'yes' }),
    ]) {
      localStorage.setItem(MINIMAP_KEY, raw);
      expect(readMinimapSettings()).toEqual(DEFAULT_MINIMAP);
    }
  });
});
