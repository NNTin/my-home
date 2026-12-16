import { useEffect, useMemo, useState } from 'react';
import { SkButton } from '../hud/SkButton';
import { createScope } from '../scope/scope';
import { KnownCats } from './KnownCats';
import { objectsWanted, peopleWanted, wantObjects, wantPeople } from './locate/objects/setting';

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
  const [people, setPeople] = useState(peopleWanted);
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
        Detect objects in this session (one detector in a worker of the page, loaded once the home
        is drawn; its answers go into the report and the recording as numbers; the first time the
        page fetches about 20 MB). No picture leaves the phone, with one exception: while Share
        position is on, a small cut-out of a cat or a dog goes to the home’s own server about once a
        second, never one with a person close by, and is not kept there. When one cat is in view for
        a few seconds, a button “This is …” lets this phone learn that cat; afterwards its marker
        carries its name
      </label>
      <label className="android-measure-record">
        <input
          type="checkbox"
          checked={people}
          disabled={busy || !objects}
          onChange={(event) => {
            setPeople(event.target.checked);
            wantPeople(event.target.checked);
          }}
        />{' '}
        Show people as anonymous markers while Share position is on: a person the detector sees
        becomes a “someone” on the map for as long as they are in view. No crop, no look and no name
        is ever made of a person, and their places are not written into the recording
      </label>
      <KnownCats key={String(busy)} busy={busy} />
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
