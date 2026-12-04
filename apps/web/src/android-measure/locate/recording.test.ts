import { describe, expect, it } from 'vitest';
import {
  buildRecording,
  crc32,
  depthSamplerOf,
  fromBase64,
  readRecording,
  recordingLog,
  recordingName,
  RECORDING_NAME,
  toBase64,
  unzipStored,
  zipStored,
  type RecordingHeader,
} from './recording';
import { DEFAULT_PARAMS } from './params';

const header = (): Omit<RecordingHeader, 'endedAt' | 'stoppedBy'> & {
  endedAt: string;
  stoppedBy: string | null;
} => ({
  format: 1,
  startedAt: '2026-12-05T10:15:00.000Z',
  endedAt: '2026-12-05T10:16:00.000Z',
  commit: null,
  channel: 'bound',
  browser: 'test',
  depth: {
    asked: 'default',
    usage: 'cpu-optimized',
    format: 'luminance-alpha',
    type: 'smooth',
    pauseResume: true,
    betweenChecksHz: 5,
  },
  planeDetection: false,
  camera: { granted: false, videoType: null },
  start: {
    homeId: 'home',
    figure: { x: 1, y: 0, z: 2, yaw: 0.5, levelId: 'souterrain' },
    ageS: 30,
  },
  modelSha256: null,
  map: { segments: [], scored: [], known: [] },
  params: DEFAULT_PARAMS,
  stoppedBy: null,
});

describe('the recording file', () => {
  it('is a stored ZIP that standard tools read, checked by CRC', () => {
    const text = new TextEncoder().encode('hello');
    expect(crc32(text)).toBe(0x3610a686);
    const zip = zipStored([
      { name: 'a.txt', bytes: text },
      { name: 'b.bin', bytes: new Uint8Array([0, 1, 2, 255]) },
    ]);
    expect(String.fromCharCode(zip[0]!, zip[1]!)).toBe('PK');
    const back = unzipStored(zip);
    expect(back.map((e) => e.name)).toEqual(['a.txt', 'b.bin']);
    expect([...back[1]!.bytes]).toEqual([0, 1, 2, 255]);
    const broken = zip.slice();
    const at = 30 + 'a.txt'.length;
    broken[at] = broken[at]! ^ 0xff;
    expect(() => unzipStored(broken)).toThrow('CRC mismatch');
    expect(() => unzipStored(new Uint8Array(40))).toThrow('not a ZIP file');
  });

  it('keeps the header, every line and the video', async () => {
    const log = recordingLog();
    log.add({ t: 0, kind: 'floor', floorX: 0, how: 'hit test' });
    log.add({ t: 12, kind: 'prompt', text: 'fix' });
    expect(log.count).toBe(2);
    expect(log.bytes).toBeGreaterThan(40);
    const bytes = await buildRecording(header(), log, new Uint8Array([1, 2, 3]));
    const read = await readRecording(bytes);
    expect(read.header.start.figure.levelId).toBe('souterrain');
    expect(read.lines).toEqual([
      { t: 0, kind: 'floor', floorX: 0, how: 'hit test' },
      { t: 12, kind: 'prompt', text: 'fix' },
    ]);
    expect([...read.video!]).toEqual([1, 2, 3]);
    const none = await readRecording(await buildRecording(header(), recordingLog(), null));
    expect(none.video).toBeNull();
    expect(none.lines).toEqual([]);
  });

  it('refuses another format and another kind of ZIP', async () => {
    const other = { ...header(), format: 2 as unknown as 1 };
    await expect(readRecording(await buildRecording(other, recordingLog(), null))).rejects.toThrow(
      'recording format 2',
    );
    await expect(
      readRecording(zipStored([{ name: 'x.txt', bytes: new Uint8Array([1]) }])),
    ).rejects.toThrow('not a locate recording');
  });

  it('is named by its start, as the guard against committing it expects', () => {
    const name = recordingName(new Date(2026, 11, 5, 10, 15, 0));
    expect(name).toBe('my-home-locate-20261205-101500.zip');
    expect(RECORDING_NAME.test(name)).toBe(true);
  });
});

describe('a recorded depth image', () => {
  it('is read back as getDepthInMeters reads it, through its view transform', () => {
    const values = new Uint16Array([1000, 2000, 3000, 0]);
    const line = {
      t: 0,
      kind: 'depth' as const,
      i: 1,
      width: 2,
      height: 2,
      format: 'luminance-alpha',
      rawValueToMeters: 0.001,
      normDepthBufferFromNormView: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      data: toBase64(new Uint8Array(values.buffer)),
      projection: [],
      view: [],
      floorX: 0,
      plan: { yaw: 0, tx: 0, tz: 0, ty: 0 },
      use: 'fix' as const,
    };
    expect([...fromBase64(line.data)]).toEqual([...new Uint8Array(values.buffer)]);
    const depth = depthSamplerOf(line);
    expect(depth.depthAt(0.25, 0.25)).toBeCloseTo(1);
    expect(depth.depthAt(0.75, 0.25)).toBeCloseTo(2);
    expect(depth.depthAt(0.25, 0.75)).toBeCloseTo(3);
    expect(depth.depthAt(0.75, 0.75)).toBeNull();
    expect(depth.depthAt(1.2, 0.5)).toBeNull();
    const flipped = depthSamplerOf({
      ...line,
      normDepthBufferFromNormView: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1],
    });
    expect(flipped.depthAt(0.25, 0.25)).toBeCloseTo(2);
  });
});
