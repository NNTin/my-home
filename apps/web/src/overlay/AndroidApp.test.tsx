import type { AndroidRelease } from '@my-home/shared';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AndroidApp, androidAppLines, megabytes } from './AndroidApp';

const release: AndroidRelease = {
  environment: 'staging',
  applicationId: 'xyz.nntin.myhome.staging',
  versionCode: 15,
  versionName: '0.2.0',
  apk: { path: 'my-home-staging-0.2.0.apk', size: 20 * 1024 * 1024 },
  apkSha256: 'a'.repeat(64),
  certificateSha256: Array.from({ length: 32 }, () => 'AB').join(':'),
  minSdk: 35,
  bridgeProtocol: { min: 1, max: 1 },
  commit: 'e'.repeat(40),
};

const answering = (body: unknown, init: ResponseInit = {}) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
    Promise.resolve(
      new Response(typeof body === 'string' ? body : JSON.stringify(body), {
        headers: { 'content-type': typeof body === 'string' ? 'text/html' : 'application/json' },
        ...init,
      }),
    ),
  );

afterEach(() => vi.restoreAllMocks());

describe('what Tools says about the Android app', () => {
  it('offers the download in a browser, with the environment, the version and the size', () => {
    expect(megabytes(release.apk.size)).toBe('20.0 MB');
    expect(androidAppLines(release, undefined)).toEqual({
      status: 'Android app: my-home Staging 0.2.0, 20.0 MB',
      download: {
        label: 'Download Android APK',
        href: '/downloads/android/my-home-staging-0.2.0.apk',
      },
    });
    expect(androidAppLines({ ...release, environment: 'production' }, undefined).status).toBe(
      'Android app: my-home 0.2.0, 20.0 MB',
    );
  });

  it('offers an update only when the installed app is older', () => {
    expect(androidAppLines(release, { versionCode: 6, versionName: '0.1.0' })).toEqual({
      status: 'Installed: 0.1.0 (6). Newer: my-home Staging 0.2.0, 20.0 MB',
      download: {
        label: 'Download the update',
        href: '/downloads/android/my-home-staging-0.2.0.apk',
      },
    });
    expect(androidAppLines(release, { versionCode: 15, versionName: '0.2.0' })).toEqual({
      status: 'Installed: 0.2.0 (15), the newest',
      download: undefined,
    });
  });

  it('invents no release when the metadata cannot be read', () => {
    expect(androidAppLines('unreadable', undefined)).toEqual({
      status: 'Android app: its version could not be read',
      download: undefined,
    });
    expect(androidAppLines('unreadable', { versionCode: 6, versionName: '0.1.0' }).status).toBe(
      'Installed: 0.1.0 (6)',
    );
  });
});

describe('the Android entry of Tools', () => {
  it('is a real link the browser follows itself, to the exact file of the release it just read', async () => {
    const fetched = answering(release);
    render(<AndroidApp />);
    const link = await screen.findByRole('link', { name: 'Download Android APK' });
    expect(link.getAttribute('href')).toBe('/downloads/android/my-home-staging-0.2.0.apk');
    expect(screen.getByRole('status').textContent).toBe(
      'Android app: my-home Staging 0.2.0, 20.0 MB',
    );
    expect(fetched).toHaveBeenCalledWith(
      '/downloads/android/release.json',
      expect.objectContaining({ redirect: 'manual', cache: 'no-store' }),
    );
  });

  it('shows nothing where no app is published, or where the path answers a page', async () => {
    answering({ status: 'unavailable' });
    const { container, unmount } = render(<AndroidApp />);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(container.textContent).toBe('');
    unmount();
    answering('<!doctype html><title>my-home</title>');
    const second = render(<AndroidApp />);
    await vi.waitFor(() => expect(globalThis.fetch).toHaveBeenCalled());
    expect(second.container.textContent).toBe('');
  });

  it('says the version could not be read, offers no download, and reads again on request', async () => {
    const fetched = answering({ versionName: 'nonsense' });
    render(<AndroidApp />);
    expect((await screen.findByRole('status')).textContent).toBe(
      'Android app: its version could not be read',
    );
    expect(screen.queryByRole('link')).toBeNull();
    fetched.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify(release), { headers: { 'content-type': 'application/json' } }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Read again' }));
    expect(await screen.findByRole('link', { name: 'Download Android APK' })).toBeTruthy();
  });

  it('does not take a failed or redirected answer for a release', async () => {
    answering({ message: 'bad gateway' }, { status: 502 });
    render(<AndroidApp />);
    expect((await screen.findByRole('status')).textContent).toBe(
      'Android app: its version could not be read',
    );
  });
});
