import { fireEvent, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SkClose } from './SkClose';
import { SurfaceHead } from './SurfaceHead';

const SRC = join(import.meta.dirname, '..');
const escape = (target: Window | Element = window) => !fireEvent.keyDown(target, { key: 'Escape' });

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe('the close control', () => {
  it('is an ✕ named after what it closes', () => {
    const onClose = vi.fn();
    render(<SurfaceHead title="Photos" thing="Photos" onClose={onClose} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Photos' })).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Close Photos' });
    expect(close).toHaveAttribute('icon', 'close');
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('leaves Escape alone unless its surface is a layer', () => {
    const onClose = vi.fn();
    render(<SkClose thing="the panel" onClose={onClose} />);
    expect(escape()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('closes one layer for each Escape, the one opened last first', () => {
    const closed: string[] = [];
    function Layers() {
      return (
        <>
          <SkClose thing="the panel" layer onClose={() => closed.push('panel')} />
          <SkClose thing="photo details" layer onClose={() => closed.push('details')} />
        </>
      );
    }
    const first = render(<Layers />);
    expect(escape()).toBe(true);
    expect(closed).toEqual(['details']);
    first.unmount();
    expect(escape()).toBe(false);
    render(<SkClose thing="the panel" layer onClose={() => closed.push('panel')} />);
    expect(escape()).toBe(true);
    expect(closed).toEqual(['details', 'panel']);
  });

  it('keeps Escape for a text field, a disabled close and an Escape already handled', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <>
        <input aria-label="Note" />
        <SkClose thing="the note" layer onClose={onClose} />
      </>,
    );
    escape(screen.getByLabelText('Note'));
    expect(onClose).not.toHaveBeenCalled();
    const handled = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    handled.preventDefault();
    window.dispatchEvent(handled);
    expect(onClose).not.toHaveBeenCalled();
    rerender(<SkClose thing="the note" layer disabled onClose={onClose} />);
    expect(escape()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('leaves Escape to a dialog opened over the layer, and takes it inside its own dialog', () => {
    const closed: string[] = [];
    render(
      <>
        <SkClose thing="the render" layer onClose={() => closed.push('render')} />
        <dialog aria-label="Question">
          <button>Cancel</button>
        </dialog>
        <dialog aria-label="Editor">
          <button>Save</button>
          <SkClose thing="the list" layer onClose={() => closed.push('list')} />
        </dialog>
      </>,
    );
    expect(escape(screen.getByText('Cancel'))).toBe(false);
    expect(closed).toEqual([]);
    expect(escape(screen.getByText('Save'))).toBe(true);
    expect(closed).toEqual(['list']);
  });

  it('counts a layer only while its ✕ is shown', () => {
    const closed: string[] = [];
    const layers = (hidden: boolean) => (
      <>
        <SkClose thing="the panel" layer onClose={() => closed.push('panel')} />
        <div hidden={hidden}>
          <SkClose thing="photo details" layer onClose={() => closed.push('details')} />
        </div>
      </>
    );
    const { rerender } = render(layers(true));
    expect(escape()).toBe(true);
    expect(closed).toEqual(['panel']);
    rerender(layers(false));
    expect(escape()).toBe(true);
    expect(closed).toEqual(['panel', 'details']);
  });

  it('gives a hidden layer no Escape when it is the only one', () => {
    const onClose = vi.fn();
    render(
      <div hidden>
        <SkClose thing="photo details" layer onClose={onClose} />
      </div>,
    );
    expect(escape()).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('one way to close, in every source file', () => {
  const files = sources(SRC).map((path) => ({
    name: relative(SRC, path),
    text: readFileSync(path, 'utf8'),
  }));

  it('draws the ✕ only through SkClose', () => {
    const drawn = files
      .filter(({ text }) => /icon="close"/.test(text))
      .map(({ name }) => name)
      .sort();
    expect(drawn).toEqual(['hud/SkClose.tsx', 'panels/KeyboardShortcuts.tsx']);
    const shortcuts = files.find(({ name }) => name === 'panels/KeyboardShortcuts.tsx')?.text;
    expect(shortcuts).toMatch(/icon="close"\s+label=\{`Clear /);
  });

  it('has no button whose word is Close, Dismiss, Got it or an ✕', () => {
    const worded = files.flatMap(({ name, text }) =>
      [
        ...text.matchAll(
          />\s*(?:✕\s*)?(Close|Got it|Dismiss|Dismiss ✕|✕)\s*<\/Sk(?:Icon)?Button>/g,
        ),
      ].map(([, word]) => `${name}: ${word}`),
    );
    expect(worded).toEqual([]);
  });

  it('names every close after its surface', () => {
    const things = files.flatMap(({ text }) =>
      [...text.matchAll(/<(?:SkClose|SurfaceHead)\b[^>]*?\bthing="([^"]+)"/gs)].map(([, t]) => t),
    );
    expect(things.length).toBeGreaterThan(15);
    for (const thing of things) expect(thing).toMatch(/^[A-Za-z][A-Za-z ]+$/);
  });
});
