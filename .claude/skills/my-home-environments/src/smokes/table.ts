import type { Environment } from '../environment';
import * as usage from './usage';

export type SmokeName =
  | 'walk-smoke'
  | 'camera-smoke'
  | 'compass-smoke'
  | 'light-smoke'
  | 'mobile-smoke'
  | 'catalog-smoke'
  | 'mcp-app-smoke'
  | 'live-smoke'
  | 'perf-smoke'
  | 'mcp-app-host';

export interface Smoke {
  readonly usage: string;
  readonly program: string;
  readonly environments: readonly Environment[];
  readonly out: {
    readonly suffix: string;
    readonly extension: '.png' | '.html';
    readonly checked: boolean;
  } | null;
  readonly home: boolean;
  readonly shard: boolean;
  readonly room: boolean;
  readonly minTtlSeconds: number | null;
  readonly photo: boolean;
  readonly key: boolean;
  readonly outsideRepo: boolean;
}

const EVERYWHERE: readonly Environment[] = ['staging', 'production', 'preview'];

const base = {
  environments: EVERYWHERE,
  home: false,
  shard: false,
  room: false,
  minTtlSeconds: null,
  photo: false,
  key: false,
  outsideRepo: false,
} as const;

export const SMOKES: Record<SmokeName, Smoke> = {
  'walk-smoke': {
    ...base,
    usage: usage.walkSmoke,
    program: 'walk-smoke.mjs',
    out: { suffix: 'walk', extension: '.png', checked: false },
  },
  'camera-smoke': {
    ...base,
    usage: usage.cameraSmoke,
    program: 'camera-smoke.mjs',
    out: { suffix: 'camera', extension: '.png', checked: true },
  },
  'compass-smoke': {
    ...base,
    usage: usage.compassSmoke,
    program: 'compass-smoke.mjs',
    out: { suffix: 'compass', extension: '.png', checked: true },
    photo: true,
  },
  'light-smoke': {
    ...base,
    usage: usage.lightSmoke,
    program: 'light-smoke.mjs',
    out: null,
    shard: true,
  },
  'mobile-smoke': {
    ...base,
    usage: usage.mobileSmoke,
    program: 'mobile-smoke.mjs',
    out: { suffix: 'mobile', extension: '.png', checked: true },
    home: true,
    shard: true,
    minTtlSeconds: 2700,
  },
  'catalog-smoke': {
    ...base,
    usage: usage.catalogSmoke,
    program: 'catalog-smoke.mjs',
    environments: ['staging', 'preview'],
    out: { suffix: 'catalog', extension: '.png', checked: true },
    home: true,
    shard: true,
  },
  'mcp-app-smoke': {
    ...base,
    usage: usage.mcpAppSmoke,
    program: 'mcp-app-smoke.mjs',
    out: { suffix: 'mcp-app', extension: '.png', checked: true },
    key: true,
  },
  'live-smoke': {
    ...base,
    usage: usage.liveSmoke,
    program: 'live-smoke.mjs',
    out: null,
  },
  'perf-smoke': {
    ...base,
    usage: usage.perfSmoke,
    program: 'perf-smoke.mjs',
    out: null,
    shard: true,
  },
  'mcp-app-host': {
    ...base,
    usage: usage.mcpAppHost,
    program: 'mcp-app-host.mjs',
    out: { suffix: 'mcp-app', extension: '.html', checked: true },
    room: true,
    key: true,
    outsideRepo: true,
  },
};

export function isBrowserSmoke(smoke: Smoke): boolean {
  return smoke.program !== 'mcp-app-host.mjs';
}
