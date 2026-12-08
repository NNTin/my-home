import { afterEach, expect, it } from 'vitest';
import { mockHome } from '../../test/fixtures';
import { walkEvidence } from './walk-evidence-run';
import { forgetWalks, keptKey, keptWalks } from './walk-evidence-store';

afterEach(() => localStorage.clear());

it('keeps walks per home, floor and saved revision, and starts afresh on a new revision', () => {
  const walks = [{ walk: 'w1', passes: [] }];
  localStorage.setItem(keptKey('home', 'souterrain'), JSON.stringify({ revision: 'r1', walks }));
  expect(keptWalks('home', 'souterrain', 'r1').walks).toEqual(walks);
  expect(keptWalks('home', 'souterrain', 'r2')).toEqual({ revision: 'r2', walks: [] });
  expect(keptWalks('home', 'ground-floor', 'r1').walks).toEqual([]);
  forgetWalks('home', 'souterrain');
  expect(keptWalks('home', 'souterrain', 'r1').walks).toEqual([]);
});

it('reads a broken entry as no walks', () => {
  localStorage.setItem(keptKey('home', 'souterrain'), '{');
  expect(keptWalks('home', 'souterrain', 'r1').walks).toEqual([]);
});

it('offers a walk only with a floor and at least one pass', () => {
  const pass = { walk: 'w', index: 0, views: [] };
  const walking = (passes: (typeof pass)[]) => ({ evidence: () => passes });
  expect(walkEvidence(walking([]), mockHome, [], 'souterrain')).toEqual({});
  expect(walkEvidence(walking([pass]), mockHome, [], undefined)).toEqual({});
  expect(walkEvidence(walking([pass]), mockHome, [], 'souterrain').evidence?.passes).toEqual([
    pass,
  ]);
});
