import { useEffect, useSyncExternalStore } from 'react';
import {
  BACKDROPS,
  GRAPHICS_OPTIONS,
  GRAPHICS_VERSION,
  PRESETS,
  QUALITIES,
  StoredGraphics,
  type GraphicsChoice,
  type GraphicsChosen,
  type GraphicsOption,
  type Preset,
  type Quality,
} from '@my-home/shared';
import { inScope } from '../scope/scope';
import { readStored, storedValue, writeStored } from '../storage/stored';
import { presetDefaults, type Graphics } from './defaults';
import { devicePreset, PRESET_OPTIONS, PRESET_VALUES } from './presets';

export { graphicsDefaults, presetDefaults, type Graphics } from './defaults';

export const GRAPHICS_KEY = 'my-home.graphics';
export const GRAPHICS_PARAMETER = 'graphics';

export function graphicsAsked(search: string): GraphicsChosen {
  const params = new URLSearchParams(search);
  const asked: GraphicsChosen = {};
  const preset = PRESETS.find((p) => p === params.get('preset'));
  if (preset) asked.preset = preset;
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
  const picked = 'preset' in chosen ? chosen.preset : (asked.preset ?? kept.preset);
  const preset = PRESETS.find((p) => p === picked) ?? devicePreset(phone);
  const resolved: Record<string, unknown> = { ...presetDefaults(preset) };
  for (const option of GRAPHICS_OPTIONS) {
    const value =
      option in chosen ? chosen[option] : (asked[option] ?? kept[option] ?? resolved[option]);
    resolved[option] = value ?? resolved[option];
  }
  return resolved as Graphics;
}

export function customised(graphics: Graphics): GraphicsOption[] {
  const base = presetDefaults(graphics.preset);
  return GRAPHICS_OPTIONS.filter(
    (option) => option !== 'preset' && graphics[option] !== base[option],
  );
}

export const shownPreset = (graphics: Graphics): Preset | 'custom' =>
  PRESET_OPTIONS.every((option) => graphics[option] === PRESET_VALUES[graphics.preset][option])
    ? graphics.preset
    : 'custom';

export function graphicsLine(graphics: Graphics): string {
  const changed = customised(graphics).map((option) => `${option} ${String(graphics[option])}`);
  return [`preset ${graphics.preset}`, ...(changed.length ? [changed.join(', ')] : [])].join('; ');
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

export function setPreset(preset: Preset): void {
  const { stored, chosen } = current();
  const kept: GraphicsChosen = { ...stored, preset };
  for (const option of PRESET_OPTIONS) delete kept[option];
  const cleared = Object.fromEntries(PRESET_OPTIONS.map((option) => [option, undefined]));
  publish({ stored: kept, chosen: { ...chosen, ...cleared, preset } });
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

function followOtherTab(event: Event) {
  if (!(event instanceof StorageEvent)) return;
  if (event.key !== GRAPHICS_KEY && event.key !== null) return;
  const before = current();
  const stored = read();
  if (JSON.stringify(stored) === JSON.stringify(before.stored)) return;
  const chosen = { ...before.chosen };
  for (const option of GRAPHICS_OPTIONS)
    if (stored[option] !== before.stored[option]) chosen[option] = stored[option];
  state = { stored, chosen, loadedGpu: before.loadedGpu };
  for (const listener of listeners) listener();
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
  useEffect(
    () =>
      inScope((scope) => {
        scope.listen(window, 'storage', followOtherTab);
      }),
    [],
  );
  return resolveGraphics({
    search: window.location.search,
    stored: now.stored,
    chosen: now.chosen,
    phone,
  });
}

export function resetGraphicsForTests(): void {
  state = undefined;
}

export type { Quality };
