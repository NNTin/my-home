export interface AppStates {
  boot: 'loading' | 'ending' | 'gone';
  view: 'moving' | 'settled';
  tier: 'fast' | 'beautiful';
  save: 'saved' | 'pending' | 'saving' | 'offline' | 'signed-out' | 'rejected' | 'conflict';
  figure: 'moving' | 'still';
  live: 'moving' | 'still';
  feed: 'open' | 'connecting' | 'closed';
  share: 'starting' | 'sharing' | 'unavailable';
  map: 'open' | 'closed';
  sheet: 'collapsed' | 'half' | 'full' | 'moving';
  phone:
    | 'none'
    | 'tools'
    | 'map'
    | 'clock'
    | 'level'
    | 'connect'
    | 'furniture-add'
    | 'furniture-inspector';
  session: 'signed-in' | 'signed-out';
  native: 'absent' | 'binding' | 'bound' | 'lost';
  models: 'loading' | 'ready' | 'failed';
  actors: 'moving' | 'still';
  curtains: 'moving' | 'still';
  nav: 'building' | 'ready';
  thumbnails: 'worker' | 'page';
  held: string;
}

export type StateName = keyof AppStates;

export const LAZY_CHUNKS = [
  'render-beautiful',
  'render-views',
  'photos-panel',
  'capture',
  'android-app',
  'render-path',
  'render-denoise',
  'catalog-page',
  'agent-spots-page',
  'type-thumbnail',
  'thumbnail-on-page',
  'thumbnail-renderer',
  'hud-measure',
  'perf-measure',
  'perf-report',
  'depthPrepass',
  'piece-page',
  'pet-page',
  'connect-page',
  'home-viewer',
  'mcp-app',
  'android-measure',
  'colour-wheel',
  'panels',
  'param-controls',
  'graphics-settings',
  'LayoutWorkbench',
  'live-layer',
  'live-status',
  'agent-layer',
  'live-share',
  'model-layer',
  'catalog-pieces',
  'catalog-types',
  'walk-hud',
  'light-layers',
] as const;

export type LazyChunk = (typeof LAZY_CHUNKS)[number];

export const STATE_PREFIX = 'data-app-';
export const CHUNKS_ATTRIBUTE = `${STATE_PREFIX}chunks`;

const attribute = (name: StateName) => `${STATE_PREFIX}${name}`;

const root = () => (typeof document === 'undefined' ? undefined : document.documentElement);

export function publish<K extends StateName>(name: K, value: AppStates[K] | undefined): void {
  const element = root();
  if (!element) return;
  const key = attribute(name);
  if (value === undefined) element.removeAttribute(key);
  else if (element.getAttribute(key) !== value) element.setAttribute(key, value);
}

const owners = new Map<StateName, object>();

export function publisher<K extends StateName>(name: K) {
  const me = {};
  return {
    set(value: AppStates[K]) {
      owners.set(name, me);
      publish(name, value);
    },
    clear() {
      if (owners.get(name) !== me) return;
      owners.delete(name);
      publish(name, undefined);
    },
  };
}

export function chunkLoaded(chunk: LazyChunk): void {
  const element = root();
  if (!element) return;
  const chunks = new Set((element.getAttribute(CHUNKS_ATTRIBUTE) ?? '').split(' ').filter(Boolean));
  if (chunks.has(chunk)) return;
  chunks.add(chunk);
  element.setAttribute(CHUNKS_ATTRIBUTE, [...chunks].sort().join(' '));
}

export interface ChunkLoadedInWorker {
  chunkLoaded: LazyChunk;
}

export function chunkLoadedInWorker(chunk: LazyChunk): void {
  const message: ChunkLoadedInWorker = { chunkLoaded: chunk };
  self.postMessage(message);
}

export function publishedStates(): Partial<AppStates> & { chunks: LazyChunk[] } {
  const element = root();
  const states: Partial<Record<StateName, string>> = {};
  for (const { name, value } of element ? [...element.attributes] : []) {
    if (name.startsWith(STATE_PREFIX) && name !== CHUNKS_ATTRIBUTE) {
      states[name.slice(STATE_PREFIX.length) as StateName] = value;
    }
  }
  const chunks = (element?.getAttribute(CHUNKS_ATTRIBUTE) ?? '').split(' ').filter(Boolean);
  return { ...(states as Partial<AppStates>), chunks: chunks as LazyChunk[] };
}
