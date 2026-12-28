import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useCoveredInert, type Covered } from './phoneChrome';

function viewerMain() {
  const main = document.createElement('div');
  main.className = 'viewer-main';
  main.innerHTML = `
    <div class="stage">
      <div class="view"><canvas></canvas></div>
      <div class="stage-tools"><button>Tools</button></div>
    </div>
    <div class="sheet-frame"><section class="sheet"><button>Close the panel</button></section><button class="beside-sheet">Beside</button></div>
    <div class="actor-outlet"><button>Pet Chili</button></div>`;
  document.body.append(main);
  return main;
}

const inert = (main: HTMLElement, selector: string) =>
  main.querySelector(selector)?.closest('[inert]') !== null;

function cover(main: HTMLElement, covered: Covered) {
  return renderHook(({ covered }) => useCoveredInert({ current: main }, covered), {
    initialProps: { covered },
  });
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('what a full sheet covers', () => {
  it('upright, takes a sibling of the stage out of the Tab order and gives it back when lowered', () => {
    const main = viewerMain();
    const { rerender } = cover(main, 'everything');
    expect(inert(main, '.actor-outlet')).toBe(true);
    expect(inert(main, '.stage-tools')).toBe(true);
    expect(inert(main, 'canvas')).toBe(true);
    expect(inert(main, '.sheet')).toBe(false);
    rerender({ covered: 'nothing' });
    expect(main.querySelectorAll('[inert]')).toHaveLength(0);
  });

  it('held across, takes the sibling and the stage’s controls out and leaves the 3D view', () => {
    const main = viewerMain();
    cover(main, 'controls');
    expect(inert(main, '.actor-outlet')).toBe(true);
    expect(inert(main, '.stage-tools')).toBe(true);
    expect(inert(main, 'canvas')).toBe(false);
    expect(inert(main, '.sheet')).toBe(false);
  });

  it('keeps the sheet inside its wrapper and takes out what sits beside it there', () => {
    const main = viewerMain();
    cover(main, 'everything');
    expect(inert(main, '.sheet-frame')).toBe(false);
    expect(inert(main, '.beside-sheet')).toBe(true);
  });

  it('takes out a sibling that appears while the sheet is full', async () => {
    const main = viewerMain();
    cover(main, 'everything');
    const late = document.createElement('div');
    late.innerHTML = '<button>Later</button>';
    main.append(late);
    await waitFor(() => expect(late.hasAttribute('inert')).toBe(true));
  });
});
