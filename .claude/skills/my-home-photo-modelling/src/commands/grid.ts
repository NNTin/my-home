import { existsSync } from 'node:fs';
import { last, parseOptions } from '../../../my-home-environments/src/args';
import { capture, runTool, type Tool } from '../../../my-home-environments/src/client/tool';
import { CheckError, type Command, UsageError } from '../../../my-home-environments/src/exit';
import { cropOf, gridArgs, positive } from '../grid';

const USAGE = `grid.sh <in-image> <out.png> [--step PX] [--crop WxH+X+Y] [--zoom PERCENT]

Draws a labelled pixel grid over a photo so coordinates can be read off it: a line every --step pixels
(default 100; yellow, every 5th red) and labels "x,y" in ORIGINAL image pixels (also inside a crop), so the
numbers can go straight into measure.py. --crop cuts a region first (full resolution) and --zoom enlarges it
for small details (hinges, handles, unit joints). Needs ImageMagick (convert); MY_HOME_CONVERT overrides it.
Exits 0 written, 1 when it could not be drawn, 2 on usage errors.`;

export interface GridDeps {
  readonly tool: Tool;
  readonly env: NodeJS.ProcessEnv;
}

export function processGridDeps(): GridDeps {
  return { tool: runTool, env: process.env };
}

const DEFAULT_FONT = '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf';

async function fontOf(deps: GridDeps): Promise<string | null> {
  let font = deps.env.MY_HOME_GRID_FONT ?? '';
  if (!font) {
    const matched = await capture(deps.tool, 'fc-match', ['-f', '%{file}', 'Liberation Sans:bold']);
    font = 'stdout' in matched && matched.code === 0 ? matched.stdout : '';
  }
  if (!font || !existsSync(font)) font = DEFAULT_FONT;
  return existsSync(font) ? font : null;
}

export interface GridRequest {
  readonly input: string;
  readonly output: string;
  readonly step: number;
  readonly zoom: number;
  readonly crop: string | null;
}

export async function drawGrid(deps: GridDeps, request: GridRequest): Promise<void> {
  if (!existsSync(request.input)) throw new CheckError(`no such image: ${request.input}`);
  const convert = deps.env.MY_HOME_CONVERT || 'convert';
  let size: { width: number; height: number; originX: number; originY: number };
  if (request.crop) {
    const crop = cropOf(request.crop);
    size = { width: crop.w, height: crop.h, originX: crop.x, originY: crop.y };
  } else {
    const read = await capture(deps.tool, deps.env.MY_HOME_IDENTIFY || 'identify', [
      '-format',
      '%w %h',
      request.input,
    ]);
    const match =
      'stdout' in read && read.code === 0 ? /^(\d+) (\d+)/.exec(read.stdout.trim()) : null;
    if (!match) throw new CheckError(`cannot read the image size of ${request.input}`);
    size = { width: Number(match[1]), height: Number(match[2]), originX: 0, originY: 0 };
  }
  const args = gridArgs({ ...request, ...size, font: await fontOf(deps) });
  const drawn = await capture(deps.tool, convert, args);
  if ('missing' in drawn) throw new CheckError(`missing dependency: ${convert} (ImageMagick)`);
  if (drawn.code !== 0) throw new CheckError(`${convert} failed (exit ${drawn.code})`);
}

export function grid(deps: () => GridDeps = processGridDeps): Command {
  return {
    name: 'grid.sh',
    usage: USAGE,
    async main(args, io) {
      const [input, output, ...rest] = args;
      if (!input || !output) throw new UsageError('an image and an output are needed');
      const options = parseOptions(rest, { step: 'value', crop: 'value', zoom: 'value' });
      if (options.positionals.length)
        throw new UsageError(`unexpected '${options.positionals[0]}'`);
      const crop = last(options, 'crop') ?? null;
      if (crop) cropOf(crop);
      await drawGrid(deps(), {
        input,
        output,
        step: positive('--step', last(options, 'step') ?? '100', ''),
        zoom: positive('--zoom', last(options, 'zoom') ?? '100', ' (percent)'),
        crop,
      });
      io.out(`${output}\n`);
      return 'ok';
    },
  };
}
