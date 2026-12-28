import { useSyncExternalStore } from 'react';
import {
  BACKDROPS,
  GRAPHICS_OPTIONS,
  GRAPHICS_VERSION,
  QUALITIES,
  StoredGraphics,
  type GraphicsChoice,
  type GraphicsChosen,
  type GraphicsOption,
  type Quality,
} from '@my-home/shared';
import { readStored, storedValue, writeStored } from '../storage/stored';

export const GRAPHICS_KEY = 'my-home.graphics';
export const GRAPHICS_PARAMETER = 'graphics';

export type Graphics = Omit<GraphicsChoice, 'backdrop'> & {
  backdrop: GraphicsChoice['backdrop'] | undefined;
};

export function graphicsDefaults(phone: boolean): Graphics {
  return {
    quality: phone ? 'auto' : 'beautiful',
    gpu: 'auto',
    pixelRatio: phone ? '1.5' : '2',
    antialiasing: 'best',
    stepDown: true,
    dynamicLighting: true,
    lamps: phone ? 6 : 12,
    environmentLight: true,
    ambientOcclusion: 'high',
    sun: 'live',
    sunMinute: 720,
    shadows: true,
    sunShadowMap: phone ? 1024 : 2048,
    softShadows: true,
    shadowLamps: phone ? 0 : 4,
    tufts: true,
    effects: true,
    motion: 'system',
    backdrop: undefined,
    renderSamples: 256,
    renderBounces: 8,
    denoiser: 'small',
    renderWidth: 1920,
    handDelegate: 'GPU',
  };
}

export function graphicsAsked(search: string): GraphicsChosen {
  const params = new URLSearchParams(search);
  const asked: GraphicsChosen = {};
  const quality = QUALITIES.find((q) => q === params.get('quality'));
  if (quality) asked.quality = quality;
  if (params.get('stepdown') === 'off') asked.stepDown = false;
  const backdrop = BACKDROPS.find((b) => b === params.get('backdrop'));
  if (backdrop) asked.backdrop = backdrop;
  return asked;
}

export const storedIgnored = (search: string): boolean =>
  new URLSearchParams(search).get(GRAPHICS_PARAMETER) === 'default';

export interface GraphicsSource {
  search: string;
  stored: GraphicsChosen | undefined;
  chosen?: Readonly<Partial<Record<GraphicsOption, unknown>>>;
  phone: boolean;
}

export function resolveGraphics({ search, stored, chosen = {}, phone }: GraphicsSource): Graphics {
  const asked = graphicsAsked(search);
  const kept = storedIgnored(search) ? {} : (stored ?? {});
  const resolved: Record<string, unknown> = { ...graphicsDefaults(phone) };
  for (const option of GRAPHICS_OPTIONS) {
    const value =
      option in chosen ? chosen[option] : (asked[option] ?? kept[option] ?? resolved[option]);
    resolved[option] = value ?? resolved[option];
  }
  return resolved as Graphics;
}

export function customised(stored: GraphicsChosen, phone: boolean): GraphicsOption[] {
  const defaults = graphicsDefaults(phone);
  return GRAPHICS_OPTIONS.filter(
    (option) =>
      option !== 'quality' && stored[option] !== undefined && stored[option] !== defaults[option],
  );
}

interface State {
  stored: GraphicsChosen;
  chosen: Partial<Record<GraphicsOption, unknown>>;
}

const read = (): GraphicsChosen =>
  storedValue(readStored(GRAPHICS_KEY, StoredGraphics))?.value ?? {};

let state: State | undefined;
const listeners = new Set<() => void>();

function current(): State {
  state ??= { stored: read(), chosen: {} };
  return state;
}

function publish(next: State) {
  state = next;
  writeStored(GRAPHICS_KEY, StoredGraphics, { v: GRAPHICS_VERSION, value: next.stored });
  for (const listener of listeners) listener();
}

export function setGraphics<K extends GraphicsOption>(option: K, value: GraphicsChoice[K]): void {
  const { stored, chosen } = current();
  publish({ stored: { ...stored, [option]: value }, chosen: { ...chosen, [option]: value } });
}

export function resetGraphics(): void {
  const chosen = Object.fromEntries(GRAPHICS_OPTIONS.map((option) => [option, undefined]));
  publish({ stored: {}, chosen });
}

export function graphicsNow(phone: boolean, search = window.location.search): Graphics {
  const { stored, chosen } = current();
  return resolveGraphics({ search, stored, chosen, phone });
}

export function storedGraphics(): GraphicsChosen {
  return current().stored;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const snapshot = () => current();

export function useGraphics(phone: boolean): Graphics {
  const now = useSyncExternalStore(subscribe, snapshot, snapshot);
  return resolveGraphics({
    search: window.location.search,
    stored: now.stored,
    chosen: now.chosen,
    phone,
  });
}

export function useStoredGraphics(): GraphicsChosen {
  return useSyncExternalStore(subscribe, snapshot, snapshot).stored;
}

export function resetGraphicsForTests(): void {
  state = undefined;
}

export type { Quality };
