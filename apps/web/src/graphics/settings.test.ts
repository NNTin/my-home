import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GRAPHICS_OPTIONS,
  GraphicsChoice,
  StoredGraphics,
  type GraphicsChosen,
} from '@my-home/shared';
import { propertyConfig } from '../../../../packages/shared/test-fixtures/property';
import { POOL_SIZE, SHADOW_LAMPS } from '../lighting/lamps';
import { DPR, PHONE_DPR } from '../scene/Frame';
import {
  customised,
  gpuPower,
  graphicsLine,
  graphicsDefaults,
  graphicsNow,
  GRAPHICS_KEY,
  resetGraphics,
  resetGraphicsForTests,
  resolveGraphics,
  setGraphics,
  storedGraphics,
} from './settings';

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const valueArb = (option: (typeof GRAPHICS_OPTIONS)[number]): fc.Arbitrary<unknown> => {
  const samples: Record<string, unknown[]> = {
    quality: ['fast', 'auto', 'beautiful'],
    gpu: ['auto', 'performance', 'battery'],
    pixelRatio: ['1', '1.5', '2', 'screen'],
    antialiasing: ['best', 'fxaa', 'off'],
    lamps: [0, 2, 6, 12],
    ambientOcclusion: ['ultra', 'high', 'low', 'off'],
    sun: ['live', 'fixed'],
    sunMinute: [0, 1, 720, 1439],
    sunShadowMap: [1024, 2048, 4096],
    shadowLamps: [0, 1, 2, 3, 4],
    motion: ['system', 'calm'],
    backdrop: ['sky', 'studio-light', 'studio-dark'],
    toneMapping: ['neutral', 'agx', 'aces'],
    exposure: [-2, -0.75, 0, 1.25, 2],
    whiteBalance: [4000, 6500, 7300, 12000],
    contrast: ['off', 'low', 'medium', 'high'],
    renderSamples: [64, 128, 256, 512, 1024],
    renderBounces: [2, 8, 12],
    denoiser: ['small', 'default', 'off'],
    renderWidth: [1280, 1920, 2560],
    handDelegate: ['GPU', 'CPU'],
  };
  return fc.constantFrom(...(samples[option] ?? [true, false]));
};

const junkArb = fc.oneof(
  fc.constant(null),
  fc.string(),
  fc.integer(),
  fc.double(),
  fc.constant({}),
  fc.constant([]),
);

const chosenArb: fc.Arbitrary<GraphicsChosen> = fc
  .subarray([...GRAPHICS_OPTIONS])
  .chain((options) =>
    fc.record(
      Object.fromEntries(options.map((o) => [o, valueArb(o)])) as Record<
        string,
        fc.Arbitrary<unknown>
      >,
    ),
  )
  .map((record) => record as GraphicsChosen);

const searchArb = fc
  .record({
    quality: fc.option(fc.constantFrom('fast', 'auto', 'beautiful', 'ultra'), { nil: undefined }),
    stepdown: fc.option(fc.constantFrom('off', 'on'), { nil: undefined }),
    graphics: fc.option(fc.constantFrom('default', 'other'), { nil: undefined }),
  })
  .map((params) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
    return `?${search}`;
  });

describe('the graphics settings', () => {
  it('give exactly the viewer’s numbers when nothing is stored', () => {
    for (const phone of [true, false]) {
      const graphics = resolveGraphics({ search: '', stored: undefined, phone });
      const device = phone ? 'phone' : 'desktop';
      expect(graphics.lamps).toBe(POOL_SIZE[device]);
      expect(graphics.shadowLamps).toBe(SHADOW_LAMPS[device]);
      expect(Number(graphics.pixelRatio)).toBe((phone ? PHONE_DPR : DPR)[1]);
      expect(graphics.quality).toBe(phone ? 'auto' : 'beautiful');
      expect(graphics).toEqual(graphicsDefaults(phone));
    }
  });

  it('have a default for every option, valid by the schema', () => {
    for (const phone of [true, false]) {
      const defaults = graphicsDefaults(phone);
      for (const option of GRAPHICS_OPTIONS) {
        if (option === 'backdrop') expect(defaults.backdrop).toBeUndefined();
        else expect(GraphicsChoice.shape[option].safeParse(defaults[option]).success).toBe(true);
      }
    }
  });

  it('take what was chosen this visit, then the address, then the store, then the default', () => {
    fc.assert(
      fc.property(
        searchArb,
        chosenArb,
        chosenArb,
        fc.boolean(),
        (search, stored, chosen, phone) => {
          const graphics = resolveGraphics({ search, stored, chosen, phone });
          const params = new URLSearchParams(search);
          const ignored = params.get('graphics') === 'default';
          const defaults = graphicsDefaults(phone);
          const askedQuality = ['fast', 'auto', 'beautiful'].find(
            (q) => q === params.get('quality'),
          );
          expect(graphics.quality).toBe(
            chosen.quality ??
              askedQuality ??
              (ignored ? undefined : stored.quality) ??
              defaults.quality,
          );
          expect(graphics.stepDown).toBe(
            chosen.stepDown ??
              (params.get('stepdown') === 'off' ? false : undefined) ??
              (ignored ? undefined : stored.stepDown) ??
              defaults.stepDown,
          );
          for (const option of GRAPHICS_OPTIONS) {
            if (option === 'quality' || option === 'stepDown') continue;
            expect(graphics[option]).toBe(
              chosen[option] ?? (ignored ? undefined : stored[option]) ?? defaults[option],
            );
          }
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('keep each stored field that parses when others do not', () => {
    fc.assert(
      fc.property(
        chosenArb,
        fc.dictionary(fc.constantFrom(...GRAPHICS_OPTIONS, 'unknown'), junkArb),
        (good, junk) => {
          const raw = { ...junk, ...good };
          const parsed = StoredGraphics.safeParse({ v: 1, value: raw });
          expect(parsed.success).toBe(true);
          const value = parsed.success ? parsed.data.value : {};
          for (const option of GRAPHICS_OPTIONS) {
            if (option in good) expect(value[option]).toBe(good[option]);
            else if (value[option] !== undefined)
              expect(GraphicsChoice.shape[option].safeParse(raw[option]).success).toBe(true);
          }
          expect('unknown' in value).toBe(false);
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('drop a store of another version', () => {
    expect(StoredGraphics.safeParse({ v: 2, value: { quality: 'fast' } }).success).toBe(false);
    window.localStorage.setItem(GRAPHICS_KEY, JSON.stringify({ v: 0, value: { quality: 'fast' } }));
    expect(graphicsNow(false).quality).toBe('beautiful');
  });

  it('never read the old keys', () => {
    window.localStorage.setItem('my-home.quality', 'fast');
    window.localStorage.setItem('my-home.effects', 'off');
    expect(graphicsNow(false)).toEqual(graphicsDefaults(false));
  });

  it('never store what the address asks for, and remember what is chosen', () => {
    window.history.replaceState(null, '', '/?quality=fast&stepdown=off');
    expect(graphicsNow(false).quality).toBe('fast');
    expect(graphicsNow(false).stepDown).toBe(false);
    expect(window.localStorage.getItem(GRAPHICS_KEY)).toBeNull();
    setGraphics('quality', 'auto');
    expect(graphicsNow(false).quality).toBe('auto');
    expect(JSON.parse(window.localStorage.getItem(GRAPHICS_KEY) ?? 'null')).toEqual({
      v: 1,
      value: { quality: 'auto' },
    });
    resetGraphicsForTests();
    window.history.replaceState(null, '', '/');
    expect(graphicsNow(false).quality).toBe('auto');
  });

  it('with ?graphics=default draw the defaults, and still remember a choice', () => {
    window.localStorage.setItem(GRAPHICS_KEY, JSON.stringify({ v: 1, value: { lamps: 2 } }));
    window.history.replaceState(null, '', '/?graphics=default');
    expect(graphicsNow(false)).toEqual(graphicsDefaults(false));
    setGraphics('shadows', false);
    expect(graphicsNow(false).shadows).toBe(false);
    expect(graphicsNow(false).lamps).toBe(12);
    expect(storedGraphics()).toEqual({ lamps: 2, shadows: false });
  });

  it('reset every option, the address’s too', () => {
    window.history.replaceState(null, '', '/?quality=fast');
    setGraphics('lamps', 2);
    resetGraphics();
    expect(graphicsNow(true)).toEqual(graphicsDefaults(true));
    expect(JSON.parse(window.localStorage.getItem(GRAPHICS_KEY) ?? 'null')).toEqual({
      v: 1,
      value: {},
    });
  });

  it('name the options that differ from the device’s default', () => {
    expect(customised({ quality: 'fast', lamps: 12, shadows: false }, false)).toEqual(['shadows']);
    expect(customised({ lamps: 6 }, true)).toEqual([]);
  });
});

describe('the graphics line of the perf readout', () => {
  it('says defaults, or each option that differs from the device’s default', () => {
    expect(graphicsLine(graphicsDefaults(true), true)).toBe('defaults');
    expect(graphicsLine({ ...graphicsDefaults(false), lamps: 2, shadows: false }, false)).toBe(
      'lamps 2, shadows false',
    );
    expect(graphicsLine({ ...graphicsDefaults(false), quality: 'fast' }, false)).toBe('defaults');
  });

  it('maps the graphics card to a power preference only when one is chosen', () => {
    expect(gpuPower('auto')).toEqual({});
    expect(gpuPower('performance')).toEqual({ powerPreference: 'high-performance' });
    expect(gpuPower('battery')).toEqual({ powerPreference: 'low-power' });
  });
});
