import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Photo } from '@my-home/shared';
import { z } from 'zod';
import { parseAnswer } from '../../../my-home-environments/src/client/api';
import { capture } from '../../../my-home-environments/src/client/tool';
import {
  type Connect,
  connector,
  siteOf,
} from '../../../my-home-environments/src/commands/context';
import { photos } from '../../../my-home-environments/src/commands/photos';
import { REPO } from '../../../my-home-environments/src/commands/smoke';
import {
  CheckError,
  type Command,
  execute,
  type Io,
  UsageError,
} from '../../../my-home-environments/src/exit';
import { captureIo } from '../../../my-home-environments/src/io';
import { roundAway } from '../pose';
import { drawGrid, type GridDeps, processGridDeps } from './grid';

const USAGE = `fetch.sh <staging|production> [--dir DIR] [--home ID] [--grid] [--size PX] (<photo-id>... | -- <photos.sh list filters>)

Downloads photos with my-home-environments' photos.sh into a temp directory OUTSIDE the repository (default:
a new mktemp -d), converts each to a JPEG the image reader can open (<id>.jpg, long side --size, default 1600;
with --grid also <id>.grid.png at full resolution, see grid.sh), and prints one line per photo: id, captured
room, position, heading/pitch in degrees, the stored fovH and whether the heading was measured or set by hand.
With "--" the remaining arguments are photos.sh list filters (e.g. -- --near 11,-8,3 --level souterrain).
Never commit, upload or keep the files: delete the directory when done (it is printed last).
Exits 0 done, 1 when it could not be done, 2 on usage errors, 22 when the api answers HTTP >= 400.`;

const deg = (radians: number) => (radians * 180) / Math.PI;

export function photoRow(photo: Photo): string {
  return [
    photo.id.slice(0, 8),
    photo.capturedRoomName ?? photo.room?.name ?? '-',
    roundAway(photo.pose.position.x * 100) / 100,
    roundAway(photo.pose.position.z * 100) / 100,
    ((roundAway(deg(-photo.pose.yaw)) % 360) + 360) % 360,
    roundAway(deg(photo.pose.pitch)),
    roundAway(deg(photo.pose.fovH ?? 0)),
    photo.sensors?.source ?? 'unknown',
    `${photo.image.width}x${photo.image.height}`,
  ].join('\t');
}

export function insideRepo(dir: string, repo: string = REPO): boolean {
  const resolved = path.resolve(dir);
  return resolved === repo || resolved.startsWith(`${repo}/`);
}

export interface FetchDeps extends GridDeps {
  readonly connect: Connect;
}

export function processFetchDeps(): FetchDeps {
  return { ...processGridDeps(), connect: connector() };
}

async function photosCommand(deps: FetchDeps, args: string[], io: Io): Promise<string> {
  const inner = captureIo();
  const code = await execute(photos(deps.connect), args, { ...inner, err: io.err });
  if (code !== 0)
    throw new CheckError(`photos.sh ${args.slice(0, 2).join(' ')} failed (exit ${code})`);
  return inner.output();
}

export function fetchPhotos(deps: () => FetchDeps = processFetchDeps): Command {
  return {
    name: 'fetch.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, ...rest] = args;
      if (envArg === undefined) throw new UsageError('an environment is needed');
      const site = siteOf(envArg);
      const split = rest.indexOf('--');
      const own = split < 0 ? rest : rest.slice(0, split);
      const filters = split < 0 ? [] : rest.slice(split + 1);
      let dirArg: string | null = null;
      let home: string[] = [];
      let grid = false;
      let size = '1600';
      const ids: string[] = [];
      for (let i = 0; i < own.length; i++) {
        const arg = own[i] ?? '';
        const value = () => {
          const next = own[++i];
          if (next === undefined) throw new UsageError(`${arg} needs a value`);
          return next;
        };
        if (arg === '--dir') dirArg = value();
        else if (arg === '--home') home = ['--home', value()];
        else if (arg === '--grid') grid = true;
        else if (arg === '--size') size = value();
        else if (arg.startsWith('-')) throw new UsageError(`unknown option ${arg}`);
        else ids.push(arg);
      }
      if (!ids.length && !filters.length)
        throw new UsageError('give photo ids or -- <list filters>');
      if (!/^[1-9][0-9]*$/.test(size)) throw new UsageError('--size must be a positive integer');
      const run = deps();
      let dir: string;
      if (dirArg) {
        dir = path.resolve(dirArg);
        if (insideRepo(dir)) {
          throw new UsageError(
            `refusing to download photos into the repository (${dir}): use a temp directory`,
          );
        }
        await mkdir(dir, { recursive: true });
      } else {
        dir = await mkdtemp(path.join(run.env.TMPDIR || tmpdir(), 'my-home-photos.'));
      }
      if (filters.length) {
        const listed = parseAnswer(
          'photos.sh list',
          await photosCommand(run, [site.env, 'list', ...home, ...filters], io),
          z.array(z.object({ id: z.string() })),
        );
        ids.push(...listed.value.map((photo) => photo.id));
        if (!ids.length) throw new CheckError('no photo matches the filters');
      }
      await photosCommand(run, [site.env, 'download', ...home, '--dir', dir, ...ids], io);
      const convert = run.env.MY_HOME_CONVERT || 'convert';
      io.out('id\troom\tx\tz\theading\tpitch\tfovH\theading-source\tsize\n');
      for (const id of ids) {
        const meta = path.join(dir, `${id}.json`);
        const image = path.join(dir, `${id}.webp`);
        if (!existsSync(meta) || !existsSync(image))
          throw new CheckError(`download of ${id} is incomplete`);
        const converted = await capture(run.tool, convert, [
          image,
          '-resize',
          `${size}x${size}>`,
          '-quality',
          '85',
          path.join(dir, `${id}.jpg`),
        ]);
        if ('missing' in converted) throw new CheckError(`missing dependency: ${convert}`);
        if (converted.code !== 0)
          throw new CheckError(`${convert} failed on ${id} (exit ${converted.code})`);
        if (grid) {
          await drawGrid(run, {
            input: image,
            output: path.join(dir, `${id}.grid.png`),
            step: 100,
            zoom: 100,
            crop: null,
          });
        }
        io.out(`${photoRow(parseAnswer(meta, await readFile(meta, 'utf8'), Photo).value)}\n`);
      }
      io.out(`photos in ${dir} (delete when done: rm -rf ${dir})\n`);
      return 'ok';
    },
  };
}
