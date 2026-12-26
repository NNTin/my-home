import { render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { App } from '../App';
import { loadingScreenUp } from '../loading/loading';

vi.mock('./home-viewer', () => new Promise(() => undefined));

it('takes the loading screen down when the viewer is left before its chunk has arrived', () => {
  window.history.replaceState(null, '', '/');
  const { unmount } = render(<App />);
  expect(loadingScreenUp()).toBe(true);
  unmount();
  expect(loadingScreenUp()).toBe(false);
});
