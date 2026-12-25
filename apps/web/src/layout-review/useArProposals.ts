import { ask } from '../hud/ask';
import type { HomeModel } from '@my-home/shared';
import {
  ArLayoutImport,
  type LayoutBaseline,
  type LayoutOperation,
  type LayoutProposal,
  type LayoutProposalSummary,
  type ProposalSource,
} from '@my-home/shared/layout';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { fetchHome } from '../api';
import { inScope, type Scope } from '../scope/scope';
import { furnitureLevel, levelOf, loadStored, waitingProposals } from './storedProposal';
import { Said } from '../problem/problem';

export interface ArLoad {
  operations: LayoutOperation[];
  levelId?: string | undefined;
  proposal?: LayoutProposal;
}

interface ArOptions {
  homeId: string;
  baseline: LayoutBaseline | undefined;
  run(task: (scope: Scope) => Promise<void>): Promise<void>;
  dirty: boolean;
  unsaved(): boolean;
  beforeItems: readonly { id: string; levelId: string }[];
  storedProposal?: string | undefined;
  onLoad(load: ArLoad): void;
}

async function hashOf(model: HomeModel) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(model)),
  );
  return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, '0')).join('');
}

export async function requireArBaseline(
  homeId: string,
  expected: string | undefined,
  signal: AbortSignal,
) {
  if (expected && (await hashOf(await fetchHome(homeId, signal))) !== expected)
    throw new Said(
      'This AR proposal uses a different layout. Re-evaluate the scan against the saved layout.',
    );
}

const REPLACE_DRAFT = {
  title: 'Replace the current geometry draft with this AR proposal?',
  detail: 'The draft is dropped.',
  confirm: 'Replace the draft',
};

export function useArProposals({
  homeId,
  baseline,
  run,
  dirty,
  unsaved,
  beforeItems,
  storedProposal,
  onLoad,
}: ArOptions) {
  const [scan, setScan] = useState<ArLayoutImport>();
  const [stored, setStored] = useState<ProposalSource>();
  const [waiting, setWaiting] = useState<LayoutProposalSummary[]>([]);
  const opened = useRef(false);

  function openProposal(wanted: string) {
    void run(async (scope) => {
      if (!baseline) return;
      if (unsaved())
        throw new Said(
          'Accept or reject your unsaved changes before opening a stored layout proposal.',
        );
      const proposal = await loadStored(homeId, wanted, baseline, scope.signal);
      if (scope.ended) return;
      setScan(undefined);
      setStored(proposal.source);
      const levelId = levelOf(proposal) ?? furnitureLevel(proposal.placements, beforeItems);
      onLoad({ operations: proposal.operations, levelId, proposal });
    });
  }

  const openFirst = useEffectEvent(() => {
    if (opened.current) return false;
    opened.current = true;
    if (storedProposal) openProposal(storedProposal);
    return !storedProposal;
  });
  const baseReady = Boolean(baseline);
  useEffect(() => {
    if (!baseReady) return;
    return inScope(async (scope) => {
      if (!openFirst()) return;
      const found = await waitingProposals(homeId);
      if (!scope.ended) setWaiting(found);
    });
  }, [baseReady, homeId]);

  function importScan(file: File) {
    void run(async (scope) => {
      if (!baseline) return;
      const parsed = ArLayoutImport.parse(JSON.parse(await file.text()));
      if (parsed.homeId !== homeId) throw new Said('This AR proposal belongs to another home');
      await requireArBaseline(homeId, parsed.modelSha256, scope.signal);
      if (scope.ended) return;
      if (dirty && !(await ask(REPLACE_DRAFT))) return;
      if (scope.ended) return;
      setStored(undefined);
      setScan(parsed);
      onLoad({ operations: parsed.operations, levelId: parsed.levelId });
    });
  }

  return {
    scan,
    source: scan?.source ?? stored,
    waiting,
    importScan,
    openProposal,
    clear() {
      setScan(undefined);
      setStored(undefined);
    },
  };
}
