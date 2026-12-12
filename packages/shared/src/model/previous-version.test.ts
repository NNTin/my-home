import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SubjectKind } from './subjects';
import { HistoryAction, UseKind } from './history';
import { Actor, ActorSource, PlacementMounting } from './userdata';

const previous = JSON.parse(
  readFileSync(new URL('../../test-fixtures/previous-version.json', import.meta.url), 'utf8'),
) as Record<string, string[]>;

const stored = { Actor, ActorSource, UseKind, HistoryAction, SubjectKind, PlacementMounting };

describe('this release reads every value the releases before stored (test-fixtures/previous-version.json)', () => {
  it('lists every enum that a row stores', () => {
    expect(Object.keys(previous).sort()).toEqual(Object.keys(stored).sort());
  });

  it.each(Object.entries(stored))('%s still reads every value listed', (name, schema) => {
    const options: readonly string[] = schema.options;
    const forgotten = previous[name]!.filter((value) => !options.includes(value));
    expect(
      forgotten,
      `${name} no longer reads ${forgotten.join(', ')}: rows of the database have these values. Keep them in the enum.`,
    ).toEqual([]);
  });
});
