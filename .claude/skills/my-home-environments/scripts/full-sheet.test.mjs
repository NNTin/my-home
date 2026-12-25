import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { brokenWords, cutBy, drawnOver, linesOf, lowFields } from './full-sheet.mjs';

const line = (top, left = 0, right = 40) => ({ left, right, top, bottom: top + 18 });

describe('a word of a label', () => {
  it('is whole on one line, also when the line has pieces of different heights', () => {
    assert.equal(linesOf([line(100)]), 1);
    assert.equal(linesOf([line(100, 0, 20), { left: 20, right: 40, top: 96, bottom: 122 }]), 1);
  });

  it('is broken when its pieces stand under each other, in any order', () => {
    assert.equal(linesOf([line(118, 0, 12), line(100, 0, 30)]), 2);
    assert.equal(linesOf([line(100), line(117.5)]), 2);
  });

  it('is named once, and a whole word is not named', () => {
    const words = [
      { text: 'Level', rects: [line(100, 0, 30), line(118, 0, 12)] },
      { text: 'Level', rects: [line(300, 0, 30), line(318, 0, 12)] },
      { text: 'Room', rects: [line(150, 0, 20), line(150, 20, 40)] },
    ];
    assert.deepEqual(brokenWords(words), ['Level']);
    assert.deepEqual(brokenWords([]), []);
  });
});

describe('what lies over a full sheet', () => {
  it('is each thing hit above the sheet, once', () => {
    const samples = [
      { x: 20, y: 20, over: 'span.hud-mode "Orbit"' },
      { x: 40, y: 20, over: 'span.hud-mode "Orbit"' },
      { x: 90, y: 20, over: 'sakuga-button.hud-walk "Walk"' },
      { x: 200, y: 400, over: null },
    ];
    assert.deepEqual(drawnOver(samples), [
      'span.hud-mode "Orbit"',
      'sakuga-button.hud-walk "Walk"',
    ]);
    assert.deepEqual(drawnOver([{ x: 1, y: 1, over: null }]), []);
  });
});

describe('a control of the top bar beside a full sheet', () => {
  const sheet = { left: 169, top: 0, right: 844, bottom: 390 };
  const control = (name, left, right) => ({ name, left, right, top: 15, bottom: 59 });

  it('is whole beside the sheet or wholly under it', () => {
    assert.deepEqual(cutBy(sheet, [control('Orbit', 12, 60), control('Level', 200, 300)]), []);
    assert.deepEqual(cutBy(sheet, [control('Walk', 72, 169.5)]), []);
  });

  it('is cut when the sheet’s edge runs through it', () => {
    assert.deepEqual(cutBy(sheet, [control('Orbit', 12, 60), control('Level', 150, 260)]), [
      'Level',
    ]);
    const below = { left: 0, top: 422, right: 390, bottom: 844 };
    assert.deepEqual(
      cutBy(below, [{ name: 'Level', left: 12, right: 120, top: 400, bottom: 444 }]),
      ['Level'],
    );
  });
});

describe('a field in a phone sheet', () => {
  it('is a finger high, to half a pixel', () => {
    assert.deepEqual(
      lowFields([
        { name: 'Level', height: 44 },
        { name: 'Room', height: 43.6 },
        { name: 'Note', height: 88 },
      ]),
      [],
    );
    assert.deepEqual(lowFields([]), []);
  });

  it('is named with its height when it is lower', () => {
    assert.deepEqual(
      lowFields([
        { name: 'Level', height: 34 },
        { name: 'From', height: 30.4 },
        { name: 'Room', height: 44 },
      ]),
      ['Level 34 px', 'From 30 px'],
    );
  });
});
