import { readFileSync } from 'node:fs';
import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  ANALYSABLE_STATES,
  CaptureList,
  DraftSummary,
  NewestCapture,
  FeasibilityCapture,
  VisionStateEvent,
} from './index';
import { DraftDetail, FrozenUpload } from './uploads';

const fixture = JSON.parse(
  readFileSync(new URL('../../test-fixtures/android/states.json', import.meta.url), 'utf8'),
) as {
  drafts: Record<string, Record<string, unknown>>;
  frozen: Record<string, Record<string, unknown>>;
  captures: Record<string, Record<string, unknown>>;
  visionStates: unknown[];
  analysable: string[];
  newest: Record<string, unknown>;
  newestInvalid: Record<string, unknown>;
};
const named = (group: Record<string, Record<string, unknown>>, name: string) => {
  const message = group[name];
  if (message === undefined) throw new Error(`states.json has no "${name}"`);
  return message;
};
const capture = (name: string) => named(fixture.captures, name);
const draft = (name: string) => named(fixture.drafts, name);
const frozenUpload = named(fixture.frozen, 'frozen');

describe("the messages of today's app, which the page reads", () => {
  it('reads a capture, a draft and a frozen upload in every state, and every vision state', () => {
    expect(CaptureList.safeParse({ captures: Object.values(fixture.captures) }).success).toBe(true);
    for (const [name, summary] of Object.entries(fixture.drafts))
      expect(DraftSummary.safeParse(summary).success, name).toBe(true);
    for (const [name, frozen] of Object.entries(fixture.frozen))
      expect(FrozenUpload.safeParse(frozen).success, name).toBe(true);
    for (const event of fixture.visionStates)
      expect(VisionStateEvent.safeParse(event).success, JSON.stringify(event)).toBe(true);
    expect(DraftDetail.safeParse({ ...draft('ready'), meta: { note: 'the bed' } }).success).toBe(
      true,
    );
  });
});

describe('the newest capture the app answers', () => {
  it('is one analysable capture or none, as the app says', () => {
    expect([...ANALYSABLE_STATES]).toEqual(fixture.analysable);
    for (const [name, reply] of Object.entries(fixture.newest))
      expect(NewestCapture.safeParse(reply).success, name).toBe(true);
    for (const [name, reply] of Object.entries(fixture.newestInvalid))
      expect(NewestCapture.safeParse(reply).success, name).toBe(false);
  });

  it('is never a capture without an image', () => {
    for (const [name, summary] of Object.entries(fixture.drafts))
      expect(NewestCapture.safeParse({ capture: summary }).success, name).toBe(
        (ANALYSABLE_STATES as readonly unknown[]).includes(summary.state),
      );
  });
});

describe('a capture', () => {
  it('is ready only with its image and its heat, and failed only with its failure', () => {
    const ready = capture('ready');
    expect(FeasibilityCapture.safeParse({ ...ready, image: null }).success).toBe(false);
    expect(FeasibilityCapture.safeParse({ ...ready, thermal: null }).success).toBe(false);
    expect(FeasibilityCapture.safeParse({ ...ready, failure: 'busy' }).success).toBe(false);
    expect(FeasibilityCapture.safeParse({ ...capture('failed'), failure: null }).success).toBe(
      false,
    );
    expect(FeasibilityCapture.safeParse({ ...capture('failed'), image: ready.image }).success).toBe(
      false,
    );
    expect(
      FeasibilityCapture.safeParse({ ...capture('capturing'), image: ready.image }).success,
    ).toBe(false);
    expect(
      FeasibilityCapture.safeParse({ ...capture('cancelled'), failure: 'cancelled' }).success,
    ).toBe(false);
  });

  it('gives its image to the type only when it is ready', () => {
    const parsed = FeasibilityCapture.parse(capture('ready'));
    if (parsed.state === 'ready') expectTypeOf(parsed.image.sha256).toBeString();
    expectTypeOf<Extract<FeasibilityCapture, { state: 'failed' }>['image']>().toBeNull();
  });
});

describe('a draft', () => {
  it('has a hash once its image is kept, and keeps a failure only where one happened', () => {
    expect(DraftSummary.safeParse({ ...draft('ready'), sha256: null }).success).toBe(false);
    expect(DraftSummary.safeParse({ ...draft('capturing'), sha256: 'a'.repeat(64) }).success).toBe(
      false,
    );
    expect(DraftSummary.safeParse({ ...draft('ready'), lastFailure: 'refused' }).success).toBe(
      false,
    );
    expect(
      DraftSummary.safeParse({ ...draft('failed before its image'), lastFailure: null }).success,
    ).toBe(false);
    expect(DraftSummary.safeParse({ ...draft('refused'), lastFailure: 'retryable' }).success).toBe(
      false,
    );
    expect(DraftSummary.safeParse({ ...draft('uploading'), lastFailure: 'refused' }).success).toBe(
      false,
    );
    expect(DraftSummary.safeParse({ ...draft('ready'), state: 'sent' }).success).toBe(false);
  });

  it('is frozen for an upload only while it is being uploaded', () => {
    const frozen = frozenUpload;
    expect(FrozenUpload.safeParse({ ...frozen, state: 'ready' }).success).toBe(false);
    expect(
      FrozenUpload.safeParse({ ...frozen, state: 'refused', lastFailure: 'refused' }).success,
    ).toBe(false);
    expect(FrozenUpload.safeParse({ ...frozen, inputSha256: null }).success).toBe(false);
  });

  it('is uploaded again with the outcome it was retried after', () => {
    for (const lastFailure of ['auth-required', 'retryable', null]) {
      expect(DraftSummary.safeParse({ ...draft('uploading'), lastFailure }).success).toBe(true);
      expect(FrozenUpload.safeParse({ ...frozenUpload, lastFailure }).success).toBe(true);
    }
    for (const lastFailure of ['', 'conflicted'])
      expect(FrozenUpload.safeParse({ ...frozenUpload, lastFailure }).success).toBe(false);
  });
});

describe('the state of the vision stream', () => {
  it('runs and pauses without a reason, and only stops for heat', () => {
    expect(VisionStateEvent.safeParse({ state: 'running', reason: 'thermal' }).success).toBe(false);
    expect(VisionStateEvent.safeParse({ state: 'paused', reason: 'thermal' }).success).toBe(false);
    expect(VisionStateEvent.safeParse({ state: 'off', reason: 'battery' }).success).toBe(false);
    expect(VisionStateEvent.safeParse({ state: 'off' }).success).toBe(false);
  });
});
