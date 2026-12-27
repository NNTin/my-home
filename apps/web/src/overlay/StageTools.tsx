import { Fragment, useState, type ReactNode } from 'react';
import { EditToggle } from '../editMode/EditToggle';
import { useGeometryDraft } from '../editMode/geometryDraft';
import { DRAFT_HELD } from '../hud/SavingTag';
import { HudIcon } from '../hud/HudIcon';
import { SkBadge } from '../hud/SkBadge';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import type { SyncStatus as SaveStatus } from '../placements/sync';
import type { Problem } from '../problem/problem';
import { hint, useBindings } from '../keys/bindings';

export const STAGE_TOOLS = ['reset-view', 'hud-views', 'stage-edit', 'hud-tools'] as const;
export type StageTool = (typeof STAGE_TOOLS)[number];

export const inStageOrder = (tools: Record<StageTool, ReactNode>) =>
  STAGE_TOOLS.map((tool) => <Fragment key={tool}>{tools[tool]}</Fragment>);

export interface StageStatus {
  loading: boolean;
  save: SaveStatus;
  edited: boolean;
  geometryDraft?: boolean;
  photosError: Problem | undefined;
}

const saveText: Record<Exclude<SaveStatus, 'saved'>, string> = {
  draft: DRAFT_HELD,
  pending: 'Saving…',
  saving: 'Saving…',
  offline: 'Offline: changes kept on this phone',
  'signed-out': 'Signed out: changes kept, sign in again',
  rejected: 'Not saved: see Furniture',
  conflict: 'Changed elsewhere: see Furniture',
};

export function stageStatusText(status: StageStatus): { text: string; warn: boolean } | undefined {
  if (status.photosError) return { text: 'Photos: open the gallery for details', warn: true };
  if (status.loading) return { text: 'Loading furniture…', warn: false };
  if (status.save === 'saved' && status.geometryDraft) return { text: DRAFT_HELD, warn: false };
  if (status.save === 'saved') return status.edited ? { text: 'Saved', warn: false } : undefined;
  return {
    text: saveText[status.save],
    warn: status.save !== 'pending' && status.save !== 'saving' && status.save !== 'draft',
  };
}

export function StageTools({
  status,
  onResetView,
  viewsOpen,
  onViews,
  toolsOpen,
  onTools,
  tools,
  tone,
}: {
  status: StageStatus;
  onResetView: (() => void) | undefined;
  viewsOpen: boolean;
  onViews(): void;
  toolsOpen: boolean;
  onTools(): void;
  tools: ReactNode;
  tone: 'dark' | 'light';
}) {
  useBindings();
  return (
    <div className="stage-tools">
      <StatusBadge status={status} />
      {inStageOrder({
        'reset-view': onResetView && (
          <SkButton
            size="compact"
            variant="secondary"
            appearance="clear"
            tone={tone}
            className="reset-view"
            onClick={onResetView}
          >
            <HudIcon name="reset" /> Reset view
          </SkButton>
        ),
        'hud-views': (
          <SkIconButton
            className="hud-views"
            size="compact"
            icon="view"
            appearance="clear"
            tone={tone}
            label="Views"
            tip={`Views${hint('views')}`}
            pressed={viewsOpen}
            onClick={onViews}
          />
        ),
        'stage-edit': <EditToggle className="stage-edit" />,
        'hud-tools': (
          <SkIconButton
            className="hud-tools"
            size="compact"
            icon="tools"
            appearance="clear"
            tone={tone}
            label="Tools"
            tip="Tools"
            tipAlign="end"
            pressed={toolsOpen}
            onClick={onTools}
          />
        ),
      })}
      {toolsOpen && tools}
    </div>
  );
}

export function useStageStatusText(status: StageStatus) {
  const geometryDraft = useGeometryDraft();
  return stageStatusText({ ...status, geometryDraft });
}

export function StatusBadge({ status }: { status: StageStatus }) {
  const chip = useStageStatusText(status);
  const [last, setLast] = useState(chip);
  if (chip && (chip.text !== last?.text || chip.warn !== last?.warn)) setLast(chip);
  const shown = chip ?? last;
  return (
    <SkBadge
      className="status-chip"
      role="status"
      aria-label="Status"
      shown={!!chip}
      kind={shown?.warn ? 'warn' : undefined}
      done={chip?.text === 'Saved'}
      duration={chip?.text === 'Saved' ? 2.5 : undefined}
    >
      {shown?.text}
    </SkBadge>
  );
}
