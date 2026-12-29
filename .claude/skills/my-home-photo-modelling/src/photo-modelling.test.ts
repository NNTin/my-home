import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Photo, PhotoId, type PhotoPoseChange } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import type { Tool } from '../../my-home-environments/src/client/tool';
import { REPO } from '../../my-home-environments/src/commands/smoke';
import { EXIT, execute } from '../../my-home-environments/src/exit';
import { fakeSite, photo, type Sent, status } from '../../my-home-environments/src/fixtures';
import { captureIo } from '../../my-home-environments/src/testing';
import { fetchPhotos } from './commands/fetch';
import { grid } from './commands/grid';
import { graphicsOf, lightOf, overlayShots } from './commands/overlay-shots';
import { pose } from './commands/pose';
import { tools } from './commands/tools';
import { gridArgs } from './grid';
import { poseFrom, poseLine, radians } from './pose';

const ID = '3f24cf70-ec02-4724-bb2c-c02dcb21c046';
const CHANGE = '11111111-2222-4333-8444-555555555555';
const AT = '2026-11-18T17:00:00.000Z';

function change(overrides: Partial<PhotoPoseChange> = {}): PhotoPoseChange {
  return {
    id: CHANGE,
    photoId: PhotoId.parse(ID),
    actor: 'agent',
    actorSource: 'identity',
    actorName: null,
    at: AT,
    before: { position: { x: 1, y: -1, z: 2 }, yaw: -1.5, pitch: -0.25, fovH: 0.9617 },
    after: { position: { x: 1, y: -1, z: 2 }, yaw: -1.59, pitch: -0.22, fovH: 1.0614 },
    rollBefore: null,
    rollAfter: null,
    projectionBefore: null,
    projectionAfter: null,
    reason: 'test',
    undoesId: null,
    undoneById: null,
    canUndo: true,
    ...overrides,
  };
}

const stored: Photo = photo(ID, {
  pose: { position: { x: 1, y: -1, z: 2 }, yaw: -1.5, pitch: -0.25, fovH: 0.9617 },
  sensors: { source: 'manual' },
});

function poseSite() {
  return fakeSite((request: Sent) => {
    const where = `${request.method} ${request.path}`;
    if (where.endsWith('/pose-history')) return { items: [change()] };
    if (where.startsWith('POST') && where.endsWith('/undo')) {
      return { change: change({ id: '99999999-2222-4333-8444-555555555555' }), photo: stored };
    }
    if (request.path.startsWith('/api/photos/')) return stored;
    return status(404, {});
  });
}

async function run(command: ReturnType<typeof pose>, args: string[]) {
  const io = captureIo();
  const code = await execute(command, args, io);
  return { code, out: io.output(), err: io.errors() };
}

describe('pose.sh (pose.test.sh)', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'pose-test-'));
  const measure = path.join(work, 'measure.json');
  writeFileSync(
    measure,
    JSON.stringify({ camera: { f: 1628, pose: { yaw: -1.5892, pitch: -0.2202, fovH: 1.0656 } } }),
  );
  const sent = (site: ReturnType<typeof poseSite>) => {
    const patch = site.sent.find((request) => request.method === 'PATCH');
    return JSON.parse(patch?.json ?? 'null') as { pose: Photo['pose']; poseReason: string } | null;
  };

  it('set PATCHes only the pose and the reason, from measure.py, keeping the position, and names the change', async () => {
    const site = poseSite();
    const { code, out } = await run(pose(site.connect), [
      'staging',
      'set',
      ID,
      '--from',
      measure,
      '--reason',
      'measure.py: corridor VP + verticals',
    ]);
    expect(code).toBe(EXIT.ok);
    const body = sent(site);
    expect(Object.keys(body ?? {})).toEqual(['pose', 'poseReason']);
    expect(body?.pose.yaw).toBeCloseTo(-1.5892, 9);
    expect(body?.pose.pitch).toBeCloseTo(-0.2202, 9);
    expect(body?.pose.fovH).toBeCloseTo(1.0656, 9);
    expect(body?.pose.position).toEqual({ x: 1, y: -1, z: 2 });
    expect(body?.poseReason).toBe('measure.py: corridor VP + verticals');
    expect(out).toContain('before: x 1 z 2 heading 85.9° pitch -14.3° fovH 55.1°');
    expect(out).toContain(`recorded change ${CHANGE} as agent`);
  });

  it('turns degrees into radians, keeps what is not given, and lets flags override --from', async () => {
    const heading = poseSite();
    await run(pose(heading.connect), [
      'staging',
      'set',
      ID,
      '--heading-deg',
      '90',
      '--reason',
      'by hand',
    ]);
    expect(sent(heading)?.pose.yaw).toBeCloseTo(-1.570796, 6);
    expect(sent(heading)?.pose.fovH).toBeCloseTo(0.9617, 9);
    const degrees = poseSite();
    await run(pose(degrees.connect), [
      'staging',
      'set',
      ID,
      '--fovh-deg',
      '60.8',
      '--pitch-deg',
      '-12.6',
      '--reason',
      'by hand',
    ]);
    expect(sent(degrees)?.pose.fovH).toBeCloseTo(1.06116, 6);
    expect(sent(degrees)?.pose.pitch).toBeCloseTo(-0.219911, 6);
    const override = poseSite();
    await run(pose(override.connect), [
      'staging',
      'set',
      ID,
      '--from',
      measure,
      '--fovh',
      '1.0614',
      '--reason',
      'r',
    ]);
    expect(sent(override)?.pose.fovH).toBeCloseTo(1.0614, 9);
  });

  it('--x/--z move the position and keep y and the angles; --z alone keeps x', async () => {
    const both = poseSite();
    await run(pose(both.connect), [
      'staging',
      'set',
      ID,
      '--x',
      '3.25',
      '--z',
      '-6.5',
      '--reason',
      'refit',
    ]);
    expect(sent(both)?.pose.position).toEqual({ x: 3.25, y: -1, z: -6.5 });
    expect(sent(both)?.pose.yaw).toBeCloseTo(-1.5, 9);
    const zOnly = poseSite();
    await run(pose(zOnly.connect), ['staging', 'set', ID, '--z', '-6.5', '--reason', 'refit']);
    expect(sent(zOnly)?.pose.position).toEqual({ x: 1, y: -1, z: -6.5 });
  });

  it('a yaw beyond pi is normalised', async () => {
    const site = poseSite();
    await run(pose(site.connect), ['staging', 'set', ID, '--yaw', '4', '--reason', 'r']);
    const yaw = sent(site)?.pose.yaw ?? 0;
    expect(yaw > -3.15 && yaw < -2.28).toBe(true);
  });

  it('--dry-run only reads and prints the body', async () => {
    const site = poseSite();
    const { out } = await run(pose(site.connect), [
      'staging',
      'set',
      ID,
      '--fovh',
      '1.0614',
      '--reason',
      'dry',
      '--dry-run',
    ]);
    expect(site.sent.some((request) => request.method !== 'GET')).toBe(false);
    expect(out).toContain('"poseReason":"dry"');
  });

  it('history lists the change with its actor; undo POSTs to the change', async () => {
    const site = poseSite();
    const { out } = await run(pose(site.connect), ['staging', 'history', ID]);
    expect(out).toContain(
      'agent\tx 1 z 2 h 85.9 p -14.3 f 55.1 -> x 1 z 2 h 91.1 p -12.6 f 60.8\ttest\tcan undo',
    );
    await run(pose(site.connect), ['staging', 'undo', ID, CHANGE]);
    expect(site.lines()).toContain(`staging POST /api/photos/${ID}/pose-history/${CHANGE}/undo`);
  });

  it.each([
    [['set', ID, '--fovh', '1'], EXIT.usage],
    [['set', ID, '--reason', 'r'], EXIT.usage],
    [['set', ID, '--pitch', '2', '--reason', 'r'], EXIT.usage],
    [['set', ID, '--fovh', '3.2', '--reason', 'r'], EXIT.usage],
    [['set', ID, '--yaw', 'east', '--reason', 'r'], EXIT.usage],
    [['set', ID, '--x', 'east', '--reason', 'r'], EXIT.usage],
    [['undo', ID, 'not-an-id'], EXIT.usage],
    [['delete', ID], EXIT.usage],
  ] as const)('%j is refused', async (args, want) => {
    const site = poseSite();
    expect((await run(pose(site.connect), ['staging', ...args])).code).toBe(want);
    expect(site.sent.some((request) => request.method !== 'GET')).toBe(false);
  });

  it('--from without a pose fails; an unknown environment is a usage error', async () => {
    writeFileSync(path.join(work, 'empty.json'), '{}');
    expect(
      (
        await run(pose(poseSite().connect), [
          'staging',
          'set',
          ID,
          '--from',
          path.join(work, 'empty.json'),
          '--reason',
          'r',
        ])
      ).code,
    ).toBe(EXIT.error);
    expect(
      (await run(pose(poseSite().connect), ['dev', 'set', ID, '--fovh', '1', '--reason', 'r']))
        .code,
    ).toBe(EXIT.usage);
  });
});

describe('the pose maths', () => {
  it('reads measure.py output, a pose, or a bare object', () => {
    expect(poseFrom({ camera: { pose: { yaw: 1 } } })).toEqual({ yaw: 1 });
    expect(poseFrom({ pose: { pitch: 0.1, fovH: null } })).toEqual({ pitch: 0.1 });
    expect(poseFrom({})).toBeNull();
    expect(poseFrom({ yaw: 'x' })).toBeNull();
  });

  it('rounds as jq and awk did', () => {
    expect(radians(90, -1)).toBe(-1.570796);
    expect(poseLine({ position: { x: 1.006, y: 0, z: -2.004 }, yaw: 0, pitch: 0 })).toBe(
      'x 1.01 z -2 heading 0° pitch 0° fovH -',
    );
  });
});

function fakeTools(identify = '400 300') {
  const calls: { command: string; args: readonly string[] }[] = [];
  const tool: Tool = async (command, args, out) => {
    calls.push({ command, args });
    if (command.endsWith('identify')) out.stdout.write(identify);
    if (command === 'fc-match') return { code: 1 };
    if (command.endsWith('convert')) writeFileSync(args.at(-1) ?? '', 'img');
    return { code: 0 };
  };
  return { tool, calls };
}

describe('grid.sh (scripts.test.sh)', () => {
  const work = mkdtempSync(path.join(tmpdir(), 'grid-test-'));
  const font = path.join(work, 'font.ttf');
  writeFileSync(font, '');
  writeFileSync(path.join(work, 'in.webp'), 'x');
  const env = { MY_HOME_GRID_FONT: font, MY_HOME_CONVERT: 'convert', MY_HOME_IDENTIFY: 'identify' };

  it('draws a line every step, every fifth red, labels in original pixels, with the font', async () => {
    const { tool, calls } = fakeTools();
    const { code } = await run(
      grid(() => ({ tool, env })),
      [path.join(work, 'in.webp'), path.join(work, 'g.png'), '--step', '100'],
    );
    expect(code).toBe(EXIT.ok);
    const log = calls.find((call) => call.command === 'convert')?.args.join(' ') ?? '';
    expect(log).toContain('line 100,0 100,300');
    expect(log).toContain('-stroke red -draw line 0,0 0,300');
    expect(log).toContain("text 4,18 '0,0'");
    expect(log).toContain(`-font ${font}`);
  });

  it('crops before drawing, labels a crop in original coordinates and scales with the zoom', async () => {
    const { tool, calls } = fakeTools();
    await run(
      grid(() => ({ tool, env })),
      [
        path.join(work, 'in.webp'),
        path.join(work, 'c.png'),
        '--crop',
        '200x100+700+1200',
        '--zoom',
        '200',
      ],
    );
    const log = calls.find((call) => call.command === 'convert')?.args.join(' ') ?? '';
    expect(log).toContain('-crop 200x100+700+1200 +repage -resize 200%');
    expect(log).toContain("'700,1200'");
    expect(log).toContain('line 200,0 200,200');
  });

  it('refuses a malformed crop and a missing image', async () => {
    const { tool } = fakeTools();
    expect(
      (
        await run(
          grid(() => ({ tool, env })),
          [path.join(work, 'in.webp'), 'x.png', '--crop', '10x10'],
        )
      ).code,
    ).toBe(EXIT.usage);
    expect(
      (
        await run(
          grid(() => ({ tool, env })),
          [path.join(work, 'missing.webp'), 'x.png'],
        )
      ).code,
    ).toBe(EXIT.error);
  });

  it('builds its arguments as the shell did', () => {
    const args = gridArgs({
      input: 'i',
      output: 'o',
      step: 100,
      zoom: 100,
      crop: null,
      width: 120,
      height: 100,
      originX: 0,
      originY: 0,
      font: null,
    });
    expect(args.slice(0, 8)).toEqual([
      'i',
      '-fill',
      'none',
      '-strokewidth',
      '1',
      '-stroke',
      'red',
      '-draw',
    ]);
    expect(args.at(-1)).toBe('o');
  });
});

describe('fetch.sh (scripts.test.sh)', () => {
  function site() {
    const corridor = (id: string) =>
      photo(id, {
        capturedRoomName: 'Corridor',
        pose: {
          position: { x: 3.8595, y: -1, z: -6.109 },
          yaw: -1.5707963,
          pitch: -0.2475,
          fovH: 0.9617745,
        },
        sensors: { source: 'manual' },
        image: { contentType: 'image/webp', width: 1920, height: 2560, byteSize: 10 },
      });
    return fakeSite((request) => {
      if (request.path === '/api/homes') {
        return {
          items: [
            {
              id: 'home',
              name: 'h',
              schemaVersion: 1,
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-01T00:00:00Z',
            },
          ],
        };
      }
      if (request.path.startsWith('/api/homes/home/photos'))
        return { items: [corridor('aaaaaaaa-1'), corridor('bbbbbbbb-2')], total: 2 };
      if (request.path.endsWith('/image')) return 'webp';
      const id = request.path.split('/')[3] ?? '';
      return corridor(id);
    });
  }

  function deps(fake = site()) {
    const work = mkdtempSync(path.join(tmpdir(), 'fetch-test-'));
    const font = path.join(work, 'font.ttf');
    writeFileSync(font, '');
    const tools = fakeTools();
    return {
      work,
      fake,
      tools,
      deps: () => ({
        tool: tools.tool,
        connect: fake.connect,
        env: { TMPDIR: work, MY_HOME_GRID_FONT: font },
      }),
    };
  }

  it('downloads into the directory, converts to JPEG, draws the grid, prints the table and where to delete', async () => {
    const w = deps();
    const dir = path.join(w.work, 'p');
    const { code, out } = await run(fetchPhotos(w.deps), [
      'staging',
      '--dir',
      dir,
      '--grid',
      'aaaaaaaa-1',
    ]);
    expect(code).toBe(EXIT.ok);
    expect(existsSync(path.join(dir, 'aaaaaaaa-1.webp'))).toBe(true);
    expect(existsSync(path.join(dir, 'aaaaaaaa-1.jpg'))).toBe(true);
    expect(existsSync(path.join(dir, 'aaaaaaaa-1.grid.png'))).toBe(true);
    expect(out).toContain('aaaaaaaa\tCorridor\t3.86\t-6.11\t90\t-14\t55\tmanual\t1920x2560');
    expect(out).toContain(`rm -rf ${dir}`);
    expect(w.tools.calls.find((call) => call.args.includes('-quality'))?.args.slice(1, 3)).toEqual([
      '-resize',
      '1600x1600>',
    ]);
  });

  it('with filters lists, then downloads every match, into a new temp directory', async () => {
    const w = deps();
    const { out } = await run(fetchPhotos(w.deps), ['staging', '--', '--near', '3,-6,2']);
    expect(w.fake.lines()).toContain(
      'staging GET /api/homes/home/photos?limit=500&offset=0&near=3%2C-6%2C2',
    );
    expect(out).toContain('bbbbbbbb\tCorridor');
    expect(out).toContain(`photos in ${w.work}/my-home-photos.`);
  });

  it('refuses a directory inside the repository before creating anything; needs ids or filters; a bad --size', async () => {
    const w = deps();
    expect(
      (
        await run(fetchPhotos(w.deps), [
          'staging',
          '--dir',
          path.join(REPO, 'tmp-photos'),
          'aaaaaaaa-1',
        ])
      ).code,
    ).toBe(EXIT.usage);
    expect(existsSync(path.join(REPO, 'tmp-photos'))).toBe(false);
    expect((await run(fetchPhotos(w.deps), ['staging'])).code).toBe(EXIT.usage);
    expect((await run(fetchPhotos(w.deps), ['staging', '--size', 'big', 'aaaaaaaa-1'])).code).toBe(
      EXIT.usage,
    );
  });
});

describe('overlay-shots.sh and tools.sh (scripts.test.sh)', () => {
  const overlay = () =>
    overlayShots(() => ({
      client: () => {
        throw new Error('no token needed');
      },
      spawn: async () => 0,
      env: { PATH: process.env.PATH },
      playwright: () => '/x/playwright',
    }));

  it.each([
    [[]],
    [['--viewport', 'big', 'abc']],
    [['--opacity', '2', 'abc']],
    [['--minute', '1440', 'abc']],
    [['--minute', 'noon', 'abc']],
    [['--graphics', 'indirectLight', 'abc']],
    [['--graphics', 'indirect light=studio', 'abc']],
    [['--graphics', 'lamps=12;x', 'abc']],
    [['--light', 'sun', 'abc']],
    [['--light', 'lamps,', 'abc']],
  ])('overlay-shots %j is a usage error', async (args) => {
    expect((await run(overlay(), ['staging', ...args])).code).toBe(EXIT.usage);
  });

  it('overlay-shots passes --graphics to the shot as settings, numbers and booleans typed', () => {
    expect(graphicsOf('indirectLight=studio,lamps=12,bloom=false,exposure=-0.5')).toEqual({
      indirectLight: 'studio',
      lamps: 12,
      bloom: false,
      exposure: -0.5,
    });
  });

  it('overlay-shots keeps the baked layers --light names', () => {
    expect(lightOf('lamps,sky')).toBe('lamps,sky');
    expect(lightOf('none')).toBe('none');
  });

  it('overlay-shots refuses an output inside the repository', async () => {
    expect((await run(overlay(), ['staging', '--out', path.join(REPO, 'shots'), 'abc'])).code).toBe(
      EXIT.usage,
    );
  });

  it('tools.sh without a command prints its usage', async () => {
    const { code, err } = await run(tools(), []);
    expect(code).toBe(EXIT.usage);
    expect(err).toContain('tools.sh check | install');
  });
});
