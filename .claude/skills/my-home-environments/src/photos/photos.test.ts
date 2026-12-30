import { UseId } from '@my-home/shared';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { photoRequests } from '../commands/photo-requests';
import { photos } from '../commands/photos';
import { photosCopy } from '../commands/photos-copy';
import { EXIT, execute } from '../exit';
import { fakeSite, generated, gid, photo, photoRequest, type Sent, status } from '../fixtures';
import { captureIo } from '../testing';
import { annotateBody, imageMeta, planImages } from './decide';
import { headingToYaw, requestBody } from './requests';

function list<T>(items: T[]) {
  return { items, total: items.length };
}

const fromPhoto = (id: string) => [{ kind: 'photo' as const, id, role: 'base' as const }];

function stagingImages() {
  return [
    generated(6, 'geometry', [
      { kind: 'photo', id: 'ccc', role: 'base' },
      { kind: 'generated', id: gid(2), role: 'geometry' },
    ]),
    generated(5, 'cleanup', fromPhoto('aaa'), 4),
    generated(4, 'cleanup', fromPhoto('aaa')),
    generated(3, 'texture', fromPhoto('zzz')),
    generated(2, 'model-render', []),
    generated(1, 'cleanup', fromPhoto('aaa')),
    generated(0, 'cleanup', fromPhoto('aaa')),
  ];
}

const withSubject = photo('ccc', {
  note: 'third',
  subjects: [{ kind: 'use', id: UseId.parse('w1'), name: 'Window', status: 'current' }],
});

function site() {
  return fakeSite((request: Sent) => {
    const where = `${request.env} ${request.method} ${request.path.split('?')[0]}`;
    switch (where) {
      case 'staging GET /api/homes':
      case 'production GET /api/homes':
        return { items: [] };
      case 'staging GET /api/homes/home/photos':
        return list([
          withSubject,
          photo('bbb', { note: 'second' }),
          photo('aaa', { note: 'first' }),
        ]);
      case 'production GET /api/homes/home/photos':
        return list([photo('aaa', { note: 'first' })]);
      case 'staging GET /api/homes/home/generated-images':
        return list(stagingImages());
      case 'production GET /api/homes/home/generated-images':
        return list([generated(1, 'cleanup', fromPhoto('aaa'))]);
      case 'production GET /api/homes/home/trash':
        return {
          photos: [photo('bbb')],
          requests: [],
          generatedImages: [generated(0, 'cleanup', fromPhoto('aaa'))],
          retentionDays: 30,
        };
      case 'production POST /api/homes/home/photos':
        return status(201, photo('ccc'));
      case 'production POST /api/homes/home/generated-images':
        return status(201, generated(6, 'geometry', []));
    }
    if (request.path.endsWith('/image') || request.path.endsWith('/thumbnail')) {
      return `image-bytes-of-${request.path}`;
    }
    if (request.path.startsWith('/api/photos/')) {
      const id = request.path.split('/')[3] ?? '';
      return id === 'ccc' ? withSubject : photo(id);
    }
    if (request.path.includes('photo-requests')) {
      return request.path.endsWith('photo-requests') || request.path.includes('?')
        ? request.method === 'GET'
          ? { items: [photoRequest('r1')] }
          : status(201, photoRequest('r1'))
        : photoRequest('r1');
    }
    return status(404, { message: 'unexpected' });
  });
}

function homesSite() {
  const fake = site();
  return fake;
}

async function run(command: ReturnType<typeof photos>, args: string[]) {
  const io = captureIo();
  const code = await execute(command, args, io);
  return { code, io };
}

describe('photos.sh (photos.test.sh)', () => {
  it('list prints the photos, uses the first home and encodes the filters in their order', async () => {
    const fake = fakeSite((request) =>
      request.path === '/api/homes'
        ? {
            items: [
              {
                id: 'home',
                name: 'h',
                schemaVersion: 1,
                createdAt: '2026-01-01T00:00:00Z',
                updatedAt: '2026-01-01T00:00:00Z',
              },
            ],
          }
        : list([photo('ccc'), photo('bbb'), photo('aaa')]),
    );
    const { code, io } = await run(photos(fake.connect), [
      'staging',
      'list',
      '--room',
      'souterrain-kitchen',
      '--near',
      '4.5,-6,2',
      '--tag',
      'wall',
    ]);
    expect(code).toBe(EXIT.ok);
    expect((JSON.parse(io.output()) as { id: string }[]).map((p) => p.id)).toEqual([
      'ccc',
      'bbb',
      'aaa',
    ]);
    expect(fake.lines()).toContain(
      'staging GET /api/homes/home/photos?limit=500&offset=0&roomId=souterrain-kitchen&near=4.5%2C-6%2C2&tag=wall',
    );
  });

  it('list reads every page', async () => {
    const fake = fakeSite((request) => {
      const offset = Number(new URL(`https://x${request.path}`).searchParams.get('offset'));
      return { items: [photo(`p${offset}`)], total: 1001 };
    });
    const { io } = await run(photos(fake.connect), ['staging', 'list', '--home', 'home']);
    expect((JSON.parse(io.output()) as unknown[]).length).toBe(3);
    expect(fake.lines().map((line) => /offset=(\d+)/.exec(line)?.[1])).toEqual([
      '0',
      '500',
      '1000',
    ]);
  });

  it('download saves every listed photo, its metadata and its image bytes', async () => {
    const fake = site();
    const dir = mkdtempSync(path.join(tmpdir(), 'photos-test-'));
    const { code, io } = await run(photos(fake.connect), [
      'staging',
      'download',
      '--home',
      'home',
      '--dir',
      dir,
      '--level',
      'souterrain',
    ]);
    expect(code).toBe(EXIT.ok);
    expect(readdirSync(dir)).toHaveLength(6);
    expect(readFileSync(path.join(dir, 'bbb.webp'), 'utf8')).toBe(
      'image-bytes-of-/api/photos/bbb/image',
    );
    expect(io.output().split('\n')[0]).toBe(
      `${dir}/ccc.webp\tKitchen\t2026-01-02T03:04:05.000Z\theading: not recorded\tthird`,
    );
    expect(io.errors()).toBe(`3 photo(s) in ${dir}\n`);
  });

  it('sensors shows where a photo heading came from', async () => {
    const { io } = await run(photos(site().connect), ['staging', 'sensors', 'aaa']);
    expect(JSON.parse(io.output())).toMatchObject({ id: 'aaa', heading: 'not recorded' });
  });

  it('annotate patches the note and merges the tags', async () => {
    const fake = site();
    await run(photos(fake.connect), [
      'staging',
      'annotate',
      'aaa',
      '--note',
      'Sink on the left',
      '--tag',
      'window',
    ]);
    expect(fake.lines()).toContain(
      'staging PATCH /api/photos/aaa {"tags":["wall","window"],"note":"Sink on the left"}',
    );
  });

  it('list --subject filters by subject; --subject must be type: or use:; list refuses --no-subject', async () => {
    const fake = site();
    await run(photos(fake.connect), [
      'staging',
      'list',
      '--home',
      'home',
      '--subject',
      'use:souterrain-kitchen-window',
    ]);
    expect(fake.lines()).toContain(
      'staging GET /api/homes/home/photos?limit=500&offset=0&subject=use%3Asouterrain-kitchen-window',
    );
    expect((await run(photos(fake.connect), ['staging', 'list', '--subject', 'window'])).code).toBe(
      EXIT.usage,
    );
    expect(
      (
        await run(photos(fake.connect), [
          'staging',
          'list',
          '--no-subject',
          'use:souterrain-kitchen-window',
        ])
      ).code,
    ).toBe(EXIT.usage);
  });

  it('annotate links and unlinks subjects, sending the whole list, and keeps one already linked once', async () => {
    const fake = site();
    await run(photos(fake.connect), [
      'staging',
      'annotate',
      'ccc',
      '--subject',
      'use:w2',
      '--subject',
      'type:window.casement',
      '--no-subject',
      'use:w1',
    ]);
    await run(photos(fake.connect), ['staging', 'annotate', 'ccc', '--subject', 'use:w1']);
    expect(fake.lines()).toEqual(
      expect.arrayContaining([
        'staging PATCH /api/photos/ccc {"tags":["wall"],"subjects":[{"kind":"use","id":"w2"},{"kind":"type","id":"window.casement"}]}',
        'staging PATCH /api/photos/ccc {"tags":["wall"],"subjects":[{"kind":"use","id":"w1"}]}',
      ]),
    );
  });

  it.each(['delete', 'purge', 'restore'])('has no %s command', async (command) => {
    const fake = site();
    expect((await run(photos(fake.connect), ['staging', command, 'aaa'])).code).toBe(EXIT.usage);
    expect(fake.sent).toEqual([]);
  });

  it('refuses the preview: photos live on staging and production', async () => {
    expect((await run(photos(site().connect), ['preview', 'list'])).code).toBe(EXIT.usage);
  });

  it('an api error exits 22 and says what answered', async () => {
    const fake = fakeSite(() => status(404, { message: 'no photo' }));
    const { code, io } = await run(photos(fake.connect), ['staging', 'get', 'nope']);
    expect(code).toBe(EXIT.http);
    expect(io.errors()).toMatch(/HTTP 404 from home-staging\.nntin\.xyz\/api\/photos\/nope/);
  });

  it('an answer of another shape fails with the field, exit 1', async () => {
    const fake = fakeSite(() => ({ id: 'aaa' }));
    const { code, io } = await run(photos(fake.connect), ['staging', 'get', 'aaa']);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toMatch(/unexpected shape: homeId/);
  });
});

describe('annotateBody', () => {
  it('sorts and de-duplicates the tags as before', () => {
    expect(
      annotateBody(photo('a', { tags: ['wall', 'door'] }), {
        note: null,
        tags: ['door', 'attic'],
        link: [],
        unlink: [],
      }),
    ).toEqual({ tags: ['attic', 'door', 'wall'] });
  });
});

describe('photo-requests.sh (photos.test.sh)', () => {
  const levels = async (room: string) =>
    ({
      'souterrain-kitchen': 'souterrain',
      'ground-floor-reception': 'ground',
      'first-floor-interior': 'first',
    })[room] ?? null;

  it('create posts an agent request', async () => {
    const fake = site();
    await run(photoRequests(fake.connect, levels), [
      'staging',
      'create',
      '--home',
      'home',
      '--room',
      'souterrain-kitchen',
      '--at',
      '4.5,-6',
      '--heading-deg',
      '90',
      '--reason',
      'Which wall has the window?',
    ]);
    expect(fake.lines()).toContain(
      'staging POST /api/homes/home/photo-requests {"reason":"Which wall has the window?","requester":"agent","roomId":"souterrain-kitchen","position":{"x":4.5,"z":-6},"yaw":-1.5707963267948966}',
    );
  });

  it.each([
    [['--reason', 'x']],
    [['--reason', 'x', '--subject', 'type:window.casement']],
    [['--reason', 'x', '--at', 'north']],
  ])('create %j has no target: usage', async (extra) => {
    expect(
      (await run(photoRequests(site().connect, levels), ['staging', 'create', ...extra])).code,
    ).toBe(EXIT.usage);
  });

  it('create refuses a room above the souterrain, sends nothing, and says how to ask instead', async () => {
    const fake = site();
    const refused = await run(photoRequests(fake.connect, levels), [
      'staging',
      'create',
      '--reason',
      'x',
      '--room',
      'ground-floor-reception',
    ]);
    expect(refused.code).toBe(EXIT.usage);
    const told = await run(photoRequests(fake.connect, levels), [
      'staging',
      'create',
      '--reason',
      'x',
      '--room',
      'first-floor-interior',
    ]);
    expect(told.io.errors()).toContain('garden, the patio or the street: --at X,Z without --room');
    expect(fake.lines().filter((line) => line.includes('/photo-requests'))).toEqual([]);
  });

  it('create with only a use subject; list passes the status; close cancels; close --photo fulfils', async () => {
    const fake = site();
    const command = () => photoRequests(fake.connect, levels);
    await run(command(), [
      'staging',
      'create',
      '--home',
      'home',
      '--subject',
      'use:souterrain-kitchen-window',
      '--reason',
      'test',
    ]);
    await run(command(), ['staging', 'list', '--home', 'home', '--status', 'all']);
    await run(command(), ['staging', 'close', 'r1']);
    await run(command(), ['staging', 'close', 'r1', '--photo', 'aaa']);
    expect(fake.lines()).toEqual([
      'staging POST /api/homes/home/photo-requests {"reason":"test","requester":"agent","subject":{"kind":"use","id":"souterrain-kitchen-window"}}',
      'staging GET /api/homes/home/photo-requests?status=all',
      'staging POST /api/photo-requests/r1/cancel',
      'staging POST /api/photo-requests/r1/fulfil {"photoId":"aaa"}',
    ]);
  });

  it('close shows the refusal of a request the api will not close', async () => {
    const refusal = 'Photo request "done": a fulfilled request cannot become cancelled';
    const fake = fakeSite((request: Sent) =>
      request.path === '/api/photo-requests/done/cancel'
        ? status(409, { statusCode: 409, error: 'Conflict', message: refusal, kind: 'conflict' })
        : status(404, { message: 'unexpected' }),
    );
    const { code, io } = await run(photoRequests(fake.connect, levels), [
      'staging',
      'close',
      'done',
    ]);
    expect(code).toBe(EXIT.http);
    expect(io.errors()).toContain('HTTP 409');
    expect(io.errors()).toContain('a fulfilled request cannot become cancelled');
  });

  it('builds the body in the same order as before', () => {
    expect(
      requestBody({
        reason: 'r',
        room: '',
        level: 'souterrain',
        at: '1,2',
        yaw: headingToYaw(0),
        pitch: 0.1,
        subject: { kind: 'type', id: 'window.casement' },
      }),
    ).toEqual({
      reason: 'r',
      requester: 'agent',
      levelId: 'souterrain',
      position: { x: 1, z: 2 },
      yaw: -0,
      pitch: 0.1,
      subject: { kind: 'type', id: 'window.casement' },
    });
  });
});

describe('photos-copy.sh (photos.test.sh)', () => {
  it('dry run lists what is missing on the destination, counts it and moves nothing', async () => {
    const fake = homesSite();
    const { code, io } = await run(photosCopy(fake.connect), [
      'staging',
      'production',
      '--home',
      'home',
      '--dry-run',
    ]);
    expect(code).toBe(EXIT.ok);
    const lines = io.output().trim().split('\n');
    expect(
      lines.filter((line) => !line.startsWith('ai-')).map((line) => line.split('\t')[0]),
    ).toEqual(['ccc']);
    expect(io.errors()).toContain('1 of 3 photo(s) to copy, 2 already there');
    expect(
      lines
        .filter((line) => line.startsWith('ai-'))
        .map((line) =>
          line
            .split('\t')
            .filter((_, i) => i !== 1)
            .join(' '),
        ),
    ).toEqual([
      `${gid(2)} model-render`,
      `${gid(4)} cleanup`,
      `${gid(5)} cleanup`,
      `${gid(6)} geometry`,
    ]);
    expect(io.errors()).toContain(
      '4 of 7 generated image(s) to copy, 1 skipped for a missing source',
    );
    expect(io.errors()).toContain(`skipped ${gid(3)} (texture): not on the destination: photo:zzz`);
    expect(
      fake.sent.filter((request) => request.method !== 'GET' || request.path.endsWith('/image')),
    ).toEqual([]);
  });

  it('--no-generated lists and asks for photos only', async () => {
    const fake = homesSite();
    const { io } = await run(photosCopy(fake.connect), [
      'staging',
      'production',
      '--home',
      'home',
      '--dry-run',
      '--no-generated',
    ]);
    expect(io.output().trim().split('\t')[0]).toBe('ccc');
    expect(io.errors()).not.toContain('generated image');
    expect(fake.sent.some((request) => request.path.includes('generated-images'))).toBe(false);
  });

  it('copies the missing photo, then the images sources first, and never writes to the source', async () => {
    const fake = homesSite();
    const { code } = await run(photosCopy(fake.connect), [
      'staging',
      'production',
      '--home',
      'home',
      '--since',
      '2026-01-01T00:00:00Z',
    ]);
    expect(code).toBe(EXIT.ok);
    const lines = fake.lines();
    expect(lines).toContain(
      'staging GET /api/homes/home/photos?limit=500&offset=0&since=2026-01-01T00%3A00%3A00Z',
    );
    expect(lines).toContain(
      'staging GET /api/homes/home/generated-images?limit=500&offset=0&since=2026-01-01T00%3A00%3A00Z',
    );
    expect(lines).toContain('staging GET /api/photos/ccc/image');
    expect(lines).toContain(`staging GET /api/generated-images/${gid(6)}/image`);
    const uploads = fake.sent.filter((request) => request.method === 'POST');
    expect(uploads.every((request) => request.env === 'production')).toBe(true);
    const photoUploads = uploads.filter((request) => request.path === '/api/homes/home/photos');
    expect(photoUploads).toHaveLength(1);
    expect(JSON.parse(String(photoUploads[0]?.form?.get('meta')))).toMatchObject({
      id: 'ccc',
      subjects: [{ kind: 'use', id: 'w1' }],
    });
    const metas = uploads
      .filter((request) => request.path === '/api/homes/home/generated-images')
      .map((request) => JSON.parse(String(request.form?.get('meta'))) as Record<string, unknown>);
    expect(metas.map((meta) => meta.id)).toEqual([gid(2), gid(4), gid(5), gid(6)]);
    expect(metas[3]).toEqual({
      id: gid(6),
      kind: 'geometry',
      generator: 'codex',
      sources: [
        { kind: 'photo', id: 'ccc', role: 'base' },
        { kind: 'generated', id: gid(2), role: 'geometry' },
      ],
      prompt: 'p',
      params: { n: 1 },
      note: '',
      tags: ['t'],
      template: 'geometry@1',
      subjects: [{ kind: 'type', id: 'furniture.bed' }],
    });
    expect([
      metas[0]?.kind,
      metas[0]?.generator,
      metas[0]?.sources,
      'template' in (metas[0] ?? {}),
    ]).toEqual(['model-render', 'my-home', [], false]);
    expect(metas[2]?.supersedesId).toBe(gid(4));
    const superseding = generated(5, 'cleanup', fromPhoto('aaa'), 4);
    expect('supersedesId' in imageMeta(superseding, new Set())).toBe(false);
    expect(metas.some((meta) => 'status' in meta)).toBe(false);
    const image = uploads[0]?.form?.get('image');
    expect(image instanceof Blob ? image.type : null).toBe('image/webp');
  });

  it('refuses to copy an environment onto itself', async () => {
    expect((await run(photosCopy(site().connect), ['staging', 'stg', '--dry-run'])).code).toBe(
      EXIT.usage,
    );
  });

  it('an upload that fails names the photo and how far it got, exit 1', async () => {
    const fake = fakeSite((request) => {
      if (request.method === 'POST') return status(500, { message: 'boom' });
      if (request.path.endsWith('/image')) return 'bytes';
      if (request.path.includes('/trash')) return { photos: [], requests: [], retentionDays: 30 };
      return request.env === 'staging' ? list([photo('ccc')]) : list([]);
    });
    const { code, io } = await run(photosCopy(fake.connect), [
      'staging',
      'production',
      '--home',
      'home',
      '--no-generated',
    ]);
    expect(code).toBe(EXIT.error);
    expect(io.errors()).toContain('copying photo ccc failed after 0 photo(s)');
  });
});

describe('planImages', () => {
  it('copies a source before the image made from it, and skips what misses a source', () => {
    const plan = planImages(stagingImages(), new Set([gid(1), gid(0)]), new Set(['aaa', 'ccc']));
    expect(plan.copy.map((image) => image.id)).toEqual([gid(2), gid(4), gid(5), gid(6)]);
    expect(plan.skipped).toEqual([{ id: gid(3), kind: 'texture', missing: ['photo:zzz'] }]);
  });
});
