import { createHash } from 'node:crypto';
import path from 'node:path';
import { HomeModel } from '@my-home/shared';
import { arLayoutProposal } from './walk-geometry-proposal';
import { locateMap, type LocateMap } from './src/android-measure/locate/map';
import { readRecording, type Recording } from './src/android-measure/locate/recording';
import {
  doorWidth,
  measureGeometry,
  wallSpan,
  type SpanRequest,
} from './src/android-measure/locate/walk-geometry';
import {
  anchorWalk,
  type AnchoredWalk,
  type MeasuredMark,
} from './src/android-measure/locate/walk-geometry-anchors';

interface WalkInput {
  recording: string;
  marks: MeasuredMark[];
}

interface Manifest {
  walks: WalkInput[];
  spans: SpanRequest[];
  compareModel?: string;
  baseModel?: string;
}

type Read = (file: string) => Promise<Uint8Array>;
const decode = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('Each geometry manifest entry must be an object');
  return value as Record<string, unknown>;
}

function measuredMark(value: unknown): MeasuredMark {
  const { n, x, z } = objectOf(value);
  if (
    typeof n !== 'number' ||
    !Number.isSafeInteger(n) ||
    n < 1 ||
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof z !== 'number' ||
    !Number.isFinite(z)
  )
    throw new Error('Each mark needs a positive marker number n and measured x and z in metres');
  return { n, x, z };
}

function walkInput(value: unknown): WalkInput {
  const { recording, marks } = objectOf(value);
  if (typeof recording !== 'string' || recording.trim() === '' || !Array.isArray(marks))
    throw new Error('Each walk needs a recording path and a marks array');
  const measured = marks.map(measuredMark);
  if (new Set(measured.map(({ n }) => n)).size !== measured.length)
    throw new Error('Each measured marker number must be unique within its walk');
  return { recording, marks: measured };
}

function spanInput(value: unknown): SpanRequest {
  const { label, from, to } = objectOf(value);
  if (typeof label !== 'string' || typeof from !== 'string' || typeof to !== 'string')
    throw new Error('Each span needs a label, a from wall face and a to wall face');
  return { label, from, to };
}

export function parseGeometryManifest(value: unknown): Manifest {
  const { walks, spans, compareModel, baseModel } = objectOf(value);
  if (!Array.isArray(walks) || !walks.length)
    throw new Error('The manifest needs at least one walk');
  if (spans !== undefined && !Array.isArray(spans)) throw new Error('Spans must be an array');
  if (compareModel !== undefined && (typeof compareModel !== 'string' || !compareModel.trim()))
    throw new Error('Compare model must be a path to a candidate home.json');
  if (baseModel !== undefined && (typeof baseModel !== 'string' || !baseModel.trim()))
    throw new Error('Base model must be a path to the saved home.json');
  return {
    walks: walks.map(walkInput),
    spans: spans?.map(spanInput) ?? [],
    ...(compareModel !== undefined && { compareModel }),
    ...(baseModel !== undefined && { baseModel }),
  };
}

const metres = (value: number | null) => (value === null ? '–' : value.toFixed(3));
const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ');

function measurementReport(
  map: LocateMap,
  walks: readonly AnchoredWalk[],
  spans: readonly SpanRequest[],
) {
  const measured = measureGeometry({ map, walks: walks.map(({ views }) => views) });
  const evidence = [...measured.rows.values()].sort((a, b) => a.key.localeCompare(b.key));
  return [
    ...(!evidence.length ? ['No features had sufficient anchored depth coverage.', ''] : []),
    '| Feature | Walk | Offset (m) | P10–P90 spread (m) | Views | Feature coverage (m) | View along feature | Agreement across walks |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...evidence.flatMap(({ key, repeated, evidence }) =>
      evidence.map(
        (e) =>
          `| ${cell(key)} | ${e.walk} | ${metres(e.offsetM)} | ${metres(e.spreadM)} | ${e.views} | ${metres(e.spanM)} | ${e.viewSide} | ${repeated ? 'repeated' : 'insufficient'} |`,
      ),
    ),
    '',
    '| Dimension | Model (m) | Observed across walks (m) |',
    '| --- | --- | --- |',
    ...(map.recovery?.doors ?? []).map((door) => {
      const width = doorWidth(measured, door);
      return `| Door ${cell(door.id)} | ${metres(width.modelM)} | ${metres(width.observedM)} |`;
    }),
    ...spans.map((request) => {
      const span = wallSpan(measured, request);
      return `| ${cell(request.label)} | ${metres(span?.modelM ?? null)} | ${metres(span?.observedM ?? null)} |`;
    }),
  ].join('\n');
}

type Header = Recording['header'];

function sameGeometry(header: Header, reference: Header) {
  return (
    header.start.homeId === reference.start.homeId &&
    header.start.figure.levelId === reference.start.figure.levelId &&
    header.modelSha256 === reference.modelSha256 &&
    JSON.stringify(header.map) === JSON.stringify(reference.map)
  );
}

async function loadWalks(inputs: readonly WalkInput[], directory: string, read: Read) {
  const seen = new Set<string>();
  const walks: AnchoredWalk[] = [];
  let first: Header | undefined;
  for (const { recording, marks } of inputs) {
    const capture = await readRecording(await read(path.resolve(directory, recording)));
    const { header } = capture;
    const identity = JSON.stringify([header.startedAt, header.endedAt, header.commit]);
    if (seen.has(identity)) throw new Error('Use separate recordings for repeated evidence');
    seen.add(identity);
    first ??= header;
    if (!sameGeometry(header, first))
      throw new Error(
        'Use recordings of the same home, floor, and captured geometry in one manifest',
      );
    walks.push(anchorWalk(capture, marks));
  }
  if (!first?.map.recovery)
    throw new Error('Geometry needs a recording with the captured room model');
  return { header: first, walks };
}

function referenceReport(walks: readonly AnchoredWalk[]) {
  return walks.map(({ sections, views }, i) => {
    const references = sections.map(({ marks, rmsM }) => `${marks} markers, RMS ${metres(rmsM)} m`);
    return `- Walk ${i + 1} has ${views.length} depth views bracketed by markers${references.length ? ` (${references.join(', ')})` : ''}.`;
  });
}

export async function geometryFromManifest(file: string, read: Read, proposal = false) {
  const manifest = parseGeometryManifest(decode(await read(file)));
  const directory = path.dirname(file);
  const { header, walks } = await loadWalks(manifest.walks, directory, read);
  const loadModel = async (name: string) =>
    HomeModel.parse(decode(await read(path.resolve(directory, name))));
  if (proposal) {
    if (!manifest.baseModel)
      throw new Error('Set baseModel to the saved layout used by the recordings');
    const change = arLayoutProposal({
      before: await loadModel(manifest.baseModel),
      scans: walks,
      map: header.map,
      modelSha256: header.modelSha256,
    });
    return `${JSON.stringify(change, null, 2)}\n`;
  }
  const candidate = manifest.compareModel && (await loadModel(manifest.compareModel));
  const result = [
    `## Captured geometry · ${header.modelSha256 ?? 'revision unavailable'}`,
    'Only depth between independently measured markers in one uninterrupted tracking section is used. Signed wall offsets follow the left normal of each directed model wall. Jamb offsets follow the wall from the start to the end of the opening.',
    ...referenceReport(walks),
    measurementReport(header.map, walks, manifest.spans),
  ];
  if (candidate) {
    const home = candidate;
    if (home.id !== header.start.homeId)
      throw new Error('The candidate model and the recordings are for different homes');
    const map = locateMap(home, header.start.figure.levelId, header.params.scoredMinM);
    const objects = header.map.recovery?.objects;
    if (map.recovery && objects) map.recovery.objects = objects;
    else if (map.recovery) delete map.recovery.objects;
    const revision = createHash('sha256').update(JSON.stringify(home)).digest('hex');
    result.push(
      `## Candidate geometry · ${revision}`,
      measurementReport(map, walks, manifest.spans),
    );
  }
  return `${result.join('\n\n')}\n`;
}
