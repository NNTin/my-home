import { KEY_BINDINGS_VERSION, KeySlots, StoredKeyBindings } from '@my-home/shared';
import { useSyncExternalStore } from 'react';
import {
  actionFor,
  ACTIONS,
  keyLabel,
  matchesKeys,
  normalizeChord,
  type Action,
  type ActionId,
  type Context,
} from './actions';
import { readStored, storedValue, writeStored } from '../storage/stored';

export const BINDINGS_KEY = 'my-home.keys';
export const SLOTS = 2;

type Saved = Partial<Record<ActionId, (string | null)[]>>;

export const FIXED: ReadonlySet<ActionId> = new Set(['escape']);

let saved: Saved = load();
export let persistent = true;
let version = 0;
const listeners = new Set<() => void>();

function load(): Saved {
  const stored = storedValue(readStored(BINDINGS_KEY, StoredKeyBindings));
  const out: Saved = {};
  if (!stored) return out;
  for (const action of ACTIONS) {
    const parsed = KeySlots.safeParse(stored.bindings[action.id]);
    if (!parsed.success || parsed.data.length > SLOTS || FIXED.has(action.id)) continue;
    const slots = parsed.data;
    if (slots.every((s) => s === null || !reserved(s))) out[action.id] = slots;
  }
  return out;
}

function save() {
  persistent = writeStored(BINDINGS_KEY, StoredKeyBindings, {
    v: KEY_BINDINGS_VERSION,
    bindings: saved,
  });
  version++;
  for (const listener of listeners) listener();
}

export function slotsOf(id: ActionId): (string | null)[] {
  const action = ACTIONS.find((a) => a.id === id)!;
  const own = saved[id];
  const defaults = action.keys.map(normalizeChord);
  return Array.from({ length: SLOTS }, (_, i) => (own ? (own[i] ?? null) : (defaults[i] ?? null)));
}

export const bindingsOf = (id: ActionId): string[] =>
  slotsOf(id).filter((c): c is string => c !== null);

export const customized = (id: ActionId) => saved[id] !== undefined;

const BROWSER = new Set([
  'a',
  'c',
  'd',
  'f',
  'l',
  'n',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'v',
  'w',
  'x',
  'tab',
  'shift+t',
  'shift+n',
  'shift+tab',
]);
export function reserved(chord: string): boolean {
  if (['Tab', 'Shift+Tab', 'Enter', ' ', 'Escape', 'Shift+Escape'].includes(chord)) return true;
  if (/(^|\+)Alt\+/.test(chord) || /^F\d+$/.test(chord.replace(/^.*\+/, ''))) return true;
  const mod = /^(Mod|Ctrl)\+(.+)$/.exec(chord);
  return mod !== null && BROWSER.has(mod[2]!.toLowerCase());
}

const overlap = (a: Action, b: Action) =>
  a.contexts.includes('viewer') ||
  b.contexts.includes('viewer') ||
  a.contexts.some((c: Context) => b.contexts.includes(c));

export function conflictFor(id: ActionId, chord: string): Action | undefined {
  const me = ACTIONS.find((a) => a.id === id)!;
  return ACTIONS.find((a) => a.id !== id && overlap(me, a) && bindingsOf(a.id).includes(chord));
}

export function setSlot(id: ActionId, slot: number, chord: string | null, taking?: ActionId) {
  if (FIXED.has(id) || (chord !== null && reserved(chord))) return;
  const next: Saved = { ...saved, [id]: slotsOf(id).map((c, i) => (i === slot ? chord : c)) };
  if (taking && chord !== null) next[taking] = slotsOf(taking).map((c) => (c === chord ? null : c));
  saved = next;
  save();
}

export function resetAction(id: ActionId, reassign = false): Action | undefined {
  const defaults = ACTIONS.find((a) => a.id === id)!.keys.map(normalizeChord);
  const rest: Saved = { ...saved };
  delete rest[id];
  const clashes = defaults.flatMap((c) => {
    const other = conflictFor(id, c);
    return other ? [[other, c] as const] : [];
  });
  if (clashes.length && !reassign) return clashes[0]![0];
  const next = rest;
  for (const [other, chord] of clashes)
    next[other.id] = slotsOf(other.id).map((c) => (c === chord ? null : c));
  saved = next;
  save();
  return undefined;
}

export function restoreAll() {
  saved = {};
  save();
}

export const anyCustomized = () => Object.keys(saved).length > 0;

export function reloadBindings() {
  saved = load();
  version++;
  for (const listener of listeners) listener();
}

export function useBindings(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version,
    () => version,
  );
}

export const boundAction = (chord: string, context: Exclude<Context, 'viewer'>) =>
  actionFor(chord, context, (a) => bindingsOf(a.id));

export const heldAction = (chord: string): ActionId | undefined =>
  ACTIONS.find((a) => a.kind === 'hold' && matchesKeys(bindingsOf(a.id), chord))?.id;

export function hint(id: ActionId): string {
  const first = bindingsOf(id)[0];
  return first ? ` (${keyLabel(first)})` : '';
}
