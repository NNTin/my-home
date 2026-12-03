import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { capture, runTool, type Tool } from '../../../my-home-environments/src/client/tool';
import { CheckError, type Command, UsageError } from '../../../my-home-environments/src/exit';
import { REACH, smallSize, type Structure, structureOf } from '../checks';

const USAGE = `structure-check.sh <source-image> <result-image>

Did a cleanup keep the room where it is? Compares the edge maps of a photo and of the image generated from it,
both scaled to the same small size: the share of the result's edges that lie on or next to an edge of the
photo, above what chance alone would give. Removing things lowers nothing; drawing walls, openings or furniture
where the photo has none does.

Prints one line: structure <score> minimum <minimum> (<share> of the result's edges on the photo's, chance <share>).
Exit codes: 0 the structure is kept; 4 it moved, or the result has no edges at all; 1 an error; 2 usage.
MY_HOME_AI_IMAGES_STRUCTURE_MIN sets the minimum (default 0.6).`;

export interface ImageDeps {
  readonly tool: Tool;
  readonly env: NodeJS.ProcessEnv;
}

export function processImageDeps(): ImageDeps {
  return { tool: runTool, env: process.env };
}

async function run(deps: ImageDeps, command: string, args: readonly string[]): Promise<string> {
  const result = await capture(deps.tool, command, args);
  if ('missing' in result) throw new CheckError(`missing dependency: ${result.missing}`);
  if (result.code !== 0) throw new CheckError(`${command} failed (exit ${result.code})`);
  return result.stdout.trim();
}

export async function sizeOf(
  deps: ImageDeps,
  image: string,
): Promise<{ width: number; height: number }> {
  const text = await run(deps, deps.env.MY_HOME_IDENTIFY || 'identify', [
    '-format',
    '%w %h',
    image,
  ]);
  const match = /^([1-9][0-9]*) ([1-9][0-9]*)/.exec(text);
  if (!match) throw new CheckError(`cannot read the size of ${image}`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

export async function checkStructure(
  deps: ImageDeps,
  source: string,
  result: string,
): Promise<Structure> {
  if (!existsSync(source) || !existsSync(result)) throw new CheckError('both images must exist');
  const convert = deps.env.MY_HOME_CONVERT || 'convert';
  const minimum = Number(deps.env.MY_HOME_AI_IMAGES_STRUCTURE_MIN || 0.6);
  const work = await mkdtemp(path.join(deps.env.TMPDIR || tmpdir(), 'my-home-structure.'));
  try {
    const { width, height } = await sizeOf(deps, result);
    const size = smallSize(width, height);
    const edges = (input: string, output: string) =>
      run(deps, convert, [
        input,
        '-auto-orient',
        '-colorspace',
        'Gray',
        '-resize',
        `${size}!`,
        '-blur',
        '0x1.2',
        '-canny',
        '0x1+10%+30%',
        output,
      ]);
    const mean = async (...args: string[]) =>
      Number(await run(deps, convert, [...args, '-format', '%[fx:mean]', 'info:']));
    const [sourceEdges, resultEdges, near] = ['source.png', 'result.png', 'near.png'].map((name) =>
      path.join(work, name),
    ) as [string, string, string];
    await edges(source, sourceEdges);
    await edges(result, resultEdges);
    await run(deps, convert, [sourceEdges, '-morphology', 'Dilate', `Disk:${REACH}`, near]);
    const means = {
      chance: await mean(near),
      drawn: await mean(resultEdges),
      kept: await mean(resultEdges, near, '-compose', 'Multiply', '-composite'),
    };
    if (Object.values(means).some((value) => Number.isNaN(value)))
      throw new CheckError('ImageMagick gave no mean');
    return structureOf(means, minimum);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

export function structureCheck(deps: () => ImageDeps = processImageDeps): Command {
  return {
    name: 'structure-check.sh',
    usage: USAGE,
    async main(args, io) {
      const [source, result, ...rest] = args;
      if (!source || !result || rest.length)
        throw new UsageError('a source image and a result image are needed');
      const verdict = await checkStructure(deps(), source, result);
      io.out(`${verdict.line}\n`);
      return verdict.kept ? 'ok' : 'broken';
    },
  };
}
