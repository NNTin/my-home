import { ListPhotoRequestsResponse, PhotoRequest } from '@my-home/shared';
import { last, parseOptions } from '../args';
import { pretty, rawItems, uri } from '../client/api';
import { type Command, UsageError } from '../exit';
import { parseSubject } from '../photos/decide';
import {
  checkTarget,
  headingToYaw,
  levelOfRoom,
  parseNumber,
  refuseUpperRoom,
  requestBody,
} from '../photos/requests';
import { type Connect, connector, printJson, siteOf } from './context';

const USAGE = `photo-requests.sh <staging|production> <command> [options]

Ask the owner for a new photo instead of guessing (docs/photos.md). The owner sees open requests on the
phone as a target marker, walks the figure there and takes the photo, which fulfils the request.

  create --reason TEXT [--room ID] [--at X,Z] [--level ID] [--yaw RAD | --heading-deg DEG] [--pitch RAD]
         [--subject use:<useId>|type:<typeId>] [--home ID]
                                      needs --room, --at, both, or a use subject (the server then puts the
                                      request in the use's first room); prints the request
  list [--status open|fulfilled|cancelled|all] [--home ID]     default: open
  get <request-id>
  close <request-id> [--photo PHOTO_ID]
                                      with --photo: fulfilled by that photo; without: cancelled

--at is a plan position in metres (x east, z south). --yaw is radians, counter-clockwise seen from above,
0 looking along -z; --heading-deg is the same direction in degrees clockwise from -z (plan north).
Exits 0 done, 1 when it could not be done, 2 on usage errors, 22 when the api answers HTTP >= 400.`;

const OPTIONS = {
  home: 'value',
  status: 'value',
  reason: 'value',
  room: 'value',
  level: 'value',
  at: 'value',
  yaw: 'value',
  'heading-deg': 'value',
  pitch: 'value',
  photo: 'value',
  subject: 'value',
} as const;

export function photoRequests(
  connect: Connect = connector(),
  roomLevel: (room: string) => Promise<string | null> = levelOfRoom,
): Command {
  return {
    name: 'photo-requests.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, command, ...rest] = args;
      if (command === undefined) throw new UsageError('an environment and a command are needed');
      const site = siteOf(envArg);
      const options = parseOptions(rest, OPTIONS);
      const ids = options.positionals;
      const api = connect(site);
      const home = async () => last(options, 'home') ?? (await api.defaultHome());
      const one = () => {
        if (ids.length !== 1 || !ids[0]) throw new UsageError('one request id is needed');
        return ids[0];
      };

      switch (command) {
        case 'create': {
          const optionNames = options.given.map((option) => option.name);
          const yawOption = optionNames
            .filter((name) => name === 'yaw' || name === 'heading-deg')
            .at(-1);
          const yawText = yawOption ? (last(options, yawOption) ?? '') : '';
          const pitch = last(options, 'pitch');
          const subject = last(options, 'subject');
          const input = {
            reason: last(options, 'reason') ?? '',
            room: last(options, 'room') ?? '',
            level: last(options, 'level') ?? '',
            at: last(options, 'at') ?? '',
            yaw: !yawOption
              ? null
              : yawOption === 'heading-deg'
                ? headingToYaw(parseNumber('--heading-deg', yawText))
                : parseNumber('--yaw', yawText),
            pitch: pitch === undefined ? null : parseNumber('--pitch', pitch),
            subject: subject === undefined ? null : parseSubject('--subject', subject),
          };
          checkTarget(input);
          if (input.room) refuseUpperRoom(input.room, await roomLevel(input.room));
          const answer = await api.json(
            PhotoRequest,
            'POST',
            `/api/homes/${await home()}/photo-requests`,
            {
              json: requestBody(input),
            },
          );
          io.out(pretty(answer.text));
          return 'ok';
        }
        case 'list': {
          const status = last(options, 'status') ?? 'open';
          const answer = await api.get(
            ListPhotoRequestsResponse,
            `/api/homes/${await home()}/photo-requests?status=${uri(status)}`,
          );
          printJson(io.out, rawItems(answer));
          return 'ok';
        }
        case 'get': {
          io.out(pretty((await api.get(PhotoRequest, `/api/photo-requests/${one()}`)).text));
          return 'ok';
        }
        case 'close': {
          const id = one();
          const photo = last(options, 'photo');
          const answer = photo
            ? await api.json(PhotoRequest, 'POST', `/api/photo-requests/${id}/fulfil`, {
                json: { photoId: photo },
              })
            : await api.json(PhotoRequest, 'POST', `/api/photo-requests/${id}/cancel`);
          io.out(pretty(answer.text));
          return 'ok';
        }
        default:
          throw new UsageError(`unknown command '${command}'`);
      }
    },
  };
}
