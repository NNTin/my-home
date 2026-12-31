import { useEffect, useState } from 'react';
import { chunkLoaded } from '../published/states';
import { HomeBack } from '../overlay/HomeBack';
import { inScope } from '../scope/scope';
import { asked, loads, PHASES, seconds } from './plan';
import { measured, type Measured } from './session';
import './perf-measure.css';

export { MeasureRig } from './rig';

chunkLoaded('perf-measure');

const LOAD_SECONDS = 15;
const WARM_SECONDS = 20;

const AGAIN = ['', 'once', 'twice', 'three times'];

function told(search: string): string {
  const ask = asked(search);
  const steps = loads(ask.scenes);
  const again = AGAIN[steps.length - 1] ?? '';
  const walks = steps.some((step) => PHASES[step]?.walk);
  const minutes = Math.max(
    1,
    Math.ceil((seconds(ask) + steps.length * LOAD_SECONDS + WARM_SECONDS) / 60),
  );
  return `it turns the view${again && `, opens again ${again}`}${walks ? ' and walks' : ''} (about ${minutes} min)`;
}

export function MeasurePage() {
  const [status, setStatus] = useState('Waiting for the view…');
  const [done, setDone] = useState<Measured>();
  const report = done && 'table' in done ? done.table : undefined;
  const data = done && 'data' in done ? done.data : undefined;
  const refused = done !== undefined && 'refused' in done;
  const [copied, setCopied] = useState(false);

  useEffect(
    () =>
      inScope(async (scope) => {
        const result = await measured(scope, (text) => !scope.ended && setStatus(text));
        if (result === undefined || scope.ended) return;
        setDone(result);
        if (!('refused' in result)) setStatus('Done.');
      }),
    [],
  );

  const copy = () => {
    const written = report && navigator.clipboard?.writeText(report);
    if (!written) return;
    const told = async () => {
      try {
        await written;
      } catch {
        return setCopied(false);
      }
      setCopied(true);
    };
    void told();
  };

  return (
    <section
      className="perf-measure"
      aria-label="Frame time measurement"
      data-measure={report ? 'done' : refused ? 'refused' : 'running'}
    >
      <HomeBack />
      <h1>Frame time: measurement</h1>
      {!done && <p>Leave the page in front and do not touch it: {told(window.location.search)}.</p>}
      <p role="status">{status}</p>
      {report && (
        <>
          <p>
            <button type="button" onClick={copy}>
              {copied ? 'Copied' : 'Copy the table'}
            </button>{' '}
            and paste it into the issue. Without the button: touch the text, select all, copy.
          </p>
          <textarea
            readOnly
            rows={14}
            name="table"
            value={report}
            aria-label="The measurement as a table"
            onFocus={(event) => event.currentTarget.select()}
          />
          <textarea
            readOnly
            rows={4}
            name="data"
            value={data}
            aria-label="The measurement as JSON"
            onFocus={(event) => event.currentTarget.select()}
          />
        </>
      )}
    </section>
  );
}
