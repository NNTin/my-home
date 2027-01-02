const atRest = (ms) => ({ kind: 'rest', interactive: false, ms });
const ofADrag = (ms) => ({ kind: 'moving', interactive: true, ms });

export const WALK_AT_ONCE = {
  n: 1,
  source: 'walk',
  at: 11776,
  onGpu: [atRest(null)],
  turns: 1,
  held: { compile: 0, gpu: 0 },
  tier: 'fast',
  firstMs: 0,
};

export const WALK_BEHIND_REST = {
  n: 1,
  source: 'walk',
  at: 9808,
  onGpu: [atRest(null), atRest(null)],
  turns: 42,
  held: { compile: 0, gpu: 42 },
  tier: null,
  firstMs: null,
};

export const WALK_BEHIND_REST_PHONE = {
  n: 1,
  source: 'walk',
  at: 4976,
  onGpu: [atRest(144.5), atRest(128)],
  turns: 8,
  held: { compile: 0, gpu: 7 },
  tier: 'fast',
  firstMs: 112,
};

export const DRAG_BEHIND_REST = {
  n: 3,
  source: 'drag',
  at: 13632,
  onGpu: [atRest(1960)],
  turns: 114,
  held: { compile: 0, gpu: 113 },
  tier: 'beautiful',
  firstMs: 1872,
};

export const DRAG_BEHIND_DRAG = {
  n: 4,
  source: 'drag',
  at: 16592,
  onGpu: [ofADrag(1122.5), ofADrag(1208)],
  turns: 9,
  held: { compile: 0, gpu: 8 },
  tier: 'beautiful',
  firstMs: 144,
};
