import { useState } from 'react';
import { objectsWanted, wantObjects } from './locate/objects/setting';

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
    </>
  );
}
