import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { graphicsDefaults, graphicsNow } from '../graphics/settings';
import { NO_RENDER } from '../graphics/renderSupport';
import { unnamedControls } from '../test/unnamedControls';
import { RenderSettings } from './RenderSettings';

const show = (phone: boolean, answer: 'ok' | 'software' | 'none') => {
  const support = vi.fn(() => Promise.resolve(answer));
  const view = render(
    <RenderSettings graphics={graphicsDefaults(phone)} phone={phone} support={support} />,
  );
  return { support, view };
};

describe("the Rendering tab's render mode group", () => {
  it('says the sentence on a phone, and asks for no graphics adapter', () => {
    const { support } = show(true, 'ok');
    expect(screen.getByRole('group', { name: 'Render mode (path tracing)' })).toBeTruthy();
    expect(screen.getByText(`${NO_RENDER}.`)).toBeTruthy();
    expect(support).not.toHaveBeenCalled();
  });

  it('says the sentence on a desktop without a graphics card', async () => {
    show(false, 'software');
    expect(await screen.findByText(`${NO_RENDER}.`)).toBeTruthy();
    expect(screen.queryByLabelText('Samples a pixel')).toBeNull();
  });

  it('on a graphics card has the samples, bounces, denoiser and width, and stores a choice', async () => {
    show(false, 'ok');
    const samples = await screen.findByLabelText<HTMLSelectElement>('Samples a pixel');
    expect(samples.value).toBe('256');
    expect(screen.getByLabelText<HTMLSelectElement>('Denoiser').value).toBe('small');
    expect(screen.getByLabelText<HTMLSelectElement>('Largest width').value).toBe('1920');
    expect(screen.getByRole('slider', { name: 'Bounces' })).toHaveAttribute('value', '8');
    expect(unnamedControls(document.body)).toEqual([]);
    fireEvent.change(samples, { target: { value: '512' } });
    fireEvent.change(screen.getByLabelText('Denoiser'), { target: { value: 'default' } });
    expect(graphicsNow(false)).toMatchObject({ renderSamples: 512, denoiser: 'default' });
  });
});
