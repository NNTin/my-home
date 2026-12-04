import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
