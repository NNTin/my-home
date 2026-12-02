import type { Captured, CaptureRequest, ViewerCamera, ViewerScene } from '@my-home/shared/viewer';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/core/config';
import { MAX_IMAGE_BYTES, Unavailable, type ToolDescriptor } from '../src/mcp/registry';
import { createRenderer } from '../src/mcp/render';
import { RENDER_TOOLS, TOOLS } from '../src/mcp/tools';
import { PICTURE_URI } from '../src/mcp/viewer';
import { CapturedPlan, CapturedViews } from '../src/read/shapes';
import { createTestApp } from './helpers';
import { keyOf, release, speaker, type TestApp } from './mcp-speaker';

const KITCHEN = 'souterrain-kitchen';
const FRIDGE = 'souterrain-fridge-freezer-1';
const VIEWER = '<!doctype html><html><head><title>my-home viewer</title></head></html>';
const HOST = '<!doctype html><html><head><title>host</title></head></html>';
const CAMERA: ViewerCamera = { position: [1.234, 2.5, 3.456], target: [0, 1, 0], fov: 42.25 };
const NOT_NOW = 'The pictures are not available right now: try again in a moment';

async function jpeg(width: number, height: number, noisy = false): Promise<string> {
  const raw = Buffer.alloc(width * height * 3, 120);
  if (noisy) for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919 + (i >> 3) * 104729) % 256;
  const made = await sharp(raw, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: noisy ? 100 : 80 })
    .toBuffer();
  return made.toString('base64');
}

describe('the 3D pictures on the endpoint (a render service is set)', () => {
  let ctx: TestApp;
  let key: string;
  let clock = new Date('2026-12-01T10:00:00.000Z');
  let asked: { scene: ViewerScene; shots: CaptureRequest[] }[] = [];
  let fails: Error | undefined;
  let noisy = false;
  const { rpc, call } = speaker(
    () => ctx,
    () => key,
  );
  const failure = async (name: string, args: Record<string, unknown>) => {
    const result = await call(name, args);
    expect(result.isError).toBe(true);
    expect(result.content.map((c) => c.type)).toEqual(['text']);
    return JSON.parse(result.content[0]!.text) as { code: string; message: string };
  };
  const views = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args);
    expect(result.isError, result.content[0]?.text).toBeUndefined();
    const answer = CapturedViews.parse(result.structuredContent);
    expect(result.content.map((c) => c.type)).toEqual([
      ...answer.images.map(() => 'image'),
      'text',
    ]);
    expect(JSON.parse(result.content.at(-1)!.text)).toEqual(result.structuredContent);
    for (const picture of result.content.slice(0, -1)) {
      expect(picture.mimeType).toBe('image/jpeg');
      expect(Buffer.from(picture.data!, 'base64').subarray(0, 2).toString('hex')).toBe('ffd8');
    }
    return { answer, result, shots: asked.at(-1)!.shots };
  };

  beforeAll(async () => {
    ctx = await createTestApp(
      { MCP_ENABLED: 'true', MCP_APP_ENABLED: 'true', PUBLIC_ORIGIN: 'https://home.test' },
      {
        viewer: () => VIEWER,
        now: () => clock,
        renderer: (viewer) => {
          expect(viewer).toBe(VIEWER);
          return {
            async shots(scene, shots) {
              asked.push({ scene, shots });
              if (fails) throw fails;
              return Promise.all(
                shots.map(async (shot): Promise<Captured> => ({
                  mimeType: 'image/jpeg',
                  data: await jpeg(shot.width, shot.height, noisy),
                  width: shot.width,
                  height: shot.height,
                  camera: shot.camera ?? CAMERA,
                })),
              );
            },
          };
        },
      },
    );
    await release(ctx);
    key = await keyOf(ctx);
  });

  beforeEach(() => {
    clock = new Date(clock.getTime() + 3_600_000);
    asked = [];
    fails = undefined;
    noisy = false;
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('lists the four picture tools after the app, as the contract (the golden file)', async () => {
    const { result } = await rpc('tools/list');
    const { tools } = result as { tools: ToolDescriptor[] };
    expect(tools.map((t) => t.name)).toEqual([
      ...TOOLS.map((t) => t.name),
      'show_home',
      'get_viewer_scene',
      'capture_top_down',
      'capture_current_view',
      'capture_multiple_angles',
      'capture_selected_object',
    ]);
    const listed = tools.slice(-RENDER_TOOLS.length);
    await expect(
      `${JSON.stringify(
        listed.map((tool) => ({
          ...tool,
          scope: RENDER_TOOLS.find((t) => t.name === tool.name)!.scope,
        })),
        null,
        2,
      )}\n`,
    ).toMatchFileSnapshot('./__golden__/mcp-render-tools.json');
    for (const tool of listed) expect(tool._meta).toEqual({ ui: { resourceUri: PICTURE_URI } });
    expect(RENDER_TOOLS.map((t) => t.scope)).toEqual(Array(4).fill('home:read'));
  });

  it('capture_current_view: the whole apartment at 768 by 576 when nothing is given', async () => {
    const { answer, shots } = await views('capture_current_view');
    expect(shots).toEqual([{ width: 768, height: 576, view: { kind: 'apartment' } }]);
    expect(asked[0]!.scene.home.level.id).toBe('souterrain');
    expect(answer).toEqual({
      level: { id: 'souterrain', name: 'Souterrain' },
      room: null,
      piece: null,
      images: [
        {
          index: 0,
          label: 'The Souterrain apartment in 3D',
          mimeType: 'image/jpeg',
          width: 768,
          height: 576,
          taken: {
            kind: 'camera',
            camera: { position: [1.23, 2.5, 3.46], target: [0, 1, 0], fov: 42.3 },
          },
        },
      ],
    });
  });

  it('capture_current_view: one room, and the camera the viewer stated', async () => {
    const room = await views('capture_current_view', { roomId: KITCHEN, width: 512 });
    expect(room.shots).toEqual([
      { width: 512, height: 384, view: { kind: 'room', roomId: KITCHEN } },
    ]);
    expect(room.answer.room).toEqual({ id: KITCHEN, name: 'Kitchen' });
    expect(room.answer.images[0]!.label).toBe('The Kitchen in 3D');
    const stated = await views('capture_current_view', { camera: CAMERA });
    expect(stated.shots).toEqual([{ width: 768, height: 576, camera: CAMERA }]);
    expect(stated.answer.images[0]!.label).toBe("The viewer's current view");
  });

  it('capture_current_view: refuses a camera far away, a fov out of range and an unknown room', async () => {
    for (const camera of [
      { ...CAMERA, position: [5000, 2, 0] },
      { ...CAMERA, target: [0, -900, 0] },
      { ...CAMERA, fov: 120 },
      { ...CAMERA, fov: 1 },
      { ...CAMERA, target: CAMERA.position },
    ]) {
      expect((await failure('capture_current_view', { camera })).code, JSON.stringify(camera)).toBe(
        'invalid',
      );
    }
    expect((await failure('capture_current_view', { roomId: 'no-such-room' })).code).toBe(
      'not-found',
    );
    expect((await failure('capture_current_view', { width: 4096 })).code).toBe('invalid');
    expect((await failure('capture_current_view', { homeId: 'no-such-home' })).code).toBe(
      'not-found',
    );
    expect(asked).toEqual([]);
  });

  it('capture_multiple_angles: four pictures in one answer, or as many as asked', async () => {
    const four = await views('capture_multiple_angles');
    expect(four.shots).toEqual(
      [0, 1, 2, 3].map((index) => ({
        width: 640,
        height: 480,
        view: { kind: 'angle', index, count: 4 },
      })),
    );
    expect(four.answer.images.map((i) => [i.index, i.label])).toEqual([
      [0, 'The Souterrain apartment, angle 1 of 4'],
      [1, 'The Souterrain apartment, angle 2 of 4'],
      [2, 'The Souterrain apartment, angle 3 of 4'],
      [3, 'The Souterrain apartment, angle 4 of 4'],
    ]);
    expect(asked).toHaveLength(1);
    const two = await views('capture_multiple_angles', { roomId: KITCHEN, angles: 2 });
    expect(two.shots.map((s) => s.view)).toEqual([
      { kind: 'angle', index: 0, count: 2, roomId: KITCHEN },
      { kind: 'angle', index: 1, count: 2, roomId: KITCHEN },
    ]);
    expect((await failure('capture_multiple_angles', { angles: 5 })).code).toBe('invalid');
    expect((await failure('capture_multiple_angles', { angles: 1 })).code).toBe('invalid');
  });

  it('capture_selected_object: a piece of furniture or a window by its use id', async () => {
    const piece = await views('capture_selected_object', { useId: FRIDGE });
    expect(piece.shots).toEqual([
      { width: 768, height: 576, view: { kind: 'piece', useId: FRIDGE } },
    ]);
    expect(piece.answer.piece?.id).toBe(FRIDGE);
    expect(piece.answer.images[0]!.label).toBe(`Close-up of ${piece.answer.piece!.name}`);
    const opening = asked[0]!.scene.home.openings[0]!;
    expect((await views('capture_selected_object', { useId: opening.id })).answer.piece).toEqual({
      id: opening.id,
      name: opening.name,
    });
    expect(await failure('capture_selected_object', { useId: 'no-such-piece' })).toEqual({
      code: 'invalid',
      message:
        'Piece "no-such-piece" is not in the apartment the viewer shows: list_furniture, list_openings or search find an id',
    });
    expect((await failure('capture_selected_object', {})).code).toBe('invalid');
  });

  it('capture_top_down: the drawing as before, and the model from above with style "render"', async () => {
    const drawn = await call('capture_top_down');
    expect(CapturedPlan.parse(drawn.structuredContent).images[0]!.mimeType).toBe('image/png');
    expect(asked).toEqual([]);
    const result = await call('capture_top_down', { style: 'render', roomId: KITCHEN });
    expect(result.isError, result.content[0]?.text).toBeUndefined();
    expect(asked[0]!.shots).toEqual([
      { width: 1024, height: 768, view: { kind: 'top', roomId: KITCHEN } },
    ]);
    expect(result.content.map((c) => c.type)).toEqual(['image', 'text']);
    expect(result.structuredContent).toMatchObject({
      room: { id: KITCHEN, name: 'Kitchen' },
      images: [
        {
          label: 'The Kitchen in 3D from above',
          mimeType: 'image/jpeg',
          taken: { kind: 'camera' },
        },
      ],
    });
  });

  it('shrinks a picture that is over the size a client takes', async () => {
    noisy = true;
    const big = Buffer.from(await jpeg(1024, 768, true), 'base64');
    expect(big.length).toBeGreaterThan(MAX_IMAGE_BYTES);
    const { result } = await views('capture_current_view', { width: 1024 });
    const sent = Buffer.from(result.content[0]!.data!, 'base64');
    expect(sent.length).toBeLessThan(big.length);
    expect((await sharp(sent).metadata()).width).toBe(1024);
  });

  it('answers "unavailable" when the render service fails, with no picture', async () => {
    fails = new Unavailable(NOT_NOW);
    expect(await failure('capture_current_view', {})).toEqual({
      code: 'unavailable',
      message: NOT_NOW,
    });
    expect((await failure('capture_top_down', { style: 'render' })).code).toBe('unavailable');
    expect((await call('capture_top_down')).isError).toBeUndefined();
  });

  it('limits the 3D pictures to six a minute for a grant, and leaves the drawing its own limit', async () => {
    for (const name of [
      'capture_current_view',
      'capture_multiple_angles',
      'capture_current_view',
      'capture_current_view',
      'capture_current_view',
    ]) {
      expect((await call(name)).isError, name).toBeUndefined();
    }
    expect(
      (await call('capture_top_down', { style: 'render' })).isError,
      'the sixth',
    ).toBeUndefined();
    for (const [name, args] of [
      ['capture_current_view', {}],
      ['capture_selected_object', { useId: FRIDGE }],
      ['capture_top_down', { style: 'render' }],
    ] as const) {
      const limited = await call(name, args);
      expect(limited.isError, name).toBe(true);
      expect(JSON.parse(limited.content[0]!.text)).toMatchObject({ code: 'limited' });
    }
    expect(asked).toHaveLength(6);
    expect((await call('capture_top_down')).isError).toBeUndefined();
    expect((await call('show_home')).isError).toBeUndefined();
    clock = new Date(clock.getTime() + 61_000);
    expect((await call('capture_current_view')).isError).toBeUndefined();
  });
});

describe('the client of the render service (createRenderer)', () => {
  const scene = { contract: 1 } as ViewerScene;
  const shots: CaptureRequest[] = [{ width: 640, height: 480, view: { kind: 'apartment' } }];
  const picture: Captured = {
    mimeType: 'image/jpeg',
    data: 'AAAA',
    width: 640,
    height: 480,
    camera: { position: [1, 2, 3], target: [0, 0, 0], fov: 40 },
  };
  const answering = (status: number, body: unknown) => {
    const sent: { url: string; body: unknown; signal: unknown }[] = [];
    const renderer = createRenderer({
      url: 'http://render:8080',
      viewer: VIEWER,
      host: HOST,
      fetch: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(init.body as string), signal: init.signal });
        return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
      }) as typeof fetch,
    });
    return { sent, renderer };
  };

  it('posts the viewer, the host page, the scene and the shots, and answers the pictures', async () => {
    const { sent, renderer } = answering(200, { images: [picture] });
    expect(await renderer.shots(scene, shots)).toEqual([picture]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe('http://render:8080/render');
    expect(sent[0]!.body).toEqual({ viewer: VIEWER, host: HOST, scene, shots });
    expect(sent[0]!.signal).toBeInstanceOf(AbortSignal);
  });

  it('is unavailable on an error status, another count, another shape or no JSON', async () => {
    for (const [status, body] of [
      [502, { error: 'the viewer did not answer' }],
      [200, { images: [] }],
      [200, { images: [picture, picture] }],
      [200, { images: [{ ...picture, mimeType: 'image/png' }] }],
      [200, { images: [picture], more: 1 }],
      [200, 'not json'],
    ] as const) {
      const { renderer } = answering(status, body);
      await expect(renderer.shots(scene, shots), JSON.stringify(body)).rejects.toThrow(
        new Unavailable(NOT_NOW),
      );
    }
  });

  it('is unavailable when the service cannot be reached', async () => {
    const renderer = createRenderer({
      url: 'http://render:8080',
      viewer: VIEWER,
      host: HOST,
      fetch: (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch,
    });
    await expect(renderer.shots(scene, shots)).rejects.toThrow(Unavailable);
  });
});

describe('where the render service is (RENDER_URL)', () => {
  it('is unset unless given, and without its trailing slash', () => {
    expect(loadConfig({}).renderUrl).toBeUndefined();
    expect(loadConfig({ RENDER_URL: 'http://render:8080/' }).renderUrl).toBe('http://render:8080');
  });
});
