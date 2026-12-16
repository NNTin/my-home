import { readFile } from 'node:fs/promises';
import { doorSwings, HomeModel, HomeSeed, type DoorSwing } from '@my-home/shared';
import { describe, expect, it } from 'vitest';
import { CURRENT_HOME, main } from '../../../../locate-replay';
import { depthLine, type DoorPoint } from '../../../test/door-depth';
import { DEFAULT_PARAMS } from '../params';
import {
  buildRecording,
  recordingLog,
  type RecordingHeader,
  type RecordingLine,
} from '../recording';
import { replayDoors } from './replay';
import { WINDOW_MS } from './watch';

const DOOR = 'door-souterrain-corridor-bed-room';
const LEVEL = 'souterrain';
const EYE: DoorPoint = { a: -0.8, b: 2, height: 1.5 };
const FRAME_MS = 200;
const HOLD_MS = 2000;
const MOVE_MS = 1000;
const HOLDS = [0, 30, 60, 90, 60, 30, 0];
const PLAN = { yaw: 0.4, tx: 0.3, tz: -0.2, ty: 0 };

async function current() {
  const text = async (file: string) => JSON.parse(await readFile(file, 'utf8')) as unknown;
  const home = HomeModel.parse(await text(CURRENT_HOME));
  const seed = HomeSeed.parse(await text(CURRENT_HOME.replace('home.json', 'home.seed.json')));
  const swing = doorSwings(home, seed.openingOverrides).find((s) => s.openingId === DOOR);
  if (!swing) throw new Error(`${DOOR} does not swing`);
  return { home, swing };
}

function angleAt(t: number): number {
  const step = HOLD_MS + MOVE_MS;
  const index = Math.floor(t / step);
  const into = t - index * step;
  const from = HOLDS[Math.min(index, HOLDS.length - 1)] ?? 0;
  const to = HOLDS[Math.min(index + 1, HOLDS.length - 1)] ?? 0;
  return into <= HOLD_MS ? from : from + ((to - from) * (into - HOLD_MS)) / MOVE_MS;
}

function openingAndClosing(swing: DoorSwing): RecordingLine[] {
  const lines: RecordingLine[] = [];
  const end = HOLDS.length * (HOLD_MS + MOVE_MS) - MOVE_MS;
  for (let i = 0, t = 0; t < end; i++, t += FRAME_MS) {
    lines.push({ t, kind: 'frame', i, pose: [], phase: 'located', plan: PLAN });
    lines.push(
      depthLine({ swing, angle: angleAt(t) }, { eye: EYE, plan: PLAN, seed: i + 1 }, t, i),
    );
  }
  return lines;
}

function header(homeId: string): RecordingHeader {
  return {
    format: 1,
    startedAt: '2026-12-16T10:00:00.000Z',
    endedAt: '2026-12-16T10:00:20.000Z',
    commit: null,
    channel: 'bound',
    browser: 'test',
    depth: {
      asked: 'default',
      usage: 'cpu-optimized',
      format: 'float32',
      type: 'smooth',
      pauseResume: true,
      betweenChecksHz: 5,
    },
    planeDetection: false,
    camera: { granted: false, videoType: null },
    start: { homeId, figure: { x: 0, y: 0, z: 0, yaw: 0, levelId: LEVEL }, ageS: 5 },
    modelSha256: null,
    map: { segments: [], scored: [], known: [] },
    params: DEFAULT_PARAMS,
    stoppedBy: null,
  };
}

describe('replaying the doors of a recording', () => {
  it('follows a door opening and closing, reaching each hold within a second', async () => {
    const { swing } = await current();
    const replay = replayDoors(openingAndClosing(swing), [swing]);
    const sends = replay.sends.filter(({ openingId }) => openingId === DOOR);
    for (const [index, angle] of HOLDS.entries()) {
      const from = index * (HOLD_MS + MOVE_MS);
      const near = (send: { angle: number }) =>
        Math.abs(send.angle - angle) <= (angle === 0 ? 5 : 10);
      const shownAt = (at: number) => sends.filter(({ t }) => t <= at).at(-1);
      const shown = shownAt(from + HOLD_MS);
      expect(shown && near(shown)).toBe(true);
      const reached = [from, ...sends.map(({ t }) => t).filter((t) => t > from)].find((at) => {
        const send = shownAt(at);
        return send !== undefined && near(send);
      });
      expect((reached ?? Infinity) - from).toBeLessThan(WINDOW_MS);
      for (const send of sends.filter(({ t }) => t >= from + WINDOW_MS && t <= from + HOLD_MS))
        expect(near(send)).toBe(true);
    }
    expect(sends.at(-1)?.angle ?? Infinity).toBeLessThanOrEqual(5);
    expect(sends.length).toBeLessThan(replay.checks / 2);
  }, 60_000);

  it('skips depth taken before the phone is located', async () => {
    const { swing } = await current();
    const lines = openingAndClosing(swing).map((line) =>
      line.kind === 'frame' ? { ...line, phase: 'fix' } : line,
    );
    expect(replayDoors(lines, [swing]).checks).toBe(0);
  }, 60_000);

  it('prints the doors of a synthetic recording with pnpm locate:replay --doors', async () => {
    const { home, swing } = await current();
    const log = recordingLog();
    for (const line of openingAndClosing(swing)) log.add(line);
    const bytes = await buildRecording(header(home.id), log, null);
    const text = await main(['--doors', '/tmp/doors.zip'], async (file) =>
      file === '/tmp/doors.zip' ? bytes : readFile(file),
    );
    expect(text).toContain(`## ${DOOR}`);
    expect(text).toMatch(/\| \d+\.\d s \| [89]\d\.\d° \|/);
  }, 60_000);
});
