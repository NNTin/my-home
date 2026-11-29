import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addedLines, eventLines, linesFor, scan } from './check.mjs';
import { findings } from './patterns.mjs';

const script = fileURLToPath(new URL('./check.mjs', import.meta.url));
const root = fileURLToPath(new URL('../..', import.meta.url));

const pair = (lat, lon, separator = ',') => [lat, lon].join(separator);
const OCEAN = pair('-48.' + '87654', '-123.' + '39321');
const OCEAN_SPACED = pair('-60.' + '12345', '75.' + '54321', ', ');
const host = (...parts) => parts.join('');

describe('what counts as location data', () => {
  it('a latitude and longitude pair, also inside a link', () => {
    assert.deepEqual(findings(`the spot is ${OCEAN}`), ['a latitude and longitude pair']);
    assert.deepEqual(findings(`(${OCEAN_SPACED})`), ['a latitude and longitude pair']);
  });

  it('a keyed latitude or longitude, and degrees with minutes and seconds', () => {
    assert.deepEqual(findings('{"lat": -48.' + '8765}'), ['a latitude or longitude value']);
    assert.deepEqual(findings('lon=' + '-123.' + '393'), ['a latitude or longitude value']);
    assert.deepEqual(findings('48° 52' + "' 35" + '" S'), [
      'a coordinate in degrees, minutes and seconds',
    ]);
  });

  it('a link to a map or a geo: link', () => {
    for (const link of [
      host('https://www.', 'google', '.com/maps/place/x'),
      host('https://maps.', 'google', '.com/?q=x'),
      host('https://maps.app.', 'goo.gl/abc'),
      host('https://www.open', 'streetmap', '.org/#map=3/0/0'),
      host('https://maps.', 'apple', '.com/?q=x'),
      host('https://www.', 'bing', '.com/maps?q=x'),
    ])
      assert.deepEqual(findings(link), ['a map or Street View link'], link);
    assert.deepEqual(findings(host('ge', 'o:', '-48.8,-123.3')), ['a geo: link']);
  });

  it('a map tile path', () => {
    assert.deepEqual(findings(host('https://tiles.example/', '4/0/15', '.png')), [
      'a map tile path',
    ]);
    assert.deepEqual(findings(host('/', '2/7/1', '.pbf')), []);
  });
});

describe('what is not', () => {
  it('model positions in metres and plain numbers', () => {
    for (const line of [
      '{"x": 6.6301, "z": -6.7412}',
      '"position": {"x": 1.25, "y": -1, "z": 2.5}',
      '--near 4.5,-6,2',
      'a ratio of 0.2450, 0.2800',
    ])
      assert.deepEqual(findings(line), [], line);
  });

  it('a matrix and a list of points, as the golden draw lists hold them', () => {
    assert.deepEqual(findings('"m":[1,0,0,0,0,1,0,0,0,0,1,0,98.7654,0.5,-6.7891,1]'), []);
    assert.deepEqual(findings('"line":[[-6.0600,3.3232],[-6.0546,3.2964],[-6.0394,3.2737]]'), []);
  });

  it('a tile path template, a version and a date', () => {
    for (const line of ['/{z}/{x}/{y}.png', 'v1.2.3', '2026/11/29.md'])
      assert.deepEqual(findings(line), [], line);
  });
});

describe('the lines it reads', () => {
  it('takes the added lines of a diff with their file and line', () => {
    const diff = [
      'diff --git a/docs/a.md b/docs/a.md',
      '--- a/docs/a.md',
      '+++ b/docs/a.md',
      '@@ -3,0 +4,2 @@',
      '+one',
      `+where: ${OCEAN}`,
      '-gone',
    ].join('\n');
    assert.deepEqual(addedLines(diff), [
      { where: 'docs/a.md:4', text: 'one' },
      { where: 'docs/a.md:5', text: `where: ${OCEAN}` },
    ]);
    assert.match(
      scan(addedLines(diff))[0],
      /^docs\/a\.md:5 {2}a latitude and longitude pair: .*remove it/,
    );
    assert.equal(scan(addedLines(diff))[0].includes(OCEAN), false);
  });

  it("reads a pull request's title and body from the event file", () => {
    const event = path.join(
      mkdtempSync(path.join(tmpdir(), 'check-location-event-')),
      'event.json',
    );
    writeFileSync(event, JSON.stringify({ pull_request: { title: 't', body: `a\n${OCEAN}` } }));
    assert.deepEqual(
      scan(linesFor(root, ['--event', event])).map((line) => line.split('  ')[0]),
      ['pull request body:2'],
    );
    rmSync(path.dirname(event), { recursive: true, force: true });
  });

  it('reads an event without a body', () => {
    assert.deepEqual(eventLines({ pull_request: { title: 't', body: null } }), [
      { where: 'pull request title:1', text: 't' },
      { where: 'pull request body:1', text: '' },
    ]);
  });

  it('passes the repository as it is', () => {
    assert.deepEqual(scan(linesFor(root, ['--all'])), []);
  });
});

describe('the script', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'check-location-'));
  after(() => rmSync(work, { recursive: true, force: true }));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], { cwd: work, encoding: 'utf8' });
  const git = (...args) => spawnSync('git', args, { cwd: work, encoding: 'utf8' });

  it('fails a commit that adds a coordinate pair, and passes the one before', () => {
    git('init', '-q');
    git('config', 'user.email', 'test@example.invalid');
    git('config', 'user.name', 'test');
    writeFileSync(path.join(work, 'notes.md'), '# Notes\n');
    git('add', '-A');
    git('commit', '-qm', 'one');
    writeFileSync(path.join(work, 'notes.md'), `# Notes\n\nThe view from ${OCEAN}.\n`);
    git('commit', '-qam', 'two');
    assert.equal(run('--diff', 'HEAD~1', 'HEAD~1').status, 0);
    const result = run('--diff', 'HEAD~1', 'HEAD');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /notes\.md:3 {2}a latitude and longitude pair/);
    assert.equal(result.stderr.includes(OCEAN), false);
  });

  it('refuses an unknown mode', () => {
    assert.equal(run('--everything').status, 2);
  });
});
