import { describe, expect, it } from 'vitest';
import { runHeader, runMeta, runZip } from '../../test-fixtures/diagnostics';
import { readDiagnosticsRun, unzipStored, zipStored } from '.';

describe('a diagnostics run', () => {
  it('is read with its meta and the recording header', () => {
    const run = readDiagnosticsRun(runZip(), 'home');
    expect(run.meta.kind).toBe('walk');
    expect(run.header.start.homeId).toBe('home');
    expect(run.entries.map((e) => e.name)).toEqual([
      'recording.json',
      'frames.ndjson.gz',
      'diagnostics.json',
    ]);
  });

  it('holds a camera video only when the frames were chosen', () => {
    const video = new Uint8Array([1, 2, 3]);
    expect(() => readDiagnosticsRun(runZip({ video }))).toThrow('camera frames were not chosen');
    const chosen = runZip({ video, meta: runMeta({ frames: true }) });
    expect(readDiagnosticsRun(chosen).entries.at(-1)?.name).toBe('video.webm');
  });

  it('refuses an entry of another name, a missing part and a run of another home', () => {
    const extra = [{ name: 'photo.jpg', bytes: new Uint8Array([1]) }];
    expect(() => readDiagnosticsRun(runZip({ extra }))).toThrow('a run holds no photo.jpg');
    const entries = unzipStored(runZip()).filter((e) => e.name !== 'diagnostics.json');
    expect(() => readDiagnosticsRun(zipStored(entries))).toThrow('diagnostics.json is missing');
    expect(() => readDiagnosticsRun(runZip(), 'other')).toThrow('a run of home home, not of other');
  });

  it('refuses a meta or a header in another shape', () => {
    expect(() => readDiagnosticsRun(runZip({ meta: { ...runMeta(), kind: 'drive' } }))).toThrow(
      'diagnostics.json: kind',
    );
    expect(() =>
      readDiagnosticsRun(runZip({ header: { ...runHeader('home'), format: 2 } })),
    ).toThrow('recording format 2');
    expect(() => readDiagnosticsRun(new Uint8Array(30))).toThrow('not a ZIP file');
  });

  it('refuses a ZIP whose entry runs past its end', () => {
    const run = runZip();
    expect(() => readDiagnosticsRun(run.slice(0, 60))).toThrow();
  });
});
