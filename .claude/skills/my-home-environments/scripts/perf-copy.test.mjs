import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copiedTable, REPORT_ONLY_ROWS } from './perf-copy.mjs';

const RECORDED = [
  '| `?perf=1` | Measured | Budget (phone) |',
  '| --- | --- | --- |',
  '| Commit | e346627 | |',
  '| Time | 2027-01-02T03:00:00Z | |',
  '| Device class | phone | |',
  '| Browser | Chrome 130, Android 14 | |',
  '| Viewport | 390×844, device pixel ratio 3 | |',
  '| Canvas | 1170×2532 px | |',
  '| Mode | orbit, the whole house | |',
  '| Graphics settings | defaults | |',
  '| Setting | fast | |',
  '| Stepped down | no | |',
  '| Tier | fast (beautiful not loaded) | |',
  '| View | moving | |',
  '| Draw calls, last frame | 0 | ≤ 150 first view, ≤ 252 whole house |',
  '| Draw calls, last 3 s | 0 (0 frames) | 0 while resting |',
  '| Triangles | 0 | ≤ 150,000 whole house |',
  '| Textures | 0 | |',
  '| Texture files | 0 | |',
  '| Lit lamps | 0 (0 reassigned) | ≤ 6 |',
  '| Lights with shadows | 0 | ≤ 1 |',
  '| Shader programs | 0 (0 compiled) | none compiled by a tier switch |',
  '| Frame, median | – | ≤ 33 ms |',
  '| Frame, 95th percentile | – | |',
  '| Refined frame | – (0 drawn) | ≤ 300 ms |',
  '| Supersampled still | none drawn | |',
  '| Frames | 0 | |',
  '| Viewer renders | 0 | none for a camera move |',
  '| Scene build | none | the house once for a load |',
  '| GPU time of a frame, by kind | none measured | |',
  '| Last move | none yet | its first frame held for the GPU only behind a frame of a move |',
];

const MODELS = ['person.ada', 'pepper-coat', 'chili'].map(
  (id) =>
    `| Model ${id} | 412 kB, 18,204 triangles a pose; fetch 120 ms, parse 35 ms, link and upload 40 ms | parse ≤ 150 ms, link and upload ≤ 100 ms |`,
);

const copy = (lines) => `${lines.join('\n')}\n`;
const without = (lines, ...names) =>
  lines.filter((line) => !names.some((name) => line.startsWith(`| ${name} |`)));
const after = (lines, name, line) => {
  const at = lines.findIndex((l) => l.startsWith(`| ${name} |`));
  return [...lines.slice(0, at + 1), line, ...lines.slice(at + 1)];
};
const judged = (lines, counters = true, device = 'phone') =>
  copiedTable(copy(lines), device, { counters });

describe('the copied perf table', () => {
  it('passes a build with the move counters: its report-only rows once each, the models not counted', () => {
    const table = judged([...RECORDED, ...MODELS]);
    assert.equal(table.ok, true, table.detail);
    assert.match(table.detail, /^34 lines: 29 of 29 fixed, 3 models, report-only/);
    assert.deepEqual(
      REPORT_ONLY_ROWS.map((name) => RECORDED.some((line) => line.startsWith(`| ${name} |`))),
      [true, true],
    );
  });

  it('fails a stray line, and a report-only row that comes twice', () => {
    assert.equal(judged(after(RECORDED, 'Frames', '| Stray | 1 | |')).ok, false);
    assert.equal(judged([...RECORDED, '| Stray | 1 | |', ...MODELS]).ok, false);
    const twice = after(RECORDED, 'Scene build', RECORDED.at(-2));
    assert.equal(judged(twice).ok, false);
  });

  it('fails a build with the move counters that misses a report-only row, or a fixed one', () => {
    assert.equal(judged(without(RECORDED, 'Last move')).ok, false);
    assert.equal(judged(without(RECORDED, ...REPORT_ONLY_ROWS)).ok, false);
    assert.equal(judged(without(RECORDED, 'Viewer renders')).ok, false);
  });

  it('passes a build before the move counters without the report-only rows, and fails one with them', () => {
    const older = without([...RECORDED, ...MODELS], ...REPORT_ONLY_ROWS);
    assert.equal(judged(older, false).ok, true);
    assert.equal(judged(without(older, 'Texture files'), false).ok, true);
    assert.equal(judged([...RECORDED, ...MODELS], false).ok, false);
  });

  it("fails another device's table and a line that is not a row of it", () => {
    assert.equal(judged(RECORDED, true, 'desktop').ok, false);
    const broken = RECORDED.map((line) => (line.startsWith('| Frames |') ? '| Frames | 0' : line));
    assert.equal(judged(broken).ok, false);
  });
});
