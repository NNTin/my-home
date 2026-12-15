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
        Measure objects in this session (the detector, MagicTouch and EdgeTAM run in turn on the
        camera picture for about 2 minutes once their files are loaded; the first time that is about
        100 MB, so use Wi-Fi; no picture leaves the phone)
      </label>
    </>
  );
}
