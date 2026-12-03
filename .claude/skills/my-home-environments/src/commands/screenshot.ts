import path from 'node:path';
import { last, has, parseOptions } from '../args';
import { ensurePlaywright, type PlaywrightDeps } from '../browser/playwright';
import { actionsOf, SCREENSHOT_OPTIONS, stamp, viewportOf } from '../browser/screenshot';
import { type ClientDeps, processDeps } from '../client/site';
import { heavy, spawnInherit } from '../client/tool';
import { parseEnvironment } from '../environment';
import { type Command, UsageError } from '../exit';
import { siteTokenEnv } from './with-site-token';

const USAGE = `screenshot.sh <staging|production> [--path /?home=...] [--out file.png] [--viewport WxH] [--touch]
              [--canvas] [--click <playwright selector>]... [--drag DX,DY]... [--pad DX,DY,AMOUNT]... [--key KEY,AMOUNT]...
screenshot.sh --check

Screenshots the 3D viewer in headless Chromium (Playwright, kept outside the repository in
MY_HOME_PLAYWRIGHT_DIR, default \${XDG_CACHE_HOME:-$HOME/.cache}/my-home-environments/playwright; browsers in
~/.cache/ms-playwright). Waits for the loading screen to go and the 3D view to settle (off the viewer: for
every image in view and every catalogue thumbnail in view), then prints the final host, status, title and
console/page errors. Default --out: \${TMPDIR:-/tmp}/my-home-<env>-<time>.png.
--click and --drag run in the given order after that, each followed by the same wait: --click clicks a
Playwright selector (e.g. 'label:has-text("Souterrain")'), --drag drags DX,DY pixels from the canvas centre
(orbits the camera). For walk mode (--path '/?walk=first' or '/?walk=third'): --pad holds the movement pad
deflected by DX,DY pixels (up to 44; up is negative DY and walks forward, left turns left) and --key holds a
key (w, a, s, d, q, e, ArrowUp, ...), each until the figure has walked or turned AMOUNT (3m, 1.5m, 90deg),
then waits for it to stand still: the same pose on every machine.
--touch emulates a phone (touch screen, coarse pointer); the phone layout also shows without it at phone
sizes such as 390x844 or 844x390. Open a panel with --path '/?panel=furniture&sheet=full' (docs/mobile.md).
--canvas shoots only the 3D canvas: every other element is hidden and the shot is clipped to the canvas, so UI
text (photo count, room names, panels) is left out; after a --drag page time is paused and advanced by a fixed
amount, so the shot does not depend on the frame rate. visual-diff.sh uses it.
--click-if-present skips a selector that is not visible, for controls introduced after an older deploy.
The site token is attached only to requests for the environment's own host and is never printed.
Exits with the code of the browser program, 1 when it could not start, 2 on usage errors.`;

export const SCRIPTS = path.resolve(import.meta.dirname, '../../scripts');

export interface BrowserDeps extends PlaywrightDeps {
  readonly client: () => ClientDeps;
  readonly now: () => Date;
}

export function processBrowserDeps(): BrowserDeps {
  return {
    spawn: spawnInherit,
    warn: (message) => process.stderr.write(`${message}\n`),
    env: process.env,
    client: processDeps,
    now: () => new Date(),
  };
}

export function screenshot(deps: () => BrowserDeps = processBrowserDeps): Command {
  return {
    name: 'screenshot.sh',
    usage: USAGE,
    async main(args) {
      const browser = deps();
      if (args[0] === '--check') {
        if (args.length > 1) throw new UsageError('--check takes nothing else');
        const dir = await ensurePlaywright(browser);
        const env = { ...browser.env, MY_HOME_PLAYWRIGHT_DIR: dir };
        const [program = 'node', ...rest] = heavy(
          ['node', path.join(SCRIPTS, 'screenshot.mjs'), '--check'],
          env,
        );
        return { code: await browser.spawn(program, rest, env) };
      }
      const [envArg, ...rest] = args;
      const site = parseEnvironment(envArg, ['staging', 'production', 'preview'], browser.env);
      const options = parseOptions(rest, SCREENSHOT_OPTIONS);
      if (options.positionals.length)
        throw new UsageError(`unexpected '${options.positionals[0]}'`);
      const actions = actionsOf(options);
      const { width, height } = viewportOf(last(options, 'viewport') ?? '1440x900');
      const target = last(options, 'path') ?? '/';
      const out = path.resolve(
        last(options, 'out') ??
          path.join(
            browser.env.TMPDIR || '/tmp',
            `my-home-${site.env}-${stamp(browser.now())}.png`,
          ),
      );
      const dir = await ensurePlaywright(browser);
      const env = await siteTokenEnv(site, browser.client(), {
        ...browser.env,
        MY_HOME_PLAYWRIGHT_DIR: dir,
      });
      const [program = 'node', ...programArgs] = heavy(
        [
          'node',
          path.join(SCRIPTS, 'screenshot.mjs'),
          out,
          target.startsWith('/') ? target : `/${target}`,
          String(width),
          String(height),
          JSON.stringify(actions),
          has(options, 'touch') ? 'touch' : '',
          has(options, 'canvas') ? 'canvas' : '',
        ],
        env,
      );
      return { code: await browser.spawn(program, programArgs, env) };
    },
  };
}
