import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { last, parseOptions } from '../../../my-home-environments/src/args';
import { workspacePlaywright } from '../../../my-home-environments/src/browser/playwright';
import { type ClientDeps, processDeps } from '../../../my-home-environments/src/client/site';
import {
  heavy,
  onPath,
  type Spawn,
  spawnInherit,
} from '../../../my-home-environments/src/client/tool';
import { siteOf } from '../../../my-home-environments/src/commands/context';
import { siteTokenEnv } from '../../../my-home-environments/src/commands/with-site-token';
import { CheckError, type Command, UsageError } from '../../../my-home-environments/src/exit';
import { insideRepo } from './fetch';

const USAGE = `overlay-shots.sh <staging|production> [--out DIR] [--home ID] [--viewport WxH] [--opacity 0.1-1] [--minute 0-1439] [--graphics KEY=VALUE[,KEY=VALUE]] [--light LAYERS] <photo-id>...

"View from here" for each photo, shot twice in headless Chromium: the model alone (<id8>-model.png) and with
the photo laid over it (<id8>-overlay.png, default opacity 0.5). Read-only. --minute fixes the sun at that minute of
the day (the graphics setting "fixed sun"), so two shots of a pose have the same light; without it the sun is live.
--graphics sets graphics settings for the shot over the device's preset (indirectLight=studio, reflections=box,
lamps=12), so a change's share of a picture can be shot on the same commit. --light keeps only the baked layers
named (ambient,lamps,sky, or none: the page's ?light=), so each layer can be shot alone. Default viewport 1440x1080: below
about 900 px wide the phone layout's sheet covers half the view. The shots go to --out (default: a new
mktemp -d; never the repository) and contain the photo, so delete them when done like the photos themselves.
Uses the skills package's Playwright (pnpm install --filter @my-home/skills...; screenshot.sh --check installs
Chromium) and runs in ao-heavy.
Exits with the code of the browser program, 1 when it could not start, 2 on usage errors.`;

export const PROGRAM = path.resolve(import.meta.dirname, '../../scripts/overlay-shots.mjs');

export function viewportOf(text: string): { width: number; height: number } {
  const match = /^([0-9]+)x([0-9]+)$/.exec(text);
  if (!match) throw new UsageError('--viewport must look like 1440x1080');
  return { width: Number(match[1]), height: Number(match[2]) };
}

export function opacityOf(text: string): string {
  if (!/^(0\.[1-9][0-9]*|1(\.0+)?)$/.test(text))
    throw new UsageError('--opacity must be between 0.1 and 1');
  return text;
}

export function minuteOf(text: string): string {
  if (!/^[0-9]{1,4}$/.test(text) || Number(text) > 1439)
    throw new UsageError('--minute must be a minute of the day, 0 to 1439');
  return String(Number(text));
}

export function graphicsOf(text: string): Record<string, string | number | boolean> {
  const settings: Record<string, string | number | boolean> = {};
  for (const pair of text.split(',')) {
    const match = /^([a-zA-Z]+)=([\w.-]+)$/.exec(pair);
    if (!match) throw new UsageError('--graphics must look like indirectLight=studio,lamps=12');
    const [, key = '', value = ''] = match;
    settings[key] =
      value === 'true'
        ? true
        : value === 'false'
          ? false
          : /^-?[0-9]+(\.[0-9]+)?$/.test(value)
            ? Number(value)
            : value;
  }
  return settings;
}

export function lightOf(text: string): string {
  if (!/^(none|(ambient|lamps|sky)(,(ambient|lamps|sky))*)$/.test(text))
    throw new UsageError('--light must be none or a list of ambient, lamps and sky');
  return text;
}

export interface OverlayDeps {
  readonly client: () => ClientDeps;
  readonly spawn: Spawn;
  readonly env: NodeJS.ProcessEnv;
  readonly playwright: () => string | null;
}

export function processOverlayDeps(): OverlayDeps {
  return {
    client: processDeps,
    spawn: spawnInherit,
    env: process.env,
    playwright: workspacePlaywright,
  };
}

export function overlayShots(deps: () => OverlayDeps = processOverlayDeps): Command {
  return {
    name: 'overlay-shots.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, ...rest] = args;
      if (envArg === undefined) throw new UsageError('an environment is needed');
      const site = siteOf(envArg);
      const options = parseOptions(rest, {
        out: 'value',
        home: 'value',
        viewport: 'value',
        opacity: 'value',
        minute: 'value',
        graphics: 'value',
        light: 'value',
      });
      const ids = options.positionals;
      if (!ids.length) throw new UsageError('give at least one photo id');
      const { width, height } = viewportOf(last(options, 'viewport') ?? '1440x1080');
      const opacity = opacityOf(last(options, 'opacity') ?? '0.5');
      const minuteArg = last(options, 'minute');
      const minute = minuteArg === undefined ? undefined : minuteOf(minuteArg);
      const graphicsArg = last(options, 'graphics');
      const graphics = graphicsArg === undefined ? undefined : graphicsOf(graphicsArg);
      const lightArg = last(options, 'light');
      const light = lightArg === undefined ? undefined : lightOf(lightArg);
      const run = deps();
      if (!run.playwright()) {
        throw new CheckError(
          'Playwright is not installed: run pnpm install --filter @my-home/skills... in the repository, then screenshot.sh --check',
        );
      }
      if (!onPath('node', run.env)) throw new CheckError('missing dependency: node');
      const outArg = last(options, 'out');
      let out: string;
      if (outArg) {
        out = path.resolve(outArg);
        if (insideRepo(out))
          throw new UsageError(`refusing to write photo overlays into the repository (${out})`);
        await mkdir(out, { recursive: true });
      } else {
        out = await mkdtemp(path.join(run.env.TMPDIR || tmpdir(), 'my-home-overlay.'));
      }
      const env = {
        ...(await siteTokenEnv(site, run.client(), run.env)),
        ...(minute === undefined ? {} : { SUN_MINUTE: minute }),
        ...(graphics === undefined ? {} : { GRAPHICS: JSON.stringify(graphics) }),
        ...(light === undefined ? {} : { LIGHT: light }),
      };
      const [program = 'node', ...programArgs] = heavy(
        [
          'node',
          PROGRAM,
          out,
          last(options, 'home') ?? 'home',
          String(width),
          String(height),
          opacity,
          ...ids,
        ],
        env,
      );
      const code = await run.spawn(program, programArgs, env);
      io.out(`shots in ${out} (they contain the photos: rm -rf ${out} when done)\n`);
      return { code };
    },
  };
}
