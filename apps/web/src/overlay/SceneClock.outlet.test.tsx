import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { setClockOutlet } from '../hud/clockOutlet';
import { SceneClock } from './SceneClock';

const noop = () => {};

const clock = (
  <SceneClock
    minute={735}
    simulated={false}
    open={false}
    showChip
    focusOnOpen={false}
    onToggle={noop}
    onDismiss={noop}
    onMinute={noop}
    onReset={noop}
    onScrub={noop}
  />
);

const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');

describe('the scene clock’s place', () => {
  it('keeps its own look inside the walk HUD: no HUD button rule reaches it', () => {
    const rules = styles.match(/\.walk-hud button[^,{]*/g) ?? [];
    expect(rules.length).toBeGreaterThanOrEqual(3);
    for (const rule of rules) expect(rule).toContain('button:where(:not(.scene-clock *))');
  });

  it('is where the viewer puts it, and inside the walk HUD’s outlet while there is one', () => {
    render(
      <>
        <section data-testid="stage">{clock}</section>
        <div data-testid="hud">
          <div ref={setClockOutlet} data-testid="outlet" />
        </div>
      </>,
    );
    const chip = () => document.querySelector('.scene-clock');
    expect(screen.getByTestId('outlet')).toContainElement(chip() as HTMLElement | null);
    expect(screen.getByTestId('stage')).toBeEmptyDOMElement();
  });

  it('comes back to the viewer’s place when the HUD goes', () => {
    const { rerender } = render(
      <>
        <section data-testid="stage">{clock}</section>
        <div ref={setClockOutlet} />
      </>,
    );
    rerender(<section data-testid="stage">{clock}</section>);
    expect(screen.getByTestId('stage')).not.toBeEmptyDOMElement();
  });
});
