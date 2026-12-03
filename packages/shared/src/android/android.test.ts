import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AppInfo,
  CaptureList,
  EchoParams,
  NATIVE_METHODS,
  NativeRequest,
  NativeResponse,
  PrepareParams,
  PreparedOperation,
} from './index';

const fixtures = JSON.parse(
  readFileSync(new URL('../../test-fixtures/android/bridge.json', import.meta.url), 'utf8'),
) as {
  validRequests: unknown[];
  invalidRequests: { name: string; code: string; request: unknown }[];
};

const PARAMS: Record<string, { safeParse(value: unknown): { success: boolean } }> = {
  'measure.echo': EchoParams,
  'operations.prepare': PrepareParams,
};

const accepted = (value: unknown) => {
  const request = NativeRequest.safeParse(value);
  if (!request.success) return false;
  if (!(NATIVE_METHODS as readonly string[]).includes(request.data.method)) return false;
  return PARAMS[request.data.method]?.safeParse(request.data.params).success ?? true;
};

describe('the bridge fixtures Kotlin reads too', () => {
  it('holds requests the schemas accept', () => {
    for (const request of fixtures.validRequests) expect(accepted(request)).toBe(true);
  });

  it('holds requests the schemas refuse', () => {
    for (const { name, request } of fixtures.invalidRequests)
      expect(accepted(request), name).toBe(false);
  });
});

describe('the bridge shapes', () => {
  const id = '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01';

  it('reads a result and an error, and nothing between', () => {
    expect(NativeResponse.safeParse({ protocol: 1, id, ok: true, result: {} }).success).toBe(true);
    expect(
      NativeResponse.safeParse({
        protocol: 1,
        id,
        ok: false,
        error: { code: 'busy', message: 'one at a time' },
      }).success,
    ).toBe(true);
    expect(
      NativeResponse.safeParse({ protocol: 1, id, ok: false, error: { code: 'oops', message: '' } })
        .success,
    ).toBe(false);
    expect(NativeResponse.safeParse({ protocol: 1, id, ok: true }).success).toBe(false);
    expect(NativeResponse.safeParse({ protocol: 2, id, ok: true, result: {} }).success).toBe(false);
  });

  it('takes a launch address only for the camera of one of the two apps', () => {
    const prepared = (launchUrl: string) =>
      PreparedOperation.safeParse({ operationId: id, expiresInMs: 60_000, launchUrl }).success;
    const nonce = 'a'.repeat(32);
    expect(
      prepared(
        `intent://capture?nonce=${nonce}#Intent;scheme=myhome-staging;package=xyz.nntin.myhome.staging;end`,
      ),
    ).toBe(true);
    expect(
      prepared(`intent://capture?nonce=${nonce}#Intent;scheme=myhome;package=xyz.nntin.myhome;end`),
    ).toBe(true);
    expect(
      prepared(`intent://capture?nonce=${nonce}#Intent;scheme=https;package=com.example;end`),
    ).toBe(false);
    expect(prepared('https://example.org/')).toBe(false);
    expect(
      prepared(
        `intent://capture?nonce=${nonce}#Intent;scheme=myhome;package=xyz.nntin.myhome;S.browser_fallback_url=https%3A%2F%2Fexample.org;end`,
      ),
    ).toBe(false);
  });

  it('refuses app information and captures with a field it does not know', () => {
    const info = {
      environment: 'staging',
      applicationId: 'xyz.nntin.myhome.staging',
      versionCode: 7,
      versionName: '0.2.0',
      protocol: { min: 1, max: 1 },
      methods: [...NATIVE_METHODS],
      android: { sdk: 35, release: '15' },
      browser: { package: 'com.android.chrome', version: '143.0.0.0' },
      networkPermission: false,
      vision: { library: 'mlkit', detector: '17.0.2', labeler: '17.0.9' },
    };
    expect(AppInfo.safeParse(info).success).toBe(true);
    expect(AppInfo.safeParse({ ...info, deviceId: 'x' }).success).toBe(false);
    expect(
      CaptureList.safeParse({
        captures: [
          {
            operationId: id,
            state: 'ready',
            ageMs: 10,
            image: null,
            vision: null,
            thermal: null,
            failure: null,
            path: '/data/user/0/x.jpg',
          },
        ],
      }).success,
    ).toBe(false);
  });
});
