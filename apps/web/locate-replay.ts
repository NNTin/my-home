import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HomeModel } from '@my-home/shared';
import { locateMap } from './src/android-measure/locate/map';
import { DEFAULT_PARAMS, withOverrides } from './src/android-measure/locate/params';
import { readRecording } from './src/android-measure/locate/recording';
import { replayLocate, replayMarkdown } from './src/android-measure/locate/replay';

export const USAGE = `pnpm locate:replay <recording.zip> [--set name=value]… [--map current] [--free]
Replays the locating of a recording made on the measure page (docs/design/locate-recording.md).
--set     overrides a parameter, e.g. --set fixShare=0.3 --set scoring.full=0.2 --set fixWindow.reach=2.5
--map     current: match against data/homes/home.json instead of the map recorded with the session
--free    decide the attempt windows anew (every fixCollectMs) instead of replaying the recorded ones
Give the recording's absolute path (for example /tmp/my-home-locate-20261205-101500.zip).`;

export interface ReplayArgs {
  file: string;
  overrides: Record<string, number>;
  map: 'recorded' | 'current';
  free: boolean;
}

export function parseArgs(argv: readonly string[]): ReplayArgs {
  const overrides: Record<string, number> = {};
  let file: string | undefined;
  let map: ReplayArgs['map'] = 'recorded';
  let free = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--set') {
      const pair = argv[++i] ?? '';
      const at = pair.indexOf('=');
      const value = Number(pair.slice(at + 1));
      if (at <= 0 || !Number.isFinite(value))
        throw new Error(`--set needs name=number, not '${pair}'`);
      overrides[pair.slice(0, at)] = value;
    } else if (arg === '--map') {
      const which = argv[++i];
      if (which !== 'current' && which !== 'recorded')
        throw new Error('--map is current or recorded');
      map = which;
    } else if (arg === '--free') free = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else if (file === undefined) file = arg;
    else throw new Error(`one recording at a time, not also ${arg}`);
  }
  if (!file) throw new Error('which recording?');
  withOverrides(DEFAULT_PARAMS, overrides);
  return { file, overrides, map, free };
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const CURRENT_HOME = path.join(here, '../../data/homes/home.json');

export async function main(
  argv: readonly string[],
  read: (file: string) => Promise<Uint8Array> = (file) => readFile(file),
): Promise<string> {
  const args = parseArgs(argv);
  const recording = await readRecording(new Uint8Array(await read(args.file)));
  const map =
    args.map === 'current'
      ? locateMap(
          HomeModel.parse(JSON.parse(new TextDecoder().decode(await read(CURRENT_HOME)))),
          recording.header.start.figure.levelId,
          withOverrides({ ...DEFAULT_PARAMS, ...recording.header.params }, args.overrides)
            .scoredMinM,
        )
      : undefined;
  const result = replayLocate(recording, {
    overrides: args.overrides,
    free: args.free,
    ...(map && { map }),
  });
  return `${replayMarkdown(result)}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.length === 0) {
    process.stdout.write(`${USAGE}\n`);
  } else {
    main(argv).then(
      (text) => process.stdout.write(text),
      (error: unknown) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
      },
    );
  }
}
