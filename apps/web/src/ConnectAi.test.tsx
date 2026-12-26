import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import './home-viewer/home-viewer';
import type { SceneProps } from './scene/Scene';
import { fakeApi } from './test/fakeApi';
import { stubScreen } from './test/screen';

let lastScene: SceneProps | undefined;
let mounts = 0;
vi.mock('./scene/Scene', async () => {
  const { useEffect } = await import('react');
  return {
    Scene: (props: SceneProps) => {
      lastScene = props;
      useEffect(() => {
        mounts++;
      }, []);
      return <div data-testid="scene" />;
    },
  };
});

const ACCESS = { enabled: true, connections: 0, lastAccessAt: null, recent: false };

async function open(mode: Parameters<typeof stubScreen>[0]) {
  stubScreen(mode);
  window.history.replaceState(null, '', '/?hints=off');
  fakeApi({ access: ACCESS });
  render(<App />);
  await screen.findByTestId('scene');
  await import('./connect-page/ConnectPage');
}

const toolsButton = () => screen.getByRole('button', { name: 'Tools' });

async function openConnect() {
  fireEvent.click(toolsButton());
  const tools = within(screen.getByRole('region', { name: 'Tools' }));
  fireEvent.click(await tools.findByRole('button', { name: 'Connect AI, not connected' }));
  const dialog = await screen.findByRole('dialog', { name: 'Connect AI' });
  await within(dialog).findByRole('heading', { name: 'Which provider would you like to connect?' });
  return dialog;
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
  lastScene = undefined;
  mounts = 0;
  window.history.replaceState(null, '', '/');
});

describe('Connect AI in the viewer', () => {
  for (const mode of ['desktop', 'portrait'] as const) {
    it(`opens over the viewer on ${mode} and gives the focus back to Tools on Close`, async () => {
      await open(mode);
      const frame = lastScene?.frame;
      const before = mounts;
      const dialog = await openConnect();

      expect(dialog).toHaveProperty('open', true);
      expect(window.location.pathname).toBe('/');
      expect(window.location.search).toBe('?hints=off');
      expect(screen.getByTestId('scene')).toBeInTheDocument();
      expect(mounts).toBe(before);
      expect(screen.queryByRole('region', { name: 'Tools' })).toBeNull();
      const close = within(dialog).getByRole('button', { name: 'Close Connect AI' });
      expect(close).toHaveFocus();
      expect(within(dialog).getByRole('tab', { name: 'Connect' })).toBeInTheDocument();
      expect(within(dialog).getByRole('tab', { name: 'AI access' })).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: /^Claude/ }));
      expect(within(dialog).getByRole('heading', { name: 'Claude' })).toBeInTheDocument();

      fireEvent.click(close);
      expect(screen.queryByRole('dialog', { name: 'Connect AI' })).toBeNull();
      expect(toolsButton()).toHaveFocus();
      expect(lastScene?.frame).toBe(frame);
      expect(mounts).toBe(before);
    });
  }

  it('closes on Escape, which no viewer shortcut takes while it is open', async () => {
    await open('desktop');
    const dialog = await openConnect();
    fireEvent.keyDown(window, { key: 'v' });
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.queryByRole('region', { name: 'View controls' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Tools' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Connect AI' })).toBe(dialog);

    act(() => {
      dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    });
    expect(screen.queryByRole('dialog', { name: 'Connect AI' })).toBeNull();
    expect(toolsButton()).toHaveFocus();
  });
});
