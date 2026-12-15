import { useEffect, useMemo, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { createScope } from '../scope/scope';
import { objectsWanted, wantObjects } from './locate/objects/setting';

type Check = { state: 'idle' | 'running' } | { state: 'passed' | 'failed'; line: string };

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
      const { viewCheck } = await import('./locate/android-locate');
      const { ok, line } = await viewCheck(life);
      if (!life.ended) setCheck({ state: ok ? 'passed' : 'failed', line });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      if (!life.ended) setCheck({ state: 'failed', line: `the check did not run: ${reason}` });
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
        Compare object detectors in this session (after the home is drawn: no model, three detectors
        of the page in a worker and the app's ML Kit, one at a time, about 2.5 minutes; the first
        time the page fetches about 12 MB; no picture leaves the phone)
      </label>
      <div className="actions">
        <SkButton disabled={busy || check.state === 'running'} onClick={() => void runCheck()}>
          Check the home’s view here, without AR
        </SkButton>
      </div>
      <pre data-testid="view-check" data-state={check.state}>
        {'line' in check
          ? `Check without AR: ${check.state}\n${check.line}`
          : check.state === 'running'
            ? 'Checking…'
            : ''}
      </pre>
    </>
  );
}
