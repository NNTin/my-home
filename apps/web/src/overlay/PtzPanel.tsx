import { clampPtz, HOME_PTZ_KEYS, type ParamValues, type PtzState } from '@my-home/shared';
import type { KeyboardEvent } from 'react';
import { SkButton } from '../hud/SkButton';
import { SkIconButton } from '../hud/SkIconButton';
import { SkSlider } from '../hud/SkSlider';
import { useInsetShown } from '../cameras/inset';
import { insetChoice } from '../cameras/insetChoice';
import { lookStore, useLooking } from '../cameras/look';
import { ptzStore, usePtz, type PlacedCamera } from '../cameras/ptz-store';

export interface SelectedCamera {
  id: string;
  camera: PlacedCamera;
}

export const PTZ_STEP = 5;
export const ZOOM_STEP = 0.1;

const whole = (degrees: number) => Math.round(degrees);
const byZoomStep = (zoom: number) => Math.round(zoom * 20) / 20;

export const panText = (pan: number) =>
  whole(pan) === 0 ? '0°, ahead' : `${Math.abs(whole(pan))}° ${pan > 0 ? 'right' : 'left'}`;
export const tiltText = (tilt: number) =>
  whole(tilt) === 0 ? '0°, level' : `${Math.abs(whole(tilt))}° ${tilt > 0 ? 'up' : 'down'}`;
export const zoomText = (zoom: number) => `${Number(zoom.toFixed(2))}×`;

type Change = (next: Partial<PtzState>) => void;

const KEYS: Record<string, (state: PtzState) => Partial<PtzState>> = {
  ArrowLeft: (s) => ({ pan: s.pan - PTZ_STEP }),
  ArrowRight: (s) => ({ pan: s.pan + PTZ_STEP }),
  ArrowUp: (s) => ({ tilt: s.tilt + PTZ_STEP }),
  ArrowDown: (s) => ({ tilt: s.tilt - PTZ_STEP }),
  '+': (s) => ({ zoom: s.zoom + ZOOM_STEP }),
  '=': (s) => ({ zoom: s.zoom + ZOOM_STEP }),
  '-': (s) => ({ zoom: s.zoom - ZOOM_STEP }),
};

const onSlider = (event: KeyboardEvent) =>
  event.target instanceof Element && event.target.localName === 'sakuga-slider';

function keyed(event: KeyboardEvent, state: PtzState, change: Change, home: () => void) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const step = KEYS[event.key];
  if (event.key === 'Home') home();
  else if (step && !(event.key.startsWith('Arrow') && onSlider(event))) change(step(state));
  else return;
  event.preventDefault();
  event.stopPropagation();
}

interface StepButton {
  label: string;
  icon?: 'chevron-left' | 'chevron-right' | 'chevron-up' | 'chevron-down';
  sign?: string;
}

function Step({
  step,
  disabled,
  onClick,
}: {
  step: StepButton;
  disabled: boolean;
  onClick(): void;
}) {
  if (step.icon)
    return (
      <SkIconButton
        size="compact"
        icon={step.icon}
        label={step.label}
        disabled={disabled}
        onClick={onClick}
      />
    );
  return (
    <SkButton
      size="compact"
      variant="secondary"
      aria-label={step.label}
      disabled={disabled}
      onClick={onClick}
    >
      {step.sign}
    </SkButton>
  );
}

function Axis({
  label,
  value,
  range,
  step,
  unit,
  text,
  less,
  more,
  onChange,
}: {
  label: string;
  value: number;
  range: readonly [number, number];
  step: number;
  unit: string;
  text(value: number): string;
  less: StepButton;
  more: StepButton;
  onChange(value: number): void;
}) {
  const by = label === 'Zoom' ? ZOOM_STEP : PTZ_STEP;
  return (
    <div className="ptz-axis">
      <Step step={less} disabled={value <= range[0]} onClick={() => onChange(value - by)} />
      <SkSlider
        label={label}
        className="ptz-slider"
        min={range[0]}
        max={range[1]}
        step={step}
        unit={unit}
        text={text}
        value={value}
        onInput={onChange}
        onChange={onChange}
      />
      <Step step={more} disabled={value >= range[1]} onClick={() => onChange(value + by)} />
    </div>
  );
}

export function PtzPanel({
  selected,
  editing,
  onSetHome,
}: {
  selected: SelectedCamera;
  editing: boolean;
  onSetHome?: ((home: ParamValues) => void) | undefined;
}) {
  const { id, camera } = selected;
  const state = usePtz(id, camera) ?? camera.home;
  const { capability } = camera;
  const change: Change = (next) => void ptzStore.set(id, { ...state, ...next }, camera);
  const home = () => ptzStore.home(id);
  return (
    <div
      className="ptz-panel"
      role="group"
      aria-label="Pan, tilt and zoom"
      onKeyDown={(event) => keyed(event, state, change, home)}
    >
      <Axis
        label="Pan"
        value={whole(state.pan)}
        range={capability.pan}
        step={1}
        unit="°"
        text={panText}
        less={{ label: 'Pan left', icon: 'chevron-left' }}
        more={{ label: 'Pan right', icon: 'chevron-right' }}
        onChange={(pan) => change({ pan })}
      />
      <Axis
        label="Tilt"
        value={whole(state.tilt)}
        range={capability.tilt}
        step={1}
        unit="°"
        text={tiltText}
        less={{ label: 'Tilt down', icon: 'chevron-down' }}
        more={{ label: 'Tilt up', icon: 'chevron-up' }}
        onChange={(tilt) => change({ tilt })}
      />
      <Axis
        label="Zoom"
        value={byZoomStep(state.zoom)}
        range={capability.zoom}
        step={0.05}
        unit="×"
        text={zoomText}
        less={{ label: 'Zoom out', sign: '−' }}
        more={{ label: 'Zoom in', sign: '+' }}
        onChange={(zoom) => change({ zoom })}
      />
      <div className="buttons">
        <SkButton size="compact" variant="secondary" onClick={home} title="Home">
          Home
        </SkButton>
        <LookButton id={id} />
        <InsetButton />
        {editing && onSetHome && (
          <SkButton
            size="compact"
            variant="secondary"
            onClick={() =>
              onSetHome({
                [HOME_PTZ_KEYS.pan]: whole(state.pan),
                [HOME_PTZ_KEYS.tilt]: whole(state.tilt),
                [HOME_PTZ_KEYS.zoom]: byZoomStep(state.zoom),
              })
            }
          >
            Set as home
          </SkButton>
        )}
      </div>
    </div>
  );
}

function InsetButton() {
  const shown = useInsetShown();
  return (
    <SkButton
      size="compact"
      variant="secondary"
      pressed={shown}
      title="The camera's picture in a corner of the view"
      onClick={() => insetChoice.set(!shown)}
    >
      Picture
    </SkButton>
  );
}

function LookButton({ id }: { id: string }) {
  const looking = useLooking() === id;
  return (
    <SkButton
      size="compact"
      variant={looking ? 'primary' : 'secondary'}
      onClick={() => (looking ? lookStore.leave() : lookStore.through(id))}
    >
      {looking ? 'Leave this view' : 'Look through'}
    </SkButton>
  );
}

interface BarStep {
  step: StepButton;
  next(s: PtzState): Partial<PtzState>;
}

const BAR: readonly BarStep[] = [
  { step: { label: 'Pan left', icon: 'chevron-left' }, next: (s) => ({ pan: s.pan - PTZ_STEP }) },
  { step: { label: 'Pan right', icon: 'chevron-right' }, next: (s) => ({ pan: s.pan + PTZ_STEP }) },
  { step: { label: 'Tilt up', icon: 'chevron-up' }, next: (s) => ({ tilt: s.tilt + PTZ_STEP }) },
  {
    step: { label: 'Tilt down', icon: 'chevron-down' },
    next: (s) => ({ tilt: s.tilt - PTZ_STEP }),
  },
  { step: { label: 'Zoom out', sign: '−' }, next: (s) => ({ zoom: s.zoom - ZOOM_STEP }) },
  { step: { label: 'Zoom in', sign: '+' }, next: (s) => ({ zoom: s.zoom + ZOOM_STEP }) },
];

function stays(state: PtzState, next: Partial<PtzState>, camera: PlacedCamera) {
  const moved = clampPtz({ ...state, ...next }, camera.capability);
  return moved.pan === state.pan && moved.tilt === state.tilt && moved.zoom === state.zoom;
}

export function PtzBar({ selected }: { selected: SelectedCamera }) {
  const { id, camera } = selected;
  const state = usePtz(id, camera) ?? camera.home;
  const change: Change = (next) => void ptzStore.set(id, { ...state, ...next }, camera);
  const home = () => ptzStore.home(id);
  return (
    <div
      className="ptz-bar"
      role="group"
      aria-label="Pan, tilt and zoom"
      onKeyDown={(event) => keyed(event, state, change, home)}
    >
      {BAR.map(({ step, next }) => (
        <Step
          key={step.label}
          step={step}
          disabled={stays(state, next(state), camera)}
          onClick={() => change(next(state))}
        />
      ))}
      <SkButton size="compact" variant="secondary" onClick={home} title="Home">
        Home
      </SkButton>
    </div>
  );
}
