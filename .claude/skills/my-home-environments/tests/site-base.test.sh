#!/usr/bin/env bash
set -euo pipefail
scripts=$(cd "$(dirname "${BASH_SOURCE[0]}")/../scripts" && pwd)

SCRIPTS_DIR=$scripts node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.env.SCRIPTS_DIR;
const { siteBase } = await import(pathToFileURL(path.join(dir, 'site-base.mjs')).href);
let passed = 0;
const check = (name, run) => {
  run();
  passed += 1;
  console.log(`ok    ${name}`);
};

check('an environment and a local Vite on localhost are taken as they are', () => {
  assert.equal(siteBase({ SITE_BASE: 'https://home-staging.nntin.xyz' }), 'https://home-staging.nntin.xyz');
  assert.equal(siteBase({ SITE_BASE: 'http://localhost:5173' }), 'http://localhost:5173');
});

check('127.0.0.1 is refused with the address to use', () => {
  assert.throws(
    () => siteBase({ SITE_BASE: 'http://127.0.0.1:5173' }),
    /SITE_BASE=http:\/\/127\.0\.0\.1:5173 is refused: .*use SITE_BASE=http:\/\/localhost:<port>/,
  );
});

check('a missing SITE_BASE names with-site-token.sh', () => {
  assert.throws(() => siteBase({}), /with-site-token\.sh/);
});

check('every browser script reads SITE_BASE through siteBase()', () => {
  const readers = readdirSync(dir).filter((file) => file.endsWith('.mjs') && file !== 'site-base.mjs');
  for (const file of readers) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(text, /process\.env\.SITE_BASE|SITE_BASE\s*:/, `${file}: use siteBase() from site-base.mjs`);
  }
});

console.log(`${passed} passed`);
JS
