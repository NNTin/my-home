import { useEffect, useMemo, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { createScope } from '../scope/scope';
import { objectsWanted, wantObjects } from './locate/objects/setting';

type Check = { state: 'idle' | 'running' } | { state: 'passed' | 'failed'; lines: string[] };

export function LocateOptions({
  record,
  busy,
  onRecord,
}: {
  record: boolean;
  busy: boolean;
  onRecord: (on: boolean) => void;
}) {
  const [objects, setObjects] = useState(objectsWanted);
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const life = useMemo(() => createScope(), []);
  useEffect(() => () => life.end(), [life]);
  const runCheck = async () => {
    setCheck({ state: 'running' });
    try {
      const { selfCheck } = await import('./locate/objects/xr-objects');
      const { ok, lines } = await selfCheck(life);
      if (!life.ended) setCheck({ state: ok ? 'passed' : 'failed', lines });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!life.ended) setCheck({ state: 'failed', lines: [`- the check did not run: ${reason}`] });
    }
  };
  return (
    <>
      <label className="android-measure-record">
        <input
          type="checkbox"
          checked={record}
          disabled={busy}
          onChange={(event) => onRecord(event.target.checked)}
        />{' '}
        Record this session (camera video and every frame's data, up to 5 min or 120 MB, kept only
        in this page until you download it)
      </label>
      <label className="android-measure-record">
        <input
          type="checkbox"
          checked={objects}
          disabled={busy}
          onChange={(event) => {
            setObjects(event.target.checked);
            wantObjects(event.target.checked);
          }}
        />{' '}
        Measure objects in this session (the detector, MagicTouch and EdgeTAM run in turn on the
        camera picture; stay in AR until the status line says “measured”, about 2 minutes; the first
        time it fetches about 100 MB, so use Wi-Fi; no picture leaves the phone)
      </label>
      <div className="actions">
        <SkButton disabled={busy || check.state === 'running'} onClick={() => void runCheck()}>
          Check the home’s view and the object models here, without AR
        </SkButton>
      </div>
      <pre data-testid="objects-check" data-state={check.state}>
        {'lines' in check
          ? [`Check without AR: ${check.state}`, ...check.lines].join('\n')
          : check.state === 'running'
            ? 'Checking… this can take a few minutes the first time.'
            : ''}
      </pre>
    </>
  );
}
