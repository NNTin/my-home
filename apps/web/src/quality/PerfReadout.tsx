import { inScope } from '../scope/scope';
import { LiveResponse } from '@my-home/shared';
import { useEffect, useRef, useState } from 'react';
import type { FrameGovernor, PerfData } from './governor';
import { perfReport, perfRows } from './perfReport';
import { SkPanel } from '../hud/SkPanel';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';

export const perfRequested = () => new URLSearchParams(window.location.search).get('perf') === '1';

declare global {
  interface Window {
    __myHomePerf?: () => PerfData;
  }
}

const COPIED_MS = 2000;

const lowView = () => window.matchMedia?.('(max-height: 500px)').matches ?? false;

async function appCommit(signal: AbortSignal): Promise<string | undefined> {
  const response = await fetch('/api/health/live', { signal });
  const live = LiveResponse.safeParse(await response.json());
  return live.success ? (live.data.commit ?? undefined) : undefined;
}

export interface PerfReadoutProps {
  governor: FrameGovernor;
  phone: boolean;
  view(): string;
}

export function PerfReadout({ governor, phone, view }: PerfReadoutProps) {
  const [data, setData] = useState(() => governor.perf());
  const [open, setOpen] = useState(() => !lowView());
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState<string>();
  const [commit, setCommit] = useState<string>();
  const panel = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    window.__myHomePerf = () => governor.perf();
    return inScope((scope) => {
      scope.every(250, () => setData(governor.perf()));
      scope.onEnd(() => delete window.__myHomePerf);
    });
  }, [governor]);

  useEffect(
    () =>
      inScope(async (scope) => {
        let made: string | undefined;
        try {
          made = await appCommit(scope.signal);
        } catch {
          return;
        }
        if (!scope.ended) setCommit(made);
      }),
    [],
  );

  useEffect(() => {
    if (!copied) return;
    return inScope((scope) => void scope.after(COPIED_MS, () => setCopied(false)));
  }, [copied]);

  useEffect(() => {
    if (manual === undefined) return;
    text.current?.focus();
    text.current?.select();
    text.current?.setSelectionRange(0, manual.length);
  }, [manual]);

  const copy = async () => {
    const canvas = panel.current?.closest('.perf-readout')?.parentElement?.querySelector('canvas');
    const report = perfReport(governor.perf(), {
      commit,
      view: view(),
      phone,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      devicePixelRatio: window.devicePixelRatio,
      canvas: canvas ? { width: canvas.width, height: canvas.height } : undefined,
      userAgent: navigator.userAgent,
      time: new Date(),
    });
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(report);
      setManual(undefined);
      setCopied(true);
    } catch {
      setCopied(false);
      setManual(report);
    }
  };

  return (
    <SkPanel className="perf-readout" kind="note" size="compact" label="Perf readout">
      <div className="perf-head" ref={panel}>
        <SkButton size="compact" variant="secondary" expanded={open} onClick={() => setOpen(!open)}>
          Perf {open ? '▾' : '▸'}
        </SkButton>
        <SkButton size="compact" variant="secondary" onClick={() => void copy()}>
          <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </SkButton>
      </div>
      {manual !== undefined && (
        <div className="perf-manual">
          <label>
            Select all and copy:
            <SkField size="compact">
              <textarea ref={text} readOnly rows={4} value={manual} />
            </SkField>
          </label>
          <SkButton size="compact" variant="secondary" onClick={() => setManual(undefined)}>
            Close
          </SkButton>
        </div>
      )}
      {open && (
        <dl aria-label="Performance">
          {perfRows(data, phone).map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </SkPanel>
  );
}
