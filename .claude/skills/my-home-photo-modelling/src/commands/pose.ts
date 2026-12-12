import { readFile } from 'node:fs/promises';
import { Photo, PhotoPoseHistoryResponse, UndoPhotoPoseResponse } from '@my-home/shared';
import { z } from 'zod';
import { has, last, parseOptions } from '../../../my-home-environments/src/args';
import { jsonOf } from '../../../my-home-environments/src/client/json';
import {
  type Connect,
  connector,
  siteOf,
} from '../../../my-home-environments/src/commands/context';
import { CheckError, type Command, UsageError } from '../../../my-home-environments/src/exit';
import {
  type Given,
  historyLine,
  nextPose,
  numberOf,
  poseFrom,
  poseIsValid,
  poseLine,
  radians,
} from '../pose';

const PoseFile = z.looseObject({});

const USAGE = `pose.sh <staging|production> <command> ...

Corrects the stored pose of a photo (docs/photos.md § Correcting a pose), e.g. from a measure.py calibration.
Every change is recorded in the photo's pose history as the token's actor (agent) and can be undone; the
sensor snapshot is never sent, so it keeps what the phone measured. There is no delete: photos stay.

  set <photo-id> [--from FILE] [--yaw RAD | --heading-deg DEG] [--pitch RAD | --pitch-deg DEG]
      [--fovh RAD | --fovh-deg DEG] [--x X] [--z Z] --reason TEXT [--dry-run]
                        --from takes measure.py output (its camera.pose) or a {"yaw","pitch","fovH"} object;
                        flags override it. --x/--z move the position on the plan (metres; the eye height y
                        stays), e.g. onto a refitted layout; without them the position stays. --dry-run prints
                        the change and sends nothing.
  history <photo-id>    the pose changes, newest first: when, who, before -> after, reason, change id
  undo <photo-id> <change-id>
                        puts the pose back as it was before that change (409 if it changed since)
Exits 0 done, 1 when it could not be done, 2 on usage errors, 22 when the api answers HTTP >= 400.`;

const OPTIONS = {
  from: 'value',
  yaw: 'value',
  'heading-deg': 'value',
  pitch: 'value',
  'pitch-deg': 'value',
  fovh: 'value',
  'fovh-deg': 'value',
  x: 'value',
  z: 'value',
  reason: 'value',
  'dry-run': 'flag',
} as const;

export function givenOf(options: ReturnType<typeof parseOptions>, fromFile: Given): Given {
  const given: Record<string, number> = Object.fromEntries(
    Object.entries(fromFile).flatMap(([key, value]) => (value === undefined ? [] : [[key, value]])),
  );
  for (const { name, value } of options.given) {
    const option = `--${name}`;
    if (name === 'yaw') given.yaw = numberOf(option, value ?? undefined);
    if (name === 'heading-deg') given.yaw = radians(numberOf(option, value ?? undefined), -1);
    if (name === 'pitch') given.pitch = numberOf(option, value ?? undefined);
    if (name === 'pitch-deg') given.pitch = radians(numberOf(option, value ?? undefined));
    if (name === 'fovh') given.fovH = numberOf(option, value ?? undefined);
    if (name === 'fovh-deg') given.fovH = radians(numberOf(option, value ?? undefined));
  }
  return given;
}

export function pose(connect: Connect = connector()): Command {
  return {
    name: 'pose.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, command, id, ...rest] = args;
      if (!id) throw new UsageError('an environment, a command and a photo id are needed');
      const site = siteOf(envArg);
      if (!/^[A-Za-z0-9-]+$/.test(id)) throw new UsageError(`not a photo id: ${id}`);
      const api = connect(site);
      switch (command) {
        case 'set': {
          const options = parseOptions(rest, OPTIONS);
          if (options.positionals.length)
            throw new UsageError(`unexpected '${options.positionals[0]}'`);
          const reason = last(options, 'reason') ?? '';
          if (!reason) {
            throw new UsageError(
              "--reason is required: say where the pose comes from (e.g. 'measure.py: corridor VP + verticals')",
            );
          }
          let fromFile: Given = {};
          const from = last(options, 'from');
          if (from) {
            const text = await readFile(from, 'utf8').catch(() => {
              throw new CheckError(`cannot read ${from}`);
            });
            const picked = poseFrom(jsonOf(PoseFile, text));
            if (!picked) {
              throw new CheckError(
                `${from} has no pose: use measure.py output or {"yaw":…,"pitch":…,"fovH":…}`,
              );
            }
            fromFile = picked;
          }
          const given = givenOf(options, fromFile);
          const x = last(options, 'x');
          const z = last(options, 'z');
          const move = {
            x: x === undefined ? null : numberOf('--x', x),
            z: z === undefined ? null : numberOf('--z', z),
          };
          if (!Object.keys(given).length && move.x === null && move.z === null) {
            throw new UsageError(
              'nothing to set: give --from, --yaw/--heading-deg, --pitch/--pitch-deg, --fovh, --x or --z',
            );
          }
          const photo = await api.get(Photo, `/api/photos/${id}`);
          const before = photo.value.pose;
          const after = nextPose(before, given, move);
          if (!poseIsValid(after)) {
            throw new UsageError(
              `pitch must be within ±π/2 and fovH within (0, π): ${JSON.stringify(after)}`,
            );
          }
          io.out(`${id}\nbefore: ${poseLine(before)}\nafter:  ${poseLine(after)}\n`);
          const body = { pose: after, poseReason: reason };
          if (has(options, 'dry-run')) {
            io.out(`dry run, would PATCH /api/photos/${id} ${JSON.stringify(body)}\n`);
            return 'ok';
          }
          await api.json(Photo, 'PATCH', `/api/photos/${id}`, { json: body });
          const history = await api.get(PhotoPoseHistoryResponse, `/api/photos/${id}/pose-history`);
          const recorded = history.value.items[0];
          if (recorded) io.out(`recorded change ${recorded.id} as ${recorded.actor}\n`);
          return 'ok';
        }
        case 'history': {
          if (rest.length) throw new UsageError('history takes the photo id only');
          const history = await api.get(PhotoPoseHistoryResponse, `/api/photos/${id}/pose-history`);
          for (const change of history.value.items) io.out(`${historyLine(change)}\n`);
          return 'ok';
        }
        case 'undo': {
          const [change, ...extra] = rest;
          if (!change || extra.length || !/^[0-9a-f-]{36}$/.test(change)) {
            throw new UsageError(`undo needs the change id (pose.sh ${site.env} history ${id})`);
          }
          const undone = await api.json(
            UndoPhotoPoseResponse,
            'POST',
            `/api/photos/${id}/pose-history/${change}/undo`,
          );
          const back = undone.value.photo.pose;
          io.out(
            `undone: pose is back to yaw ${back.yaw} pitch ${back.pitch} fovH ${back.fovH ?? '-'} (change ${undone.value.change.id})\n`,
          );
          return 'ok';
        }
        default:
          throw new UsageError(`unknown command '${command}'`);
      }
    },
  };
}
