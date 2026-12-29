import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import poses from '../../info-tips/poses.json';
import { imageUrl, InfoTip, LARGE_SCREEN } from './InfoTip';
import { tipText } from './tips';

const screenIs = (large: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    media: query,
    matches: query === LARGE_SCREEN && large,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));

afterEach(() => vi.unstubAllGlobals());

const tipOf = (name: string) => screen.getByRole('button', { name });
const open = (name: string) => act(() => tipOf(name).focus());

describe('an info tip', () => {
  it('describes its control to a screen reader, before it opens', () => {
    screenIs(false);
    render(<InfoTip id="exposure" />);
    const tip = tipOf('About Exposure');
    expect(tip).toHaveAccessibleDescription(tipText('exposure'));
    expect(tip).not.toHaveAttribute('open');
  });

  it('loads no image until it opens, then both sides side by side, labelled', () => {
    screenIs(false);
    const { container } = render(<InfoTip id="ambientOcclusion" />);
    expect(container.querySelector('img')).toBeNull();
    open('About Ambient occlusion');
    const pose = poses.poses.find((p) => p.control === 'ambientOcclusion');
    if (!pose) throw new Error('no pose for ambient occlusion');
    const images = screen.getAllByRole('img');
    expect(images.map((i) => i.getAttribute('src'))).toEqual([
      imageUrl('ambientOcclusion', 'off'),
      imageUrl('ambientOcclusion', 'on'),
    ]);
    expect(images.map((i) => i.getAttribute('alt'))).toEqual([
      `Ambient occlusion: ${pose.off.label}`,
      `Ambient occlusion: ${pose.on.label}`,
    ]);
    expect(screen.queryByRole('switch', { name: 'Split wipe' })).toBeNull();
  });

  it('keeps the images once seen, and closes on Escape', () => {
    screenIs(false);
    render(<InfoTip id="bloom" />);
    open('About Bloom');
    fireEvent.keyDown(tipOf('About Bloom'), { key: 'Escape' });
    expect(tipOf('About Bloom')).not.toHaveAttribute('open');
    expect(screen.getAllByRole('img', { hidden: true })).toHaveLength(2);
  });

  it('offers the split wipe on a large screen, with a line that keys move', () => {
    screenIs(true);
    render(<InfoTip id="reflections" />);
    open('About Reflections');
    const wipe = screen.getByRole('switch', { name: 'Split wipe' });
    act(() => {
      fireEvent.click(wipe);
    });
    const split = screen.getByRole('slider', { name: /^Split, Studio on the left/ });
    expect(split).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getAllByRole('img')).toHaveLength(2);
  });

  it('shows text only for a control without a visual effect', () => {
    screenIs(true);
    const { container } = render(<InfoTip id="gpu" />);
    open('About Graphics card');
    expect(container.querySelector('img')).toBeNull();
    expect(tipOf('About Graphics card')).toHaveAttribute('open');
  });

  it('points its images at the files the pipeline writes', () => {
    expect(imageUrl('bloom', 'on')).toBe('/info-tips/bloom.on.webp');
  });
});
