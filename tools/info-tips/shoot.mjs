import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import {
  LAUNCH_ARGS,
  petsAtRest,
  playwright,
  siteScript,
} from '../../.claude/skills/my-home-environments/scripts/browser.mjs';
import {
  SCENE,
  waitForViewerSurface,
} from '../../.claude/skills/my-home-environments/scripts/scene.mjs';
import { TIMEOUT } from '../../.claude/skills/my-home-environments/scripts/timeouts.mjs';
import { settled } from '../../.claude/skills/my-home-environments/scripts/waits.mjs';
import { checkImages, imageName, POSES_FILE, readPoses, SIDES } from './check.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
export { POSES_FILE };
export const GRAPHICS_KEY = 'my-home.graphics';
export const GRAPHICS_VERSION = 1;
const REDRAW_MS = 5000;

export const HIDE_HUD = `*, *::before, *::after { visibility: hidden !important; transition: none !important; }
${SCENE} { visibility: visible !important; }`;

export function parseArgs(argv) {
  const options = { out: '', jobs: 2, only: [] };
  for (let i = 0; i < argv.length; i++) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (flag === '--out' && value) options.out = path.resolve(value);
    else if (flag === '--jobs' && Number(value) >= 1) options.jobs = Math.min(2, Number(value));
    else if (flag === '--only' && value) options.only = value.split(',');
    else throw new Error(`${flag}: usage: shoot.mjs --out <folder> [--jobs 1|2] [--only a,b]`);
    i++;
  }
  if (!options.out) throw new Error('--out <folder> is missing');
  return options;
}

export function plan({ base, poses }, only = []) {
  const kept = only.length ? poses.filter((p) => only.includes(p.control)) : poses;
  const missing = only.filter((control) => !poses.some((p) => p.control === control));
  if (missing.length) throw new Error(`no pose for ${missing.join(', ')}`);
  const keys = [
    ...new Set(poses.flatMap((p) => SIDES.flatMap((s) => Object.keys(p[s].storage ?? {})))),
  ];
  const views = new Map();
  for (const pose of kept)
    for (const side of SIDES) {
      const { graphics = {}, storage = {} } = pose[side];
      const value = { ...base, ...graphics };
      const shot = {
        control: pose.control,
        side,
        file: imageName(pose.control, side),
        beautiful: value.quality === 'beautiful',
        storage: {
          [GRAPHICS_KEY]: JSON.stringify({ v: GRAPHICS_VERSION, value }),
          ...Object.fromEntries(keys.map((key) => [key, storage[key] ?? null])),
        },
      };
      const shots = views.get(pose.view) ?? [];
      shots.push(shot);
      views.set(pose.view, shots);
    }
  return [...views].map(([view, shots]) => ({ view, shots }));
}

function seedStorage(storage) {
  if (sessionStorage.getItem('info-tips')) return;
  sessionStorage.setItem('info-tips', 'seeded');
  for (const [key, value] of Object.entries(storage))
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
}

function applyStorage([storage, redrawMs]) {
  return new Promise((resolve) => {
    const root = document.documentElement;
    let timer;
    const observer = new MutationObserver(() => {
      if (root.getAttribute('data-app-view') !== 'moving') return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(true);
    });
    observer.observe(root, { attributes: true, attributeFilter: ['data-app-view'] });
    timer = setTimeout(() => {
      observer.disconnect();
      resolve(false);
    }, redrawMs);
    for (const [key, value] of Object.entries(storage)) {
      if (localStorage.getItem(key) === value) continue;
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      window.dispatchEvent(new StorageEvent('storage', { key }));
    }
  });
}

export const BLANK_SPREAD = 0.03;

export function brightness({ channels }) {
  const rgb = channels.slice(0, 3);
  const mean = rgb.reduce((sum, c) => sum + c.mean, 0) / rgb.length / 255;
  const spread = rgb.reduce((sum, c) => sum + c.stdev, 0) / rgb.length / 255;
  return {
    mean,
    spread,
    blank: spread < BLANK_SPREAD,
    text: `mean ${mean.toFixed(3)}, spread ${spread.toFixed(3)}`,
  };
}

export const SAID_SHOWN = 3;

export function pageSaid(messages) {
  const distinct = [...new Set(messages)];
  if (!distinct.length) return '';
  const shown = distinct.slice(-SAID_SHOWN).join(' | ');
  const more = distinct.length > SAID_SHOWN ? ` (and ${distinct.length - SAID_SHOWN} more)` : '';
  return `; the page said: ${shown}${more}`;
}

async function opened(page, url) {
  await page.goto(url, { waitUntil: 'load', timeout: TIMEOUT.PAGE });
  await waitForViewerSurface(page);
  await page.addStyleTag({ content: HIDE_HUD });
}

async function shootView(browser, origin, poses, { view, shots }, out, failed) {
  const context = await browser.newContext({
    viewport: poses.viewport,
    deviceScaleFactor: 1,
    locale: 'en-GB',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
  });
  try {
    await context.addInitScript({ content: siteScript(petsAtRest) });
    await context.addInitScript(seedStorage, shots[0].storage);
    const page = await context.newPage();
    const said = [];
    page.on('pageerror', (error) => console.log(`  page error in ${view}: ${error.message}`));
    page.on('console', (message) => {
      if (['error', 'warning'].includes(message.type())) said.push(message.text());
    });
    await page.clock.setFixedTime(new Date(poses.day));
    try {
      await opened(page, new URL(view, origin).href);
    } catch (error) {
      for (const shot of shots)
        failed.push(`${shot.file}: ${view} did not open: ${error.message.split('\n')[0]}`);
      return;
    }
    let shown = JSON.stringify(shots[0].storage);
    for (const shot of shots) {
      const begun = Date.now();
      said.length = 0;
      try {
        const same = JSON.stringify(shot.storage) === shown;
        const redrawn = same || (await page.evaluate(applyStorage, [shot.storage, REDRAW_MS]));
        if (!redrawn) await opened(page, page.url());
        shown = JSON.stringify(shot.storage);
        await settled(page, { tier: shot.beautiful ? 'beautiful' : undefined });
        const png = await page.screenshot({ caret: 'hide', timeout: TIMEOUT.SHOT });
        const { width, height, quality } = poses.image;
        await sharp(png)
          .resize(width, height, { fit: 'cover' })
          .webp({ quality })
          .toFile(path.join(out, shot.file));
        const how = redrawn ? 'in place' : 'after a reload';
        const seconds = ((Date.now() - begun) / 1000).toFixed(1);
        const seen = brightness(await sharp(png).stats());
        console.log(`${shot.file}: ${how}, ${seconds} s, ${seen.text}`);
        if (seen.blank)
          failed.push(
            `${shot.file}: a blank picture (${seen.text}): nothing of the view drew${pageSaid(said)}`,
          );
      } catch (error) {
        failed.push(`${shot.file}: ${error.message.split('\n')[0]}`);
        console.log(`${shot.file}: failed after ${((Date.now() - begun) / 1000).toFixed(1)} s`);
        console.log(error.message);
        shown = '';
      }
    }
  } finally {
    await context.close();
  }
}

function started(command, args, options) {
  const child = spawn(command, args, { stdio: ['ignore', 'inherit', 'inherit'], ...options });
  child.on('exit', (code, signal) => {
    if (!child.stopping) console.error(`${command} ${args[0]} ended early: ${code ?? signal}`);
  });
  return child;
}

async function answering(url, child) {
  const until = Date.now() + TIMEOUT.PAGE;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`${url}: its server ended`);
    const ok = await fetch(url).then(
      (response) => response.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${url} did not answer within ${TIMEOUT.PAGE / 1000} s`);
}

async function serve() {
  const data = mkdtempSync(path.join(tmpdir(), 'info-tips-db-'));
  const env = { ...process.env, PGLITE_DIR: data, LOG_LEVEL: 'warn', HOME_FILES: 'home.json' };
  for (const step of ['migrate.js', 'release.js']) {
    const run = spawnSync(process.execPath, [path.join(REPO, 'apps/api/dist', step)], {
      env,
      stdio: 'inherit',
    });
    if (run.status !== 0) throw new Error(`apps/api/dist/${step} failed: ${run.status}`);
  }
  const api = started(process.execPath, [path.join(REPO, 'apps/api/dist/server.js')], {
    env: {
      ...env,
      HOST: '127.0.0.1',
      PORT: '3917',
      MIGRATE_ON_START: 'false',
      SEED_ON_START: 'false',
    },
  });
  const web = started(
    path.join(REPO, 'apps/web/node_modules/.bin/vite'),
    ['preview', '--host', '127.0.0.1', '--port', '4917', '--strictPort'],
    { cwd: path.join(REPO, 'apps/web'), env: { ...process.env, API_URL: 'http://127.0.0.1:3917' } },
  );
  const stop = () => {
    for (const child of [api, web]) {
      child.stopping = true;
      child.kill();
    }
    rmSync(data, { recursive: true, force: true });
  };
  try {
    await answering('http://127.0.0.1:3917/api/health', api);
    await answering('http://127.0.0.1:4917/', web);
  } catch (error) {
    stop();
    throw error;
  }
  return { origin: 'http://127.0.0.1:4917', stop };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const poses = readPoses();
  const views = plan(poses, options.only);
  rmSync(options.out, { recursive: true, force: true });
  mkdirSync(options.out, { recursive: true });
  const { origin, stop } = await serve();
  const { chromium } = playwright();
  const browsers = [];
  try {
    const queue = [...views];
    const failed = [];
    const worker = async () => {
      const browser = await chromium.launch({ args: LAUNCH_ARGS });
      browsers.push(browser);
      for (let next = queue.shift(); next; next = queue.shift())
        await shootView(browser, origin, poses, next, options.out, failed);
    };
    const begun = Date.now();
    await Promise.all(Array.from({ length: Math.min(options.jobs, views.length) }, worker));
    console.log(`${views.length} views shot in ${Math.round((Date.now() - begun) / 1000)} s`);
    for (const problem of failed) console.error(`info-tips: ${problem}`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await Promise.all(browsers.map((browser) => browser.close().catch(() => {})));
    stop();
  }
  if (options.only.length) return;
  const problems = checkImages(options.out, poses);
  for (const problem of problems) console.error(`info-tips: ${problem}`);
  if (problems.length) process.exitCode = 1;
  else console.log(`info-tips: ${poses.poses.length * 2} images in ${options.out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`info-tips: ${error.stack ?? error}`);
    process.exit(1);
  });
}
