import { ToolProblem, type DisplayMode, type HostContext } from '@my-home/shared/viewer';
import type { FrameRequest } from '../placements/focus';
import { createScope, latestWins } from '../scope/scope';
import type { Bridge, BridgeHandlers, Host, ToolResult } from './bridge';
import { frameOf, loadScene, type LoadedScene } from './load';

export const APP = { name: 'my-home viewer', version: '1' };
export const SCENE_TOOL = 'get_viewer_scene';

export const MESSAGES = {
  connecting: 'Connecting',
  loading: 'Loading the home',
  noHost: 'This viewer is shown by an AI client: ask it to show the home.',
  ended: 'The connection to my-home has ended: connect again.',
  outdated: 'This viewer is out of date: ask for the home again.',
  invalid: 'The home could not be read: ask for the home again.',
} as const;

export interface Timings {
  connect?: number;
  scene?: number;
  build?: number;
  firstFrame?: number;
}

export interface ViewerState {
  phase: 'connecting' | 'loading' | 'ready' | 'problem';
  message: string;
  host: Host | undefined;
  context: HostContext;
  scene: LoadedScene | undefined;
  focus: string | null;
  selected: string | undefined;
  frame: (FrameRequest & { key: number }) | undefined;
  timings: Timings;
}

export interface Viewer {
  getState(): ViewerState;
  subscribe(listener: () => void): () => void;
  start(): Promise<void>;
  focusRoom(roomId: string | null): void;
  selectRoom(roomId: string | undefined): void;
  drawn(): void;
  toggleFullscreen(): Promise<void>;
  resized(width: number, height: number): void;
  onTeardown(run: () => void): void;
  dispose(): void;
}

export const notShownText = (count: number) =>
  `${count} ${count === 1 ? 'item is' : 'items are'} not shown: this viewer is older than the home.`;

export function modelLine(scene: LoadedScene, focus: string | null): string {
  const room = scene.rooms.find((r) => r.id === focus);
  return room
    ? `The viewer shows the ${room.name} (${room.id}).`
    : `The viewer shows the whole ${scene.apartmentName ?? scene.levelName}.`;
}

function problemOf(result: ToolResult): string | undefined {
  if (!result.isError) return undefined;
  for (const block of result.content ?? []) {
    if (block.text === undefined) continue;
    try {
      const problem = ToolProblem.safeParse(JSON.parse(block.text));
      if (problem.success) return problem.data.message;
    } catch {
      return block.text;
    }
  }
  return MESSAGES.invalid;
}

export type Connect = (handlers: BridgeHandlers) => Bridge;

export function createViewer(
  connect: Connect,
  now: () => number = () => performance.now(),
): Viewer {
  const life = createScope();
  const loads = latestWins();
  const listeners = new Set<() => void>();
  const teardowns = new Set<() => void>();
  let wanted: string | null = null;
  let homeId: string | undefined;
  let told: string | undefined;
  let loadedAt: number | undefined;
  let state: ViewerState = {
    phase: 'connecting',
    message: MESSAGES.connecting,
    host: undefined,
    context: {},
    scene: undefined,
    focus: null,
    selected: undefined,
    frame: undefined,
    timings: {},
  };

  const set = (next: Partial<ViewerState>) => {
    state = { ...state, ...next };
    for (const listener of [...listeners]) listener();
  };
  const fail = (message: string) =>
    set({ phase: 'problem', message, scene: undefined, frame: undefined, selected: undefined });

  const show = (roomId: string | null) => {
    const { scene } = state;
    if (!scene) return;
    const focus = scene.rooms.some((r) => r.id === roomId) ? roomId : null;
    set({
      focus,
      frame: { ...frameOf(scene, focus), key: (state.frame?.key ?? 0) + 1 },
    });
  };

  const load = async () => {
    const run = loads.start();
    const asked = homeId;
    set({ phase: 'loading', message: MESSAGES.loading });
    const from = now();
    let result: ToolResult;
    try {
      result = await bridge.callTool(SCENE_TOOL, asked === undefined ? {} : { homeId: asked });
    } catch {
      if (!run.ended) fail(MESSAGES.ended);
      return;
    }
    if (run.ended) return;
    const problem = problemOf(result);
    if (problem !== undefined) return fail(problem);
    const fetched = now();
    const loaded = loadScene(result.structuredContent);
    if (loaded.kind !== 'ready') return fail(MESSAGES[loaded.kind]);
    loadedAt = now();
    told = undefined;
    set({
      phase: 'ready',
      message: loaded.scene.notShown > 0 ? notShownText(loaded.scene.notShown) : '',
      scene: loaded.scene,
      timings: { ...state.timings, scene: fetched - from, build: loadedAt - fetched },
    });
    show(wanted);
  };

  const bridge = connect({
    toolInput(input) {
      const room = input['roomId'];
      wanted = typeof room === 'string' ? room : null;
      const home = typeof input['homeId'] === 'string' ? input['homeId'] : undefined;
      if (home !== undefined && home !== homeId && home !== state.scene?.homeId) {
        homeId = home;
        if (state.host) void load();
      } else show(wanted);
    },
    toolResult(result) {
      const problem = problemOf(result);
      if (problem !== undefined) {
        loads.start();
        fail(problem);
      }
    },
    hostContext(context) {
      set({ context });
    },
    teardown() {
      for (const run of [...teardowns]) run();
    },
  });

  const tell = async (line: string) => {
    try {
      await bridge.updateModelContext(line);
    } catch {
      told = undefined;
    }
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async start() {
      const from = now();
      let host: Host;
      try {
        host = await bridge.connect(APP);
      } catch {
        if (!life.ended) fail(MESSAGES.noHost);
        return;
      }
      if (life.ended) return;
      set({ host, context: host.context, timings: { connect: now() - from } });
      await load();
    },
    focusRoom(roomId) {
      wanted = roomId;
      show(roomId);
    },
    selectRoom(roomId) {
      set({ selected: roomId });
    },
    drawn() {
      const { scene, focus } = state;
      if (!scene || life.ended) return;
      if (state.timings.firstFrame === undefined && loadedAt !== undefined)
        set({ timings: { ...state.timings, firstFrame: now() - loadedAt } });
      const line = modelLine(scene, focus);
      if (line === told) return;
      told = line;
      void tell(line);
    },
    async toggleFullscreen() {
      const mode: DisplayMode =
        state.context.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
      if (!(state.context.availableDisplayModes ?? []).includes(mode)) return;
      let shown: DisplayMode;
      try {
        shown = await bridge.requestDisplayMode(mode);
      } catch {
        return;
      }
      if (!life.ended) set({ context: { ...state.context, displayMode: shown } });
    },
    resized(width, height) {
      bridge.sizeChanged(width, height);
    },
    onTeardown(run) {
      teardowns.add(run);
    },
    dispose() {
      life.end();
      loads.start();
      listeners.clear();
      teardowns.clear();
      bridge.close();
    },
  };
}
