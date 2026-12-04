import type { AppInfo, FeasibilityCapture } from '@my-home/shared/android';
import type { NativeArrival } from '../native/port';
import { handsLines, type HandsOutcome } from './hands-report';
import { locateLines, type LocateOutcome } from './locate-report';

export const DISPLAY_MODES = ['fullscreen', 'standalone', 'minimal-ui', 'browser'] as const;

export const displayModeOf = (matches: (query: string) => boolean): string =>
  DISPLAY_MODES.find((mode) => matches(`(display-mode: ${mode})`)) ?? 'unknown';

export interface Echo {
  bytes: number;
  ms: number[];
  intact: boolean;
}

export interface Probe {
  what: string;
  type: string;
  status: number;
}

export interface PixelStats {
  widthPx: number;
  heightPx: number;
  distinct: number;
  spread: number;
}

export interface XrResult {
  supported: boolean;
  requested: string[];
  granted: string[];
  overlay: string | null;
  frames: number;
  medianFrameMs: number | null;
  emulatedFrames: number;
  poseFrames: number;
  cameraViews: number;
  camera: { widthPx: number; heightPx: number } | null;
  pixels: PixelStats[];
  overlayTaps: number;
  selectsThroughOverlay: number;
  sakugaFrames: number | null;
  seconds: number;
  endedBy: string;
  error: string | null;
}

export interface MeasureData {
  when: string;
  userAgent: string;
  origin: string;
  commit: string | undefined;
  displayMode: string;
  channel: { state: string; arrival: NativeArrival | undefined; error: string | undefined };
  info: AppInfo | undefined;
  echoes: Echo[];
  checks: { at: string; outcome: string }[];
  thermal: string | undefined;
  binding: string | undefined;
  surface: string | undefined;
  prepare: { ms: number } | { error: string } | undefined;
  captures: FeasibilityCapture[] | undefined;
  appLog: string[] | undefined;
  probes: Probe[];
  xr: XrResult | undefined;
  hands?: HandsOutcome | undefined;
  depth?: HandsOutcome | undefined;
  locates?: readonly LocateOutcome[] | undefined;
  suggestions?: SuggestionMeasure | undefined;
}

export type SuggestionMeasure =
  | {
      elapsedMs: number;
      labels: number;
      objects: number;
      shown: number;
      categoriesOn: string[];
    }
  | { error: string };

function suggestionLines(measure: SuggestionMeasure | undefined): string[] {
  if (!measure) return [`- ${NOT}`];
  if ('error' in measure) return [`- error: \`${measure.error}\``];
  return [
    `- analysis: ${ms(measure.elapsedMs)}`,
    `- labels: ${measure.labels}; objects: ${measure.objects}; suggestions shown: ${measure.shown}`,
    `- categories on: ${measure.categoriesOn.length ? measure.categoriesOn.join(', ') : 'none'}`,
  ];
}

const NOT = 'not measured';
const ms = (value: number | null | undefined) => (value == null ? NOT : `${value.toFixed(1)} ms`);
const median = (values: number[]) => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
};
const row = (...cells: (string | number)[]) => `| ${cells.join(' | ')} |`;

export function pixelStats(rgba: Uint8Array, widthPx: number, heightPx: number): PixelStats {
  const seen = new Set<number>();
  let low = 255;
  let high = 0;
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    const [r, g, b] = [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!];
    seen.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
    const luminance = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
    if (luminance < low) low = luminance;
    if (luminance > high) high = luminance;
  }
  return { widthPx, heightPx, distinct: seen.size, spread: Math.max(0, high - low) };
}

export const realPicture = (stats: PixelStats) => stats.distinct >= 16 && stats.spread >= 24;

function captureLines(capture: FeasibilityCapture, index: number): string[] {
  const lines = [`### Capture ${index + 1}: ${capture.state}`, ''];
  if (capture.failure) lines.push(`- failure: \`${capture.failure}\``);
  if (capture.image) {
    const { widthPx, heightPx, bytes, rotationDegrees, captureMs, persistMs } = capture.image;
    lines.push(
      `- saved image: ${widthPx} × ${heightPx} px, ${bytes} bytes, rotation ${rotationDegrees}°`,
      `- shutter to image: ${ms(captureMs)}; image to durable row: ${ms(persistMs)}`,
    );
  } else lines.push('- saved image: none');
  if (capture.vision) {
    const v = capture.vision;
    lines.push(
      `- ML Kit stream: ${v.frames} frames analysed at ${v.analysisWidthPx} × ${v.analysisHeightPx} px, ${v.dropped} dropped`,
      `- inference: median ${ms(v.medianMs)}, 95th percentile ${ms(v.p95Ms)}`,
      `- most objects in one frame: ${v.objectsMax}; tracking ids seen: ${v.tracked ? 'yes' : 'no'}`,
      `- the still: ${v.stillMs == null ? NOT : `${ms(v.stillMs)}, ${v.stillLabels ?? 0} labels, ${v.stillObjects ?? 0} objects`}`,
    );
    if (v.names)
      lines.push(
        `- names: ${v.names}; objects with a specific name: ${v.specificShare == null ? NOT : `${Math.round(v.specificShare * 100)} %`}${v.names === 'words' ? `; naming a crop: median ${ms(v.namingMedianMs)}` : ''}`,
      );
  } else
    lines.push(
      `- ML Kit stream: ${NOT} (${capture.image ? 'Objects was off in the camera' : 'no photo was kept'})`,
    );
  lines.push(
    capture.thermal
      ? `- thermal status: ${capture.thermal.before} before, ${capture.thermal.after} after`
      : `- thermal status: ${NOT}`,
    '',
  );
  return lines;
}

function xrLines(xr: XrResult | undefined): string[] {
  if (!xr) return [`- ${NOT}`];
  if (!xr.supported)
    return ['- `immersive-ar` is not supported here', `- error: ${xr.error ?? 'none'}`];
  const real = xr.pixels.filter(realPicture).length;
  return [
    `- requested: ${xr.requested.join(', ')}`,
    `- granted: ${xr.granted.join(', ') || 'none reported'}`,
    `- DOM overlay: ${xr.overlay ?? 'none'}`,
    `- frames: ${xr.frames} in ${xr.seconds.toFixed(1)} s, median ${ms(xr.medianFrameMs)}`,
    `- frames with a viewer pose: ${xr.poseFrames}; with an emulated position: ${xr.emulatedFrames}`,
    `- views with a camera image: ${xr.cameraViews}; camera image: ${
      xr.camera ? `${xr.camera.widthPx} × ${xr.camera.heightPx} px` : NOT
    }`,
    `- readbacks: ${xr.pixels.length}, of which ${real} hold a real picture (${
      xr.pixels.map((p) => `${p.distinct} tones, spread ${p.spread}`).join('; ') || 'none'
    })`,
    `- taps on the overlay: ${xr.overlayTaps}; selects that went through it: ${xr.selectsThroughOverlay}`,
    `- Sakuga frames drawn in the overlay: ${xr.sakugaFrames ?? NOT}`,
    `- ended by: ${xr.endedBy}; error: ${xr.error ?? 'none'}`,
  ];
}

export function androidReport(data: MeasureData): string {
  const { info, channel } = data;
  const lines = [
    '## Android feasibility measurement',
    '',
    `- when: ${data.when}`,
    `- page: ${data.origin}, commit ${data.commit ?? 'unknown'}, display mode \`${data.displayMode}\``,
    `- browser: ${data.userAgent}`,
    '',
    '### Channel',
    '',
    `- state: \`${channel.state}\`${channel.error ? `, ${channel.error}` : ''}`,
    channel.arrival
      ? `- the port came with origin \`${channel.arrival.origin}\`, source ${channel.arrival.source}, ${channel.arrival.ports} port, data \`${channel.arrival.data || 'empty'}\``
      : `- the port: none arrived`,
  ];
  if (!channel.arrival)
    lines.push(
      '- without a port the page cannot ask the app: long-press the app\'s icon, open "Channel log", press "Copy the log" and paste it below this report',
    );
  if (info)
    lines.push(
      `- app: ${info.applicationId} ${info.versionName} (${info.versionCode}), ${info.environment}, protocol ${info.protocol.min} to ${info.protocol.max}`,
      `- Android ${info.android.release} (SDK ${info.android.sdk}); browser ${
        info.browser ? `${info.browser.package} ${info.browser.version}` : 'unknown'
      }`,
      `- network permission in the app: ${info.networkPermission ? 'PRESENT' : 'none'}`,
      `- ML Kit: ${info.vision ? `detector ${info.vision.detector}, labeler ${info.vision.labeler}` : 'none'}`,
      `- methods: ${info.methods.join(', ')}`,
    );
  else lines.push(`- app: ${NOT}`);
  lines.push(
    `- thermal status: ${data.thermal ?? NOT}`,
    `- binding to the signed-in principal: ${data.binding ?? NOT}`,
    `- camera surface handed to the app: ${data.surface ?? NOT}`,
    '',
    '### Round trips',
    '',
  );
  if (data.echoes.length === 0) lines.push(`- ${NOT}`);
  else {
    lines.push(
      row('payload', 'runs', 'median', 'slowest', 'intact'),
      row('---', '---', '---', '---', '---'),
    );
    for (const echo of data.echoes)
      lines.push(
        row(
          `${echo.bytes} bytes`,
          echo.ms.length,
          ms(median(echo.ms)),
          ms(echo.ms.length ? Math.max(...echo.ms) : null),
          echo.intact ? 'yes' : 'NO',
        ),
      );
  }
  lines.push('', '### Channel log of the app', '');
  if (data.appLog === undefined) lines.push(`- ${NOT}`);
  else lines.push('```', ...data.appLog, '```');
  lines.push('', '### Channel checks', '');
  if (data.checks.length === 0) lines.push(`- ${NOT}`);
  for (const check of data.checks) lines.push(`- ${check.at}: ${check.outcome}`);
  lines.push('', '### Native camera', '');
  lines.push(
    data.prepare === undefined
      ? `- prepare: ${NOT}`
      : 'error' in data.prepare
        ? `- prepare: failed, ${data.prepare.error}`
        : `- prepare: ${ms(data.prepare.ms)}`,
    data.captures === undefined
      ? `- operations in the ledger: ${NOT}`
      : `- operations in the ledger: ${data.captures.length}`,
    '',
  );
  (data.captures ?? []).forEach((capture, index) => lines.push(...captureLines(capture, index)));
  lines.push('### Requests without a sign-in', '');
  if (data.probes.length === 0) lines.push(`- ${NOT}`);
  for (const probe of data.probes)
    lines.push(`- ${probe.what}: response type \`${probe.type}\`, status ${probe.status}`);
  lines.push('', '### Suggestions', '', ...suggestionLines(data.suggestions));
  lines.push('', '### WebXR', '', ...xrLines(data.xr));
  lines.push('', '### Hands in AR', '', ...handsLines(data.hands));
  lines.push('', '### Depth', '', ...handsLines(data.depth));
  lines.push('', '### Locate', '', ...locateLines(data.locates ?? []), '');
  return lines.join('\n');
}
