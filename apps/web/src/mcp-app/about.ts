import type { HostContext } from '@my-home/shared/viewer';
import type { Host } from './bridge';
import type { Timings } from './controller';

export interface Drawing {
  renderer: string;
  pixelRatio: number;
  canvas: [number, number];
  frameMs: number | undefined;
  textures: { loaded: number; failed: number };
}

const ms = (value: number | undefined) =>
  value === undefined ? 'not measured' : `${Math.round(value)} ms`;

export function aboutMarkdown(
  host: Host | undefined,
  context: HostContext,
  timings: Timings,
  drawing: Drawing | undefined,
): string {
  const size = context.containerDimensions;
  const container = size
    ? Object.entries(size)
        .filter(([, value]) => typeof value === 'number')
        .map(([key, value]) => `${key} ${String(value)}`)
        .join(', ')
    : '';
  const rows: [string, string][] = [
    ['Host', host ? `${host.name} ${host.version}`.trim() : 'none'],
    ['Protocol', host?.protocolVersion || 'not stated'],
    ['Platform', context.platform ?? 'not stated'],
    [
      'Touch',
      context.deviceCapabilities?.touch === undefined
        ? 'not stated'
        : String(context.deviceCapabilities.touch),
    ],
    ['Display mode', context.displayMode ?? 'not stated'],
    ['Display modes offered', (context.availableDisplayModes ?? []).join(', ') || 'not stated'],
    ['Container', container || 'not stated'],
    ['Theme', context.theme ?? 'not stated'],
    ['Renderer', drawing?.renderer ?? 'no picture'],
    [
      'Canvas',
      drawing
        ? `${drawing.canvas[0]} × ${drawing.canvas[1]} px at ratio ${drawing.pixelRatio}`
        : 'no picture',
    ],
    ['Connecting', ms(timings.connect)],
    ['Loading the scene', ms(timings.scene)],
    ['Building the scene', ms(timings.build)],
    ['First picture', ms(timings.firstFrame)],
    ['A frame (median)', ms(drawing?.frameMs)],
    [
      'Texture files',
      drawing
        ? `${drawing.textures.loaded} loaded, ${drawing.textures.failed} failed`
        : 'no picture',
    ],
  ];
  return [
    '### my-home viewer: about this view',
    '',
    '| What | Value |',
    '| --- | --- |',
    ...rows.map(([what, value]) => `| ${what} | ${value.replaceAll('|', '/')} |`),
  ].join('\n');
}
