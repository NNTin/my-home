import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HomeModel, HomeSeed } from '@my-home/shared';
import { locateMap, type LocateMap, type Segment } from './src/android-measure/locate/map';
import { DEFAULT_PARAMS, withOverrides } from './src/android-measure/locate/params';
import { readRecording, type Recording } from './src/android-measure/locate/recording';
import { replayLocate, replayMarkdown } from './src/android-measure/locate/replay';
import { diagnoseReplay } from './src/android-measure/locate/replay-diagnostics';
import { replayOverlay } from './src/android-measure/locate/replay-overlay';
import {
  comparisonMarkdown,
  diagnosticsMarkdown,
} from './src/android-measure/locate/replay-report';
import {
  replayTrajectory,
  trajectoryMarkdown,
} from './src/android-measure/locate/trajectory-replay';
import { withTrajectoryObjects } from './src/android-measure/locate/trajectory-objects';
import { liveMarkdown, replayLive } from './src/android-measure/locate/live-replay';
import { replayedOverlay } from './src/android-measure/locate/trajectory-overlay-replay';
import {
  autoProposal,
  cubeReplay,
  doorsReplay,
  objectsReplay,
  planesReplay,
} from './walk-evidence-cli';
import { geometryFromManifest } from './walk-geometry-cli';
import { walkRecordingMarkdown } from './src/android-measure/locate/walk-recording-report';
import { diagnosticsMarkdown as runMarkdown } from './src/android-measure/locate/diagnostics-report';
import { readDiagnosticsRun } from '@my-home/shared/diagnostics';

export const USAGE = `pnpm locate:replay <recording.zip> [--set name=value]… [--map current] [--free] [--recover]
  [--diagnose] [--overlay] [--compare-model current|<home.json> | --compare-setting name=value]
  pnpm locate:replay <recording.zip> --map current --trajectory [--overlay] [--live]
  pnpm locate:replay --walk-geometry <manifest.json> [--proposal]
  pnpm locate:replay --auto-proposal <recording.zip>…
  pnpm locate:replay --cube <recording.zip>
  pnpm locate:replay --planes <recording.zip>…
  pnpm locate:replay --objects <recording.zip>
  pnpm locate:replay --doors <recording.zip>
  pnpm locate:replay --diagnostics <run.zip>
Replays the locating of a recording made on the measure page (docs/design/locate-recording.md).
--set     overrides a parameter, e.g. --set fixShare=0.3 --set scoring.full=0.2 --set fixWindow.reach=2.5
--map     current: match against data/homes/home.json instead of the map recorded with the session
--free    decide the attempt windows anew (every fixCollectMs) instead of replaying the recorded ones
--recover use floor-wide recovery on older recordings with --map current
--trajectory       replay walking poses and publish positions in time order; --live adds the pose
                   stream Share position would send for this walk
--walk-geometry    compare wall and doorway measurements across separately anchored walks
--auto-proposal    run the phone's automatic layout evidence and proposal gate on walks (current model)
--cube             replay the cube's carries against the walls and furniture of the current model
--planes           the wall planes the phone detected: their walls, how steady each stayed, and the room
                   widths between opposite planes against the current model
--objects          the animals tracked in a recording, from the detector's answers and their places
--doors            the door angles the phone would publish, fitted from the recording's depth frames
                   against the doors of the current model
--diagnostics      a run the phone sent (docs/diagnostics.md): its device, timings each second, dropped
                   frames, long tasks, the home viewer's frames under AR and every correction; replay
                   its walk with --map current --trajectory
--diagnose         show coverage, tracking limitations and offsets by model segment
--overlay          also write private, local plan overlays and print their path; with --trajectory, the walked
                   path over the floor plan with a time slider
--compare-model    compare model geometry with the same observations and settings
--compare-setting  compare a single changed setting with the model held fixed
Give the recording's absolute path (for example ~/my-home-locate/my-home-locate-20261205-101500.zip).`;

type Comparison =
  { kind: 'model'; file: string } | { kind: 'setting'; setting: Record<string, number> };

export interface ReplayArgs {
  file: string;
  overrides: Record<string, number>;
  map: 'recorded' | 'current';
  free: boolean;
  recover?: true;
  trajectory?: true;
  live?: true;
  diagnose?: true;
  overlay?: true;
  compare?: Comparison;
}

function setting(pair: string): Record<string, number> {
  const at = pair.indexOf('=');
  const value = Number(pair.slice(at + 1));
  if (at <= 0 || !pair.slice(at + 1).trim() || !Number.isFinite(value))
    throw new Error(`--set needs name=number, not '${pair}'`);
  return { [pair.slice(0, at)]: value };
}

function comparison(
  flag: string,
  value: string | undefined,
  previous: Comparison | undefined,
): Comparison {
  if (previous) throw new Error('one comparison at a time');
  if (!value || value.startsWith('--')) throw new Error(`${flag} needs a value`);
  return flag === '--compare-model'
    ? { kind: 'model', file: value }
    : { kind: 'setting', setting: setting(value) };
}

function validateOptions(args: ReplayArgs) {
  if (
    args.trajectory &&
    (args.free ||
      args.recover ||
      args.compare ||
      args.diagnose ||
      Object.keys(args.overrides).length)
  )
    throw new Error('--trajectory uses the walking matcher with its own settings');
  if (args.live && !args.trajectory) throw new Error('--live goes with --trajectory');
  if (args.compare?.kind === 'setting') withOverrides(DEFAULT_PARAMS, args.compare.setting);
  withOverrides(DEFAULT_PARAMS, args.overrides);
}

export function parseArgs(argv: readonly string[]): ReplayArgs {
  const args: ReplayArgs = { file: '', overrides: {}, map: 'recorded', free: false };
  let file: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--set') args.overrides = { ...args.overrides, ...setting(argv[++i] ?? '') };
    else if (arg === '--map') {
      const which = argv[++i];
      if (which !== 'current' && which !== 'recorded')
        throw new Error('--map is current or recorded');
      args.map = which;
    } else if (arg === '--free') args.free = true;
    else if (arg === '--recover') args.recover = true;
    else if (arg === '--trajectory') args.trajectory = true;
    else if (arg === '--live') args.live = true;
    else if (arg === '--diagnose') args.diagnose = true;
    else if (arg === '--overlay') args.overlay = true;
    else if (arg === '--compare-model' || arg === '--compare-setting')
      args.compare = comparison(arg, argv[++i], args.compare);
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else if (file === undefined) file = arg;
    else throw new Error(`one recording at a time, not also ${arg}`);
  }
  if (!file) throw new Error('which recording?');
  validateOptions(args);
  return { ...args, file };
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const CURRENT_HOME = path.join(here, '../../data/homes/home.json');
const CURRENT_SEED = path.join(here, '../../data/homes/home.seed.json');

type Read = (file: string) => Promise<Uint8Array>;

async function loadModel(file: string, recording: Recording, args: ReplayArgs, read: Read) {
  const bytes = await read(file === 'current' ? CURRENT_HOME : file);
  const home = HomeModel.parse(JSON.parse(new TextDecoder().decode(bytes)));
  if (home.id !== recording.header.start.homeId)
    throw new Error('model and recording are for different homes');
  const { scoredMinM } = withOverrides(
    { ...DEFAULT_PARAMS, ...recording.header.params },
    args.overrides,
  );
  let map = locateMap(home, recording.header.start.figure.levelId, scoredMinM);
  if (args.trajectory && file === 'current') {
    const seed = HomeSeed.parse(JSON.parse(new TextDecoder().decode(await read(CURRENT_SEED))));
    if (seed.homeId === home.id) map = withTrajectoryObjects(map, seed.placements);
  }
  return { map, revision: createHash('sha256').update(JSON.stringify(home)).digest('hex') };
}

async function saveOverlay(text: string) {
  const directory = await mkdtemp(path.join(tmpdir(), 'my-home-locate-plans-'));
  const file = path.join(directory, 'replay.html');
  await writeFile(file, text, { mode: 0o600, flag: 'wx' });
  return file;
}

function addFeatureIds(recorded: LocateMap, reference: LocateMap): LocateMap {
  const label = (segments: readonly Segment[], features: readonly Segment[]) =>
    segments.map((segment, index) => {
      const feature = features[index];
      if (!feature || segment.featureId) return segment;
      const keys = ['ax', 'az', 'bx', 'bz', 'weight'] as const;
      return keys.every((key) => segment[key] === feature[key]) ? feature : segment;
    });
  return {
    ...recorded,
    segments: label(recorded.segments, reference.segments),
    scored: label(recorded.scored, reference.scored),
  };
}

const replaySettings = (args: ReplayArgs, map: LocateMap | undefined) => ({
  overrides: args.overrides,
  free: args.free,
  ...(args.recover && { recover: true }),
  ...(map && { map }),
});

async function detailedReplay(
  recording: Recording,
  args: ReplayArgs,
  read: Read,
  model: Awaited<ReturnType<typeof loadModel>> | undefined,
) {
  const candidate =
    args.compare?.kind === 'model'
      ? await loadModel(args.compare.file, recording, args, read)
      : model;
  const recordedMap =
    candidate?.revision === recording.header.modelSha256 && candidate
      ? addFeatureIds(recording.header.map, candidate.map)
      : undefined;
  const options = replaySettings(args, model?.map ?? recordedMap);
  const baseline = diagnoseReplay(recording, options);
  const label = model ? 'Selected model' : 'Recorded model';
  const revision = model?.revision ?? recording.header.modelSha256;
  const runs = [{ label, diagnostics: baseline }];
  const lines = [
    `## ${label}`,
    `Model SHA-256: ${revision ?? 'unavailable'}. Recorded viewer commit: ${recording.header.commit ?? 'unavailable'}.`,
    replayMarkdown(baseline.result),
    diagnosticsMarkdown(baseline),
  ];
  if (args.compare) {
    const overrides =
      args.compare.kind === 'setting'
        ? { ...args.overrides, ...args.compare.setting }
        : args.overrides;
    const alternative = diagnoseReplay(recording, {
      ...options,
      overrides,
      ...(candidate && { map: candidate.map }),
    });
    const label = args.compare.kind === 'model' ? 'Candidate model' : 'Changed setting';
    runs.push({ label, diagnostics: alternative });
    lines.push(
      `## ${label}`,
      `Model SHA-256: ${candidate?.revision ?? revision ?? 'unavailable'}.`,
      replayMarkdown(alternative.result),
      diagnosticsMarkdown(alternative),
      comparisonMarkdown(baseline.result.rows, alternative.result.rows),
    );
    if (revision && candidate?.revision === revision)
      lines.push('Both runs use the same model revision.');
  }
  if (args.overlay)
    lines.push(`Private local plan overlay: \`${await saveOverlay(replayOverlay(runs))}\`.`);
  return `${lines.join('\n\n')}\n`;
}

const MODES: Record<string, (files: readonly string[], read: Read) => Promise<string>> = {
  '--auto-proposal': (files, read) =>
    autoProposal(files, read, { home: CURRENT_HOME, seed: CURRENT_SEED }),
  '--cube': (files, read) => cubeReplay(files, read, { home: CURRENT_HOME, seed: CURRENT_SEED }),
  '--planes': (files, read) => planesReplay(files, read, { home: CURRENT_HOME }),
  '--objects': (files, read) => objectsReplay(files, read),
  '--doors': (files, read) => doorsReplay(files, read, { home: CURRENT_HOME, seed: CURRENT_SEED }),
  '--diagnostics': diagnosticsReplay,
};

export async function diagnosticsReplay(files: readonly string[], read: Read): Promise<string> {
  const [file] = files;
  if (files.length !== 1 || file === undefined) throw new Error('--diagnostics reads one run');
  const bytes = new Uint8Array(await read(file));
  const { meta } = readDiagnosticsRun(bytes);
  return `${runMarkdown(await readRecording(bytes), meta)}\n`;
}

export async function main(
  argv: readonly string[],
  read: Read = (file) => readFile(file),
): Promise<string> {
  if (argv[0] === '--walk-geometry') {
    const file = argv[1];
    const proposal = argv[2] === '--proposal';
    if (!file || argv.length !== (proposal ? 3 : 2))
      throw new Error('--walk-geometry needs one manifest path and optional --proposal');
    return geometryFromManifest(file, read, proposal);
  }
  const mode = MODES[argv[0] ?? ''];
  if (mode) return mode(argv.slice(1), read);
  const args = parseArgs(argv);
  const recording = await readRecording(new Uint8Array(await read(args.file)));
  const model =
    args.map === 'current' ? await loadModel('current', recording, args, read) : undefined;
  if (args.trajectory) {
    const replay = trajectoryMarkdown(
      replayTrajectory(recording, model?.map ?? recording.header.map),
    );
    const page = args.overlay
      ? `Private local trajectory overlay: \`${await saveOverlay(replayedOverlay(recording, model?.map ?? recording.header.map, `Locate walk ${path.basename(args.file)}`))}\`.`
      : '';
    const live = args.live
      ? liveMarkdown(replayLive(recording, model?.map ?? recording.header.map))
      : '';
    return `${[replay, walkRecordingMarkdown(recording), page, live].filter(Boolean).join('\n\n')}\n`;
  }
  if (args.diagnose || args.compare || args.overlay)
    return detailedReplay(recording, args, read, model);
  const result = replayLocate(recording, replaySettings(args, model?.map));
  return `${replayMarkdown(result)}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.length === 0) {
    process.stdout.write(`${USAGE}\n`);
  } else {
    main(argv).then(
      (text) => process.stdout.write(text),
      (error: unknown) => {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.exitCode = 1;
      },
    );
  }
}
