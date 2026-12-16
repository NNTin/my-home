import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { z } from 'zod';
import { fetchModels } from '../models/fetch.mjs';
import { PINNED } from '../models/pinned.mjs';
import { unit, type Embedder } from '../src/appearance';
import { loadModels } from '../src/models';
import { coverage, masked, pictureOf, type Picture } from '../src/picture';
import { mediapipe, megadescriptor, type Closable } from './embedders';
import { cropJpeg, frameAt } from './frames';
import { maskIou } from './iou';
import { EVAL_PINNED, MEGADESCRIPTOR } from './pinned';

const EVAL_DIR = path.join(homedir(), 'my-home-locate', 'eval');
const THREADS = 2;

export const USAGE = `pnpm --filter @my-home/masks eval <command> [<eval dir>]
The model side of Locate's offline evaluation (docs/design/object-tracking.md § Evaluation); run each
command through ao-heavy. The eval dir (default ${EVAL_DIR}) is the one \`pnpm locate:eval plan\` filled.
models  fetches the service's models and MediaPipe's embedders into <eval dir>/models, and says how to
        export MegaDescriptor when it is missing
sheet   draws the detector's numbered boxes on every frame to label: <clip>/sheet/<ms>.png
looks   the mask and the vector of every crop the phone would have cut, with every embedder:
        <clip>/looks-<embedder>.json
masks   the service's mask of every labelled cat against EdgeTAM's from the labelled box on the
        whole frame: <clip>/masks.json
all     looks and masks`;

const shares = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const CropsFile = z.object({
  crops: z.array(z.object({ key: z.string(), ms: z.number(), crop: shares, box: shares })),
});
const LabelsFile = z.object({
  frames: z.array(
    z.object({
      ms: z.number(),
      boxes: z.array(z.object({ kind: z.string(), box: shares, cat: z.string().nullable() })),
    }),
  ),
});
const JobsFile = z.object({
  jobs: z.array(z.object({ ms: z.number(), labelled: shares, crop: shares, box: shares })),
});

const read = async <T>(file: string, schema: z.ZodType<T>): Promise<T> =>
  schema.parse(JSON.parse(await readFile(file, 'utf8')));
const write = (file: string, value: unknown) => writeFile(file, `${JSON.stringify(value)}\n`);
const clipsIn = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(dir, entry.name, 'crops.json')))
    .map((entry) => path.join(dir, entry.name));

async function models(dir: string) {
  const folder = path.join(dir, 'models');
  const fetched = await fetchModels(folder, { pinned: [...PINNED, ...EVAL_PINNED] });
  console.log(
    `models in ${folder}: ${fetched.length ? `fetched ${fetched.join(', ')}` : 'all there'}`,
  );
  if (existsSync(path.join(folder, MEGADESCRIPTOR))) return;
  const python = path.join(folder, 'venv', 'bin', 'python');
  console.log(
    [
      'MegaDescriptor is missing: export it once (about 1 GB of Python packages, beside the models)',
      `  python3 -m venv --without-pip ${folder}/venv`,
      `  curl -sfL -o /tmp/get-pip.py https://bootstrap.pypa.io/get-pip.py && ${python} /tmp/get-pip.py`,
      `  ao-heavy ${python} -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision`,
      `  ao-heavy ${python} -m pip install timm onnx onnxscript`,
      `  ao-heavy ${python} apps/masks/eval/megadescriptor.py ${path.join(folder, MEGADESCRIPTOR)}`,
    ].join('\n'),
  );
}

async function sheet(clip: string) {
  const labels = await read(path.join(clip, 'labels.json'), LabelsFile);
  const out = path.join(clip, 'sheet');
  await mkdir(out, { recursive: true });
  for (const { ms, boxes } of labels.frames) {
    const picture = await frameAt(path.join(clip, 'video.webm'), ms);
    const { width, height } = picture;
    const marks = boxes
      .map(({ kind, box: [x, y, w, h] }, index) => {
        const colour = kind === 'cat' ? '#ffcc00' : '#33ccff';
        return `<rect x="${x * width}" y="${y * height}" width="${w * width}" height="${h * height}" fill="none" stroke="${colour}" stroke-width="2"/><text x="${x * width + 3}" y="${y * height + 16}" fill="${colour}" font-size="16" font-family="sans-serif">${index}</text>`;
      })
      .join('');
    const svg = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${marks}</svg>`,
    );
    await sharp(picture.rgb, { raw: { width, height, channels: 3 } })
      .composite([{ input: svg }])
      .png()
      .toFile(path.join(out, `${String(Math.round(ms)).padStart(7, '0')}.png`));
  }
  console.log(`${path.basename(clip)}: ${labels.frames.length} frames in ${out}`);
}

async function embedders(folder: string): Promise<Closable[]> {
  const made: Closable[] = [];
  const { embedder } = await loadModels(folder, THREADS);
  made.push({ ...embedder, close: async () => {} });
  const mega = path.join(folder, MEGADESCRIPTOR);
  if (existsSync(mega)) made.push(await megadescriptor(mega, THREADS));
  else console.log('MegaDescriptor is missing: run `eval models` for how to export it');
  for (const { file, name } of EVAL_PINNED.map((one) => ({ file: one.file, name: one.name })))
    made.push(await mediapipe(path.join(folder, file), name));
  return made;
}

async function looks(clip: string, folder: string) {
  const { crops } = await read(path.join(clip, 'crops.json'), CropsFile);
  const { masker } = await loadModels(folder, THREADS);
  const all = await embedders(folder);
  let skipped = 0;
  const kept = new Map<
    string,
    Record<string, { values: number[]; coverage: number; confidence: number }>
  >();
  try {
    for (const { key, ms, crop, box } of crops) {
      const picture = await pictureOf(
        await cropJpeg(await frameAt(path.join(clip, 'video.webm'), ms), crop),
      ).catch(() => null);
      if (!picture) {
        skipped++;
        continue;
      }
      const mask = await masker.mask(picture, box);
      const covered = coverage(mask);
      const seen: Picture = covered > 0 ? masked(picture, mask) : picture;
      for (const embedder of all as Embedder[]) {
        const values = unit(await embedder.embed(seen));
        const looksOf = kept.get(embedder.name) ?? {};
        looksOf[key] = { values, coverage: covered, confidence: mask.confidence };
        kept.set(embedder.name, looksOf);
      }
    }
  } finally {
    for (const embedder of all) await embedder.close();
  }
  for (const [model, looksOf] of kept)
    await write(path.join(clip, `looks-${model}.json`), { model, looks: looksOf });
  console.log(
    `${path.basename(clip)}: ${crops.length} crops (${skipped} outside the service's sizes), ${kept.size} embedders`,
  );
}

async function masksOf(clip: string, folder: string) {
  const { jobs } = await read(path.join(clip, 'mask-jobs.json'), JobsFile);
  const { masker } = await loadModels(folder, THREADS);
  const ious: { ms: number; iou: number }[] = [];
  for (const job of jobs) {
    const frame = await frameAt(path.join(clip, 'video.webm'), job.ms);
    const reference = await masker.mask(frame, job.labelled);
    const cropped = await pictureOf(await cropJpeg(frame, job.crop)).catch(() => null);
    if (!cropped) continue;
    const service = await masker.mask(cropped, job.box);
    ious.push({
      ms: job.ms,
      iou: Math.round(maskIou(frame, reference, service, job.crop) * 1000) / 1000,
    });
  }
  await write(path.join(clip, 'masks.json'), { ious });
  console.log(`${path.basename(clip)}: ${ious.length} masks compared`);
}

export async function main(argv: readonly string[]) {
  const [command, dir = EVAL_DIR] = argv;
  const folder = path.join(dir, 'models');
  if (command === 'models') return models(dir);
  if (command === 'sheet') for (const clip of clipsIn(dir)) await sheet(clip);
  else if (command === 'looks') for (const clip of clipsIn(dir)) await looks(clip, folder);
  else if (command === 'masks') for (const clip of clipsIn(dir)) await masksOf(clip, folder);
  else if (command === 'all')
    for (const clip of clipsIn(dir)) {
      await looks(clip, folder);
      await masksOf(clip, folder);
    }
  else {
    console.log(USAGE);
    process.exitCode = command ? 1 : 0;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
