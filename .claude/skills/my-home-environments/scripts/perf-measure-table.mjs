const NUMBER = /^\d[\d,]*$/;
const MILLISECONDS = /^(\d[\d,]*(?:\.\d+)?) ms$/;

export const LIGHT_WHAT_IFS = [
  'Shadows off',
  'Two lamps instead of the pool',
  'No lamps',
  'Environment light off',
];

const SCALE_ROWS = [
  ['Render scale 0.75'],
  ['Render scale 0.5'],
  ['Render scale 0.75 while moving'],
];

export const MEASURE_TABLES = [
  {
    heading: '### Frame time on this device (`/?perf=measure`)',
    width: 2,
    rows: [
      ['Commit'],
      ['Time'],
      ['Device'],
      ['GPU'],
      ['Screen'],
      ['Pixel ratio of the view'],
      ['Graphics settings'],
      ['GPU time per frame'],
      ['Runs'],
    ],
  },
  {
    heading: '#### Frame time by tier and path',
    width: 10,
    rows: ['Fast', 'Beautiful'].flatMap((tier) =>
      ['The first view, turning', 'The whole house, turning', 'A walk, forward and turning'].map(
        (path) => [tier, path],
      ),
    ),
  },
  {
    heading: '#### What if (fast tier, the first view turning)',
    width: 7,
    rows: [
      ['Now'],
      ['Shadows off'],
      ['Two lamps instead of the pool'],
      ['No lamps'],
      ['Pixel ratio 1'],
      ['Render scale 0.75'],
      ['Render scale 0.5'],
      ['Render scale 0.75 while moving'],
      ['Antialiasing (FXAA) off'],
      ['Environment light off'],
      ['Output grading off'],
      ['Surface noise off'],
      ['Room reflections off'],
      ['Room light probe off'],
      ['Lamp light baked (Interior)'],
    ],
  },
  {
    heading: '#### What if (beautiful tier, the first view turning)',
    width: 7,
    rows: [
      ['Now'],
      ['Contact hardening off'],
      ['Bloom off'],
      ['Lamp light baked (Interior)'],
      ...SCALE_ROWS,
    ],
  },
  ...['fast', 'beautiful'].map((tier) => ({
    heading: `#### What if (${tier} tier, a walk)`,
    width: 7,
    rows: [['Now'], ...SCALE_ROWS],
  })),
  {
    heading: '#### After continuous motion (fast tier, the first view turning)',
    width: 4,
    rows: [['Before'], [/^After \d+ s of turning without a pause$/], ['Change']],
  },
  {
    heading: '#### Loading',
    width: 12,
    rows: [['Fast'], ['Fast, walking'], ['Beautiful'], ['Beautiful, walking']],
  },
];

const LONG_FRAMES = '#### Long animation frames';

export const MEASURE_SCENES = [
  'fast-first',
  'fast-house',
  'fast-walk',
  'beautiful-first',
  'beautiful-house',
  'beautiful-walk',
  'what-ifs',
  'walk-what-ifs',
  'soak',
];

export const SMOKE_SCENES = MEASURE_SCENES.filter((scene) => scene !== 'walk-what-ifs');

export const SMOKE_MEASURE = {
  query: { perf: 'measure', scenes: SMOKE_SCENES.join(','), run: '2', soak: '2' },
  gaps: (markdown) => measureGaps(markdown, SMOKE_SCENES),
};

const TIERS = { Fast: 'fast', Beautiful: 'beautiful' };
const PATHS = {
  'The first view, turning': 'first',
  'The whole house, turning': 'house',
  'A walk, forward and turning': 'walk',
};
export const MEASURE_LOADS = {
  Fast: ['fast-first', 'fast-house', 'what-ifs', 'soak'],
  'Fast, walking': ['fast-walk', 'walk-what-ifs'],
  Beautiful: ['beautiful-first', 'beautiful-house', 'what-ifs'],
  'Beautiful, walking': ['beautiful-walk', 'walk-what-ifs'],
};

export function measureTables(scenes) {
  if (scenes === undefined) return MEASURE_TABLES.map((table) => ({ ...table, asked: true }));
  const unknown = scenes.filter((scene) => !MEASURE_SCENES.includes(scene));
  if (unknown.length) throw new Error(`no scene ${unknown.join(', ')}`);
  const wants = (scene) => scenes.includes(scene);
  const [about, paths, fastWhatIfs, beautifulWhatIfs, fastWalk, beautifulWalk, soak, loading] =
    MEASURE_TABLES;
  const pathRows = paths.rows.filter(([tier, path]) => wants(`${TIERS[tier]}-${PATHS[path]}`));
  return [
    {
      ...about,
      rows: [...about.rows, ['Scenes', MEASURE_SCENES.filter(wants).join(', ')]],
      asked: true,
    },
    { ...paths, rows: pathRows, asked: pathRows.length > 0 },
    { ...fastWhatIfs, asked: wants('what-ifs') },
    { ...beautifulWhatIfs, asked: wants('what-ifs') },
    { ...fastWalk, asked: wants('walk-what-ifs') },
    { ...beautifulWalk, asked: wants('walk-what-ifs') },
    { ...soak, asked: wants('soak') },
    {
      ...loading,
      rows: loading.rows.filter(([name]) => MEASURE_LOADS[name].some(wants)),
      asked: true,
    },
  ];
}

const cellsOf = (line) =>
  line
    .split('|')
    .slice(1, -1)
    .map((cell) => cell.trim());

export function sectionOf(markdown, heading) {
  const lines = markdown.split('\n');
  const from = lines.indexOf(heading);
  if (from < 0) return undefined;
  const until = lines.findIndex((line, index) => index > from && line.startsWith('#'));
  const body = lines.slice(from + 1, until < 0 ? undefined : until);
  const table = body.filter((line) => line.startsWith('|')).map(cellsOf);
  return { text: body.filter((line) => !line.startsWith('|')), rows: table.slice(2) };
}

const leads = (cells, lead) =>
  lead.every((want, index) =>
    want instanceof RegExp ? want.test(cells[index] ?? '') : cells[index] === want,
  );

function tableGaps(markdown, { heading, width, rows, asked }) {
  const section = sectionOf(markdown, heading);
  if (!asked) return section ? [`the heading "${heading}" is there for a scene not asked for`] : [];
  if (!section) return [`the heading "${heading}" is missing`];
  const gaps = [];
  for (const lead of rows) {
    const name = lead.map(String).join(', ');
    const found = section.rows.filter((cells) => leads(cells, lead));
    if (found.length !== 1) gaps.push(`${heading}: ${found.length} rows of "${name}", not one`);
    for (const cells of found) {
      if (cells.length !== width)
        gaps.push(`${heading}: the row "${name}" has ${cells.length} cells, not ${width}`);
      if (cells.some((cell) => cell === ''))
        gaps.push(`${heading}: the row "${name}" has an empty cell`);
    }
  }
  if (section.rows.length !== rows.length)
    gaps.push(`${heading}: ${section.rows.length} rows, not ${rows.length}`);
  return gaps;
}

function longFrameGaps(markdown) {
  const section = sectionOf(markdown, LONG_FRAMES);
  if (!section) return [`the heading "${LONG_FRAMES}" is missing`];
  if (section.text.includes('Not available in this browser.'))
    return section.rows.length ? [`${LONG_FRAMES}: a table beside "not available"`] : [];
  const gaps = [];
  if (!section.text.some((line) => /^Over 50 ms: \d[\d,]*, .+ in all\. The longest:$/.test(line)))
    gaps.push(`${LONG_FRAMES}: neither a count nor "not available"`);
  if (!section.rows.length) gaps.push(`${LONG_FRAMES}: no row`);
  if (section.rows.some((cells) => cells.length !== 3 || cells.includes('')))
    gaps.push(`${LONG_FRAMES}: a row without its three cells`);
  return gaps;
}

export const measureGaps = (markdown, scenes) => [
  ...measureTables(scenes).flatMap((table) => tableGaps(markdown, table)),
  ...longFrameGaps(markdown),
];

export function framesCounted(markdown) {
  const rows = sectionOf(markdown, MEASURE_TABLES[1].heading)?.rows ?? [];
  const first = rows.find((cells) => leads(cells, ['Fast', 'The first view, turning']));
  return NUMBER.test(first?.[2] ?? '') ? Number(first[2].replaceAll(',', '')) : 0;
}

export function ratioOfWhatIf(markdown) {
  const rows = sectionOf(markdown, MEASURE_TABLES[0].heading)?.rows ?? [];
  const row = rows.find((cells) => cells[0] === 'Pixel ratio of the view');
  const found = /; ([\d.]+) in its what-if$/.exec(row?.[1] ?? '');
  return found ? Number(found[1]) : undefined;
}

const countOf = (cell = '') => (NUMBER.test(cell) ? Number(cell.replaceAll(',', '')) : undefined);
const msOf = (cell = '') => {
  const found = MILLISECONDS.exec(cell);
  return found ? Number(found[1].replaceAll(',', '')) : undefined;
};

export function lightChanges(markdown) {
  const rows = sectionOf(markdown, MEASURE_TABLES[2].heading)?.rows ?? [];
  return LIGHT_WHAT_IFS.map((name) => {
    const cells = rows.find((row) => row[0] === name) ?? [];
    return { name, firstFrameMs: msOf(cells[5]), linked: countOf(cells[6]) };
  });
}

export function linkedByLights(markdown) {
  const changes = lightChanges(markdown);
  if (changes.some(({ linked }) => linked === undefined)) return undefined;
  return changes.reduce((sum, { linked }) => sum + linked, 0);
}

export function lightChecks(markdown) {
  return {
    linked: linkedByLights(markdown) ?? 'not available',
    firstFrames: lightChanges(markdown).map(({ firstFrameMs }) => firstFrameMs),
  };
}
