import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { readout } from './click-readout.mjs';

const state = (over = {}) => ({
  url: '/catalog/furniture/furniture.bed?home=h1',
  readyState: 'complete',
  defined: true,
  history: 3,
  hosts: [{ href: '/catalog?home=h1', connected: true, inner: 'a', innerHref: '/catalog?home=h1' }],
  clicks: [],
  ...over,
});

describe('the readout of a click that did not navigate', () => {
  it('names the page, the button, what is inside it and every event with its default', () => {
    const lines = readout(
      state({
        hosts: [{ href: '/catalog?home=h1', connected: false, inner: 'none', innerHref: null }],
        clicks: [
          { type: 'pointerdown', at: 1200, target: 'sakuga-button > a.btn.alt', url: '/catalog/x' },
          {
            type: 'click done',
            at: 1290,
            target: 'sakuga-button > a.btn.alt',
            prevented: true,
            url: '/catalog/x',
          },
        ],
      }),
    );
    assert.deepEqual(lines, [
      'page /catalog/furniture/furniture.bed?home=h1, complete, sakuga-button defined, history 3',
      'button href /catalog?home=h1, detached, inside: none href none',
      '1200 ms pointerdown on sakuga-button > a.btn.alt at /catalog/x',
      '1290 ms click done on sakuga-button > a.btn.alt at /catalog/x, default prevented',
    ]);
  });

  it('says so when no event reached the page, no button has the label or nothing recorded', () => {
    assert.equal(readout(state()).at(-1), 'no pointer or click event reached the page');
    assert.equal(readout(state({ hosts: [] }))[1], 'no button with that label');
    assert.equal(readout(state({ clicks: null })).at(-1), 'no click recorder');
    assert.match(readout(state({ defined: false }))[0], /sakuga-button not defined/);
  });
});
