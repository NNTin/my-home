import { describe, expect, it, vi } from 'vitest';
import {
  buildRecording,
  crc32,
  depthSamplerOf,
  fromBase64,
  gzip,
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
import { startRecorder } from './recorder';
import { walkRecordingMarkdown } from './walk-recording-report';
import { recordWalk } from './xr-walk-recording';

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

  it('reads the detector’s answers of a session, with and without a place', async () => {
    const log = recordingLog();
    const cat = {
      name: 'cat',
      score: 0.71,
      box: [0.4, 0.5, 0.2, 0.15] as [number, number, number, number],
    };
    log.add({ t: 900, kind: 'objects', ageMs: 180, found: [cat] });
    log.add({
      t: 1100,
      kind: 'objects',
      ageMs: 175,
      found: [{ ...cat, at: { x: 12.4, z: -3.1, how: 'depth', raised: false } }],
    });
    log.add({
      t: 1300,
      kind: 'objects',
      ageMs: 170,
      view: 'middle',
      found: [{ ...cat, cut: true }],
    });
    const read = await readRecording(await buildRecording(header(), log, null));
    expect(read.lines).toEqual([
      { t: 900, kind: 'objects', ageMs: 180, found: [cat] },
      {
        t: 1100,
        kind: 'objects',
        ageMs: 175,
        found: [{ ...cat, at: { x: 12.4, z: -3.1, how: 'depth', raised: false } }],
      },
      { t: 1300, kind: 'objects', ageMs: 170, view: 'middle', found: [{ ...cat, cut: true }] },
    ]);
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

  it('fails on a bad header or a bad line with a message that names it', async () => {
    const entry = (name: string, text: string) => ({ name, bytes: new TextEncoder().encode(text) });
    const broken = { ...header(), depth: { ...header().depth, betweenChecksHz: 'five' } };
    await expect(
      readRecording(
        zipStored([
          entry('recording.json', JSON.stringify(broken)),
          { name: 'frames.ndjson.gz', bytes: await gzip('') },
        ]),
      ),
    ).rejects.toThrow('not a locate recording: recording.json depth.betweenChecksHz');
    await expect(
      readRecording(zipStored([entry('recording.json', '{'), entry('frames.ndjson.gz', '')])),
    ).rejects.toThrow('recording.json is not JSON');
    const log = recordingLog();
    log.add({ t: 0, kind: 'prompt', text: 'fix' });
    log.add({ t: 1, kind: 'floor', floorX: 0, how: 'hit test' });
    const good = await readRecording(await buildRecording(header(), log, null));
    const lines = [...good.lines.map((line) => JSON.stringify(line)), '{"t":2,"kind":"tap"}'];
    const gzipped = await gzip(lines.join('\n'));
    await expect(
      readRecording(
        zipStored([
          entry('recording.json', JSON.stringify(header())),
          { name: 'frames.ndjson.gz', bytes: gzipped },
        ]),
      ),
    ).rejects.toThrow('frames line 3: point');
  });

  it('reports the live search and marked phone position from their recorded times', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      const recorder = startRecorder();
      const row = document.createElement('div');
      const live = recordWalk(recorder, row);
      const mark = row.querySelector('button');
      const position = { x: 1.25, z: 2.5, yaw: null, room: 'Study', status: 'position' } as const;
      clock.mockReturnValue(1200);
      live.frame(1200, 'pending', null);
      clock.mockReturnValue(1800);
      live.search(
        1250,
        480,
        { global: true, views: [], path: [], prior: [] },
        { t: 1210, best: undefined, margin: 0.11, status: 'position', position },
      );
      clock.mockReturnValue(1825);
      live.frame(1825, 'position', position);
      clock.mockReturnValue(1985);
      live.frame(1985, 'position', position);
      clock.mockReturnValue(2000);
      mark?.click();
      clock.mockReturnValue(2085);
      live.frame(2085, 'lost', null);
      clock.mockReturnValue(2100);
      mark?.click();
      clock.mockReturnValue(2400);
      mark?.click();
      expect(mark?.textContent).toBe('Wait for camera tracking');
      for (let i = 0; i < 2; i++)
        recorder.line({ kind: 'depth-missing', reason: 'no depth for this frame' });
      const archived = await recorder.finish(header());
      const read = await readRecording(archived.bytes);
      const report = walkRecordingMarkdown(read);
      expect(report).toContain('First live position at 1.825 s, Study.');
      expect(report).toContain('- Depth asked for but missing 2 times: no depth for this frame ×2');
      expect(report).toContain(
        '| 1.800 | 1.210 | floor | 0 | 480.0 | 550 | – | 0.110 | position |',
      );
      expect(report).toContain('| 1 | 2.000 | 15 | 1.250 | 2.500 | Study |');
      expect(report).toContain('| 2 | 2.100 | 15 | – | – | – |');
      expect(read.lines.filter(({ kind }) => kind === 'walk-mark')).toHaveLength(2);
      expect(walkRecordingMarkdown({ ...read, lines: [] })).toBe('');
    } finally {
      clock.mockRestore();
    }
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
