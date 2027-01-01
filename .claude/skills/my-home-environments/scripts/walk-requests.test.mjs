import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  coveredBy,
  inside,
  linesOf,
  onScreen,
  overlaps,
  requestFixtures,
} from './walk-requests.mjs';

const box = (left, top, right, bottom, name) => ({
  left,
  top,
  right,
  bottom,
  ...(name && { name }),
});

describe('the Requests list beside the controls of Walk', () => {
  const upright = box(20, 180, 370, 660);
  const pad = box(20, 688, 152, 820, 'the movement pad');
  const trigger = box(250, 776, 294, 820, 'Requests');
  const shutter = box(306, 748, 370, 820, 'the shutter');

  it('covers nothing that lies under it, beside it or just touches it', () => {
    assert.deepEqual(coveredBy(upright, [pad, trigger, shutter]), []);
    assert.equal(overlaps(upright, box(20, 660, 152, 792)), false);
    assert.equal(overlaps(upright, box(20, 659.5, 152, 792)), false);
    const across = box(168, 112, 624, 366);
    assert.deepEqual(coveredBy(across, [box(20, 234, 152, 366, 'the movement pad')]), []);
  });

  it('names each control it lies on, as the sheet over the whole width did', () => {
    const sheet = box(0, 253, 390, 844);
    assert.deepEqual(coveredBy(sheet, [pad, trigger, shutter]), [
      'the movement pad',
      'Requests',
      'the shutter',
    ]);
    assert.deepEqual(coveredBy(box(100, 700, 300, 800), [pad, trigger, shutter]), [
      'the movement pad',
      'Requests',
    ]);
  });
});

describe('a box on the screen', () => {
  const screen = { width: 390, height: 844 };

  it('is whole inside it and has a size', () => {
    assert.equal(onScreen(screen, box(0, 0, 390, 844)), true);
    assert.equal(onScreen(screen, box(20, 180, 370, 660)), true);
    assert.equal(onScreen(screen, box(20, -40, 370, 660)), false);
    assert.equal(onScreen(screen, box(20, 180, 420, 660)), false);
    assert.equal(onScreen(screen, box(20, 180, 20, 180)), false);
  });

  it('holds the close control only while that is within the list', () => {
    const list = box(20, 180, 370, 660);
    assert.equal(inside(list, box(324, 186, 358, 220)), true);
    assert.equal(inside(list, box(324, 140, 358, 174)), false);
  });
});

describe('the requests the smoke answers with', () => {
  it('are open, of the home asked for, and each reason seven lines on a phone', () => {
    const items = requestFixtures('a-home');
    assert.ok(items.length >= 5);
    assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
    for (const item of items) {
      assert.equal(item.homeId, 'a-home');
      assert.equal(item.status, 'open');
      assert.equal(item.closedAt, null);
      assert.equal(item.deletedAt, null);
      assert.ok(item.reason.length >= 280);
    }
  });

  it('give two of them a spot, where Walk draws their cameras, and leave the others without one', () => {
    const spots = requestFixtures('a-home').map(({ position }) => position);
    assert.deepEqual(spots.slice(0, 2), [
      { x: 1, z: 1 },
      { x: 2, z: 1 },
    ]);
    assert.ok(spots.slice(2).every((spot) => spot === null));
  });
});

describe('the lines of a reason', () => {
  it('counts them from a line height in pixels', () => {
    assert.equal(linesOf({ height: 40, lineHeight: '20px', fontSize: '16px' }), 2);
    assert.equal(linesOf({ height: 140, lineHeight: '20px', fontSize: '16px' }), 7);
  });

  it('counts them where the phone says normal, at 1.2 of the font size', () => {
    assert.equal(linesOf({ height: 38.4, lineHeight: 'normal', fontSize: '16px' }), 2);
    assert.equal(linesOf({ height: 39, lineHeight: 'normal', fontSize: '15px' }), 2);
    assert.equal(linesOf({ height: 134.4, lineHeight: 'normal', fontSize: '16px' }), 7);
  });

  it('counts them from a bare factor of the font size', () => {
    assert.equal(linesOf({ height: 43.2, lineHeight: '1.35', fontSize: '16px' }), 2);
  });

  it('gives no number when nothing usable was read', () => {
    assert.ok(Number.isNaN(linesOf({ height: 40, lineHeight: '', fontSize: '' })));
  });
});
