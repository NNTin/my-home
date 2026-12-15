import { typeId } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { uses } from '../commands/uses';
import { EXIT, execute } from '../exit';
import {
  ENTRY,
  fakeSite,
  historyEntry,
  note,
  NOTE_ID,
  placement,
  type Sent,
  status,
  use,
} from '../fixtures';
import { captureIo } from '../testing';
import { params, setPlan } from './decide';

const HOMES = {
  items: [
    {
      id: 'home',
      name: 'Home',
      schemaVersion: 1,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const bed = use('souterrain-bed-1', { overrides: { color: '#112233', width: 1.8 } });
const windowUse = use('souterrain-kitchen-window', {
  typeId: typeId('window.casement'),
  kind: 'openings',
  source: 'git',
  version: 0,
});

function site() {
  return fakeSite((request: Sent) => {
    const path = request.path;
    if (path === '/api/homes') return HOMES;
    if (path === '/api/whoami')
      return { username: 'nntin-bot', actor: 'agent', actorSource: 'identity' };
    if (path === '/api/catalog/types') return { items: [] };
    if (request.method === 'GET' && /\/uses(\?|$)/.test(path)) return { items: [windowUse, bed] };
    if (request.method === 'GET' && path.endsWith('/placements?include=removed')) {
      return {
        items: [
          placement('souterrain-bed-1'),
          placement('souterrain-chair-1', {
            trash: { removedAt: '2026-11-17T00:00:00Z', purgeAt: '2026-12-17T00:00:00Z' },
            version: 2,
          }),
        ],
      };
    }
    if (request.method === 'GET' && path.startsWith('/api/notes?'))
      return { items: [note('Sticks')] };
    if (path.endsWith('/history')) return { items: [historyEntry()] };
    if (path.endsWith('/undo')) return { entry: historyEntry(), use: bed };
    if (path.includes('/opening-overrides/')) {
      return {
        homeId: 'home',
        useId: 'souterrain-kitchen-window',
        typeId: typeId('window.casement'),
        params: {},
        version: 1,
        updatedAt: '2026-01-01T00:00:00Z',
      };
    }
    if (path.startsWith('/api/notes')) {
      return request.method === 'DELETE' ? status(204, '') : note('x');
    }
    if (path.includes('/placements')) return placement('souterrain-bed-1');
    return status(404, { message: 'unexpected' });
  });
}

async function run(fake: ReturnType<typeof site>, args: string[]) {
  const io = captureIo();
  const code = await execute(uses(fake.connect), args, io);
  return { code, io };
}

describe('uses.sh (uses.test.sh)', () => {
  it('whoami prints the recorded actor; requests declare the agent', async () => {
    const fake = site();
    const { io } = await run(fake, ['staging', 'whoami']);
    expect(JSON.parse(io.output())).toMatchObject({ actor: 'agent' });
    expect(fake.sent[0]?.headers.get('x-my-home-actor')).toBe('agent');
  });

  it('list uses the first home and passes the filters; --include removed adds the trash', async () => {
    const fake = site();
    await run(fake, [
      'staging',
      'list',
      '--type',
      'window.casement',
      '--status',
      'needs-attention',
    ]);
    expect(fake.lines()).toContain(
      'staging GET /api/homes/home/uses?typeId=window.casement&status=needs-attention',
    );
    const { io } = await run(fake, ['staging', 'list', '--home', 'home', '--include', 'removed']);
    expect((JSON.parse(io.output()) as { id: string }[]).map((item) => item.id)).toEqual([
      'souterrain-kitchen-window',
      'souterrain-bed-1',
      'souterrain-chair-1',
    ]);
  });

  it('place posts the placement, with the mounting and the elevation in metres', async () => {
    const fake = site();
    await run(fake, [
      'staging',
      '--allow-write',
      'place',
      '--home',
      'home',
      '--type',
      'furniture.bed',
      '--level',
      'souterrain',
      '--at',
      '-3,2.5',
      '--rotation-deg',
      '90',
      '--param',
      'width=1.8',
      '--param',
      'color=#AABBCC',
      '--name',
      'Guest bed',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'place',
      '--home',
      'home',
      '--type',
      'kitchen.wall-cabinet',
      '--level',
      'souterrain',
      '--at',
      '2,-3.675',
      '--mount',
      'wall',
      '--elevation-cm',
      '133',
    ]);
    expect(fake.lines()).toEqual([
      'staging POST /api/homes/home/placements {"typeId":"furniture.bed","levelId":"souterrain","position":{"x":-3,"z":2.5},"rotationY":1.5707963267948966,"params":{"width":1.8,"color":"#AABBCC"},"name":"Guest bed"}',
      'staging POST /api/homes/home/placements {"typeId":"kitchen.wall-cabinet","levelId":"souterrain","position":{"x":2,"z":-3.675},"rotationY":0,"mounting":"wall","elevation":1.33,"params":{}}',
    ]);
  });

  it.each([
    [['place', '--at', '1,2', '--type', 'furniture.bed']],
    [['place', '--type', 'furniture.bed', '--level', 'souterrain', '--at', 'north']],
    [['set', 'souterrain-bed-1']],
    [['move', 'souterrain-bed-1', '--home', 'home']],
    [['move', 'souterrain-bed-1', '--home', 'home', '--mount', 'roof']],
    [['move', 'souterrain-bed-1', '--home', 'home', '--elevation-cm', 'high']],
    [['note-add', 'window.casement']],
    [['--home', 'home']],
    [['place', '--include', 'gone']],
  ])('%j is a usage error', async (args) => {
    expect((await run(site(), ['staging', '--allow-write', ...args])).code).toBe(EXIT.usage);
  });

  it('set patches a placement from its current version, or puts an opening override (version 0 creates it)', async () => {
    const fake = site();
    await run(fake, [
      'staging',
      '--allow-write',
      'set',
      'souterrain-bed-1',
      '--home',
      'home',
      '--param',
      'width=2',
      '--clear',
      'color',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'set',
      'souterrain-kitchen-window',
      '--home',
      'home',
      '--param',
      'sashes=2',
    ]);
    expect(fake.lines()).toEqual(
      expect.arrayContaining([
        'staging PATCH /api/homes/home/placements/souterrain-bed-1 {"version":3,"params":{"width":2}}',
        'staging PUT /api/homes/home/opening-overrides/souterrain-kitchen-window {"version":0,"params":{"sashes":2}}',
      ]),
    );
  });

  it('set refuses an unknown use, remove an unknown placement', async () => {
    expect(
      (
        await run(site(), [
          'staging',
          '--allow-write',
          'set',
          'nope',
          '--home',
          'home',
          '--param',
          'a=1',
        ])
      ).code,
    ).toBe(EXIT.error);
    expect(
      (await run(site(), ['staging', '--allow-write', 'remove', 'nope', '--home', 'home'])).code,
    ).toBe(EXIT.error);
  });

  it('move patches the position, the elevation alone, or hangs it on a wall; rename patches the name', async () => {
    const fake = site();
    await run(fake, [
      'staging',
      '--allow-write',
      'move',
      'souterrain-bed-1',
      '--home',
      'home',
      '--at',
      '1.5,-2',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'move',
      'souterrain-bed-1',
      '--home',
      'home',
      '--elevation-cm',
      '145',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'move',
      'souterrain-bed-1',
      '--home',
      'home',
      '--at',
      '2,-3.675',
      '--mount',
      'wall',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'rename',
      'souterrain-bed-1',
      'Spare bed',
      '--home',
      'home',
    ]);
    expect(fake.lines().filter((line) => line.includes('PATCH'))).toEqual([
      'staging PATCH /api/homes/home/placements/souterrain-bed-1 {"version":3,"position":{"x":1.5,"z":-2}}',
      'staging PATCH /api/homes/home/placements/souterrain-bed-1 {"version":3,"elevation":1.45}',
      'staging PATCH /api/homes/home/placements/souterrain-bed-1 {"version":3,"position":{"x":2,"z":-3.675},"mounting":"wall"}',
      'staging PATCH /api/homes/home/placements/souterrain-bed-1 {"version":3,"name":"Spare bed"}',
    ]);
  });

  it('remove sends the current version; restore and undo post', async () => {
    const fake = site();
    await run(fake, ['staging', '--allow-write', 'remove', 'souterrain-bed-1', '--home', 'home']);
    await run(fake, [
      'staging',
      '--allow-write',
      'restore',
      'souterrain-chair-1',
      '--home',
      'home',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'undo',
      'souterrain-bed-1',
      ENTRY,
      '--home',
      'home',
    ]);
    expect(fake.lines().filter((line) => !line.includes(' GET '))).toEqual([
      'staging DELETE /api/homes/home/placements/souterrain-bed-1?version=3',
      'staging POST /api/homes/home/placements/souterrain-chair-1/restore',
      `staging POST /api/homes/home/uses/souterrain-bed-1/history/${ENTRY}/undo`,
    ]);
  });

  it('history lists the change texts', async () => {
    const { io } = await run(site(), ['staging', 'history', 'souterrain-bed-1', '--home', 'home']);
    expect((JSON.parse(io.output()) as { changes: string[] }[])[0]?.changes[0]).toBe(
      'width 160.0 cm → 180.0 cm',
    );
  });

  it("notes lists a use's notes in its home; a type's are environment-wide, without a home lookup", async () => {
    const fake = site();
    const { io } = await run(fake, [
      'staging',
      'notes',
      'souterrain-kitchen-window',
      '--home',
      'home',
    ]);
    expect((JSON.parse(io.output()) as { body: string }[])[0]?.body).toBe('Sticks');
    expect(fake.lines()).toEqual([
      'staging GET /api/notes?subject=use%3Asouterrain-kitchen-window&homeId=home',
    ]);
    const types = site();
    await run(types, ['staging', 'notes', 'window.casement']);
    expect(types.lines()).toEqual(['staging GET /api/notes?subject=type%3Awindow.casement']);
  });

  it('note-add, note-edit and note-delete, with options before the command', async () => {
    const fake = site();
    await run(fake, [
      'staging',
      '--allow-write',
      'note-add',
      'souterrain-kitchen-window',
      'Sticks in winter',
    ]);
    await run(fake, [
      'staging',
      '--allow-write',
      'note-add',
      'window.casement',
      'Replaced in 2019',
    ]);
    await run(fake, ['staging', '--allow-write', 'note-edit', NOTE_ID, 'Fixed']);
    const deleted = await run(fake, ['staging', '--allow-write', 'note-delete', NOTE_ID]);
    await run(fake, [
      'staging',
      '--allow-write',
      '--home',
      'home',
      'note-add',
      'souterrain-kitchen-window',
      'Before the command',
    ]);
    expect(deleted.io.errors()).toBe(`deleted note ${NOTE_ID}\n`);
    expect(fake.lines().filter((line) => !line.includes(' GET '))).toEqual([
      'staging POST /api/notes {"subject":{"kind":"use","id":"souterrain-kitchen-window"},"body":"Sticks in winter","homeId":"home"}',
      'staging POST /api/notes {"subject":{"kind":"type","id":"window.casement"},"body":"Replaced in 2019"}',
      `staging PATCH /api/notes/${NOTE_ID} {"body":"Fixed"}`,
      `staging DELETE /api/notes/${NOTE_ID}`,
      'staging POST /api/notes {"subject":{"kind":"use","id":"souterrain-kitchen-window"},"body":"Before the command","homeId":"home"}',
    ]);
  });

  it.each([
    'place --type furniture.bed --level souterrain --at 1,2',
    'set souterrain-bed-1 --param a=1',
    'move souterrain-bed-1 --at 1,2',
    'rename souterrain-bed-1 x',
    'remove souterrain-bed-1',
    'restore souterrain-chair-1',
    'undo souterrain-bed-1 e1',
    'note-add window.casement x',
    'note-edit n1 x',
    'note-delete n1',
  ])('%s is refused without --allow-write and sends nothing', async (write) => {
    const fake = site();
    const { code, io } = await run(fake, ['staging', ...write.split(' ')]);
    expect(code).toBe(EXIT.usage);
    expect(io.errors()).toContain('--allow-write');
    expect(fake.sent).toEqual([]);
  });
});

describe('the uses decisions', () => {
  it('reads a param as a number only when it is one', () => {
    expect(params(['width=1.8', 'color=#AABBCC', 'n=2', 'blank=', 'e=1e3', 'k=a=b'])).toEqual({
      width: 1.8,
      color: '#AABBCC',
      n: 2,
      blank: '',
      e: 1000,
      k: 'a=b',
    });
  });

  it('keeps the override order when it sets and clears', () => {
    expect(setPlan(bed, { width: 2, depth: 1 }, ['color']).body).toEqual({
      version: 3,
      params: { width: 2, depth: 1 },
    });
  });
});
