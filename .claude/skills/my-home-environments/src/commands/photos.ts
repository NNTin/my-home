import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Photo } from '@my-home/shared';
import { all, has, last, parseOptions } from '../args';
import { type Api, pretty, query } from '../client/api';
import { type Command, UsageError } from '../exit';
import {
  annotateBody,
  downloadLine,
  parseSubject,
  sensorsView,
  type SubjectId,
} from '../photos/decide';
import { listPhotos } from '../photos/list';
import { type Connect, connector, printJson, siteOf } from './context';

const USAGE = `photos.sh <staging|production> <command> [options]

The owner's photos of the home, each with the pose it was taken from (docs/photos.md).

  list [filters]                      photos as a JSON array, newest first
  get <photo-id>                      one photo's metadata
  download [--dir DIR] [--thumbnail] <photo-id>... | [filters]
                                      saves <id>.webp and <id>.json into DIR (default: a new temp dir)
  annotate <photo-id> [--note TEXT] [--tag TAG]... [--subject S]... [--no-subject S]...
                                      sets the note, adds tags, links (--subject) or unlinks (--no-subject)
                                      a type or use: S is type:<typeId> or use:<useId>
  sensors <photo-id>                  the phone's sensor snapshot of a photo: whether its heading was
                                      measured by the compass or set by hand, accuracy, tilt, declination

Filters: --home ID (default: the first home), --level ID, --room ID, --near X,Z,RADIUS (metres on the plan),
         --tag TAG, --request ID, --since TIME, --until TIME (ISO 8601, by the time the photo was taken),
         --subject type:<typeId>|use:<useId> (photos linked to that type or use)

There is no delete command on purpose: only the owner deletes photos, in the app.
Exits 0 done, 1 when it could not be done, 2 on usage errors, 22 when the api answers HTTP >= 400.`;

const FILTERS: Record<string, string> = {
  level: 'levelId',
  room: 'roomId',
  near: 'near',
  request: 'requestId',
  since: 'since',
  until: 'until',
  tag: 'tag',
  subject: 'subject',
};

const OPTIONS = {
  home: 'value',
  level: 'value',
  room: 'value',
  near: 'value',
  request: 'value',
  since: 'value',
  until: 'value',
  tag: 'value',
  subject: 'value',
  'no-subject': 'value',
  dir: 'value',
  thumbnail: 'flag',
  note: 'value',
} as const;

function one(ids: readonly string[]): string {
  if (ids.length !== 1 || !ids[0]) throw new UsageError('one photo id is needed');
  return ids[0];
}

export function photos(connect: Connect = connector()): Command {
  return {
    name: 'photos.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, command, ...rest] = args;
      if (command === undefined) throw new UsageError('an environment and a command are needed');
      const site = siteOf(envArg);
      const options = parseOptions(rest, OPTIONS);
      const annotating = command === 'annotate';
      const subjects = all(options, 'subject').map((value) => parseSubject('--subject', value));
      const unlinks = all(options, 'no-subject').map((value) =>
        parseSubject('--no-subject', value),
      );
      if (unlinks.length && !annotating) {
        throw new UsageError('--no-subject is for annotate only (list filters with --subject)');
      }
      const filters = query(
        options.given
          .filter(
            (option) =>
              FILTERS[option.name] && !(annotating && ['tag', 'subject'].includes(option.name)),
          )
          .map((option) => [FILTERS[option.name] ?? option.name, option.value ?? ''] as const),
      );
      const ids = options.positionals;
      const api = connect(site);
      const home = async () => last(options, 'home') ?? (await api.defaultHome());

      switch (command) {
        case 'list': {
          if (ids.length) throw new UsageError('list takes no photo id');
          printJson(io.out, (await listPhotos(api, await home(), filters)).raw);
          return 'ok';
        }
        case 'get': {
          io.out(pretty((await api.get(Photo, `/api/photos/${one(ids)}`)).text));
          return 'ok';
        }
        case 'sensors': {
          printJson(io.out, sensorsView((await api.get(Photo, `/api/photos/${one(ids)}`)).value));
          return 'ok';
        }
        case 'download':
          return download(api, io, {
            ids: ids.length
              ? ids
              : (await listPhotos(api, await home(), filters)).items.map((p) => p.id),
            dir: last(options, 'dir'),
            kind: has(options, 'thumbnail') ? 'thumbnail' : 'image',
          });
        case 'annotate': {
          const id = one(ids);
          const note = last(options, 'note') ?? null;
          const tags = all(options, 'tag');
          if (note === null && !tags.length && !subjects.length && !unlinks.length) {
            throw new UsageError('annotate needs --note, --tag, --subject and/or --no-subject');
          }
          return annotate(api, io, id, { note, tags, link: subjects, unlink: unlinks });
        }
        default:
          throw new UsageError(`unknown command '${command}'`);
      }
    },
  };
}

async function download(
  api: Api,
  io: { out: (text: string) => void; err: (text: string) => void },
  plan: { ids: readonly string[]; dir: string | undefined; kind: 'image' | 'thumbnail' },
) {
  const dir =
    plan.dir ?? (await mkdtemp(path.join(process.env.TMPDIR || tmpdir(), 'my-home-photos.')));
  await mkdir(dir, { recursive: true });
  for (const id of plan.ids) {
    const meta = await api.get(Photo, `/api/photos/${id}`);
    await writeFile(path.join(dir, `${id}.json`), meta.text);
    const file = path.join(dir, `${id}.webp`);
    await writeFile(file, await api.bytes(`/api/photos/${id}/${plan.kind}`));
    io.out(`${downloadLine(file, meta.value)}\n`);
  }
  io.err(`${plan.ids.length} photo(s) in ${dir}\n`);
  return 'ok' as const;
}

async function annotate(
  api: Api,
  io: { out: (text: string) => void },
  id: string,
  change: { note: string | null; tags: string[]; link: SubjectId[]; unlink: SubjectId[] },
) {
  const current = await api.get(Photo, `/api/photos/${id}`);
  const answer = await api.json(Photo, 'PATCH', `/api/photos/${id}`, {
    json: annotateBody(current.value, change),
  });
  io.out(pretty(answer.text));
  return 'ok' as const;
}
