import { HomeModel, HomeSeed } from '@my-home/shared';
import { viewerScene, type ViewerScene } from '@my-home/shared/viewer';
import { describe, expect, it, vi } from 'vitest';
import realHomeJson from '../../../../data/homes/home.json';
import realSeedJson from '../../../../data/homes/home.seed.json';
import {
  BridgeError,
  type Bridge,
  type BridgeHandlers,
  type Host,
  type ToolResult,
} from './bridge';
import { createViewer, MESSAGES, modelLine, SCENE_TOOL } from './controller';
import { frameOf, loadScene } from './load';

const KITCHEN = 'souterrain-kitchen';
const model = HomeModel.parse(structuredClone(realHomeJson));
const seed = HomeSeed.parse(structuredClone(realSeedJson));
const realScene = (): ViewerScene =>
  viewerScene({
    model,
    placements: seed.placements.map((p) => ({
      ...p,
      roomId: null,
      mounting: p.mounting ?? 'floor',
      elevation: p.elevation ?? 0,
    })),
    openingParams: new Map(seed.openingOverrides.map((o) => [o.useId, o.params])),
  });

const HOST: Host = {
  name: 'a host',
  version: '1',
  protocolVersion: '2026-01-26',
  serverTools: true,
  context: { displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] },
};

function harness(scene: () => Promise<ToolResult> = () => answer(realScene())) {
  let handlers: BridgeHandlers = {};
  const calls: [string, Record<string, unknown>][] = [];
  const lines: string[] = [];
  const sizes: [number, number][] = [];
  const bridge: Bridge = {
    connect: () => Promise.resolve(HOST),
    callTool(name, args) {
      calls.push([name, args]);
      return scene();
    },
    updateModelContext(text) {
      lines.push(text);
      return Promise.resolve();
    },
    requestDisplayMode: (mode) => Promise.resolve(mode),
    sizeChanged: (width, height) => void sizes.push([width, height]),
    close: vi.fn(),
  };
  const viewer = createViewer((given) => {
    handlers = given;
    return bridge;
  });
  return { viewer, bridge, calls, lines, sizes, host: () => handlers };
}

const answer = (structuredContent: unknown): Promise<ToolResult> =>
  Promise.resolve({
    content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
    structuredContent: structuredContent as Record<string, unknown>,
  });
const failure = (code: string, message: string): Promise<ToolResult> =>
  Promise.resolve({
    content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
    isError: true,
  });

describe('the scene the view draws (loadScene) from the real home', () => {
  const loaded = loadScene(realScene());
  if (loaded.kind !== 'ready') throw new Error(`not loaded: ${loaded.kind}`);
  const { scene } = loaded;

  it('is the cutaway of the level modelled inside, with Apartment focus on', () => {
    expect(scene.view).toEqual({ kind: 'cutaway', levelId: 'souterrain', apartment: true });
    expect(scene.visibility.showTerrain).toBe(false);
    expect(scene.rooms.map((r) => r.name)).toEqual([
      'Stair hall',
      'Work room',
      'Bath room',
      'Kitchen',
      'Corridor',
      'Living room',
      'Boiler room',
      'Bed room',
    ]);
    expect(scene.apartmentName).toBe('Souterrain apartment');
    expect(scene.notShown).toBe(0);
  });

  it('has the lowered walls of the focus and no site', () => {
    const heights = (walls: typeof scene.base.walls) =>
      walls.filter((w) => w.levelId === 'souterrain').reduce((sum, w) => sum + w.size[1], 0);
    expect(heights(scene.shown.walls)).toBeLessThan(heights(scene.base.walls) * 0.8);
    expect(scene.shown.terrain).toEqual([]);
    expect(scene.shown.outdoorAreas).toEqual([]);
    expect(scene.shown.outbuildings).toEqual([]);
    expect(scene.shown.fences).toEqual([]);
    expect(scene.shown.stairs).toHaveLength(1);
  });

  it('shows the furniture that stands in the apartment, none under the ceiling', () => {
    expect(scene.furniture.length).toBeGreaterThan(15);
    expect(scene.furniture.map((f) => f.id)).toContain('souterrain-fridge-freezer-1');
    expect(scene.furniture.filter((f) => f.mounting === 'ceiling')).toEqual([]);
    expect(scene.furniture.every((f) => f.parts.length > 0)).toBe(true);
  });

  it('frames the whole apartment, or a room as Focus room does', () => {
    const whole = frameOf(scene, null);
    expect(whole.fov).toBe(20);
    expect(whole.corners).toHaveLength(8);
    const kitchen = frameOf(scene, KITCHEN);
    const floor = scene.rooms.find((r) => r.id === KITCHEN)!.floor;
    expect(kitchen.center).toEqual([floor.labelAt[0], floor.y + 1.2, floor.labelAt[2]]);
    expect(kitchen.fov).toBe(20);
    expect(frameOf(scene, 'no-such-room')).toEqual(whole);
  });

  it('refuses a contract number it does not know, and an answer that is no scene', () => {
    expect(loadScene({ ...realScene(), contract: 2 })).toEqual({ kind: 'outdated' });
    expect(loadScene({ contract: 2 })).toEqual({ kind: 'outdated' });
    expect(loadScene({ contract: 1 })).toEqual({ kind: 'invalid' });
    expect(loadScene(undefined)).toEqual({ kind: 'invalid' });
    expect(loadScene({ ...realScene(), extra: true })).toEqual({ kind: 'invalid' });
  });

  it('leaves out a piece and an opening of a type it does not know, and counts them', () => {
    const newer = realScene();
    newer.placements.push({
      ...newer.placements[0]!,
      id: 'a-new-piece',
      typeId: 'furniture.hammock',
    });
    newer.home.openings[0] = { ...newer.home.openings[0]!, typeId: 'window.porthole' };
    const old = loadScene(newer);
    if (old.kind !== 'ready') throw new Error(`not loaded: ${old.kind}`);
    expect(old.scene.notShown).toBe(2);
    expect(old.scene.furniture.map((f) => f.id)).not.toContain('a-new-piece');
    expect(old.scene.base.openings).toHaveLength(scene.base.openings.length - 1);
  });
});

describe("the view's state (createViewer)", () => {
  it('connects, loads the scene through the host and frames the whole apartment', async () => {
    const { viewer, calls } = harness();
    expect(viewer.getState()).toMatchObject({ phase: 'connecting', message: MESSAGES.connecting });
    const seen: string[] = [];
    viewer.subscribe(() => seen.push(viewer.getState().phase));
    await viewer.start();
    expect(calls).toEqual([[SCENE_TOOL, {}]]);
    const state = viewer.getState();
    expect(state).toMatchObject({ phase: 'ready', message: '', focus: null, host: HOST });
    expect(state.frame).toMatchObject({ key: 1, fov: 20 });
    expect(seen).toContain('loading');
    expect(Object.keys(state.timings).sort()).toEqual(['build', 'connect', 'scene']);
  });

  it('takes the focus from the input, before the scene is there and after', async () => {
    const before = harness();
    const starting = before.viewer.start();
    before.host().toolInput?.({ roomId: KITCHEN });
    await starting;
    expect(before.viewer.getState().focus).toBe(KITCHEN);
    expect(before.viewer.getState().frame).toMatchObject(
      frameOf(before.viewer.getState().scene!, KITCHEN),
    );

    const after = harness();
    await after.viewer.start();
    after.host().toolInput?.({ roomId: 'souterrain-bed-room' });
    expect(after.viewer.getState()).toMatchObject({ focus: 'souterrain-bed-room' });
    expect(after.viewer.getState().frame?.key).toBe(2);
    after.host().toolInput?.({});
    expect(after.viewer.getState()).toMatchObject({ focus: null });
    after.host().toolInput?.({ roomId: 'no-such-room' });
    expect(after.viewer.getState()).toMatchObject({ focus: null });
    expect(after.calls).toHaveLength(1);
  });

  it('asks for another home when the input names one', async () => {
    const { viewer, calls, host } = harness();
    await viewer.start();
    host().toolInput?.({ homeId: 'home' });
    expect(calls).toHaveLength(1);
    host().toolInput?.({ homeId: 'another-home', roomId: KITCHEN });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual([SCENE_TOOL, { homeId: 'another-home' }]);
  });

  it('focuses a room on a press of its button, and tells the model one line per state', async () => {
    const { viewer, lines } = harness();
    await viewer.start();
    viewer.drawn();
    viewer.drawn();
    expect(lines).toEqual(['The viewer shows the whole Souterrain apartment.']);
    expect(viewer.getState().timings.firstFrame).toBeGreaterThanOrEqual(0);
    viewer.focusRoom(KITCHEN);
    expect(viewer.getState().focus).toBe(KITCHEN);
    viewer.drawn();
    viewer.drawn();
    viewer.focusRoom(null);
    viewer.drawn();
    expect(lines).toEqual([
      'The viewer shows the whole Souterrain apartment.',
      `The viewer shows the Kitchen (${KITCHEN}).`,
      'The viewer shows the whole Souterrain apartment.',
    ]);
    expect(modelLine(viewer.getState().scene!, 'no-such-room')).toBe(lines[0]);
  });

  it('selects the room whose floor is pressed, without moving the camera', async () => {
    const { viewer } = harness();
    await viewer.start();
    const key = viewer.getState().frame?.key;
    viewer.selectRoom(KITCHEN);
    expect(viewer.getState()).toMatchObject({ selected: KITCHEN, focus: null });
    expect(viewer.getState().frame?.key).toBe(key);
    viewer.selectRoom(undefined);
    expect(viewer.getState().selected).toBeUndefined();
  });

  it('says so, and draws nothing, when the scene is of a contract it does not know', async () => {
    const { viewer } = harness(() => answer({ ...realScene(), contract: 2 }));
    await viewer.start();
    expect(viewer.getState()).toMatchObject({
      phase: 'problem',
      message: 'This viewer is out of date: ask for the home again.',
      scene: undefined,
      frame: undefined,
    });
  });

  it('says how many items an older viewer does not show', async () => {
    const newer = realScene();
    newer.placements[0] = { ...newer.placements[0]!, typeId: 'furniture.hammock' };
    const { viewer } = harness(() => answer(newer));
    await viewer.start();
    expect(viewer.getState()).toMatchObject({
      phase: 'ready',
      message: '1 item is not shown: this viewer is older than the home.',
    });
  });

  it("shows a tool's own sentence when the scene or show_home answers an error", async () => {
    const noHome = harness(() => failure('not-found', 'Home no-such-home not found'));
    await noHome.viewer.start();
    expect(noHome.viewer.getState()).toMatchObject({
      phase: 'problem',
      message: 'Home no-such-home not found',
    });

    const { viewer, host } = harness();
    await viewer.start();
    host().toolResult?.({ content: [{ type: 'text', text: 'fine' }] });
    expect(viewer.getState().phase).toBe('ready');
    host().toolResult?.({
      content: [
        { type: 'text', text: '{"code":"invalid","message":"That room is not modelled inside"}' },
      ],
      isError: true,
    });
    expect(viewer.getState()).toMatchObject({
      phase: 'problem',
      message: 'That room is not modelled inside',
      scene: undefined,
    });
  });

  it('says the connection has ended when the host refuses the call, and that there is no host when none answers', async () => {
    const revoked = harness(() => Promise.reject(new BridgeError('The grant was revoked', -32000)));
    await revoked.viewer.start();
    expect(revoked.viewer.getState()).toMatchObject({ phase: 'problem', message: MESSAGES.ended });

    const alone = harness();
    alone.bridge.connect = () => Promise.reject(new BridgeError('nobody'));
    await alone.viewer.start();
    expect(alone.viewer.getState()).toMatchObject({ phase: 'problem', message: MESSAGES.noHost });
    expect(alone.calls).toEqual([]);
  });

  it('follows the host context, asks for fullscreen and back, and states its size', async () => {
    const { viewer, host, sizes } = harness();
    await viewer.start();
    host().hostContext?.({ ...HOST.context, theme: 'dark' });
    expect(viewer.getState().context.theme).toBe('dark');
    await viewer.toggleFullscreen();
    expect(viewer.getState().context.displayMode).toBe('fullscreen');
    await viewer.toggleFullscreen();
    expect(viewer.getState().context.displayMode).toBe('inline');
    host().hostContext?.({ displayMode: 'inline', availableDisplayModes: ['inline'] });
    await viewer.toggleFullscreen();
    expect(viewer.getState().context.displayMode).toBe('inline');
    viewer.resized(400, 320);
    expect(sizes).toEqual([[400, 320]]);
  });

  it('runs what was registered on teardown, and disposed it closes the bridge and tells nobody', async () => {
    const { viewer, host, bridge, lines } = harness();
    await viewer.start();
    const released = vi.fn();
    viewer.onTeardown(released);
    host().teardown?.();
    expect(released).toHaveBeenCalledTimes(1);
    const listener = vi.fn();
    viewer.subscribe(listener);
    viewer.dispose();
    expect(bridge.close).toHaveBeenCalledTimes(1);
    viewer.drawn();
    expect(lines).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });
});
