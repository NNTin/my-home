import path from 'node:path';
import { doorSwings, HomeModel, HomeSeed } from '@my-home/shared';
import { locateMap } from './src/android-measure/locate/map';
import { DEFAULT_PARAMS } from './src/android-measure/locate/params';
import { readRecording } from './src/android-measure/locate/recording';
import { withTrajectoryObjects } from './src/android-measure/locate/trajectory-objects';
import { furnitureOf } from './src/android-measure/locate/walk-evidence-features';
import { gate } from './src/android-measure/locate/walk-evidence-gate';
import { cubeMarkdown, replayCube } from './src/android-measure/locate/cube-replay';
import { doorsMarkdown, replayDoors } from './src/android-measure/locate/doors/replay';
import { objectsMarkdown, replayObjects } from './src/android-measure/locate/objects/replay';
import { planesReport } from './src/android-measure/locate/plane-replay';
import { evidenceMarkdown, passesOf } from './src/android-measure/locate/walk-evidence-replay';

type Read = (file: string) => Promise<Uint8Array>;
const json = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

export async function autoProposal(
  files: readonly string[],
  read: Read,
  { home, seed }: { home: string; seed: string },
): Promise<string> {
  if (!files.length) throw new Error('--auto-proposal needs one or more recordings');
  const model = HomeModel.parse(json(await read(home)));
  const placements = HomeSeed.parse(json(await read(seed))).placements;
  const passes = [];
  const walks: string[] = [];
  let levelId: string | undefined;
  for (const file of files) {
    const recording = await readRecording(await read(file));
    if (recording.header.start.homeId !== model.id)
      throw new Error(`${path.basename(file)} was recorded for another home`);
    const level = recording.header.start.figure.levelId;
    if (!level) throw new Error(`${path.basename(file)} does not say which floor it was on`);
    if (levelId && level !== levelId) throw new Error('the recordings are on different floors');
    levelId = level;
    const map = withTrajectoryObjects(
      locateMap(model, level, DEFAULT_PARAMS.scoredMinM),
      placements,
    );
    const walk = path.basename(file).replace(/\.zip$/, '');
    walks.push(walk);
    passes.push(...passesOf(recording, map, model, furnitureOf(placements, level), walk));
  }
  return `${evidenceMarkdown(walks, passes, gate(model, levelId ?? '', passes))}\n`;
}

export async function cubeReplay(
  files: readonly string[],
  read: Read,
  { home, seed }: { home: string; seed: string },
): Promise<string> {
  const [file] = files;
  if (!file || files.length !== 1) throw new Error('--cube needs one recording');
  const model = HomeModel.parse(json(await read(home)));
  const placements = HomeSeed.parse(json(await read(seed))).placements;
  const recording = await readRecording(await read(file));
  if (recording.header.start.homeId !== model.id)
    throw new Error(`${path.basename(file)} was recorded for another home`);
  const { figure } = recording.header.start;
  return `${cubeMarkdown(replayCube(figure, recording.lines, model, placements))}\n`;
}

export async function doorsReplay(
  files: readonly string[],
  read: Read,
  { home, seed }: { home: string; seed: string },
): Promise<string> {
  const [file] = files;
  if (!file || files.length !== 1) throw new Error('--doors needs one recording');
  const model = HomeModel.parse(json(await read(home)));
  const overrides = HomeSeed.parse(json(await read(seed))).openingOverrides;
  const recording = await readRecording(await read(file));
  if (recording.header.start.homeId !== model.id)
    throw new Error(`${path.basename(file)} was recorded for another home`);
  const { levelId } = recording.header.start.figure;
  const swings = doorSwings(model, overrides).filter((swing) => swing.levelId === levelId);
  return `${doorsMarkdown(replayDoors(recording.lines, swings))}\n`;
}

export async function objectsReplay(files: readonly string[], read: Read): Promise<string> {
  const [file] = files;
  if (!file || files.length !== 1) throw new Error('--objects needs one recording');
  return `${objectsMarkdown(replayObjects((await readRecording(await read(file))).lines))}\n`;
}

export async function planesReplay(
  files: readonly string[],
  read: Read,
  { home }: { home: string },
): Promise<string> {
  if (!files.length) throw new Error('--planes needs one or more recordings');
  const model = HomeModel.parse(json(await read(home)));
  const reports = [];
  for (const file of files) {
    const recording = await readRecording(await read(file));
    if (recording.header.start.homeId !== model.id)
      throw new Error(`${path.basename(file)} was recorded for another home`);
    reports.push(`# ${path.basename(file)}\n\n${planesReport(recording, model)}`);
  }
  return `${reports.join('\n\n')}\n`;
}
