import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { lapseRate, setLapse } from '../lighting/timeLapse';
import { SceneClock } from './SceneClock';

const noop = () => {};

describe('the scene clock hands', () => {
  it('keep a long press from opening the browser menu, so the next tap still clicks', () => {
    render(
      <SceneClock
        minute={735}
        simulated
        open
        showChip
        focusOnOpen={false}
        onToggle={noop}
        onDismiss={noop}
        onMinute={noop}
        onReset={noop}
        onScrub={noop}
      />,
    );
    for (const name of ['Scene hour', 'Scene minute']) {
      const hand = screen.getByRole('slider', { name, hidden: true });
      expect(fireEvent.contextMenu(hand), name).toBe(false);
    }
  });
});

describe('the scene clock during a time lapse', () => {
  it('says the lapse runs, and a press on it stops the lapse instead of opening the dial', () => {
    const onToggle = vi.fn();
    render(
      <SceneClock
        minute={735}
        simulated
        open={false}
        showChip
        focusOnOpen={false}
        onToggle={onToggle}
        onDismiss={noop}
        onMinute={noop}
        onReset={noop}
        onScrub={noop}
      />,
    );
    act(() => setLapse(360));
    expect(screen.getByText('Time lapse, 360×')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Scene clock/ }));
    expect(lapseRate()).toBeUndefined();
    expect(onToggle).not.toHaveBeenCalled();
    expect(screen.getByText('Simulated')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Scene clock/ }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
