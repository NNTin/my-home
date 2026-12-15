import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AppInfo,
  AppLog,
  CaptureAcknowledgeParams,
  CaptureFreezeParams,
  CaptureIdParams,
  CaptureList,
  CapturePutParams,
  CaptureReadParams,
  CaptureReportParams,
  CaptureUpdateParams,
  EchoParams,
  FileAppendParams,
  FileBeginParams,
  FileHandle,
  FileReadParams,
  NATIVE_METHODS,
  NativeRequest,
  NativeResponse,
  PrepareParams,
  PreparedOperation,
  SessionBindParams,
  SurfaceManifest,
  SurfacePrepareParams,
  surfaceBundleText,
  VisionDetected,
  VisionDetectParams,
  VisionFrameEvent,
  VisionReleaseParams,
  VisionResult,
  VisionShowParams,
  VisionStateEvent,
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
  'session.bind': SessionBindParams,
  'files.begin': FileBeginParams,
  'files.append': FileAppendParams,
  'files.commit': FileHandle,
  'files.read': FileReadParams,
  'files.release': FileHandle,
  'captures.put': CapturePutParams,
  'captures.get': CaptureIdParams,
  'captures.update': CaptureUpdateParams,
  'captures.read': CaptureReadParams,
  'captures.freezeUpload': CaptureFreezeParams,
  'captures.report': CaptureReportParams,
  'captures.retry': CaptureIdParams,
  'captures.acknowledge': CaptureAcknowledgeParams,
  'captures.discard': CaptureIdParams,
  'surfaces.prepare': SurfacePrepareParams,
  'vision.analyze': CaptureIdParams,
  'vision.show': VisionShowParams,
  'vision.detect': VisionDetectParams,
  'vision.release': VisionReleaseParams,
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

  it("takes the app's log as lines of text, and nothing beside them", () => {
    const log = { lines: ['+0 ms launch: app 0.4.2 (40)', '+2480 ms channel: ready'] };
    expect(AppLog.safeParse(log).success).toBe(true);
    expect(AppLog.safeParse({ lines: [] }).success).toBe(true);
    expect(AppLog.safeParse({ ...log, device: 'x' }).success).toBe(false);
    expect(AppLog.safeParse({ lines: ['x'.repeat(241)] }).success).toBe(false);
    expect(AppLog.safeParse({ lines: [1] }).success).toBe(false);
    expect(NATIVE_METHODS).toContain('app.log');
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

describe('the canonical form a context is signed in', () => {
  it('sorts keys at every depth and keeps the order of arrays', async () => {
    const { canonicalJson } = await import('./index');
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } })).toBe(
      '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it('leaves the signature out, and nothing else', async () => {
    const { AndroidContext, contextToSign } = await import('./index');
    const context = AndroidContext.parse({
      environment: 'staging',
      principalId: 'the-owner',
      nonce: 'a'.repeat(32),
      lifetimeSeconds: 300,
      issuedAt: '2026-12-03T10:00:00.000Z',
      keyId: 'staging-1',
      signature: `${'A'.repeat(86)}==`,
      homeId: null,
      homeRevision: null,
      homeSchemaVersion: 1,
      maxUploadBytes: 1000,
      capabilities: { signedContext: 1 },
    });
    const text = contextToSign(context);
    expect(text).not.toContain('signature');
    expect(text).toContain('"keyId":"staging-1"');
    expect(text.startsWith('{"capabilities":{"signedContext":1},"environment":"staging"')).toBe(
      true,
    );
  });
});

describe('the signed context fixture Kotlin verifies too', () => {
  it('is a context whose signature verifies over its canonical form', async () => {
    const { createPublicKey, verify } = await import('node:crypto');
    const { AndroidContext, contextToSign } = await import('./index');
    const fixture = JSON.parse(
      readFileSync(new URL('../../test-fixtures/android/context.json', import.meta.url), 'utf8'),
    ) as { publicKeys: Record<string, string>; canonical: string; context: unknown };
    const context = AndroidContext.parse(fixture.context);
    expect(contextToSign(context)).toBe(fixture.canonical);
    const key = createPublicKey({
      key: Buffer.from(fixture.publicKeys[context.keyId!]!, 'base64'),
      format: 'der',
      type: 'spki',
    });
    const signature = Buffer.from(context.signature!, 'base64');
    expect(verify(null, Buffer.from(fixture.canonical), key, signature)).toBe(true);
    expect(
      verify(null, Buffer.from(fixture.canonical.replace('the-owner', 'another')), key, signature),
    ).toBe(false);
  });
});

describe('a receipt lookup', () => {
  it('is none, or committed with the receipt and what became of the resource', async () => {
    const { CaptureReceiptLookup } = await import('./index');
    const receipt = {
      captureId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01',
      photoId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e01',
      homeId: 'home',
      environment: 'staging',
      principalId: 'the-owner',
      inputSha256: 'a'.repeat(64),
      metadataSha256: 'b'.repeat(64),
    };
    expect(CaptureReceiptLookup.safeParse({ status: 'none' }).success).toBe(true);
    expect(
      CaptureReceiptLookup.safeParse({ status: 'committed', resource: 'removed', receipt }).success,
    ).toBe(true);
    expect(CaptureReceiptLookup.safeParse({ status: 'committed', receipt }).success).toBe(false);
    expect(CaptureReceiptLookup.safeParse({ status: 'none', receipt }).success).toBe(false);
  });
});

describe('the surface fixture Kotlin installs too', () => {
  it('is a manifest whose bundle is the hash of its files, by the shared rule', async () => {
    const { createHash } = await import('node:crypto');
    const fixture = JSON.parse(
      readFileSync(new URL('../../test-fixtures/android/surface.json', import.meta.url), 'utf8'),
    ) as { manifest: unknown; bundleText: string; contents: Record<string, string> };
    const manifest = SurfaceManifest.parse(fixture.manifest);
    expect(surfaceBundleText(manifest.files)).toBe(fixture.bundleText);
    expect(manifest.bundle).toBe(createHash('sha256').update(fixture.bundleText).digest('hex'));
    for (const file of manifest.files)
      expect(createHash('sha256').update(fixture.contents[file.name]!).digest('hex')).toBe(
        file.sha256,
      );
  });

  it('refuses a path, another kind of file, a missing entry and a file listed twice', () => {
    const fixture = JSON.parse(
      readFileSync(new URL('../../test-fixtures/android/surface.json', import.meta.url), 'utf8'),
    ) as { manifest: { files: { name: string }[]; entry: string } };
    const withFirst = (name: string) => ({
      ...fixture.manifest,
      files: [{ ...fixture.manifest.files[0], name }, ...fixture.manifest.files.slice(1)],
    });
    for (const name of ['../x.js', 'a/b.js', 'manifest.json', 'photo.png', '.hidden.js'])
      expect(SurfaceManifest.safeParse(withFirst(name)).success, name).toBe(false);
    expect(SurfaceManifest.safeParse({ ...fixture.manifest, entry: 'missing.html' }).success).toBe(
      false,
    );
    expect(
      SurfaceManifest.safeParse({
        ...fixture.manifest,
        files: [...fixture.manifest.files, fixture.manifest.files[0]],
      }).success,
    ).toBe(false);
  });
});

describe('the vision fixture Kotlin builds too', () => {
  const fixture = JSON.parse(
    readFileSync(new URL('../../test-fixtures/android/vision.json', import.meta.url), 'utf8'),
  ) as { frame: { objects: { box: number[]; labels: { confidence: number }[] }[] } };

  it('is a frame event the surface accepts', () => {
    expect(VisionFrameEvent.parse(fixture.frame)).toEqual(fixture.frame);
  });

  it('refuses a box without area or outside the preview, a bad confidence and too many objects', () => {
    const object = fixture.frame.objects[0]!;
    const withObject = (changed: object) => ({
      ...fixture.frame,
      objects: [{ ...object, ...changed }],
    });
    for (const box of [
      [0.5, 0.2, 0.5, 0.6],
      [0.1, 0.2, 1.2, 0.6],
      [-0.1, 0.2, 0.4, 0.6],
    ])
      expect(VisionFrameEvent.safeParse(withObject({ box })).success, String(box)).toBe(false);
    for (const confidence of [Number.NaN, 1.5])
      expect(
        VisionFrameEvent.safeParse(withObject({ labels: [{ ...object.labels[0], confidence }] }))
          .success,
      ).toBe(false);
    expect(
      VisionFrameEvent.safeParse({ ...fixture.frame, objects: Array(6).fill(object) }).success,
    ).toBe(false);
    expect(VisionFrameEvent.safeParse({ ...fixture.frame, ageMs: 501 }).success).toBe(false);
  });

  it('carries words beside the coarse class, and the names it was made with', () => {
    const object = fixture.frame.objects[0]!;
    const words = [{ index: 92, text: 'Chair', confidence: 0.9 }];
    expect(
      VisionFrameEvent.safeParse({ ...fixture.frame, objects: [{ ...object, words }] }).success,
    ).toBe(true);
    expect(VisionFrameEvent.safeParse({ ...fixture.frame, names: 'imagenet' }).success).toBe(false);
    expect(VisionShowParams.safeParse({ show: ['people', 'people'] }).success).toBe(false);
    expect(VisionShowParams.safeParse({ show: ['faces'] }).success).toBe(false);
    expect(VisionShowParams.safeParse({ show: [] }).success).toBe(true);
  });

  it('names the state of the stream and only heat as a reason', () => {
    expect(VisionStateEvent.safeParse({ state: 'off', reason: 'thermal' }).success).toBe(true);
    expect(VisionStateEvent.safeParse({ state: 'running', reason: null }).success).toBe(true);
    expect(VisionStateEvent.safeParse({ state: 'off', reason: 'battery' }).success).toBe(false);
  });
});

describe('the analysis of a photo', () => {
  const result = {
    captureId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61',
    analyser: { library: 'mlkit', labeler: '17.0.9', detector: '17.0.2' },
    inputSha256: 'a'.repeat(64),
    imageWidthPx: 1600,
    imageHeightPx: 1200,
    labels: [{ index: 92, text: 'Chair', confidence: 0.91 }],
    objects: [
      {
        trackingId: null,
        box: [0, 100, 500, 1200],
        labels: [{ index: 2, text: 'Home good', confidence: 0.8 }],
      },
    ],
    elapsedMs: 123,
  };

  it('is accepted as the app answers it', () => {
    expect(VisionResult.parse(result)).toEqual(result);
  });

  it('refuses a box outside its image, a tracking id on a still and too many labels', () => {
    const object = result.objects[0]!;
    expect(
      VisionResult.safeParse({ ...result, objects: [{ ...object, box: [0, 100, 500, 1201] }] })
        .success,
    ).toBe(false);
    expect(
      VisionResult.safeParse({ ...result, objects: [{ ...object, trackingId: 3 }] }).success,
    ).toBe(false);
    expect(
      VisionResult.safeParse({ ...result, labels: Array(21).fill(result.labels[0]) }).success,
    ).toBe(false);
  });
});

describe('a draft in a list', () => {
  it('may have failed before its image existed: no hash, no bytes, and the list still reads', async () => {
    const { DraftList } = await import('./index');
    const kept = {
      captureId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e61',
      state: 'ready',
      bytes: 5000,
      sha256: 'a'.repeat(64),
      ageMs: 10,
      lastFailure: null,
    };
    const failed = {
      captureId: '5c6f0a52-6a0f-4a57-9d55-0f3a5a1d2e62',
      state: 'failed',
      bytes: 0,
      sha256: null,
      ageMs: 20,
      lastFailure: 'camera-unavailable',
    };
    expect(DraftList.safeParse({ captures: [kept, failed] }).success).toBe(true);
    expect(DraftList.safeParse({ captures: [{ ...failed, sha256: '' }] }).success).toBe(false);
  });
});

describe('a picture of the page, detected by the app', () => {
  const answer = {
    imageWidthPx: 693,
    imageHeightPx: 320,
    objects: [
      {
        trackingId: 3,
        box: [0.1, 0.25, 0.5, 0.75],
        labels: [{ index: 74, text: 'Cat', confidence: 0.912 }],
      },
      { trackingId: null, box: [0, 0, 1, 1], labels: [] },
    ],
    decodeMs: 2.3,
    detectMs: 41.3,
  };

  it('is accepted as the app answers it', () => {
    expect(VisionDetected.safeParse(answer).success).toBe(true);
  });

  it('refuses a box in pixels, a sixth object and a time that is no number', () => {
    const [first] = answer.objects;
    const pixels = { ...first, box: [64, 74, 320, 222] };
    expect(VisionDetected.safeParse({ ...answer, objects: [pixels] }).success).toBe(false);
    const six = Array.from({ length: 6 }, () => first);
    expect(VisionDetected.safeParse({ ...answer, objects: six }).success).toBe(false);
    expect(VisionDetected.safeParse({ ...answer, detectMs: null }).success).toBe(false);
  });

  it('takes a JPEG as base64 of at most 128 kB of text', () => {
    expect(VisionDetectParams.safeParse({ jpeg: '/9j/4AAQSkZJRg==' }).success).toBe(true);
    expect(VisionDetectParams.safeParse({ jpeg: 'A'.repeat(128 * 1024 + 4) }).success).toBe(false);
    expect(VisionDetectParams.safeParse({ jpeg: 'data:image/jpeg;base64,AAAA' }).success).toBe(
      false,
    );
  });
});
