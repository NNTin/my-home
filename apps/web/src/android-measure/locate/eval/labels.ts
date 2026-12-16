import type { Box } from '../objects/types';

export const CLIP_KINDS = ['empty', 'one-cat', 'two-cats', 'alone', 'person'] as const;
export type ClipKind = (typeof CLIP_KINDS)[number];

export const LABEL_EVERY = 25;
export const OTHER_CAT = 'other';

export interface LabelledBox {
  kind: 'cat' | 'person';
  box: Box;
  cat: string | null;
  visible: boolean;
}

export interface LabelledFrame {
  ms: number;
  boxes: LabelledBox[];
}

export interface Place {
  fromMs: number;
  toMs: number;
  x: number;
  z: number;
}

export interface ClipLabels {
  clip: string;
  kind: ClipKind;
  cat: string | null;
  frames: LabelledFrame[];
  places: Place[];
}

export const FILES = {
  recording: 'recording.zip',
  video: 'video.webm',
  crops: 'crops.json',
  labels: 'labels.json',
  sheet: 'sheet',
  masks: 'masks.json',
  looks: (embedder: string) => `looks-${embedder}.json`,
} as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const fail = (where: string, what: string): never => {
  throw new Error(`labels: ${where} ${what}`);
};

const numberAt = (value: Record<string, unknown>, key: string, where: string): number => {
  const found = value[key];
  return typeof found === 'number' && Number.isFinite(found)
    ? found
    : fail(where, `needs a number "${key}"`);
};

const catAt = (value: Record<string, unknown>, where: string): string | null => {
  const found = value.cat ?? null;
  return found === null || typeof found === 'string'
    ? found
    : fail(where, 'has a "cat" that is no id');
};

function boxOf(value: unknown, where: string): Box {
  const box =
    Array.isArray(value) && value.length === 4 && value.every((n) => typeof n === 'number')
      ? (value as Box)
      : fail(where, 'needs a "box" of four shares [x, y, width, height]');
  if (box.some((n) => n < 0 || n > 1) || box[2] <= 0 || box[3] <= 0)
    fail(where, 'has a box outside the picture');
  return box;
}

function labelledBox(value: unknown, where: string): LabelledBox {
  if (!isRecord(value)) return fail(where, 'is not an object');
  const kind = value.kind;
  if (kind !== 'cat' && kind !== 'person') return fail(where, 'needs "kind" cat or person');
  const cat = catAt(value, where);
  if (kind === 'person' && cat !== null) fail(where, 'is a person with a cat id');
  return { kind, box: boxOf(value.box, where), cat, visible: value.visible !== false };
}

function frame(value: unknown, index: number): LabelledFrame {
  const where = `frame ${index}`;
  if (!isRecord(value)) return fail(where, 'is not an object');
  const boxes = Array.isArray(value.boxes) ? value.boxes : fail(where, 'needs "boxes"');
  return {
    ms: numberAt(value, 'ms', where),
    boxes: boxes.map((one, at) => labelledBox(one, `${where} box ${at}`)),
  };
}

function place(value: unknown, index: number): Place {
  const where = `place ${index}`;
  if (!isRecord(value)) return fail(where, 'is not an object');
  const made = {
    fromMs: numberAt(value, 'fromMs', where),
    toMs: numberAt(value, 'toMs', where),
    x: numberAt(value, 'x', where),
    z: numberAt(value, 'z', where),
  };
  if (made.toMs <= made.fromMs) fail(where, 'ends before it starts');
  return made;
}

export function parseLabels(value: unknown): ClipLabels {
  if (!isRecord(value)) return fail('the file', 'is not an object');
  const kind =
    CLIP_KINDS.find((one) => one === value.kind) ??
    fail('the file', `needs a "kind" of ${CLIP_KINDS.join(', ')}`);
  const clip =
    typeof value.clip === 'string' ? value.clip : fail('the file', 'needs a "clip" name');
  const cat = catAt(value, 'the file');
  if (kind === 'alone' && cat === null) fail('the file', 'of a cat alone needs its "cat"');
  const frames = Array.isArray(value.frames) ? value.frames.map(frame) : [];
  const places = Array.isArray(value.places) ? value.places.map(place) : [];
  return { clip, kind, cat, frames, places };
}

export const KIND_OF_NAME: readonly [RegExp, ClipKind][] = [
  [/^empty-/, 'empty'],
  [/^one-cat-/, 'one-cat'],
  [/^two-cats-/, 'two-cats'],
  [/^alone-/, 'alone'],
  [/^person-/, 'person'],
];

export function clipOf(name: string): { kind: ClipKind; cat: string | null } | null {
  const kind = KIND_OF_NAME.find(([pattern]) => pattern.test(name))?.[1];
  if (!kind) return null;
  const cat = kind === 'alone' ? (/^alone-([a-z]+)-/.exec(name)?.[1] ?? null) : null;
  return { kind, cat };
}
