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
