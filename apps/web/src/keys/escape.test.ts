import { describe, expect, it } from 'vitest';
import { escapeLayer, type EscapeLayer, type EscapeState } from './escape';

type Sheet = Parameters<EscapeState['sheetOpen']>[0];
type Open = Partial<Omit<EscapeState, 'sheetOpen'>> & { sheets?: readonly Sheet[] };

const closed: Omit<EscapeState, 'sheetOpen'> = {
  mobile: false,
  walking: false,
  rendering: false,
  clockOpen: false,
  walkMapOpen: false,
  walkTop: undefined,
  addOpen: false,
  surfaceOpen: false,
  sheetExpanded: false,
  measuring: false,
  selected: false,
};

type Screen = 'desktop' | 'phone' | 'both';

const precedence: readonly (readonly [EscapeLayer, Screen, Open])[] = [
  ['clock', 'both', { clockOpen: true }],
  ['walk-map', 'both', { walkMapOpen: true }],
  ['walk-layer', 'both', { walking: true, walkTop: 'requests' }],
  ['level', 'both', { sheets: ['level'] }],
  ['phone-menu', 'phone', { sheets: ['tools'] }],
  ['add', 'both', { addOpen: true }],
  ['surface', 'desktop', { surfaceOpen: true }],
  ['sheet', 'phone', { sheetExpanded: true }],
  ['measure', 'both', { measuring: true }],
  ['selection', 'both', { selected: true }],
  ['walk', 'both', { walking: true }],
];

const on = (screen: Screen, ...open: Open[]): EscapeState => {
  const sheets = new Set(open.flatMap((o) => o.sheets ?? []));
  const state = open.reduce<Omit<EscapeState, 'sheetOpen'>>((s, o) => ({ ...s, ...o }), closed);
  return { ...state, mobile: screen === 'phone', sheetOpen: (sheet) => sheets.has(sheet) };
};

const screens = (a: Screen, b: Screen): Screen[] =>
  a === 'both' && b === 'both'
    ? ['desktop', 'phone']
    : a === 'both'
      ? [b]
      : b === 'both' || a === b
        ? [a]
        : [];

describe('escapeLayer', () => {
  it('dismisses nothing when nothing is open, selected or walking', () => {
    expect(escapeLayer(on('desktop'))).toBeUndefined();
    expect(escapeLayer(on('phone'))).toBeUndefined();
  });

  it.each(precedence)('dismisses %s when it alone is open', (layer, screen, open) => {
    for (const s of screens(screen, 'both')) expect(escapeLayer(on(s, open))).toBe(layer);
  });

  it('dismisses only the higher of any two open layers, in the order of the table', () => {
    let pairs = 0;
    precedence.forEach(([higher, screenA, a], i) => {
      for (const [, screenB, b] of precedence.slice(i + 1)) {
        for (const s of screens(screenA, screenB)) {
          expect(escapeLayer(on(s, a, b))).toBe(higher);
          expect(escapeLayer(on(s, b, a))).toBe(higher);
          pairs += 1;
        }
      }
    });
    expect(pairs).toBeGreaterThan(80);
  });

  it('leaves Escape unhandled while a render is on, below the panels', () => {
    const rendering = { rendering: true };
    for (const below of [{ measuring: true }, { selected: true }, { walking: true }])
      expect(escapeLayer(on('desktop', below, rendering))).toBeUndefined();
    expect(escapeLayer(on('desktop', { surfaceOpen: true }, rendering))).toBe('surface');
    expect(escapeLayer(on('phone', { sheetExpanded: true }, rendering))).toBe('sheet');
    expect(escapeLayer(on('desktop', { sheets: ['level'] }, rendering))).toBe('level');
  });

  it('reads the surface on a desktop only, and the Tools menu and the sheet on a phone only', () => {
    expect(escapeLayer(on('phone', { surfaceOpen: true }))).toBeUndefined();
    expect(escapeLayer(on('desktop', { sheets: ['tools', 'map'] }))).toBeUndefined();
    expect(escapeLayer(on('phone', { sheets: ['map'] }))).toBe('phone-menu');
    expect(escapeLayer(on('desktop', { sheetExpanded: true }))).toBeUndefined();
  });

  it.each(['viewfinder', 'calibrate', 'requests', 'options'] as const)(
    'closes %s of Walk before it leaves Walk',
    (walkTop) => {
      expect(escapeLayer(on('desktop', { walking: true, walkTop }))).toBe('walk-layer');
      expect(escapeLayer(on('phone', { walking: true, walkTop }))).toBe('walk-layer');
    },
  );

  it('closes a layer of Walk only in Walk', () => {
    expect(escapeLayer(on('desktop', { walkTop: 'options' }))).toBeUndefined();
    expect(escapeLayer(on('desktop', { walkTop: 'options', selected: true }))).toBe('selection');
  });

  it('stays in Walk while a task of Walk is open, and still closes what lies above it', () => {
    const task = { walking: true, walkTop: 'task' } as const;
    expect(escapeLayer(on('desktop', task))).toBeUndefined();
    expect(escapeLayer(on('phone', task))).toBeUndefined();
    expect(escapeLayer(on('desktop', task, { clockOpen: true }))).toBe('clock');
    expect(escapeLayer(on('desktop', task, { selected: true }))).toBe('selection');
    expect(escapeLayer(on('desktop', { walkTop: 'task' }))).toBeUndefined();
  });
});
