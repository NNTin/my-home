import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  brightness,
  GRAPHICS_KEY,
  HIDE_HUD,
  pageSaid,
  parseArgs,
  plan,
  POSES_FILE,
  SAID_SHOWN,
} from './shoot.mjs';

const poses = JSON.parse(readFileSync(POSES_FILE, 'utf8'));

const tiny = {
  base: { quality: 'beautiful', sun: 'fixed', sunMinute: 600 },
  poses: [
    {
      control: 'bloom',
      view: '/?view=eye',
      off: { label: 'Off', graphics: { bloom: false } },
      on: { label: 'On', graphics: { bloom: true } },
    },
    {
      control: 'planColours',
      view: '/?view=cutaway',
      off: { label: 'Off', storage: { 'my-home.plan-colours': 'off' } },
      on: { label: 'On', storage: { 'my-home.plan-colours': 'on' } },
    },
    {
      control: 'quality',
      view: '/?view=eye',
      off: { label: 'Fast', graphics: { quality: 'fast' } },
      on: { label: 'Beautiful', graphics: { quality: 'beautiful' } },
    },
  ],
};

describe('the info-tip shooter', () => {
  it('shoots each view once, with every pose standing in it, off before on', () => {
    const views = plan(tiny);
    assert.deepEqual(
      views.map(({ view, shots }) => [view, shots.map((s) => s.file)]),
      [
        ['/?view=eye', ['bloom.off.webp', 'bloom.on.webp', 'quality.off.webp', 'quality.on.webp']],
        ['/?view=cutaway', ['planColours.off.webp', 'planColours.on.webp']],
      ],
    );
  });

  it('stores the base under each side, and clears what another pose stores', () => {
    const [eye, cutaway] = plan(tiny);
    const bloomOn = eye.shots[1];
    assert.deepEqual(JSON.parse(bloomOn.storage[GRAPHICS_KEY]), {
      v: 1,
      value: { quality: 'beautiful', sun: 'fixed', sunMinute: 600, bloom: true },
    });
    assert.equal(bloomOn.storage['my-home.plan-colours'], null);
    assert.equal(cutaway.shots[1].storage['my-home.plan-colours'], 'on');
  });

  it('waits for the beautiful tier only where the side asks for it', () => {
    const [eye] = plan(tiny);
    assert.deepEqual(
      eye.shots.map((s) => s.beautiful),
      [true, true, false, true],
    );
  });

  it('shoots only the poses asked for, and names one that does not exist', () => {
    assert.deepEqual(
      plan(tiny, ['quality']).flatMap((v) => v.shots.map((s) => s.file)),
      ['quality.off.webp', 'quality.on.webp'],
    );
    assert.throws(() => plan(tiny, ['nothing']), /no pose for nothing/);
  });

  it('plans two images for every pose of the list', () => {
    const files = plan(poses).flatMap((v) => v.shots.map((s) => s.file));
    assert.equal(files.length, poses.poses.length * 2);
    assert.equal(new Set(files).size, files.length);
  });

  it('keeps the 3D view visible and hides everything drawn over it', () => {
    assert.match(HIDE_HUD, /visibility: hidden !important/);
    assert.match(HIDE_HUD, /canvas:not\(\.sakuga-fx\)[^{]*\{ visibility: visible !important; \}/);
  });

  it('logs how bright and how varied a picture is, as numbers only, and finds a blank one', () => {
    const channel = (mean, stdev) => ({ mean, stdev });
    const stats = {
      channels: [channel(255, 0), channel(0, 51), channel(127.5, 25.5), channel(9, 9)],
    };
    assert.equal(brightness(stats).text, 'mean 0.500, spread 0.100');
    assert.equal(brightness(stats).blank, false);
    const white = { channels: [channel(250, 4), channel(250, 4), channel(250, 4)] };
    assert.equal(brightness(white).blank, true);
  });

  it('names what the page said with a blank picture: its last distinct warnings and errors', () => {
    assert.equal(pageSaid([]), '');
    const draw = 'GL_INVALID_OPERATION: Mismatch between texture format and sampler type';
    assert.equal(pageSaid([draw, draw]), `; the page said: ${draw}`);
    const many = Array.from({ length: SAID_SHOWN + 2 }, (_, i) => `warning ${i}`);
    assert.equal(
      pageSaid(many),
      `; the page said: ${many.slice(-SAID_SHOWN).join(' | ')} (and 2 more)`,
    );
  });

  it('reads its options and refuses others', () => {
    assert.deepEqual(parseArgs(['--out', 'x', '--jobs', '4', '--only', 'a,b']), {
      out: path.resolve('x'),
      jobs: 2,
      only: ['a', 'b'],
    });
    assert.throws(() => parseArgs([]), /--out/);
    assert.throws(() => parseArgs(['--out', 'x', '--fast']), /usage/);
  });
});
