import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { graphicsNow, GRAPHICS_KEY } from '../graphics/settings';
import { CHUNKS_ATTRIBUTE } from '../published/states';
import { watchNative } from '../native/port';
import { lapseRate } from '../lighting/timeLapse';
import { VIEW_TABS } from './ViewPanel';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { unnamedControls } from '../test/unnamedControls';

vi.mock('../scene/Scene', () => ({ Scene: () => <div data-testid="scene" /> }));

const chunks = () => document.documentElement.getAttribute(CHUNKS_ATTRIBUTE) ?? '';
const stored = () => JSON.parse(localStorage.getItem(GRAPHICS_KEY) ?? 'null') as unknown;

async function open(path = '/') {
  fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
  window.history.replaceState(null, '', path);
  render(<App />);
  await screen.findByTestId('scene');
  const button = screen.getByRole('button', { name: 'Views' });
  if (button.getAttribute('aria-pressed') === 'false') fireEvent.click(button);
  return within(await screen.findByRole('region', { name: 'Views' }));
}

async function tab(name: string) {
  fireEvent.click(screen.getByRole('tab', { name }));
  const panel = await screen.findByRole('tabpanel', { name });
  await waitFor(() => expect(within(panel).queryByText('Loading…')).toBeNull());
  return within(panel);
}

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the tabs of the Views panel', () => {
  it('open on View, and load the graphics chunk only when another tab is chosen', async () => {
    const panel = await open();
    expect(panel.getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'View',
      'Rendering',
      'Lighting',
      'Environment',
      'Advanced',
    ]);
    expect(panel.getByRole('tabpanel', { name: 'View' })).toBeInTheDocument();
    expect(chunks()).not.toContain('graphics-settings');
    await tab('Lighting');
    expect(chunks()).toContain('graphics-settings');
  });

  it('open a tab asked by ?tab=, and keep the last one chosen for the visit', async () => {
    await open('/?panel=view&tab=environment');
    expect(await screen.findByRole('tabpanel', { name: 'Environment' })).toBeInTheDocument();
    await tab('Advanced');
    fireEvent.click(screen.getByRole('button', { name: 'Close Views' }));
    fireEvent.click(screen.getByRole('button', { name: 'Views' }));
    expect(await screen.findByRole('tabpanel', { name: 'Advanced' })).toBeInTheDocument();
  });

  it('grey out the pool lamps’ options while the lamps are baked', async () => {
    await open('/?preset=interior');
    const lighting = await tab('Lighting');
    expect(lighting.getByLabelText('Lamps lit at once')).toBeDisabled();
    expect(lighting.getByRole('switch', { name: 'Dynamic lighting' })).toHaveAttribute('disabled');
    expect(lighting.getByRole('switch', { name: 'Shadows' })).not.toHaveAttribute('disabled');
  });

  it('store each option, show Custom, and reset to the defaults', async () => {
    await open();
    const lighting = await tab('Lighting');
    fireEvent.click(lighting.getByRole('switch', { name: 'Shadows' }));
    fireEvent.change(lighting.getByLabelText('Lamps lit at once'), { target: { value: '2' } });
    fireEvent.change(lighting.getByLabelText('Shadow quality'), { target: { value: '4096' } });
    expect(graphicsNow(false)).toMatchObject({ shadows: false, lamps: 2, sunShadowMap: 4096 });
    expect(stored()).toEqual({ v: 1, value: { shadows: false, lamps: 2, sunShadowMap: 4096 } });
    const rendering = await tab('Rendering');
    expect(rendering.getByText(/3 options differ from High/)).toBeInTheDocument();
    fireEvent.change(rendering.getByLabelText('Resolution'), { target: { value: '1' } });
    expect(graphicsNow(false).pixelRatio).toBe('1');
    const advanced = await tab('Advanced');
    const fx = ((window as { SakugaFX?: { calm: boolean } }).SakugaFX = { calm: false });
    fireEvent.click(advanced.getByLabelText('Always calm'));
    expect(fx.calm).toBe(true);
    fireEvent.click(advanced.getByRole('button', { name: 'Reset to defaults' }));
    expect(stored()).toEqual({ v: 1, value: {} });
    expect(fx.calm).toBe(false);
    delete (window as { SakugaFX?: unknown }).SakugaFX;
    expect((await tab('Rendering')).queryByText(/options? differs? from/)).toBeNull();
  });

  it('offer the graphics card, and a reload once it differs from the one the page started with', async () => {
    await open();
    const rendering = await tab('Rendering');
    expect(rendering.queryByRole('button', { name: 'Reload' })).toBeNull();
    const card = within(rendering.getByRole('group', { name: 'Graphics card' }));
    fireEvent.click(card.getByLabelText('Performance'));
    expect(graphicsNow(false).gpu).toBe('performance');
    expect(rendering.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    await tab('Lighting');
    const again = await tab('Rendering');
    expect(again.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    fireEvent.click(
      within(again.getByRole('group', { name: 'Graphics card' })).getByLabelText('Auto'),
    );
    expect(again.queryByRole('button', { name: 'Reload' })).toBeNull();
  });

  it('fix the sun at a time of day', async () => {
    await open();
    const environment = await tab('Environment');
    fireEvent.click(environment.getByLabelText('Fixed time'));
    expect(graphicsNow(false).sun).toBe('fixed');
    expect(environment.getByRole('slider', { name: /Fixed time, 12:00/ })).toBeInTheDocument();
    expect(environment.getByText('12:00')).toBeInTheDocument();
  });

  it('show the name of every slider and switch in all five tabs, and each slider its value', async () => {
    await open('/?view=section');
    const seen: Record<string, number> = {};
    const unnamed: string[] = [];
    for (const { label } of VIEW_TABS) {
      if (label === 'Environment') fireEvent.click((await tab(label)).getByLabelText('Fixed time'));
      await tab(label);
      const panel = screen.getByRole('tabpanel', { name: label });
      unnamed.push(...unnamedControls(panel).map((control) => `${label}: ${control}`));
      for (const control of panel.querySelectorAll('sakuga-slider, sakuga-toggle'))
        seen[control.localName] = (seen[control.localName] ?? 0) + 1;
    }
    expect(unnamed).toEqual([]);
    expect(seen['sakuga-slider']).toBeGreaterThanOrEqual(4);
    expect(seen['sakuga-toggle']).toBeGreaterThanOrEqual(5);
  });

  it('offer hand tracking in Advanced only inside the Android app', async () => {
    await open();
    const outside = await tab('Advanced');
    expect(outside.queryByRole('group', { name: 'Hand tracking' })).toBeNull();
    const stop = watchNative(window.location.origin);
    const { port1, port2 } = new MessageChannel();
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', { origin: window.location.origin, ports: [port2] }),
      );
    });
    const inside = within(await screen.findByRole('group', { name: 'Hand tracking' }));
    fireEvent.click(inside.getByLabelText('Processor'));
    expect(graphicsNow(true).handDelegate).toBe('CPU');
    port1.close();
    stop();
  });

  it('run a time lapse of the sun at a speed, never stored, and stop it', async () => {
    await open();
    const environment = await tab('Environment');
    fireEvent.click(environment.getByLabelText('Time lapse'));
    expect(lapseRate()).toBe(60);
    fireEvent.click(environment.getByLabelText('1440×'));
    expect(lapseRate()).toBe(1440);
    expect(localStorage.getItem(GRAPHICS_KEY) ?? '').not.toContain('1440');
    fireEvent.click(environment.getByLabelText('Real time'));
    expect(lapseRate()).toBeUndefined();
    expect(environment.queryByLabelText('1440×')).toBeNull();
  });
});
