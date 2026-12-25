import { SurfaceHead } from '../hud/SurfaceHead';
import { ALL_SAVED } from '../hud/SavingTag';
import type { HomeSummary, ImageGenerationLimit } from '@my-home/shared';
import { lazy, Suspense } from 'react';
import { HudIcon } from '../hud/HudIcon';
import { SkBadge } from '../hud/SkBadge';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkPanel } from '../hud/SkPanel';
import { setPerfShown, usePerfShown } from '../quality/perfSwitch';
import { href, keptQuery } from '../routing';
import { SkToggle } from '../hud/SkToggle';
import { EffectsSwitch } from './QualityControl';
import { useStageStatusText, type StageStatus } from './StageTools';
import { hint, useBindings } from '../keys/bindings';
import { MeasureLinks } from './MeasureLinks';
import { ConnectAiButton } from './ConnectAi';
import { ClockMode } from './SceneClock';

const ToolsHelp = lazy(async () => ({ default: (await import('../panels/panels')).ToolsHelp }));
const KeyboardShortcuts = lazy(async () => ({
  default: (await import('../panels/panels')).KeyboardShortcuts,
}));

const AndroidApp = lazy(async () => {
  try {
    return { default: (await import('../android-app/AndroidApp')).AndroidApp };
  } catch {
    return { default: () => null };
  }
});

export interface ToolsMenuProps {
  onClose?: (() => void) | undefined;
  homes: HomeSummary[];
  homeId: string;
  onSelectHome(id: string): void;
  photoCount: number;
  openRequests: number;
  photosOpen: boolean;
  onPhotos(): void;
  onFurniture(): void;
  onConnectAi(): void;
  onViewPanel?: (() => void) | undefined;
  onRequests?: (() => void) | undefined;
  status: StageStatus;
  touch: boolean;
  helpAsked?: number;
  onMeasure?: (() => void) | undefined;
  generationLimit?: ImageGenerationLimit | undefined;
  onClearGenerationLimit?: (() => void) | undefined;
  className?: string | undefined;
  clock?: { text: string; simulated: boolean; open(): void } | undefined;
}

export function ToolsMenu({
  homes,
  homeId,
  onSelectHome,
  photoCount,
  openRequests,
  photosOpen,
  onPhotos,
  onFurniture,
  onConnectAi,
  onViewPanel,
  onRequests,
  status,
  touch,
  helpAsked = 0,
  onMeasure,
  generationLimit,
  onClearGenerationLimit,
  className,
  clock,
  onClose,
}: ToolsMenuProps) {
  const perf = usePerfShown();
  useBindings();
  const said = useStageStatusText(status);
  return (
    <SkPanel className={`overlay panel tools-menu ${className ?? ''}`} label="Tools" arrive>
      <SurfaceHead title="Tools" thing="Tools" onClose={onClose} />
      {homes.length > 1 ? (
        <label className="field">
          Home{' '}
          <SkField size="compact">
            <select value={homeId} onChange={(e) => onSelectHome(e.target.value)}>
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </SkField>
        </label>
      ) : (
        <p className="home-name">{homes.find((h) => h.id === homeId)?.name}</p>
      )}
      <div className="buttons">
        {clock && (
          <SkButton
            size="compact"
            variant="secondary"
            aria-label={`Scene clock, ${clock.text}, ${clock.simulated ? 'Simulated' : 'Live'}`}
            onClick={clock.open}
          >
            {clock.text} <ClockMode simulated={clock.simulated} />
          </SkButton>
        )}
        <SkButton
          size="compact"
          variant="secondary"
          pressed={photosOpen}
          aria-label={`Photos (${photoCount})${openRequests > 0 ? `, ${openRequests} requested` : ''}`}
          onClick={onPhotos}
        >
          <HudIcon name="photos" /> Photos ({photoCount})
          <SkBadge className="topbar-count" shown={openRequests > 0} count={openRequests} />
        </SkButton>
        <SkButton size="compact" variant="secondary" href={href({ page: 'catalog' }, keptQuery())}>
          <HudIcon name="catalogue" /> Catalogue
        </SkButton>
        <ConnectAiButton onOpen={onConnectAi} />
        <SkButton size="compact" variant="secondary" onClick={onFurniture}>
          <HudIcon name="furniture" /> Furniture controls
        </SkButton>
        {onViewPanel && (
          <SkButton size="compact" variant="secondary" onClick={onViewPanel}>
            <HudIcon name="view" /> View controls
          </SkButton>
        )}
        {onRequests && (
          <SkButton size="compact" variant="secondary" onClick={onRequests}>
            <HudIcon name="requests" /> Requests ({openRequests})
          </SkButton>
        )}
      </div>
      <p className={said?.warn ? 'tools-status warning' : 'tools-status'} role="status">
        {said?.text ?? ALL_SAVED}
      </p>
      {generationLimit?.blocked && generationLimit.blockedUntil && (
        <div className="tools-generation-limit" role="group" aria-label="AI image generation">
          <p className="tools-status warning" role="status">
            AI images: Codex is blocked until{' '}
            {new Date(generationLimit.blockedUntil).toLocaleString(undefined, {
              dateStyle: 'medium',
              timeStyle: 'short',
            })}
            {generationLimit.estimated && ' (estimated)'}. No request is sent until then.
          </p>
          {onClearGenerationLimit && (
            <SkButton size="compact" variant="secondary" onClick={onClearGenerationLimit}>
              Clear the block
            </SkButton>
          )}
        </div>
      )}
      <EffectsSwitch />
      <Suspense fallback={null}>
        <ToolsHelp touch={touch} />
      </Suspense>
      <Suspense fallback={null}>
        <KeyboardShortcuts key={helpAsked} open={helpAsked > 0} />
      </Suspense>
      {onMeasure && (
        <SkButton className="tools-measure" size="compact" variant="secondary" onClick={onMeasure}>
          Measure a distance{hint('measure')}
        </SkButton>
      )}
      <Suspense fallback={null}>
        <AndroidApp />
      </Suspense>
      <fieldset className="tools-diagnostics">
        <legend>Diagnostics</legend>
        <SkToggle
          className="toggle"
          size="compact"
          label="Performance readout"
          checked={perf}
          onChange={setPerfShown}
        >
          Performance readout
        </SkToggle>
        <MeasureLinks />
      </fieldset>
    </SkPanel>
  );
}
