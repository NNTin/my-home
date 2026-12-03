import { describe, expect, it } from 'vitest';
import { AndroidRelease, AndroidReleaseAnswer, androidApkPath } from './android-release';

const release = {
  environment: 'staging',
  applicationId: 'xyz.nntin.myhome.staging',
  versionCode: 15,
  versionName: '0.2.0',
  apk: { path: 'my-home-staging-0.2.0.apk', size: 65_544_267 },
  apkSha256: 'a'.repeat(64),
  certificateSha256: Array.from({ length: 32 }, () => 'AB').join(':'),
  minSdk: 35,
  bridgeProtocol: { min: 1, max: 1 },
  commit: 'e'.repeat(40),
};

describe('what an environment says about its Android app', () => {
  it('is the release the signing wrote, or that there is none', () => {
    expect(AndroidReleaseAnswer.parse(release)).toEqual(release);
    expect(AndroidReleaseAnswer.parse({ status: 'unavailable' })).toEqual({
      status: 'unavailable',
    });
  });

  it('names the exact file of the release, which no later release replaces', () => {
    expect(androidApkPath(AndroidRelease.parse(release))).toBe(
      '/downloads/android/my-home-staging-0.2.0.apk',
    );
    expect(
      androidApkPath(
        AndroidRelease.parse({
          ...release,
          versionName: '0.4.1',
          apk: { ...release.apk, path: 'my-home-staging-0.4.1.apk' },
        }),
      ),
    ).toBe('/downloads/android/my-home-staging-0.4.1.apk');
  });

  it('is nothing else: no other file, no other field, no page of the app', () => {
    for (const wrong of [
      { ...release, apk: { ...release.apk, path: '../latest.apk' } },
      { ...release, apk: { ...release.apk, path: 'https://example.org/app.apk' } },
      { ...release, downloadUrl: 'https://example.org/app.apk' },
      { ...release, versionCode: 0 },
      { status: 'available' },
      '<!doctype html>',
    ])
      expect(
        AndroidRelease.safeParse(wrong).success || AndroidReleaseAnswer.safeParse(wrong).success,
      ).toBe(false);
  });
});
