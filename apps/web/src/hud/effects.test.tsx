import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EffectsSwitch } from '../overlay/QualityControl';
import { GRAPHICS_KEY } from '../graphics/settings';

afterEach(() => {
  window.localStorage.clear();
  vi.useRealTimers();
  delete (window as { SakugaFX?: unknown }).SakugaFX;
});

const stubSakuga = () => ((window as { SakugaFX?: { calm: boolean } }).SakugaFX = { calm: false });

describe('the Effects switch', () => {
  it('is on by default, in Tools, and a flip off is remembered on the device', () => {
    render(<EffectsSwitch />);
    const effects = screen.getByRole('switch', { name: 'Effects' });
    expect(effects).toBeChecked();
    fireEvent.click(effects);
    expect(effects).not.toBeChecked();
    expect(JSON.parse(window.localStorage.getItem(GRAPHICS_KEY) ?? 'null')).toEqual({
      v: 1,
      value: { effects: false },
    });
  });

  it('starts off on a device that said so', () => {
    window.localStorage.setItem(GRAPHICS_KEY, JSON.stringify({ v: 1, value: { effects: false } }));
    render(<EffectsSwitch />);
    expect(screen.getByRole('switch', { name: 'Effects' })).not.toBeChecked();
  });

  it('stops the effects after its flip when switched off', () => {
    vi.useFakeTimers();
    const fx = stubSakuga();
    render(<EffectsSwitch />);
    fireEvent.click(screen.getByRole('switch', { name: 'Effects' }));
    expect(fx.calm).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(fx.calm).toBe(true);
  });

  it('keeps the effects on when switched off and on again within the flip', () => {
    vi.useFakeTimers();
    const fx = stubSakuga();
    render(<EffectsSwitch />);
    const effects = screen.getByRole('switch', { name: 'Effects' });
    fireEvent.click(effects);
    vi.advanceTimersByTime(500);
    fireEvent.click(effects);
    vi.advanceTimersByTime(2000);
    expect(effects).toBeChecked();
    expect(fx.calm).toBe(false);
  });
});
