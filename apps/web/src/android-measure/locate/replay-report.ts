import { closePoints, type ReplayDiagnostics, type WindowDiagnostic } from './replay-diagnostics';
import { isOffset, type Residual } from './replay-residuals';
import type { ReplayRow } from './replay';

const pct = (value: number | null) => (value === null ? '–' : `${(value * 100).toFixed(1)}%`);
const seconds = (value: number) => `${(value / 1000).toFixed(2)} s`;
const cm = (metres: number) => (metres * 100).toFixed(1);
const signedCm = (metres: number) => `${metres >= 0 ? '+' : ''}${cm(metres)}`;
const cell = (value: string) => value.replace(/[|\r\n]/g, ' ');

export function surfaceName({ segment, index }: Residual): string {
  const parts = [segment.levelId, segment.featureId, segment.face && `face ${segment.face}`];
  return [...parts.filter(Boolean), `scored segment ${index + 1}`].join(' / ');
}

export function residualLine(surface: Residual): string {
  return `${surfaceName(surface)}: ${signedCm(surface.offset)} cm median, ${cm(surface.spread)} cm middle-half spread, ${surface.points} points, ${surface.coverage.toFixed(2)} m covered`;
}

function windowLine(window: WindowDiagnostic, number: number): string {
  const { evidence, points, limitation, resets } = window;
  const matched = points.filter(({ match }) => match !== null).length;
  const separation =
    evidence.rivalMoveCm !== null && evidence.rivalTurnDeg !== null
      ? `${evidence.rivalMoveCm.toFixed(1)} cm / ${evidence.rivalTurnDeg.toFixed(1)}°`
      : '–';
  return `| ${number} | ${pct(evidence.best)} / ${pct(evidence.rival)} | ${separation} | ${pct(evidence.row.positionMargin ?? null)} | ${closePoints(window)} / ${matched} / ${points.length - matched} | ${resets} | ${limitation ?? '–'} |`;
}

export function diagnosticsMarkdown(diagnostics: ReplayDiagnostics): string {
  const { windows, resets, taps, repeats, result } = diagnostics;
  const suspects = windows.flatMap((window, index) =>
    window.surfaces
      .filter(isOffset)
      .slice(0, 4)
      .map((surface) => {
        const caution = window.limitation ? ` (${window.limitation})` : '';
        return `- Window ${index + 1}${caution}: ${cell(residualLine(surface))}.`;
      }),
  );
  return [
    '### Observation diagnostics',
    '',
    '| Window | Best / distinct rival | Rival separation | Position margin | Within 5 cm / associated total / unassigned | Resets | Limitation |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...windows.map((window, index) => windowLine(window, index + 1)),
    '',
    `- Recorded landmark taps: ${taps.length} with a saved pose.`,
    ...(resets.length
      ? [
          `- Tracking resets: ${resets.map(({ t, transformed }) => `${seconds(t)} (${transformed ? 'transform applied' : 'no transform'})`).join(', ')}.`,
        ]
      : []),
    '',
    '### Offsets to inspect',
    '',
    ...repeats.map(
      ({ surface, windows, min, max }) =>
        `- Repeated in windows ${windows.join(', ')}: ${cell(surfaceName(surface))}, ${signedCm(min)} to ${signedCm(max)} cm. Check this surface against an independent measurement.`,
    ),
    ...(repeats.length ? [] : ['- No consistent offset repeated across qualifying windows.']),
    ...suspects,
    '',
    'Residuals are measured after fitting. They can reflect tracking or alignment error. Positive offsets point right when looking from the segment start towards its end.',
    '',
    'Effective matcher settings',
    '',
    '```json',
    JSON.stringify(result.params, null, 2),
    '```',
  ].join('\n');
}

const windowKey = ({ kind, from, to }: ReplayRow) => `${kind}:${from}:${to}`;

export function comparisonMarkdown(before: readonly ReplayRow[], after: readonly ReplayRow[]) {
  const byWindow = new Map(after.map((row) => [windowKey(row), row]));
  const pairs = before.flatMap((row) => {
    const other = byWindow.get(windowKey(row));
    return other ? [{ row, other }] : [];
  });
  const gained = pairs.filter(
    ({ row, other }) => row.outcome !== 'accepted' && other.outcome === 'accepted',
  );
  const lost = pairs.filter(
    ({ row, other }) => row.outcome === 'accepted' && other.outcome !== 'accepted',
  );
  return [
    '### Matched-window comparison',
    '',
    `Compared ${pairs.length} matching windows. Gained ${gained.length} accepted outcomes and lost ${lost.length}. Unpaired windows: ${before.length - pairs.length} baseline, ${after.length - pairs.length} comparison.`,
    '',
    '| Kind | Window | Baseline outcome and share | Comparison outcome and share | Share change |',
    '| --- | --- | --- | --- | --- |',
    ...pairs.map(({ row, other }) => {
      const change =
        row.share !== null && other.share !== null
          ? `${((other.share - row.share) * 100).toFixed(1)} pp`
          : '–';
      return `| ${row.kind} | ${seconds(row.from)}–${seconds(row.to)} | ${row.outcome}, ${pct(row.share)} | ${other.outcome}, ${pct(other.share)} | ${change} |`;
    }),
  ].join('\n');
}
