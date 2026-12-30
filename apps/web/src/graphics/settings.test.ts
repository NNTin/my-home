import * as fc from 'fast-check';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  GRAPHICS_OPTIONS,
  GraphicsChoice,
  PRESETS,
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
  presetDefaults,
  setGraphics,
  setPreset,
  shownPreset,
  storedGraphics,
  useGraphics,
} from './settings';
import { devicePreset, PRESET_OPTIONS, PRESET_VALUES } from './presets';

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const valueArb = (option: (typeof GRAPHICS_OPTIONS)[number]): fc.Arbitrary<unknown> => {
  const samples: Record<string, unknown[]> = {
    preset: ['performance', 'balanced', 'high', 'cinematic', 'interior'],
    quality: ['fast', 'auto', 'beautiful'],
    gpu: ['auto', 'performance', 'battery'],
    pixelRatio: ['1', '1.5', '2', 'screen'],
    antialiasing: ['supersampled', 'best', 'fxaa', 'off'],
    renderScale: [0.5, 0.75, 1],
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
    reflections: ['box', 'room', 'studio'],
    indirectLight: ['room', 'studio'],
    lampLight: ['dynamic', 'baked'],
    nightAmbient: ['readable', 'subtle', 'off'],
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
    preset: fc.option(fc.constantFrom('performance', 'balanced', 'high', 'cinematic', 'custom'), {
      nil: undefined,
    }),
    quality: fc.option(fc.constantFrom('fast', 'auto', 'beautiful', 'ultra'), { nil: undefined }),
    stepdown: fc.option(fc.constantFrom('off', 'on'), { nil: undefined }),
    graphics: fc.option(fc.constantFrom('default', 'other'), { nil: undefined }),
  })
  .map((params) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) if (value) search.set(key, value);
    return `?${search}`;
  });

const presetOf = (
  params: URLSearchParams,
  stored: GraphicsChosen,
  chosen: GraphicsChosen,
  phone: boolean,
) =>
  chosen.preset ??
  PRESETS.find((p) => p === params.get('preset')) ??
  (params.get('graphics') === 'default' ? undefined : stored.preset) ??
  devicePreset(phone);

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

  it('take what was chosen this visit, then the address, then the store, then the default', async () => {
    await fc.assert(
      fc.property(
        searchArb,
        chosenArb,
        chosenArb,
        fc.boolean(),
        (search, stored, chosen, phone) => {
          const graphics = resolveGraphics({ search, stored, chosen, phone });
          const params = new URLSearchParams(search);
          const ignored = params.get('graphics') === 'default';
          const preset = presetOf(params, stored, chosen, phone);
          const defaults = presetDefaults(preset);
          expect(graphics.preset).toBe(preset);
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
            if (option === 'preset' || option === 'quality' || option === 'stepDown') continue;
            expect(graphics[option]).toBe(
              chosen[option] ?? (ignored ? undefined : stored[option]) ?? defaults[option],
            );
          }
        },
      ),
      propertyConfig('pure'),
    );
  });

  it('keep each stored field that parses when others do not', async () => {
    await fc.assert(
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

  it('name the options that differ from the preset', () => {
    const high = presetDefaults('high');
    expect(customised({ ...high, quality: 'fast', lamps: 12, shadows: false })).toEqual([
      'quality',
      'shadows',
    ]);
    expect(customised(graphicsDefaults(true))).toEqual([]);
    expect(customised({ ...presetDefaults('performance'), lamps: 6 })).toEqual(['lamps']);
  });
});

describe('the graphics presets', () => {
  it('are this device’s defaults at Balanced on a phone and High on a desktop', () => {
    expect(PRESET_VALUES.balanced).toEqual({
      quality: 'auto',
      pixelRatio: '1.5',
      antialiasing: 'best',
      lamps: POOL_SIZE.phone,
      shadowLamps: SHADOW_LAMPS.phone,
      sunShadowMap: 1024,
      softShadows: true,
      contactHardening: false,
      reflections: 'room',
      indirectLight: 'room',
      lampLight: 'dynamic',
      nightAmbient: 'readable',
      ambientOcclusion: 'high',
      tufts: true,
      bloom: false,
      surfaceNoise: false,
      contrast: 'off',
    });
    expect(PRESET_VALUES.high).toEqual({
      quality: 'beautiful',
      pixelRatio: '2',
      antialiasing: 'best',
      lamps: POOL_SIZE.desktop,
      shadowLamps: SHADOW_LAMPS.desktop,
      sunShadowMap: 2048,
      softShadows: true,
      contactHardening: false,
      reflections: 'box',
      indirectLight: 'room',
      lampLight: 'dynamic',
      nightAmbient: 'readable',
      ambientOcclusion: 'high',
      tufts: true,
      bloom: true,
      surfaceNoise: true,
      contrast: 'medium',
    });
    expect(graphicsDefaults(true)).toEqual(presetDefaults('balanced'));
    expect(graphicsDefaults(false)).toEqual(presetDefaults('high'));
  });

  it('light the rooms by baked lamp light in Interior, with no lamp shadows and High for the rest', () => {
    expect(PRESET_VALUES.interior).toEqual({
      ...PRESET_VALUES.high,
      lampLight: 'baked',
      shadowLamps: 0,
    });
    for (const preset of ['performance', 'balanced', 'high', 'cinematic'] as const)
      expect(PRESET_VALUES[preset]).toMatchObject({
        lampLight: 'dynamic',
        nightAmbient: 'readable',
      });
    expect(
      resolveGraphics({ search: '?preset=interior', stored: undefined, phone: true }).lampLight,
    ).toBe('baked');
  });

  it('set every option they name to a value of the schema', () => {
    for (const preset of PRESETS)
      for (const option of PRESET_OPTIONS)
        expect(GraphicsChoice.shape[option].safeParse(PRESET_VALUES[preset][option]).success).toBe(
          true,
        );
  });

  it('take the address’s preset for a visit, and never store it', () => {
    window.history.replaceState(null, '', '/?preset=performance');
    expect(graphicsNow(false)).toEqual(presetDefaults('performance'));
    expect(window.localStorage.getItem(GRAPHICS_KEY)).toBeNull();
  });

  it('set their options when chosen, and an option set by hand wins over them', () => {
    window.localStorage.setItem(
      GRAPHICS_KEY,
      JSON.stringify({ v: 1, value: { lamps: 2, shadows: false } }),
    );
    window.history.replaceState(null, '', '/?quality=fast');
    setGraphics('tufts', false);
    setPreset('cinematic');
    expect(graphicsNow(false)).toEqual({ ...presetDefaults('cinematic'), shadows: false });
    expect(storedGraphics()).toEqual({ shadows: false, preset: 'cinematic' });
    expect(shownPreset(graphicsNow(false))).toBe('cinematic');
    setGraphics('lamps', 6);
    expect(graphicsNow(false).lamps).toBe(6);
    expect(graphicsNow(false).sunShadowMap).toBe(4096);
    expect(shownPreset(graphicsNow(false))).toBe('custom');
    resetGraphicsForTests();
    window.history.replaceState(null, '', '/?preset=performance');
    expect(graphicsNow(false).lamps).toBe(6);
    expect(graphicsNow(false).pixelRatio).toBe('1');
  });

  it('show custom only when an option they set differs', () => {
    expect(shownPreset(graphicsDefaults(true))).toBe('balanced');
    expect(shownPreset({ ...presetDefaults('high'), shadows: false })).toBe('high');
    expect(shownPreset({ ...presetDefaults('high'), contrast: 'off' })).toBe('custom');
  });
});

describe('the graphics line of the perf readout', () => {
  it('names the preset, then each option that differs from it', () => {
    expect(graphicsLine(graphicsDefaults(true))).toBe('preset balanced');
    expect(graphicsLine({ ...graphicsDefaults(false), lamps: 2, shadows: false })).toBe(
      'preset high; lamps 2, shadows false',
    );
  });

  it('maps the graphics card to a power preference only when one is chosen', () => {
    expect(gpuPower('auto')).toEqual({});
    expect(gpuPower('performance')).toEqual({ powerPreference: 'high-performance' });
    expect(gpuPower('battery')).toEqual({ powerPreference: 'low-power' });
  });
});

describe('a choice made in another tab', () => {
  const another = (value: GraphicsChosen) => {
    window.localStorage.setItem(GRAPHICS_KEY, JSON.stringify({ v: 1, value }));
    window.dispatchEvent(new StorageEvent('storage', { key: GRAPHICS_KEY }));
  };

  it('applies here at once, over the address, while the view is open', () => {
    resetGraphicsForTests();
    window.history.replaceState(null, '', '/?quality=fast');
    const { result, unmount } = renderHook(() => useGraphics(false));
    expect(result.current.quality).toBe('fast');
    act(() => another({ quality: 'beautiful', ambientOcclusion: 'off' }));
    expect(result.current.quality).toBe('beautiful');
    expect(result.current.ambientOcclusion).toBe('off');
    act(() => another({ quality: 'beautiful' }));
    expect(result.current.ambientOcclusion).toBe(presetDefaults('high').ambientOcclusion);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'my-home.keys' }));
    });
    expect(result.current.quality).toBe('beautiful');
    unmount();
    another({ quality: 'fast' });
    expect(graphicsNow(false).quality).toBe('beautiful');
  });
});
