import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  acceptance,
  acceptanceMarkdown,
  masksMarkdown,
} from './src/android-measure/locate/eval/acceptance';
import {
  embeddersMarkdown,
  enrol,
  scoreEmbedder,
  type ClipLooks,
} from './src/android-measure/locate/eval/embedders';
import {
  clipOf,
  FILES,
  parseLabels,
  type ClipLabels,
} from './src/android-measure/locate/eval/labels';
import { maskJobs, skeleton } from './src/android-measure/locate/eval/plan';
import { simulate, type Size } from './src/android-measure/locate/eval/simulate';
import type { Look } from './src/android-measure/locate/objects/tracks';
import { readRecording, type RecordingLine } from './src/android-measure/locate/recording';

export const SERVICE_EMBEDDER = 'dinov2-small-int8';
export const EVAL_DIR = path.join(homedir(), 'my-home-locate', 'eval');

export const USAGE = `pnpm locate:eval plan [<eval dir>]
  pnpm locate:eval score [<eval dir>]
The offline evaluation of Locate's objects (docs/design/object-tracking.md § Evaluation). The eval dir
(default ${EVAL_DIR}) holds the owner's clips as <name>.zip, named by what they show:
empty-…, one-cat-…, two-cats-…, alone-<cat>-…, person-….
plan   unpacks each clip into <name>/, writes the crops the phone would have cut (crops.json), a
       labels.json to fill in (once), and the mask jobs of the labelled cats (mask-jobs.json)
score  prints the numbers: the embedders, the masks against the reference masks, the acceptance`;

interface Clip {
  name: string;
  folder: string;
  lines: RecordingLine[];
  size: Size;
}

function ffmpeg(): string {
  const cache = path.join(homedir(), '.cache', 'ms-playwright');
  const found = existsSync(cache)
    ? readdirSync(cache)
        .filter((name) => name.startsWith('ffmpeg-'))
        .sort()
        .map((name) => path.join(cache, name, 'ffmpeg-linux'))
        .filter((file) => existsSync(file))
    : [];
  const last = found.at(-1);
  if (!last)
    throw new Error('no ffmpeg: install Playwright’s with `pnpm exec playwright install ffmpeg`');
  return last;
}

export function videoSize(file: string): Size {
  let text = '';
  try {
    execFileSync(ffmpeg(), ['-hide_banner', '-i', file], { encoding: 'utf8', stdio: 'pipe' });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'stderr' in error)
      text = String(error.stderr);
  }
  const match = /Video: .*?(\d{2,5})x(\d{2,5})/.exec(text);
  if (!match) throw new Error(`${file}: no video size`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

async function json(file: string): Promise<unknown> {
  return existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const numbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'number');

function looksFile(value: unknown, file: string): LooksFile {
  if (!isRecord(value) || typeof value.model !== 'string' || !isRecord(value.looks))
    throw new Error(`${file}: not a file of looks`);
  const looks: LooksFile['looks'] = {};
  for (const [key, look] of Object.entries(value.looks)) {
    if (!isRecord(look) || !numbers(look.values))
      throw new Error(`${file}: look ${key} has no vector`);
    const { coverage, confidence } = look;
    looks[key] = {
      values: look.values,
      coverage: typeof coverage === 'number' ? coverage : 0,
      confidence: typeof confidence === 'number' ? confidence : 0,
    };
  }
  return { model: value.model, looks };
}

function iousOf(value: unknown): number[] {
  if (!isRecord(value) || !Array.isArray(value.ious)) return [];
  return value.ious.flatMap((one) =>
    isRecord(one) && typeof one.iou === 'number' ? [one.iou] : [],
  );
}

const write = (file: string, value: unknown) =>
  writeFile(file, `${JSON.stringify(value, null, 1)}\n`);

async function clips(dir: string): Promise<Clip[]> {
  const made: Clip[] = [];
  for (const entry of readdirSync(dir)
    .filter((name) => name.endsWith('.zip'))
    .sort()) {
    const name = entry.replace(/\.zip$/, '');
    if (!clipOf(name))
      throw new Error(
        `${entry}: name a clip empty-…, one-cat-…, two-cats-…, alone-<cat>-… or person-…`,
      );
    const folder = path.join(dir, name);
    const recording = await readRecording(new Uint8Array(await readFile(path.join(dir, entry))));
    if (!recording.video) throw new Error(`${entry}: the recording has no video`);
    await mkdir(folder, { recursive: true });
    const video = path.join(folder, FILES.video);
    if (!existsSync(video)) await writeFile(video, recording.video);
    made.push({ name, folder, lines: recording.lines, size: videoSize(video) });
  }
  return made;
}

async function plan(dir: string) {
  for (const clip of await clips(dir)) {
    const simulated = await simulate(clip.lines, clip.size);
    await write(path.join(clip.folder, FILES.crops), { size: clip.size, crops: simulated.crops });
    const labelsFile = path.join(clip.folder, FILES.labels);
    const kind = clipOf(clip.name);
    if (!existsSync(labelsFile) && kind)
      await write(labelsFile, skeleton(clip.name, kind, simulated));
    const labels = parseLabels(await json(labelsFile));
    const jobs = maskJobs(labels, simulated, clip.size);
    await write(path.join(clip.folder, 'mask-jobs.json'), { size: clip.size, jobs });
    console.log(
      `${clip.name}: ${simulated.answers.length} answers, ${simulated.crops.length} crops, ${labels.frames.length} frames to label, ${jobs.length} mask jobs`,
    );
  }
}

interface LooksFile {
  model: string;
  looks: Record<string, { values: number[]; coverage: number; confidence: number }>;
}

function looksOf(file: LooksFile): Map<string, Look> {
  return new Map(
    Object.entries(file.looks).map(([key, look]) => [key, { model: file.model, ...look }]),
  );
}

async function score(dir: string) {
  const loaded: { clip: Clip; labels: ClipLabels; looks: Map<string, LooksFile> }[] = [];
  const embedders = new Set<string>();
  for (const clip of await clips(dir)) {
    const labels = parseLabels(await json(path.join(clip.folder, FILES.labels)));
    const looks = new Map<string, LooksFile>();
    for (const file of readdirSync(clip.folder).filter((name) => /^looks-.+\.json$/.test(name))) {
      const where = path.join(clip.folder, file);
      const content = looksFile(await json(where), where);
      looks.set(content.model, content);
      embedders.add(content.model);
    }
    loaded.push({ clip, labels, looks });
  }
  const simulated = await Promise.all(loaded.map(({ clip }) => simulate(clip.lines, clip.size)));
  const lines: string[] = ['## Locate’s objects, offline evaluation', ''];
  const scores = [...embedders].sort().map((embedder) => {
    const of: ClipLooks[] = loaded.map(({ labels, looks }, index) => ({
      labels,
      simulated: simulated[index] as Awaited<ReturnType<typeof simulate>>,
      looks: looksOf(looks.get(embedder) ?? { model: embedder, looks: {} }),
    }));
    return { embedder, of, score: scoreEmbedder(embedder, of) };
  });
  lines.push(...embeddersMarkdown(scores.map(({ score: one }) => one)), '');
  const ious: number[] = [];
  for (const { clip } of loaded) {
    ious.push(...iousOf(await json(path.join(clip.folder, FILES.masks))));
  }
  lines.push(...masksMarkdown(ious), '');
  const service = scores.find(({ embedder }) => embedder === SERVICE_EMBEDDER);
  const cats = service ? enrol(service.of).cats : [];
  const rows = await Promise.all(
    loaded.map(async ({ clip, labels, looks }, index) => {
      const file = looks.get(SERVICE_EMBEDDER);
      const named = file
        ? await simulate(clip.lines, clip.size, { looks: looksOf(file), cats })
        : null;
      return acceptance(labels, simulated[index] as Awaited<ReturnType<typeof simulate>>, named);
    }),
  );
  lines.push(...acceptanceMarkdown(rows));
  console.log(lines.join('\n'));
}

export async function main(argv: readonly string[]) {
  const [command, dir = EVAL_DIR] = argv;
  if (command === 'plan') return plan(dir);
  if (command === 'score') return score(dir);
  console.log(USAGE);
  process.exitCode = command ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
