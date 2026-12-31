export const BUDGETS = {
  drawCalls: { default: { phone: 150, desktop: 250 }, whole: { phone: 252, desktop: 400 } },
  trianglesWhole: 150_000,
  shadowLights: { phone: 1, desktop: 5 },
};

export const frames = (ms, slowMs = ms, slow = 1) => [
  ...Array.from({ length: 20 - slow }, () => ms),
  ...Array.from({ length: slow }, () => slowMs),
];

export const run = (tier, path, ms, extra = {}) => ({
  tier,
  path,
  frameMs: frames(ms, ms * 2, 2),
  gpuMs: [],
  drawCalls: 200,
  triangles: 100_000,
  pointLights: 6,
  shadowLights: 1,
  pixelRatio: 1,
  ...extra,
});

export const counted = (extra = {}) => ({
  view: { drawCalls: 150, triangles: 90_000 },
  shadows: { drawCalls: 60, triangles: 40_000, maps: 2, mostDrawCalls: 30, mostTriangles: 20_000 },
  groups: {
    shell: 50_000,
    furniture: 20_000,
    openings: 8000,
    outdoors: 6000,
    models: 4000,
    tufts: 0,
    other: 2000,
  },
  overdraw: 1.75,
  lateLinks: [],
  ...extra,
});

export const boot = (tier, walk, programs = 40) => ({
  tier,
  walk,
  firstFrameMs: 900,
  settledMs: 2400,
  compileRuns: 1,
  programs,
  textures: 30,
  uploads: { count: 0, ms: 0, slowest: [] },
});

export const kept = (runs, boots) => ({
  context: {},
  kept: { runs, boots, longFrames: { supported: false, count: 0, ms: 0, longest: [] } },
});

export const job = (name, device, scenes, pageRuns, reference = { beforeMs: 5, afterMs: 7 }) => ({
  job: name,
  device,
  scenes,
  inputs: { runs: pageRuns.length, runSeconds: 4, soakSeconds: 0 },
  commit: 'abcdef1234567890',
  reference,
  runs: pageRuns,
  errors: [],
});

export const fastRuns = (ms) => [
  kept(
    [run('fast', 'first', ms[0]), run('fast', 'house', ms[0] * 2), run('fast', 'walk', ms[0])],
    [boot('fast', false), boot('fast', true)],
  ),
  kept(
    [run('fast', 'first', ms[1]), run('fast', 'house', ms[1] * 2), run('fast', 'walk', ms[1])],
    [boot('fast', false), boot('fast', true)],
  ),
  kept(
    [run('fast', 'first', ms[2]), run('fast', 'house', ms[2] * 2), run('fast', 'walk', ms[2])],
    [boot('fast', false), boot('fast', true)],
  ),
];
export const FAST = ['fast-first', 'fast-house', 'fast-walk'];
