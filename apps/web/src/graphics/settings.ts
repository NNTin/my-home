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
import { graphicsDefaults, type Graphics } from './defaults';

export { graphicsDefaults, type Graphics } from './defaults';

export const GRAPHICS_KEY = 'my-home.graphics';
export const GRAPHICS_PARAMETER = 'graphics';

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

export function graphicsLine(graphics: Graphics, phone: boolean): string {
  const defaults = graphicsDefaults(phone);
  const changed = GRAPHICS_OPTIONS.filter(
    (option) => option !== 'quality' && graphics[option] !== defaults[option],
  ).map((option) => `${option} ${String(graphics[option])}`);
  return changed.length === 0 ? 'defaults' : changed.join(', ');
}

export const fixedSunMinute = (graphics: Graphics): number | undefined =>
  graphics.sun === 'fixed' ? graphics.sunMinute : undefined;

export type GpuPower = 'high-performance' | 'low-power';

export function gpuPower(gpu: Graphics['gpu']): { powerPreference?: GpuPower } {
  if (gpu === 'performance') return { powerPreference: 'high-performance' };
  if (gpu === 'battery') return { powerPreference: 'low-power' };
  return {};
}

interface State {
  stored: GraphicsChosen;
  chosen: Partial<Record<GraphicsOption, unknown>>;
  loadedGpu: Graphics['gpu'];
}

const read = (): GraphicsChosen =>
  storedValue(readStored(GRAPHICS_KEY, StoredGraphics))?.value ?? {};

let state: State | undefined;
const listeners = new Set<() => void>();

function current(): State {
  if (!state) {
    const stored = read();
    const { gpu } = resolveGraphics({ search: window.location.search, stored, phone: false });
    state = { stored, chosen: {}, loadedGpu: gpu };
  }
  return state;
}

export const gpuAtLoad = (): Graphics['gpu'] => current().loadedGpu;

function publish(next: Omit<State, 'loadedGpu'>) {
  state = { ...next, loadedGpu: current().loadedGpu };
  writeStored(GRAPHICS_KEY, StoredGraphics, { v: GRAPHICS_VERSION, value: next.stored });
  for (const listener of listeners) listener();
}

export function setGraphics<K extends GraphicsOption>(option: K, value: GraphicsChoice[K]): void {
  const { stored, chosen } = current();
  publish({ stored: { ...stored, [option]: value }, chosen: { ...chosen, [option]: value } });
}

export function clearGraphics(option: GraphicsOption): void {
  const { stored, chosen } = current();
  const kept: GraphicsChosen = { ...stored };
  delete kept[option];
  publish({ stored: kept, chosen: { ...chosen, [option]: undefined } });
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
