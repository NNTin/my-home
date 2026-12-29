import type { Photo, PhotoPose, PhotoPoseChange } from '@my-home/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import { inScope } from '../scope/scope';
import { photosApi, type PhotosApi } from '../api';
import { fovHOf, headingDegrees } from '../photos/frustum';
import type { Photos } from '../photos/usePhotos';
import { SkButton } from '../hud/SkButton';
import { SkField } from '../hud/SkField';
import { SkSlider } from '../hud/SkSlider';

export const GALLERY_REASON = 'corrected in the gallery against the model';

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;
const tenth = (value: number) => Math.round(value * 10) / 10;
const yawOf = (heading: number) => {
  const yaw = toRadians(-heading);
  return Math.atan2(Math.sin(yaw), Math.cos(yaw));
};
const headingOf = (yaw: number) => {
  const h = toDegrees(-yaw) % 360;
  return tenth(h < 0 ? h + 360 : h) % 360;
};

interface Values {
  heading: number;
  pitch: number;
  fov: number;
}

const valuesOf = (photo: Photo): Values => ({
  heading: headingOf(photo.pose.yaw),
  pitch: tenth(toDegrees(photo.pose.pitch)),
  fov: tenth(toDegrees(fovHOf(photo))),
});

const poseOf = (photo: Photo, v: Values): PhotoPose => ({
  position: photo.pose.position,
  yaw: yawOf(v.heading),
  pitch: toRadians(v.pitch),
  fovH: toRadians(v.fov),
});

const LIMITS = {
  heading: { min: 0, max: 359.9, step: 0.5, nudge: 1 },
  pitch: { min: -89, max: 89, step: 0.5, nudge: 1 },
  fov: { min: 20, max: 120, step: 0.5, nudge: 1 },
} as const;
const LABELS = { heading: 'Heading', pitch: 'Pitch', fov: 'Field of view' } as const;

const clamp = (key: keyof Values, value: number) => {
  if (key === 'heading') return tenth(((value % 360) + 360) % 360);
  return tenth(Math.min(LIMITS[key].max, Math.max(LIMITS[key].min, value)));
};

const describe = (pose: PhotoPose) =>
  `${headingDegrees(pose.yaw)}° · pitch ${Math.round(toDegrees(pose.pitch))}° · view ${
    pose.fovH === undefined ? '?' : Math.round(toDegrees(pose.fovH))
  }°`;
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const who = (change: PhotoPoseChange) =>
  change.actor === 'agent' ? 'an agent' : change.actor === 'owner' ? 'you' : change.actor;

interface Props {
  photo: Photo;
  photos: Pick<Photos, 'update' | 'undoPose'>;
  onDraft(pose: PhotoPose | undefined): void;
  api?: Pick<PhotosApi, 'poseHistory'>;
}

export function PoseEditor({ photo, photos, onDraft, api = photosApi }: Props) {
  const stored = valuesOf(photo);
  const storedKey = JSON.stringify(stored);
  const [values, setValues] = useState<Values>(stored);
  const [history, setHistory] = useState<PhotoPoseChange[]>();
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(values) !== storedKey;

  const [shownKey, setShownKey] = useState(storedKey);
  if (shownKey !== storedKey) {
    setShownKey(storedKey);
    setValues(stored);
  }
  const draft = useEffectEvent((report: Props['onDraft'], pose: Values | undefined) =>
    report(pose && poseOf(photo, pose)),
  );
  useEffect(() => {
    draft(onDraft, changed ? values : undefined);
  }, [changed, values, onDraft]);
  useEffect(() => () => onDraft(undefined), [onDraft]);
  useEffect(
    () =>
      inScope(async (scope) => {
        let response;
        try {
          response = await api.poseHistory(photo.id, scope.signal);
        } catch {
          if (!scope.ended) setHistory([]);
          return;
        }
        if (!scope.ended) setHistory(response.items);
      }),
    [api, photo.id, storedKey],
  );

  const set = (key: keyof Values, value: number) =>
    Number.isFinite(value) && setValues((v) => ({ ...v, [key]: clamp(key, value) }));
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pose-editor" role="group" aria-label="Correct the pose">
      <p className="note">
        Turn, tilt and widen the view until the model lines up with the photo, then save.
      </p>
      {(Object.keys(LIMITS) as (keyof Values)[]).map((key) => {
        const { min, max, step, nudge } = LIMITS[key];
        return (
          <div key={key} className="pose-field">
            <span className="pose-label" aria-hidden="true">
              {LABELS[key]}
            </span>
            <SkSlider
              head={false}
              label={LABELS[key]}
              unit="°"
              min={min}
              max={max}
              step={step}
              value={values[key]}
              onInput={(v) => set(key, v)}
            />
            <SkButton
              size="compact"
              variant="secondary"
              aria-label={`${LABELS[key]} −${nudge}°`}
              onClick={() => set(key, values[key] - nudge)}
            >
              −
            </SkButton>
            <SkField size="compact">
              <input
                type="number"
                className="pose-value"
                aria-label={`${LABELS[key]} in degrees`}
                step={0.1}
                value={values[key]}
                onChange={(e) => set(key, Number(e.target.value))}
              />
            </SkField>
            <SkButton
              size="compact"
              variant="secondary"
              aria-label={`${LABELS[key]} +${nudge}°`}
              onClick={() => set(key, values[key] + nudge)}
            >
              +
            </SkButton>
          </div>
        );
      })}
      <div className="buttons">
        <SkButton
          size="compact"
          disabled={!changed || busy}
          onClick={() =>
            void run(() =>
              photos.update(photo.id, { pose: poseOf(photo, values), poseReason: GALLERY_REASON }),
            )
          }
        >
          Save pose
        </SkButton>
        <SkButton
          size="compact"
          variant="secondary"
          disabled={!changed || busy}
          onClick={() => setValues(stored)}
        >
          Reset
        </SkButton>
      </div>
      {history && history.length > 0 && (
        <ul className="pose-history" aria-label="Pose history">
          {history.map((change) => (
            <li key={change.id}>
              <span className="note">
                {when(change.at)} · {who(change)}
                {change.undoesId ? ' undid a change' : ''}: {describe(change.before)} →{' '}
                {describe(change.after)}
                {change.reason && ` (${change.reason})`}
              </span>{' '}
              {change.canUndo && (
                <SkButton
                  size="compact"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void run(() => photos.undoPose(photo.id, change.id))}
                >
                  Undo
                </SkButton>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
