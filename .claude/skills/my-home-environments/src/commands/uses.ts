import {
  ListCatalogTypesResponse,
  ListHistoryResponse,
  ListNotesResponse,
  ListPlacementsResponse,
  ListUsesResponse,
  Note,
  OpeningOverride,
  Placement,
  UndoHistoryEntryResponse,
  WhoAmIResponse,
} from '@my-home/shared';
import { all, has, last, parseOptions } from '../args';
import { type Api, pretty, query, rawItems } from '../client/api';
import { CheckError, type Command, UsageError } from '../exit';
import {
  commandOf,
  historyView,
  mounting,
  moveBody,
  needsHome,
  noteSubject,
  params,
  placeBody,
  refuseWrite,
  removedPlacements,
  setPlan,
} from '../uses/decide';
import { type Connect, connector, printJson, siteOf } from './context';

const USAGE = `uses.sh <staging|production> <command> [options]

Uses of the piece catalogue (docs/userdata.md): the openings in git with their per-use overrides, and the
furniture placements. Every change is recorded in the use's history (actor: agent) and can be undone.

  whoami                              the actor the api records for this token
  types                               the catalogue types with their parameters
  list [--type TYPEID] [--status ok|needs-attention] [--include removed]
                                      where-used: git uses, placements and orphans (+ placements in the trash)
  place --type TYPEID --level ID --at X,Z [--rotation-deg D] [--mount M] [--elevation-cm CM] [--param k=v]...
        [--name TEXT]
  set <useId> [--param k=v]... [--clear k]...      placement params, or an opening's override
  move <placementId> [--at X,Z] [--rotation-deg D] [--mount M] [--elevation-cm CM]   (at least one of them)
  rename <placementId> TEXT
  remove|restore <placementId>        to the trash (purged after 30 days) and back
  history <useId>                     newest first
  undo <useId> <entryId>
  notes <useId|typeId>                the notes on a use (of --home) or a type (environment-wide), oldest first
  note-add <useId|typeId> TEXT        a new note; ids with a "." are types (window.casement), others uses
  note-edit <noteId> TEXT             replaces a note's text
  note-delete <noteId>                deletes a note (soft); notes only, never photos

--home ID (default: the first home; options may come before or after the command). --rotation-deg is rotationY in degrees (counter-clockwise from above).
--mount floor|wall|ceiling and --elevation-cm (the bottom's height above the floor; none under a ceiling) default to
the type's on place (docs/furniture.md § Mounting). A wall piece's back must touch a wall: place it flush yourself.
Reads (whoami, types, list, history, notes) are always fine. A write (place, set, move, rename, remove, restore, undo,
note-*) changes the owner's real data on a deployed environment, so it needs --allow-write: only for a change the
owner asked for, never for a test (there is no test home; API write tests run in CI against a throwaway database).
Every write first reads the current version.
Exits 0 done, 1 when it could not be done, 2 on usage errors and refused writes, 22 when the api answers HTTP >= 400.`;

const OPTIONS = {
  'allow-write': 'flag',
  home: 'value',
  type: 'value',
  status: 'value',
  include: 'value',
  level: 'value',
  at: 'value',
  'rotation-deg': 'value',
  mount: 'value',
  'elevation-cm': 'value',
  param: 'value',
  clear: 'value',
  name: 'value',
} as const;

function count(args: readonly string[], want: number): string[] {
  if (args.length !== want) throw new UsageError(`${want} argument(s) are needed`);
  return [...args];
}

async function placement(api: Api, base: string, id: string, home: string) {
  const placements = await api.get(ListPlacementsResponse, `${base}/placements?include=removed`);
  const found = placements.value.items.find((item) => item.id === id);
  if (!found) throw new CheckError(`no placement '${id}' in home '${home}'`);
  return found;
}

export function uses(connect: Connect = connector()): Command {
  return {
    name: 'uses.sh',
    usage: USAGE,
    async main(args, io) {
      const [envArg, ...rest] = args;
      const site = siteOf(envArg);
      const options = parseOptions(rest, OPTIONS);
      const [name, ...positionals] = options.positionals;
      if (name === undefined) throw new UsageError('a command is needed');
      const command = commandOf(name);
      const include = last(options, 'include') ?? '';
      if (include && include !== 'removed') throw new UsageError("--include takes only 'removed'");
      const value = (option: string) => last(options, option) ?? '';
      mounting(value('mount'), value('elevation-cm'));
      refuseWrite(command, has(options, 'allow-write'), site.env);

      const api = connect(site, { 'X-My-Home-Actor': 'agent' });
      const home =
        value('home') || (needsHome(command, positionals) ? await api.defaultHome() : '');
      const base = `/api/homes/${home}`;
      const print = (text: string) => io.out(pretty(text));

      switch (command) {
        case 'whoami':
          print((await api.get(WhoAmIResponse, '/api/whoami')).text);
          return 'ok';
        case 'types':
          printJson(
            io.out,
            rawItems(await api.get(ListCatalogTypesResponse, '/api/catalog/types')),
          );
          return 'ok';
        case 'list': {
          const filters = query(
            options.given
              .filter((option) => option.name === 'type' || option.name === 'status')
              .map(
                (option) =>
                  [option.name === 'type' ? 'typeId' : 'status', option.value ?? ''] as const,
              ),
          );
          const listed = rawItems(
            await api.get(ListUsesResponse, `${base}/uses${filters ? `?${filters}` : ''}`),
          );
          if (include !== 'removed') {
            printJson(io.out, listed);
            return 'ok';
          }
          const placements = await api.get(
            ListPlacementsResponse,
            `${base}/placements?include=removed`,
          );
          printJson(io.out, [...listed, ...removedPlacements(placements.value.items)]);
          return 'ok';
        }
        case 'place': {
          count(positionals, 0);
          if (!value('at')) throw new UsageError('place needs --at X,Z');
          const body = placeBody({
            type: value('type'),
            level: value('level'),
            at: value('at'),
            rotationDeg: value('rotation-deg'),
            mount: value('mount'),
            elevationCm: value('elevation-cm'),
            params: all(options, 'param'),
            name: value('name'),
          });
          print((await api.json(Placement, 'POST', `${base}/placements`, { json: body })).text);
          return 'ok';
        }
        case 'set': {
          const [id = ''] = count(positionals, 1);
          const add = params(all(options, 'param'));
          const clears = all(options, 'clear');
          if (!Object.keys(add).length && !clears.length)
            throw new UsageError('set needs --param and/or --clear');
          const use = (await api.get(ListUsesResponse, `${base}/uses`)).value.items.find(
            (item) => item.id === id,
          );
          if (!use) {
            throw new CheckError(
              `no use '${id}' in home '${home}' (a placement in the trash must be restored first)`,
            );
          }
          const plan = setPlan(use, add, clears);
          const target = `${base}/${plan.path}/${id}`;
          const answer =
            plan.path === 'placements'
              ? await api.json(Placement, plan.method, target, { json: plan.body })
              : await api.json(OpeningOverride, plan.method, target, { json: plan.body });
          print(answer.text);
          return 'ok';
        }
        case 'move': {
          const [id = ''] = count(positionals, 1);
          const input = {
            at: value('at'),
            rotationDeg: value('rotation-deg'),
            mount: value('mount'),
            elevationCm: value('elevation-cm'),
          };
          if (!input.at && !input.rotationDeg && !input.mount && !input.elevationCm) {
            throw new UsageError('move needs --at, --rotation-deg, --mount or --elevation-cm');
          }
          const current = await placement(api, base, id, home);
          const body = moveBody(current, input);
          print(
            (await api.json(Placement, 'PATCH', `${base}/placements/${id}`, { json: body })).text,
          );
          return 'ok';
        }
        case 'rename': {
          const [id = '', text = ''] = count(positionals, 2);
          const current = await placement(api, base, id, home);
          const body = { version: current.version, name: text };
          print(
            (await api.json(Placement, 'PATCH', `${base}/placements/${id}`, { json: body })).text,
          );
          return 'ok';
        }
        case 'remove': {
          const [id = ''] = count(positionals, 1);
          const current = await placement(api, base, id, home);
          print((await api.remove(`${base}/placements/${id}?version=${current.version}`)).body);
          return 'ok';
        }
        case 'restore': {
          const [id = ''] = count(positionals, 1);
          print((await api.json(Placement, 'POST', `${base}/placements/${id}/restore`)).text);
          return 'ok';
        }
        case 'history': {
          const [id = ''] = count(positionals, 1);
          const history = await api.get(ListHistoryResponse, `${base}/uses/${id}/history`);
          printJson(io.out, historyView(history.value.items));
          return 'ok';
        }
        case 'undo': {
          const [id = '', entry = ''] = count(positionals, 2);
          const path = `${base}/uses/${id}/history/${entry}/undo`;
          print((await api.json(UndoHistoryEntryResponse, 'POST', path)).text);
          return 'ok';
        }
        case 'notes': {
          const [id = ''] = count(positionals, 1);
          const subject = noteSubject(id);
          const filters: [string, string][] = [['subject', `${subject.kind}:${subject.id}`]];
          if (subject.kind === 'use') filters.push(['homeId', home]);
          printJson(
            io.out,
            rawItems(await api.get(ListNotesResponse, `/api/notes?${query(filters)}`)),
          );
          return 'ok';
        }
        case 'note-add': {
          const [id = '', text = ''] = count(positionals, 2);
          const subject = noteSubject(id);
          const body = { subject, body: text, ...(subject.kind === 'use' ? { homeId: home } : {}) };
          print((await api.json(Note, 'POST', '/api/notes', { json: body })).text);
          return 'ok';
        }
        case 'note-edit': {
          const [id = '', text = ''] = count(positionals, 2);
          print((await api.json(Note, 'PATCH', `/api/notes/${id}`, { json: { body: text } })).text);
          return 'ok';
        }
        case 'note-delete': {
          const [id = ''] = count(positionals, 1);
          await api.remove(`/api/notes/${id}`);
          io.err(`deleted note ${id}\n`);
          return 'ok';
        }
      }
    },
  };
}
