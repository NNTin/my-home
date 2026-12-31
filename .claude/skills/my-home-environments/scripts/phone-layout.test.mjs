import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  coveredBy,
  crossesSheet,
  NOTCH,
  overlapping,
  PIECE_NAME,
  SOLID_PIECES,
  solidPiece,
  underTop,
  wholeName,
} from './phone-layout.mjs';

const box = (name, left, top, right, bottom) => ({ name, left, top, right, bottom });

describe('a control and the top inset', () => {
  it('is clear when it starts at the inset or below it, to half a pixel', () => {
    assert.deepEqual(
      underTop([box('Walk', 70, 62, 160, 106), box('✕', 330, 46.6, 374, 90)], 47),
      [],
    );
  });

  it('is named when it reaches under the inset', () => {
    assert.deepEqual(underTop([box('View', 14, 8, 60, 30), box('Walk', 70, 62, 160, 106)], 47), [
      'View',
    ]);
  });

  it('is measured against a notch upright and held across', () => {
    assert.ok(NOTCH.upright.top > 0 && NOTCH['held across'].top > 0);
  });
});

describe('a control under a full sheet', () => {
  const upright = { left: 0, top: 0, right: 390, bottom: 844 };
  const side = { left: 169, top: 0, right: 844, bottom: 390 };

  it('is named when the sheet covers its middle', () => {
    assert.deepEqual(coveredBy(upright, [box('Tools', 280, 780, 324, 824)]), ['Tools']);
    assert.deepEqual(coveredBy(side, [box('Tools', 400, 330, 444, 374)]), ['Tools']);
  });

  it('is not named beside the sheet, also when its edge touches it', () => {
    assert.deepEqual(
      coveredBy(side, [box('Walk', 70, 15, 160, 59), box('Level', 12, 71, 169, 115)]),
      [],
    );
  });
});

describe('the open level switcher', () => {
  it('stays beside a sheet at the side and above a sheet at the bottom', () => {
    const side = { left: 464, top: 0, right: 844, bottom: 390 };
    assert.equal(crossesSheet(side, box('', 12, 127, 452, 171), true), false);
    assert.equal(crossesSheet(side, box('', 12, 127, 476, 171), true), true);
    const bottom = { left: 0, top: 422, right: 390, bottom: 844 };
    assert.equal(crossesSheet(bottom, box('', 12, 127, 370, 171), false), false);
    assert.equal(crossesSheet(bottom, box('', 12, 400, 370, 444), false), true);
  });
});

describe('the piece bar and the Edit mode badge', () => {
  it('tries a name of 20 characters', () => {
    assert.equal(PIECE_NAME.length, 20);
  });

  it('shows the name whole when nothing of it is cut off', () => {
    assert.equal(wholeName({ scrollWidth: 160, clientWidth: 330 }), true);
    assert.equal(wholeName({ scrollWidth: 160.5, clientWidth: 160 }), true);
    assert.equal(wholeName({ scrollWidth: 160, clientWidth: 56 }), false);
  });

  it('overlaps Walk only when they share more than a pixel', () => {
    const walk = box('', 70, 15, 160, 59);
    assert.equal(overlapping(walk, box('', 155, 20, 235, 48)), true);
    assert.equal(overlapping(walk, box('', 290, 71, 378, 99)), false);
    assert.equal(overlapping(walk, box('', 159.5, 20, 235, 48)), false);
  });
});

describe('the piece the phone check places and drags', () => {
  it('is a large solid piece, matched by its whole name, not a thin piece whose name says desk', () => {
    const names = ['Bed', 'Chest of drawers', 'Desk lamp', 'Wardrobe', 'Desk', 'Dining table'];
    assert.equal(names[solidPiece(names)], 'Wardrobe');
  });

  it('falls back in the order of SOLID_PIECES', () => {
    assert.equal(SOLID_PIECES[0], 'Wardrobe');
    const names = ['Desk lamp', 'Dining table', 'Desk'];
    assert.equal(names[solidPiece(names)], 'Desk');
  });

  it('is none when the catalogue offers no such piece', () => {
    assert.equal(solidPiece(['Desk lamp', 'Bedside table']), -1);
  });
});
