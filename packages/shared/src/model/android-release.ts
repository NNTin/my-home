import { z } from 'zod';

export const ANDROID_RELEASE_PATH = '/downloads/android/release.json';
const ANDROID_DOWNLOADS = '/downloads/android/';

export const AndroidRelease = z.strictObject({
  environment: z.enum(['production', 'staging']),
  applicationId: z.string().min(1).max(100),
  versionCode: z.number().int().positive(),
  versionName: z.string().regex(/^\d+\.\d+\.\d+$/),
  apk: z.strictObject({
    path: z.string().regex(/^my-home-(production|staging)-\d+\.\d+\.\d+\.apk$/),
    size: z.number().int().positive(),
  }),
  apkSha256: z.string().regex(/^[0-9a-f]{64}$/),
  certificateSha256: z.string().regex(/^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/),
  minSdk: z.number().int().positive(),
  bridgeProtocol: z.strictObject({
    min: z.number().int().positive(),
    max: z.number().int().positive(),
  }),
  commit: z.string().regex(/^[0-9a-f]{40}$/),
});
export type AndroidRelease = z.infer<typeof AndroidRelease>;

export const AndroidReleaseAnswer = z.union([
  AndroidRelease,
  z.strictObject({ status: z.literal('unavailable') }),
]);
export type AndroidReleaseAnswer = z.infer<typeof AndroidReleaseAnswer>;

export const androidApkPath = (release: AndroidRelease) =>
  `${ANDROID_DOWNLOADS}${release.apk.path}`;
