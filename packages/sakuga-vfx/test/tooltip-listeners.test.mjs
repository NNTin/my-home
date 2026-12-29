// A tooltip follows a scroll and a resize of the page only while it is in the page (AGENTS.md § Components): the
// Views tabs mount and unmount dozens of them, and a listener left on window kept each one alive.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fakePage } from './fake-page.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(path.join(root, 'tooltip/tooltip.js'), 'utf8');

const following = (page, el) =>
  page.listeners.filter((l) => l.fn === el.place && ['scroll', 'resize'].includes(l.type)).length;

test('a tooltip listens to the page’s scroll and resize while connected, and lets go when removed', () => {
  const page = fakePage({ width: 1200, height: 900, dpr: 1 });
  page.run(source);
  const el = new (page.defined.get('sakuga-tooltip'))();
  el.connectedCallback();
  assert.equal(following(page, el), 2);
  el.show(true);
  assert.equal(el.open, true);
  el.disconnectedCallback();
  assert.equal(following(page, el), 0);
  assert.equal(el.open, false);
  el.connectedCallback();
  assert.equal(following(page, el), 2);
  el.connectedCallback();
  assert.equal(following(page, el), 2);
});

test('an open tooltip is placed again when its bubble changes size, as when its pictures arrive', () => {
  const page = fakePage({ width: 1200, height: 900, dpr: 1 });
  const observed = [];
  page.window.ResizeObserver = class {
    constructor(callback) {
      this.callback = callback;
    }
    observe(target) {
      observed.push({ target, callback: this.callback });
    }
  };
  page.run(source);
  const el = new (page.defined.get('sakuga-tooltip'))();
  el.connectedCallback();
  let placed = 0;
  el.placed = () => {
    placed += 1;
  };
  const bubble = observed.find((o) => o.target === el.tip);
  assert.ok(bubble, 'the bubble is observed');
  bubble.callback();
  assert.equal(placed, 0, 'a closed tooltip is not placed');
  el.show(true);
  const opened = placed;
  bubble.callback();
  assert.equal(placed, opened + 1);
});
