// A toast's message wraps to as many lines as it needs (AGENTS.md § Components, #801): a warning cut off after two
// lines ("This browser cannot make path-traced…") hid the half that said what to do.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = readFileSync(path.join(root, 'toast/toast.js'), 'utf8');
const css = /static css = `([^`]*)`/.exec(source)?.[1] ?? '';
const rule = (selector) =>
  new RegExp(`(?:^|\\n)\\s*${selector.replace('.', '\\.')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';

test('the toast’s message wraps instead of being cut off', () => {
  const message = rule('.msg');
  assert.match(message, /white-space:\s*normal/);
  assert.match(message, /overflow-wrap:\s*break-word/);
  assert.doesNotMatch(css, /line-clamp|text-overflow|-webkit-box/);
  assert.doesNotMatch(message, /overflow:\s*hidden|max-height|nowrap/);
});

test('the toast grows upward from its host’s foot, up to its widest', () => {
  const toast = rule('.toast');
  assert.match(toast, /bottom:\s*0/);
  assert.match(toast, /max-width:\s*320px/);
  assert.doesNotMatch(toast, /(?:^|[;\s])height:|max-height/);
});
