import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewportBoundary } from './ViewportBoundary';

function Broken(): never {
  throw new Error('Error creating WebGL context.');
}

describe('the 3D view boundary', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows what it wraps while that renders', () => {
    render(
      <ViewportBoundary>
        <div data-testid="inspector" />
      </ViewportBoundary>,
    );
    expect(screen.getByTestId('inspector')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the page and says so when the view throws, as a WebGL context that cannot be made does', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <main>
        <h1>Casement window</h1>
        <ViewportBoundary>
          <Broken />
        </ViewportBoundary>
      </main>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Casement window' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('The 3D view could not start');
  });
});
