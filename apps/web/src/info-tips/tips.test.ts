import { describe, expect, it } from 'vitest';
import { CONTROLS } from './controls';
import { presetLine, TIPS, tipText } from './tips';

describe('the info tips', () => {
  it('give every control of the five tabs a text, and no control that is not there', () => {
    expect(Object.keys(TIPS).sort()).toEqual(CONTROLS.map((c) => c.id).sort());
    for (const { id } of CONTROLS) expect(tipText(id).length, id).toBeGreaterThan(20);
  });

  it('end each text as a sentence', () => {
    for (const [id, text] of Object.entries(TIPS)) expect(text, id).toMatch(/[.)]$/);
  });

  it('name what each preset sets, for an option a preset sets', () => {
    expect(presetLine('ambientOcclusion')).toBe(
      'Presets: Performance Off, Balanced High, High High, Cinematic Ultra, Interior High.',
    );
    expect(presetLine('softShadows')).toBe(
      'Presets: Performance off, Balanced on, High on, Cinematic on, Interior on.',
    );
    expect(presetLine('sunShadowMap')).toBe(
      'Presets: Performance Low, Balanced Low, High Medium, Cinematic High, Interior Medium.',
    );
    expect(tipText('lamps')).toMatch(
      /Presets: Performance 2, Balanced 6, High 12, Cinematic 12, Interior 12\.$/,
    );
    expect(presetLine('lampLight')).toBe(
      'Presets: Performance Dynamic, Balanced Dynamic, High Dynamic, Cinematic Dynamic, Interior Baked.',
    );
    expect(presetLine('exposure')).toBeUndefined();
    expect(tipText('exposure')).toBe(TIPS.exposure);
  });

  it('refuse a control without a text', () => {
    expect(() => tipText('nothing')).toThrow(/no info tip for nothing/);
  });
});
