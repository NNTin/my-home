import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  framesCounted,
  LIGHT_WHAT_IFS,
  lightChanges,
  lightChecks,
  linkedByLights,
  measureGaps,
  MEASURE_SCENES,
  SMOKE_MEASURE,
  SMOKE_SCENES,
  MEASURE_TABLES,
  measureTables,
  ratioOfWhatIf,
  sectionOf,
} from './perf-measure-table.mjs';

const read = (name) =>
  readFileSync(
    new URL(`../../../../packages/shared/test-fixtures/${name}.txt`, import.meta.url),
    'utf8',
  );
const full = read('perf-measure-table');
const bare = read('perf-measure-table-bare');
const partial = read('perf-measure-table-partial');
const PARTIAL = ['fast-house', 'beautiful-walk', 'soak'];
const without = (text, line) => {
  const lines = text.split('\n');
  const at = lines.findIndex((candidate) => candidate.startsWith(line));
  assert.ok(at >= 0, line);
  return lines.filter((_, index) => index !== at).join('\n');
};

describe('whether the table of the measure page is complete', () => {
  it('finds no gap in the table the page prints, with every value or with none', () => {
    assert.deepEqual(measureGaps(full), []);
    assert.deepEqual(measureGaps(bare), []);
  });

  it('takes "not available" for a value, and never asks for a number a device cannot give', () => {
    assert.ok(bare.includes('| GPU | not available |'));
    assert.ok(bare.includes('Not available in this browser.'));
    assert.equal(framesCounted(bare), 0);
    assert.equal(framesCounted(full), 4);
  });

  it('reads the pixel ratio the what-if was drawn at, and none where it was not run', () => {
    assert.equal(ratioOfWhatIf(full), 1.5);
    assert.equal(
      ratioOfWhatIf(full.replace('1.5; 1.5 in its what-if', '1.5; 1 in its what-if')),
      1,
    );
    assert.equal(ratioOfWhatIf(bare), undefined);
  });

  it('reads the first frame after each light change and the programs it linked', () => {
    assert.deepEqual(
      lightChanges(full),
      LIGHT_WHAT_IFS.map((name) => ({ name, firstFrameMs: 420, linked: 0 })),
    );
    assert.equal(linkedByLights(full), 0);
    assert.deepEqual(lightChecks(full), { linked: 0, firstFrames: [420, 420, 420, 420] });
    const linking = full
      .replace(/(\| No lamps \|.*\| )420\.0 ms \| 0 \|/, (_, lead) => `${lead}1104.0 ms | 3 |`)
      .replace(/(\| Shadows off \|.*\| )0 \|/, (_, lead) => `${lead}1,204 |`);
    assert.deepEqual(lightChanges(linking)[2], { name: 'No lamps', firstFrameMs: 1104, linked: 3 });
    assert.equal(linkedByLights(linking), 1207);
  });

  it('counts the light what-ifs alone, and none of a table without them', () => {
    const others = full.replace(
      /(\| Antialiasing \(FXAA\) off \|.*\| )0 \|/,
      (_, lead) => `${lead}2 |`,
    );
    assert.notEqual(others, full);
    assert.equal(linkedByLights(others), 0);
    assert.ok(LIGHT_WHAT_IFS.every((name) => MEASURE_TABLES[2].rows.some(([row]) => row === name)));
    assert.deepEqual(
      lightChanges(bare),
      LIGHT_WHAT_IFS.map((name) => ({ name, firstFrameMs: undefined, linked: undefined })),
    );
    assert.equal(linkedByLights(bare), undefined);
    assert.deepEqual(lightChecks(bare), {
      linked: 'not available',
      firstFrames: [undefined, undefined, undefined, undefined],
    });
    assert.equal(linkedByLights(without(full, '| Environment light off |')), undefined);
  });

  it('names a missing heading', () => {
    for (const { heading } of MEASURE_TABLES)
      assert.deepEqual(
        measureGaps(without(full, heading)).filter((gap) => gap.includes('is missing')),
        [`the heading "${heading}" is missing`],
      );
    assert.ok(
      measureGaps(without(full, '#### Long animation frames')).includes(
        'the heading "#### Long animation frames" is missing',
      ),
    );
  });

  it('names a missing row, of every table', () => {
    for (const { heading, rows } of MEASURE_TABLES)
      for (const lead of rows) {
        const row = sectionOf(full, heading).rows.find((cells) =>
          lead.every((want, index) =>
            want instanceof RegExp ? want.test(cells[index]) : cells[index] === want,
          ),
        );
        const line = `| ${row.join(' | ')} |`;
        const gaps = measureGaps(without(full, line));
        assert.ok(
          gaps.some((gap) => gap.startsWith(`${heading}: 0 rows of`)),
          `${heading}: ${line}: ${gaps.join('; ')}`,
        );
      }
  });

  it('names a row with a cell too few, one too many or an empty one', () => {
    const short = full.replace('| Shadows off | 15.0 ms |', '| Shadows off |');
    assert.deepEqual(measureGaps(short), [
      '#### What if (fast tier, the first view turning): the row "Shadows off" has 6 cells, not 7',
    ]);
    const long = full.replace('| Before |', '| Before | 1 |');
    assert.deepEqual(measureGaps(long), [
      '#### After continuous motion (fast tier, the first view turning): the row "Before" has 5 cells, not 4',
    ]);
    const empty = full.replace('| Shadows off | 15.0 ms |', '| Shadows off |  |');
    assert.deepEqual(measureGaps(empty), [
      '#### What if (fast tier, the first view turning): the row "Shadows off" has an empty cell',
    ]);
  });

  it('names a row that is there twice, and a row that does not belong', () => {
    const twice = full.replace('| Before |', '| Before | a | b | c |\n| Before |');
    assert.ok(
      measureGaps(twice).includes(
        '#### After continuous motion (fast tier, the first view turning): 2 rows of "Before", not one',
      ),
    );
    const more = full.replace('| Before |', '| Another | a | b | c |\n| Before |');
    assert.deepEqual(measureGaps(more), [
      '#### After continuous motion (fast tier, the first view turning): 4 rows, not 3',
    ]);
  });

  it('wants the long frames counted or said to be not available, never neither', () => {
    const neither = without(full, 'Over 50 ms:');
    assert.ok(
      measureGaps(neither).includes(
        '#### Long animation frames: neither a count nor "not available"',
      ),
    );
    const both = bare.replace(
      'Not available in this browser.',
      'Not available in this browser.\n\n| Duration | Blocking | Script |\n| --- | --- | --- |\n| 1 | 2 | 3 |',
    );
    assert.deepEqual(measureGaps(both), [
      '#### Long animation frames: a table beside "not available"',
    ]);
  });
});

describe('whether the table of a run of some scenes is complete', () => {
  it('finds no gap in the table of the scenes asked for', () => {
    assert.deepEqual(measureGaps(partial, PARTIAL), []);
  });

  it('judges the full table as before without a list', () => {
    assert.deepEqual(
      measureTables(undefined).map(({ heading }) => heading),
      MEASURE_TABLES.map(({ heading }) => heading),
    );
    assert.ok(measureGaps(partial).length > 0);
  });

  it('asks for the scenes the table names, and no table of a scene not asked for', () => {
    assert.ok(measureGaps(partial, ['fast-house', 'soak']).some((gap) => gap.includes('"Scenes')));
    assert.ok(
      measureGaps(full, PARTIAL).some((gap) => gap.includes('there for a scene not asked for')),
    );
    assert.ok(measureGaps(partial, MEASURE_SCENES).some((gap) => gap.includes('is missing')));
  });

  it('asks for the rows of the paths and the loads of the scenes alone', () => {
    const [, paths, , , , , , loading] = measureTables(['beautiful-house', 'what-ifs']);
    assert.deepEqual(paths.rows, [['Beautiful', 'The whole house, turning']]);
    assert.deepEqual(loading.rows, [['Fast'], ['Beautiful']]);
    assert.deepEqual(
      MEASURE_SCENES.filter((scene) => !SMOKE_SCENES.includes(scene)),
      ['walk-what-ifs'],
    );
    assert.equal(SMOKE_MEASURE.query.scenes, SMOKE_SCENES.join(','));
    assert.deepEqual(SMOKE_MEASURE.gaps(partial), measureGaps(partial, SMOKE_SCENES));
    const walks = measureTables(['walk-what-ifs']);
    assert.deepEqual(
      walks.filter(({ asked }) => asked).map(({ heading }) => heading),
      [
        '### Frame time on this device (`/?perf=measure`)',
        '#### What if (fast tier, a walk)',
        '#### What if (beautiful tier, a walk)',
        '#### Loading',
      ],
    );
    assert.deepEqual(walks.at(-1)?.rows, [['Fast, walking'], ['Beautiful, walking']]);
    assert.throws(() => measureTables(['slow-first']), /no scene slow-first/);
  });
});
