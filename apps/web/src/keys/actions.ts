export type Context = 'viewer' | 'orbit' | 'walk' | 'edit';

export type ActionId =
  | 'help'
  | 'escape'
  | 'views'
  | 'map'
  | 'north'
  | 'walk'
  | 'measure'
  | 'curtain'
  | 'forward'
  | 'back'
  | 'strafe-left'
  | 'strafe-right'
  | 'turn-left'
  | 'turn-right'
  | 'rotate'
  | 'rotate-back'
  | 'duplicate'
  | 'delete'
  | 'undo'
  | 'redo';

export interface Action {
  id: ActionId;
  name: string;
  group: 'Viewer' | 'Orbit' | 'Walk' | 'Edit';
  contexts: readonly Context[];
  kind: 'press' | 'hold';
  keys: readonly string[];
}

export const ACTIONS: readonly Action[] = [
  {
    id: 'help',
    name: 'Keyboard shortcuts',
    group: 'Viewer',
    contexts: ['viewer'],
    kind: 'press',
    keys: ['?'],
  },
  {
    id: 'escape',
    name: 'Close what is open, cancel, deselect or leave Walk',
    group: 'Viewer',
    contexts: ['viewer'],
    kind: 'press',
    keys: ['Escape'],
  },
  {
    id: 'views',
    name: 'Open Views',
    group: 'Orbit',
    contexts: ['orbit', 'edit'],
    kind: 'press',
    keys: ['v'],
  },
  {
    id: 'map',
    name: 'Open or close the map',
    group: 'Orbit',
    contexts: ['orbit', 'walk'],
    kind: 'press',
    keys: ['m'],
  },
  {
    id: 'north',
    name: 'Turn the view north-up',
    group: 'Orbit',
    contexts: ['orbit'],
    kind: 'press',
    keys: ['n'],
  },
  {
    id: 'walk',
    name: 'Enter Walk',
    group: 'Orbit',
    contexts: ['orbit'],
    kind: 'press',
    keys: ['Shift+W'],
  },
  {
    id: 'measure',
    name: 'Measure a distance',
    group: 'Orbit',
    contexts: ['orbit'],
    kind: 'press',
    keys: [],
  },
  {
    id: 'curtain',
    name: 'Open or close the curtain',
    group: 'Viewer',
    contexts: ['viewer'],
    kind: 'press',
    keys: ['c'],
  },
  {
    id: 'forward',
    name: 'Walk forward',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['w', 'ArrowUp'],
  },
  {
    id: 'back',
    name: 'Walk back',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['s', 'ArrowDown'],
  },
  {
    id: 'strafe-left',
    name: 'Step left',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['a'],
  },
  {
    id: 'strafe-right',
    name: 'Step right',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['d'],
  },
  {
    id: 'turn-left',
    name: 'Turn left',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['q', 'ArrowLeft'],
  },
  {
    id: 'turn-right',
    name: 'Turn right',
    group: 'Walk',
    contexts: ['walk'],
    kind: 'hold',
    keys: ['e', 'ArrowRight'],
  },
  {
    id: 'rotate',
    name: 'Rotate the selected item',
    group: 'Edit',
    contexts: ['edit'],
    kind: 'press',
    keys: ['r'],
  },
  {
    id: 'rotate-back',
    name: 'Rotate it back',
    group: 'Edit',
    contexts: ['edit'],
    kind: 'press',
    keys: ['Shift+R'],
  },
  {
    id: 'duplicate',
    name: 'Duplicate it',
    group: 'Edit',
    contexts: ['edit'],
    kind: 'press',
    keys: ['Shift+D'],
  },
  {
    id: 'delete',
    name: 'Delete it',
    group: 'Edit',
    contexts: ['edit'],
    kind: 'press',
    keys: ['Delete', 'Backspace'],
  },
  { id: 'undo', name: 'Undo', group: 'Edit', contexts: ['edit'], kind: 'press', keys: ['Mod+Z'] },
  {
    id: 'redo',
    name: 'Redo',
    group: 'Edit',
    contexts: ['edit'],
    kind: 'press',
    keys: ['Mod+Shift+Z', 'Ctrl+Y'],
  },
];

const isMac = () =>
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

export function chordOf(
  e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>,
): string | undefined {
  if (['Shift', 'Control', 'Meta', 'Alt', 'AltGraph', 'CapsLock'].includes(e.key)) return undefined;
  const printed = e.key.length === 1;
  const mod = isMac() ? e.metaKey : e.ctrlKey;
  const parts: string[] = [];
  if (mod) parts.push('Mod');
  else if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  const letter = printed && /\p{L}/u.test(e.key);
  if (e.shiftKey && (!printed || letter)) parts.push('Shift');
  parts.push(printed ? e.key.toLowerCase() : e.key);
  return parts.join('+');
}

export const normalizeChord = (k: string) =>
  k
    .replace(/\+([A-Z])$/, (_, c: string) => `+${c.toLowerCase()}`)
    .replace(/^([A-Z])$/, (c) => c.toLowerCase());

export function matchesKeys(keys: readonly string[], chord: string): boolean {
  const plain = (c: string) => (isMac() ? c : c.replace(/^Mod\+/, 'Ctrl+'));
  return keys.some((k) => plain(normalizeChord(k)) === plain(chord));
}

export function actionFor(
  chord: string,
  context: Exclude<Context, 'viewer'>,
  keysOf: (action: Action) => readonly string[] = (a) => a.keys,
): Action | undefined {
  return ACTIONS.find(
    (a) =>
      a.kind === 'press' &&
      (a.contexts.includes('viewer') || a.contexts.includes(context)) &&
      matchesKeys(keysOf(a), chord),
  );
}

export function keptByTarget(e: KeyboardEvent): boolean {
  if (e.isComposing || e.defaultPrevented) return true;
  const target = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
  if (!target || typeof target.tagName !== 'string') return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return (
    target.tagName === 'INPUT' &&
    !['checkbox', 'radio', 'button', 'range', 'file'].includes((target as HTMLInputElement).type)
  );
}

export function keyLabel(chord: string): string {
  const arrows: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return chord
    .split('+')
    .map((p) =>
      p === 'Mod'
        ? isMac()
          ? '⌘'
          : 'Ctrl'
        : (arrows[p] ?? (p.length === 1 ? p.toUpperCase() : p)),
    )
    .join(isMac() && chord.startsWith('Mod+') ? '' : '+');
}
