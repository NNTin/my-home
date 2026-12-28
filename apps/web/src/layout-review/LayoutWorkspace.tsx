import { SkClose } from '../hud/SkClose';
import type { HomeModel } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import { useState } from 'react';
import { SkIconButton } from '../hud/SkIconButton';
import { SkSegmented } from '../hud/SkSegmented';
import type { EditorItem } from '../editor/item';
import type { OverrideMap } from '../placements/useOpeningOverrides';
import type { LayoutCameraLink } from './layoutCamera';
import { featureKey, featuresOn, LayoutFields, LayoutFloor } from './LayoutFields';
import { LayoutPlan } from './LayoutPlan';
import { LayoutScene } from './LayoutScene';
import type { useLayoutDraft } from './useLayoutDraft';

type Draft = ReturnType<typeof useLayoutDraft>;
type Pane = 'plan' | 'scene' | 'before' | 'after';

interface WorkspaceProps {
  draft: Draft;
  phone: boolean;
  before: HomeModel;
  after: HomeModel;
  link: LayoutCameraLink;
  beforeItems: EditorItem[];
  afterItems: EditorItem[];
  overrides: OverrideMap;
  close(): void;
  closeThing: string;
}

const EDIT_PANES: readonly { value: Pane; label: string }[] = [
  { value: 'plan', label: 'Plan' },
  { value: 'scene', label: '3D' },
];
const REVIEW_PANES: readonly { value: Pane; label: string }[] = [
  { value: 'before', label: 'Before' },
  { value: 'after', label: 'After' },
];

export function LayoutWorkspace(props: WorkspaceProps) {
  const { draft, phone, before, after, link } = props;
  const review = draft.review;
  const [pane, setPane] = useState<Pane>('plan');
  const shown = review
    ? pane === 'before'
      ? 'before'
      : 'after'
    : pane === 'scene'
      ? 'scene'
      : 'plan';
  const visible = (which: Pane) => !phone || shown === which;
  const scene = (label: string, model: HomeModel, items: EditorItem[]) => (
    <LayoutScene
      label={label}
      model={model}
      floor={draft.selected}
      items={items}
      overrides={props.overrides}
      link={link}
    />
  );
  return (
    <div className={`layout-workspace ${review ? 'layout-comparison' : 'layout-editor'}`}>
      {phone && (
        <div className="layout-phone-bar">
          <SkSegmented<Pane>
            key={review ? 'review' : 'edit'}
            className="layout-pane-switch"
            label={review ? 'Compare' : 'Edit view'}
            options={review ? REVIEW_PANES : EDIT_PANES}
            value={shown}
            onChange={setPane}
          />
          <LayoutFloor levels={before.levels} floor={draft.selected} onFloor={draft.setFloor} />
        </div>
      )}
      {review
        ? visible('before') && scene('Before', before, props.beforeItems)
        : visible('plan') && (
            <LayoutSidebar draft={draft} model={after} framing={draft.staged ?? before} />
          )}
      {visible(review ? 'after' : 'scene') &&
        scene(review ? 'After' : 'Draft', after, props.afterItems)}
      <LayoutHud
        floorInHud={!phone}
        levels={before.levels}
        floor={draft.selected}
        onFloor={draft.setFloor}
        onReset={link.reset}
        busy={draft.busy}
        close={props.close}
        closeThing={props.closeThing}
      />
    </div>
  );
}

function LayoutSidebar({
  draft,
  model,
  framing,
}: {
  draft: Draft;
  model: HomeModel;
  framing: HomeModel;
}) {
  const [selected, setSelected] = useState('');
  const features = featuresOn(model, draft.selected);
  const feature = features.find((item) => featureKey(item) === selected) ?? features[0];
  return (
    <div className="layout-plan-pane">
      <LayoutPlan
        key={draft.selected}
        model={model}
        framing={framing}
        floor={draft.selected}
        selected={feature ? featureKey(feature) : ''}
        disabled={draft.busy}
        onSelect={setSelected}
        check={draft.check}
        onPreview={draft.previewDrag}
        onCommit={draft.commitDrag}
      />
      <details className="layout-sidebar">
        <summary>Dimensions and AR import</summary>
        <LayoutFields
          model={model}
          floor={draft.selected}
          features={features}
          feature={feature}
          onSelect={setSelected}
          onApply={draft.apply}
        />
        {draft.waiting.map(({ id, changes }) => (
          <SkButton
            key={id}
            size="compact"
            disabled={draft.busy}
            onClick={() => draft.openProposal(id)}
          >
            Review AR proposal ({changes} {changes === 1 ? 'change' : 'changes'})
          </SkButton>
        ))}
        <label className="layout-scan-file">
          Load AR proposal
          <input
            type="file"
            accept=".json,application/json"
            disabled={draft.busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) draft.importScan(file);
            }}
          />
        </label>
      </details>
    </div>
  );
}

function LayoutHud({
  floorInHud,
  levels,
  floor,
  onFloor,
  onReset,
  busy,
  close,
  closeThing,
}: {
  floorInHud: boolean;
  levels: HomeModel['levels'];
  floor: string;
  onFloor(id: string): void;
  onReset(): void;
  busy: boolean;
  close(): void;
  closeThing: string;
}) {
  return (
    <>
      {floorInHud && (
        <div className="hud-corner layout-hud-floor">
          <LayoutFloor levels={levels} floor={floor} onFloor={onFloor} />
        </div>
      )}
      <div className="hud-corner layout-hud-view" role="toolbar" aria-label="View">
        <SkIconButton
          size="compact"
          appearance="clear"
          tone="dark"
          backing
          icon="reset"
          label="Reset view"
          onClick={onReset}
        />
        <SkClose
          appearance="clear"
          tone="dark"
          backing
          thing={closeThing}
          disabled={busy}
          onClose={close}
        />
      </div>
    </>
  );
}
