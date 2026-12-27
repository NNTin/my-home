import { createElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { SkBadge } from '../hud/SkBadge';
import { SkClose } from '../hud/SkClose';
import { SkPanel } from '../hud/SkPanel';
import { HudIcon } from '../hud/HudIcon';
import { SkIconButton, type IconName } from '../hud/SkIconButton';
import { Joystick } from './Joystick';
import type { CameraHints } from './prepareImage';
import type { MovingControl } from './WalkMoving';

export const CAMERA_APP: CameraHints = { source: 'camera-app' };

interface Props {
  moving: Pick<MovingControl, 'mode' | 'stop' | 'photo'>;
  view: 'first' | 'third';
  onView(view: 'first' | 'third'): void;
  tone?: 'dark' | 'light' | undefined;
  onPad(x: number, y: number): void;
  requests: number;
  requestsHidden: boolean;
  listed: boolean;
  onListed(): void;
  list: ReactNode;
  inPage: boolean;
  onViewfinder(): void;
  onLeaving(): void;
  onPicked(photo: Blob | undefined, camera?: CameraHints): void;
  onShutter(): void;
  onPhoto(photo: Blob, camera?: CameraHints): void;
}

export function WalkControls({
  moving,
  view,
  onView,
  tone,
  onPad,
  requests,
  requestsHidden,
  listed,
  onListed,
  list,
  inPage,
  onViewfinder,
  onLeaving,
  onPicked,
  onShutter,
  onPhoto,
}: Props) {
  const automatic = moving.mode === 'automatic';
  const [busy, setBusy] = useState(false);
  const changeView = async () => {
    if (automatic) await moving.stop();
    onView(view === 'first' ? 'third' : 'first');
  };
  const takeArPhoto = async () => {
    setBusy(true);
    onShutter();
    const shot = await moving.photo();
    if (shot) onPhoto(shot.blob, shot.camera);
    setBusy(false);
  };
  return (
    <div className={listed ? 'walk-controls listing' : 'walk-controls'}>
      {!automatic && <Joystick onChange={onPad} />}
      {listed && list}
      <div className="walk-actions">
        <SkIconButton
          size="compact"
          appearance="clear"
          backing
          tone={tone}
          icon={view === 'first' ? 'overview' : 'first-person'}
          label={view === 'first' ? 'Overview' : 'First person'}
          onClick={() => void changeView()}
        />
        {requests > 0 && (
          <span
            className={
              requestsHidden ? 'walk-requests-trigger requests-hidden' : 'walk-requests-trigger'
            }
          >
            <SkIconButton
              size="compact"
              appearance="clear"
              backing
              tone={tone}
              icon="requests"
              label={`Requests (${requests})${requestsHidden ? ', hidden' : ''}`}
              {...(requestsHidden && { title: 'Photo requests hidden: the list still opens' })}
              className="walk-requests-toggle"
              pressed={listed}
              onClick={onListed}
            />
            <SkBadge className="walk-requests-count" shown count={requests} />
          </span>
        )}
        {automatic ? (
          <button
            type="button"
            className="shutter"
            title="Take a photo here"
            aria-label="Take photo"
            disabled={busy}
            onClick={() => void takeArPhoto()}
          >
            <Shutter busy={busy} />
          </button>
        ) : inPage ? (
          <button
            type="button"
            className="shutter"
            title="Take a photo here"
            aria-label="Take photo"
            onClick={onViewfinder}
          >
            <Shutter />
          </button>
        ) : (
          <FileInput
            shutter
            camera
            label="Take photo"
            onOpen={onLeaving}
            onPick={(photo) => onPicked(photo, CAMERA_APP)}
          />
        )}
      </div>
    </div>
  );
}

interface FileInputProps {
  camera?: boolean;
  shutter?: boolean;
  label: string;
  icon?: IconName;
  onOpen(): void;
  onPick(photo: File | undefined): void;
}

export function Tilt({ pitch }: { pitch: number }) {
  const degrees = Math.round((pitch * 180) / Math.PI);
  return (
    <p className="walk-tilt" role="status" aria-label="View tilt">
      Tilt {degrees === 0 ? 'level' : `${Math.abs(degrees)}° ${degrees > 0 ? 'up' : 'down'}`}
    </p>
  );
}

export function WalkOptions({ onClose, children }: { onClose(): void; children: ReactNode }) {
  return (
    <SkPanel className="walk-options" size="compact" label="Walk options" arrive>
      <SkClose thing="walk options" onClose={onClose} />
      {children}
    </SkPanel>
  );
}

export function FileInput({
  camera = false,
  shutter = false,
  label,
  icon,
  onOpen,
  onPick,
}: FileInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(onPick);
  useEffect(() => {
    cancelled.current = onPick;
  });
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    const cancel = () => cancelled.current(undefined);
    element.addEventListener('cancel', cancel);
    return () => element.removeEventListener('cancel', cancel);
  }, []);
  return (
    <label className={shutter ? 'shutter' : 'camera-alt'} title={label}>
      {shutter ? (
        <Shutter />
      ) : (
        <>
          {icon && <HudIcon name={icon} />}
          <span>{label}</span>
        </>
      )}
      <input
        ref={input}
        aria-label={label}
        type="file"
        accept="image/*"
        {...(camera && { capture: 'environment' })}
        onClick={onOpen}
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </label>
  );
}

function Shutter({ busy = false }: { busy?: boolean }) {
  return createElement('sakuga-shutter', {
    'aria-hidden': 'true',
    ref: (element: HTMLElement | null) => void element?.toggleAttribute('busy', busy),
  });
}
