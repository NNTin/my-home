import { z } from 'zod';
import { UsageError } from '../exit';

export const VIEWS = [
  'default',
  'souterrain',
  'ground-floor',
  'first-floor',
  'orbit-180',
  'steep',
  'phone',
  'default-beautiful',
  'walk-fast',
  'phone-auto',
  'cutaway-fast',
  'cutaway-beautiful',
  'section-fast',
  'section-beautiful',
  'eye-fast',
  'interior-beautiful',
  'eye-beautiful',
  'person-ada',
] as const;

export type View = (typeof VIEWS)[number];

const FAST_ONLY = [
  'souterrain',
  'ground-floor',
  'first-floor',
  'orbit-180',
  'steep',
  'phone',
  'walk-fast',
] as const;

const twinOf = (view: string) => `${view.replace(/-fast$/, '')}-beautiful`;

export const ALL_TIERS: readonly string[] = [...VIEWS, ...FAST_ONLY.map(twinOf)];

export const viewsOf = (set: string | undefined): readonly string[] =>
  set === 'all-tiers' ? ALL_TIERS : VIEWS;

const DESKTOP = ['--viewport', '1280x800', '--path', '/?hints=off&graphics=default&quality=fast'];

function level(name: string): string[] {
  return [
    ...DESKTOP,
    '--click-if-present',
    '.hud-level-trigger',
    '--click',
    `role=radio[name="${name}"s]`,
  ];
}

function twinArgs(view: string): string[] | null {
  const fast = FAST_ONLY.find((base) => twinOf(base) === view);
  if (!fast) return null;
  return (fixedArgs(fast) ?? baseArgs(fast)).map((arg) =>
    arg.replace(/quality=fast(&stepdown=off)?/, 'quality=beautiful&stepdown=off'),
  );
}

const FIXED: Readonly<Record<string, readonly string[]>> = {
  'default-beautiful': [
    '--viewport',
    '1280x800',
    '--path',
    '/?hints=off&graphics=default&quality=beautiful&stepdown=off',
  ],
  'walk-fast': [
    '--viewport',
    '1280x800',
    '--path',
    '/?walk=first&hints=off&graphics=default&quality=fast&stepdown=off',
  ],
  'phone-auto': [
    '--viewport',
    '390x844',
    '--touch',
    '--path',
    '/?hints=off&graphics=default&quality=auto&stepdown=off',
  ],
  'interior-beautiful': [
    '--viewport',
    '1280x800',
    '--path',
    '/?view=eye&room=souterrain-kitchen&hints=off&graphics=default&preset=interior&quality=beautiful&stepdown=off',
  ],
  'person-ada': ['--viewport', '1280x800', '--path', '/catalog/people/ada?animation=idle&frame=0'],
};

const fixedArgs = (view: string): string[] | null => {
  const args = FIXED[view];
  return args ? [...args] : null;
};

export const viewArgs = (view: string): string[] =>
  twinArgs(view) ?? fixedArgs(view) ?? baseArgs(view);

function baseArgs(view: string): string[] {
  switch (view) {
    case 'default':
      return [...DESKTOP];
    case 'souterrain':
      return level('Souterrain');
    case 'ground-floor':
      return level('Ground floor');
    case 'first-floor':
      return level('First floor (attic)');
    case 'orbit-180':
      return [...DESKTOP, '--drag', '600,0'];
    case 'steep':
      return [...DESKTOP, '--drag', '0,250'];
    case 'phone':
      return [
        '--viewport',
        '390x844',
        '--touch',
        '--path',
        '/?hints=off&graphics=default&quality=fast',
      ];
    case 'cutaway-fast':
    case 'cutaway-beautiful':
    case 'section-fast':
    case 'section-beautiful':
    case 'eye-fast':
    case 'eye-beautiful': {
      const [named = '', quality = ''] = view.split('-');
      const shown = named === 'eye' ? 'eye&room=souterrain-kitchen' : named;
      return [
        '--viewport',
        '1280x800',
        '--path',
        `/?view=${shown}&hints=off&graphics=default&quality=${quality}&stepdown=off`,
      ];
    }
    default:
      throw new UsageError(`unknown view '${view}' (views: ${ALL_TIERS.join(' ')} )`);
  }
}

export const ManifestView = z.object({
  view: z.string(),
  args: z.array(z.string()),
  sha256: z.string(),
});

export const Manifest = z.object({
  env: z.string(),
  commit: z.string(),
  shotAt: z.string(),
  browser: z.string(),
  views: z.array(ManifestView),
});
export type Manifest = z.infer<typeof Manifest>;

export function shotAt(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function screenshotErrors(log: string): string | null {
  if (/^errors none/m.test(log)) return null;
  const lines = log.split('\n');
  const start = lines.findIndex((line) => line.startsWith('errors'));
  if (start < 0) return '';
  const end = lines.findIndex((line, i) => i > start && line.startsWith('screenshot'));
  return lines.slice(start, end < 0 ? undefined : end + 1).join('\n');
}

export function browserOf(log: string): string | null {
  return /^browser (.+)$/m.exec(log)?.[1]?.trim() ?? null;
}

export function timeLines(log: string, prefix: string): string[] {
  return log
    .split('\n')
    .filter((line) => line.startsWith('time  ') || line.startsWith('cost  '))
    .map((line) => `${line.slice(0, 6)}${prefix}/${line.slice(6)}`);
}

export function seconds(fromMs: number, toMs: number): string {
  return ((toMs - fromMs) / 1000).toFixed(1);
}
