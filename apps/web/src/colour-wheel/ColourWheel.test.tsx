import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColourWheel } from './ColourWheel';

function wheel(value = '#ff0000') {
  const onInput = vi.fn();
  const onChange = vi.fn();
  const view = render(
    <ColourWheel label="LED strip colour" value={value} onInput={onInput} onChange={onChange} />,
  );
  return { onInput, onChange, view };
}

const box = (element: Element) =>
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 100,
    height: 100,
    right: 100,
    bottom: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

const capturing = (element: Element) => Object.assign(element, { setPointerCapture: vi.fn() });

describe('the colour wheel', () => {
  it('is a group of two sliders and a hex field, named by its light', () => {
    wheel('#06f6ad');
    expect(screen.getByRole('group', { name: 'LED strip colour' })).toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Hue' })).toHaveAttribute('aria-valuetext', '162°');
    expect(screen.getByRole('slider', { name: 'Saturation and brightness' })).toHaveAttribute(
      'aria-valuetext',
      'Saturation 98 %, brightness 96 %',
    );
    expect(screen.getByRole('textbox', { name: 'LED strip colour, hex' })).toHaveValue('#06f6ad');
  });

  it('turns the hue and moves saturation and brightness with the keys, each a change', () => {
    const { onChange } = wheel('#ff0000');
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Hue' }), {
      key: 'ArrowRight',
      shiftKey: true,
    });
    expect(onChange).toHaveBeenLastCalledWith('#ff2a00');
    const area = screen.getByRole('slider', { name: 'Saturation and brightness' });
    fireEvent.keyDown(area, { key: 'ArrowDown', shiftKey: true });
    expect(onChange).toHaveBeenLastCalledWith('#e62600');
    fireEvent.keyDown(area, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('#e6e6e6');
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('shows a typed hex at once and changes the colour on Enter, refusing a wrong one', () => {
    const { onInput, onChange } = wheel('#ff0000');
    const hex = screen.getByRole('textbox', { name: 'LED strip colour, hex' });
    fireEvent.change(hex, { target: { value: '#0f8' } });
    expect(onInput).toHaveBeenLastCalledWith('#00ff88');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(hex, { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('#00ff88');
    fireEvent.change(hex, { target: { value: '#12' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Use #rgb or #rrggbb');
    expect(hex).toHaveAttribute('aria-invalid', 'true');
  });

  it('follows a drag on the ring and the square live, and changes once on the release', () => {
    const { onInput, onChange } = wheel('#ff0000');
    const ring = screen.getByTestId('colour-wheel-ring');
    box(ring);
    fireEvent.pointerDown(ring, { button: 0, pointerId: 1, clientX: 100, clientY: 50 });
    expect(onInput).toHaveBeenLastCalledWith('#80ff00');
    fireEvent.pointerMove(ring, { pointerId: 1, clientX: 50, clientY: 100 });
    expect(onInput).toHaveBeenLastCalledWith('#00ffff');
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(ring, { pointerId: 1, clientX: 50, clientY: 100 });
    expect(onChange).toHaveBeenCalledOnce();
    expect(onChange).toHaveBeenLastCalledWith('#00ffff');

    const area = screen.getByTestId('colour-wheel-area');
    box(area);
    capturing(area);
    fireEvent.pointerDown(area, { button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(area, { pointerId: 2, clientX: 0, clientY: 0 });
    expect(onChange).toHaveBeenLastCalledWith('#ffffff');
  });

  it('takes a new value from outside', () => {
    const { view } = wheel('#ff0000');
    act(() =>
      view.rerender(<ColourWheel label="LED strip colour" value="#0000ff" onChange={() => {}} />),
    );
    expect(screen.getByRole('slider', { name: 'Hue' })).toHaveAttribute('aria-valuenow', '240');
  });
});
