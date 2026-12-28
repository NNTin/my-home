import { useEffect, useState, useSyncExternalStore } from 'react';
import { SkButton } from '../hud/SkButton';
import { useDiagnosticsStatus } from './diagnostics-status';
import { inScope } from '../scope/scope';
import type { EvidenceSummary } from './locate/walk-evidence-run';
import { forgetWalks, walkEvidenceStore, type WalkEvidence } from './locate/walk-evidence-store';
import type { PassReading } from './locate/walk-evidence-pass';

export interface RecordingLink {
  name: string;
  url: string;
  megabytes: number;
  seconds: number;
}

type Reading = { of: WalkEvidence } & ({ summary: EvidenceSummary } | { failed: string });

const seconds = (ms: number) => (ms / 1000).toFixed(0);
const cm = (metres: number) => `${(metres * 100).toFixed(1)} cm`;

function passLine(pass: PassReading) {
  const when = `Pass ${pass.index + 1}, ${seconds(pass.fromMs)}–${seconds(pass.toMs)} s`;
  return pass.usable
    ? `${when}: used, exterior walls within ${cm(pass.noiseM ?? 0)}`
    : `${when}: not used, ${pass.reason ?? 'no reason given'}`;
}

function Summary({ summary, onForget }: { summary: EvidenceSummary; onForget(): void }) {
  const { result, proposal } = summary;
  return (
    <>
      <p>
        {summary.walks} {summary.walks === 1 ? 'walk' : 'walks'} kept for this saved layout,{' '}
        {result.usable} usable passes in all.
      </p>
      <ul aria-label="Passes of this walk">
        {summary.passes.map((pass) => (
          <li key={pass.index}>{passLine(pass)}</li>
        ))}
      </ul>
      {proposal ? (
        <p>
          <a href={`/?layout-proposal=${encodeURIComponent(proposal.id)}`}>
            Review the layout proposal ({proposal.changes}{' '}
            {proposal.changes === 1 ? 'change' : 'changes'})
          </a>
        </p>
      ) : (
        <>
          <p>Nothing to propose yet.</p>
          <ul aria-label="Held back">
            {(result.held.length ? result.held : ['No wall or opening was measured well enough.'])
              .slice(0, 8)
              .map((line) => (
                <li key={line}>{line}</li>
              ))}
          </ul>
        </>
      )}
      <div className="actions">
        <SkButton onClick={onForget}>Forget these walks</SkButton>
      </div>
    </>
  );
}

function LayoutEvidence() {
  const evidence = useSyncExternalStore(walkEvidenceStore.subscribe, walkEvidenceStore.current);
  const [reading, setReading] = useState<Reading>();
  useEffect(() => {
    if (!evidence) return;
    return inScope(async (scope) => {
      try {
        const summary = await evidence.evaluate(scope.signal);
        if (!scope.ended) setReading({ of: evidence, summary });
      } catch (error) {
        if (!scope.ended)
          setReading({
            of: evidence,
            failed: error instanceof Error ? error.message : String(error),
          });
      }
    });
  }, [evidence]);
  if (!evidence) return null;
  const current = reading?.of === evidence ? reading : undefined;
  const forget = () => {
    forgetWalks(evidence.home.id, evidence.levelId);
    setReading({ of: evidence, failed: 'the kept walks were forgotten' });
  };
  return (
    <section aria-label="Layout evidence">
      <h2>Layout evidence</h2>
      {!current && <p role="status">Reading the walk for layout evidence…</p>}
      {current && 'failed' in current && <p role="status">Layout evidence: {current.failed}.</p>}
      {current && 'summary' in current && <Summary summary={current.summary} onForget={forget} />}
    </section>
  );
}

export function LocateResults({ recordings }: { recordings: readonly RecordingLink[] }) {
  const diagnostics = useDiagnosticsStatus();
  return (
    <>
      {diagnostics && <p role="status">{diagnostics}</p>}
      {recordings.length > 0 && (
        <ul aria-label="Recordings">
          {recordings.map((r) => (
            <li key={r.name}>
              <a href={r.url} download={r.name}>
                Download recording {r.name}
              </a>{' '}
              ({r.megabytes.toFixed(1)} MB, {r.seconds.toFixed(0)} s)
            </li>
          ))}
        </ul>
      )}
      <LayoutEvidence />
    </>
  );
}
