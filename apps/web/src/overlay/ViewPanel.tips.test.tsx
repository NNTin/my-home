import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { CONTROLS } from '../info-tips/controls';
import { VIEW_TABS } from './ViewPanel';
import { fakeApi, homeSummary } from '../test/fakeApi';

vi.mock('../scene/Scene', () => ({ Scene: () => <div data-testid="scene" /> }));

const ELSEWHERE = {
  apartmentFocus: 'a cutaway of an apartment',
  eyeRoom: 'an eye view',
  render: 'a device that path traces',
  renderSamples: 'a device that path traces',
  renderBounces: 'a device that path traces',
  denoiser: 'a device that path traces',
  renderWidth: 'a device that path traces',
  handDelegate: 'the Android app',
  diagnosticsFrames: 'diagnostics on',
};

async function tab(name: string) {
  fireEvent.click(screen.getByRole('tab', { name }));
  const panel = await screen.findByRole('tabpanel', { name });
  await waitFor(() => expect(within(panel).queryByText('Loading…')).toBeNull());
  return panel;
}

const tipsIn = (panel: HTMLElement) =>
  within(panel)
    .queryAllByRole('button', { name: /^About / })
    .map((b) => b.getAttribute('aria-label')?.replace(/^About /, '') ?? '');

afterEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the info tips of the Views panel', () => {
  it('stand beside every control of all five tabs', async () => {
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')], models: {} });
    window.history.replaceState(null, '', '/?view=section&panel=view');
    render(<App />);
    await screen.findByTestId('scene');
    const button = screen.getByRole('button', { name: 'Views' });
    if (button.getAttribute('aria-pressed') === 'false') fireEvent.click(button);
    await screen.findByRole('region', { name: 'Views' });
    const missing: string[] = [];
    const stray: string[] = [];
    for (const { value, label } of VIEW_TABS) {
      let panel = await tab(label);
      if (value === 'view') await within(panel).findByRole('button', { name: 'About Cut at' });
      if (value === 'environment') {
        fireEvent.click(within(panel).getByLabelText('Fixed time'));
        fireEvent.click(within(panel).getByLabelText('Time lapse'));
        panel = await tab(label);
      }
      const shown = tipsIn(panel);
      const wanted = CONTROLS.filter((c) => c.tab === value);
      for (const c of wanted)
        if (!shown.includes(c.label) && !(c.id in ELSEWHERE)) missing.push(`${label}: ${c.label}`);
      for (const name of shown)
        if (!wanted.some((c) => c.label === name)) stray.push(`${label}: ${name}`);
    }
    expect(missing).toEqual([]);
    expect(stray).toEqual([]);
  });

  it('leave out only controls that exist in the registry', () => {
    for (const id of Object.keys(ELSEWHERE)) expect(CONTROLS.map((c) => c.id)).toContain(id);
  });
});
