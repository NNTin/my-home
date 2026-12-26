import { useEffect, useState } from 'react';
import { chunkLoaded } from '../published/states';
import { inScope } from '../scope/scope';
import { asked, seconds } from './plan';
import { measured } from './session';
import './perf-measure.css';

export { MeasureRig } from './rig';

chunkLoaded('perf-measure');

const LOAD_SECONDS = 15;
const WARM_SECONDS = 20;

function minutes(search: string): number {
  const ask = asked(search);
  return Math.max(1, Math.ceil((seconds(ask) + 4 * LOAD_SECONDS + WARM_SECONDS) / 60));
}

export function MeasurePage() {
  const [status, setStatus] = useState('Waiting for the view…');
  const [report, setReport] = useState<string>();
  const [copied, setCopied] = useState(false);

  useEffect(
    () =>
      inScope(async (scope) => {
        const done = await measured(scope, (text) => !scope.ended && setStatus(text));
        if (done === undefined || scope.ended) return;
        setReport(done);
        setStatus('Done.');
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
      data-measure={report ? 'done' : 'running'}
    >
      <h1>Frame time: measurement</h1>
      {!report && (
        <p>
          Leave the page in front and do not touch it: it turns the view, opens again three times
          and walks (about {minutes(window.location.search)} min).
        </p>
      )}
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
            value={report}
            aria-label="The measurement as a table"
            onFocus={(event) => event.currentTarget.select()}
          />
          <p>
            <a href="/">Back to the viewer</a>
          </p>
        </>
      )}
    </section>
  );
}
