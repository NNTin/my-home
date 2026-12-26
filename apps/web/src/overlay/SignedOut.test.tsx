import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import '../home-viewer/home-viewer';
import { sessionAnswered } from '../api/session';
import { fakeApi, homeSummary } from '../test/fakeApi';
import { SIGNED_OUT_ROOM, SignedOutNotice } from './SignedOut';

vi.mock('../scene/Scene', () => ({ Scene: () => <div data-testid="scene" /> }));
vi.mock('../catalog-page/renderThumbnail', () => ({
  renderThumbnail: () => Promise.reject(new Error('no WebGL in jsdom')),
  THUMBNAIL_SIZE: 256,
}));

const redirectedToTheSignOn = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ type: 'opaqueredirect', ok: false, status: 0 })),
  );

const notice = () => screen.findByRole('alert', { name: 'Signed out' });
const TECHNICAL = /API error|GET |\/api\/|failed/;

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('signed out', () => {
  it('is one sentence and "Sign in again", with nothing technical', () => {
    render(<SignedOutNotice />);
    expect(screen.queryByRole('alert')).toBeNull();

    act(() => sessionAnswered(false));
    const alert = screen.getByRole('alert', { name: 'Signed out' });
    expect(alert).toHaveTextContent('Your sign-in has expired. Sign in again to continue.');
    expect(alert).not.toHaveTextContent(TECHNICAL);
    expect(within(alert).getByRole('button', { name: 'Sign in again' })).toBeInTheDocument();

    act(() => sessionAnswered(true));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('opens the page in a new tab to sign in again', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    render(<SignedOutNotice />);
    act(() => sessionAnswered(false));
    screen.getByRole('button', { name: 'Sign in again' }).click();
    expect(open).toHaveBeenCalledWith(window.location.href, '_blank', 'noopener');
    open.mockRestore();
  });

  it('reserves its own height at the top of the page, and gives it back when signed in', () => {
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(52);
    const root = document.documentElement;
    render(<SignedOutNotice />);
    expect(root.style.getPropertyValue(SIGNED_OUT_ROOM)).toBe('');
    act(() => sessionAnswered(false));
    expect(root.style.getPropertyValue(SIGNED_OUT_ROOM)).toBe('52px');
    act(() => sessionAnswered(true));
    expect(root.style.getPropertyValue(SIGNED_OUT_ROOM)).toBe('');
    height.mockRestore();
  });

  it('is the only thing on the viewer when the sign-in expired before the first load', async () => {
    redirectedToTheSignOn();
    render(<App />);
    const alert = await notice();
    expect(screen.getAllByRole('alert')).toEqual([alert]);
    expect(document.body).not.toHaveTextContent(TECHNICAL);
    expect(screen.queryByRole('region', { name: 'Status' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Details' })).toBeNull();
    const main = document.querySelector('main.app');
    expect(main).toHaveClass('app-plain');
    expect(main).toBeEmptyDOMElement();
    expect(alert.nextElementSibling).toBe(main);
  });

  it('loads the home by itself once the sign-in is back, instead of staying an empty page', async () => {
    redirectedToTheSignOn();
    render(<App />);
    await notice();
    await waitFor(() => expect(document.querySelector('main.app')).toHaveClass('app-plain'));
    expect(screen.queryByTestId('scene')).toBeNull();

    const api = fakeApi({ homes: [homeSummary('mock-home', 'Mock home')] });
    act(() => sessionAnswered(true));
    expect(await screen.findByTestId('scene')).toBeInTheDocument();
    expect(screen.queryByRole('alert', { name: 'Signed out' })).toBeNull();
    expect(api.fetch).toHaveBeenCalledWith('/api/bootstrap', expect.anything());
    expect(document.querySelector('main.app')).not.toHaveClass('app-plain');
  });

  it('loads the home too when the sign-in came back before the viewer knew it was signed out', async () => {
    redirectedToTheSignOn();
    render(<App />);
    await notice();
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')] });
    act(() => sessionAnswered(true));
    expect(await screen.findByTestId('scene')).toBeInTheDocument();
  });

  it('is the only thing on the viewer too when the pieces fail before the api answers', async () => {
    redirectedToTheSignOn();
    act(() => sessionAnswered(false));
    render(<App />);
    const alert = await notice();
    await waitFor(() => expect(document.querySelector('main.app')).toHaveClass('app-plain'));
    expect(screen.getAllByRole('alert')).toEqual([alert]);
    expect(screen.queryByRole('region', { name: 'Status' })).toBeNull();
  });

  it('stands before a page’s header, with nothing technical on the page', async () => {
    fakeApi({ homes: [homeSummary('mock-home', 'Mock home')] });
    window.history.replaceState(null, '', '/catalog');
    render(<App />);
    const title = await screen.findByRole('heading', { level: 1 });
    redirectedToTheSignOn();
    act(() => sessionAnswered(false));
    const alert = await notice();
    expect(alert.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(alert.contains(title)).toBe(false);
    expect(document.body).not.toHaveTextContent(TECHNICAL);
  });
});

describe('the signed-out state on the page', () => {
  const styles = readFileSync(join(process.cwd(), 'src/styles.css'), 'utf8');
  const bodyOf = (selector: string) => {
    const at = styles.indexOf(`\n${selector} {`);
    expect(at, selector).toBeGreaterThanOrEqual(0);
    return styles.slice(at, styles.indexOf('}', at));
  };
  const room = /var\(--signed-out-height, 0px\)/;

  it('is paper, never the dark backdrop', () => {
    expect(bodyOf('.signed-out')).toMatch(/background:\s*var\(--sk-card\)/);
    expect(bodyOf('.app-plain')).toMatch(/background:\s*var\(--hud-page\)/);
    expect(bodyOf('body:has(.app-plain)')).toMatch(/background:\s*var\(--hud-page\)/);
  });

  it('pushes every page down by its height instead of lying over it', () => {
    expect(bodyOf('#root')).toMatch(new RegExp(`padding-top:\\s*${room.source}`));
    expect(styles).toMatch(
      /\.app \{[^}]*height: calc\(var\(--app-height, 100dvh\) - var\(--signed-out-height, 0px\)\)/,
    );
    expect(bodyOf('.page-header')).toMatch(new RegExp(`top:\\s*${room.source}`));
  });
});
