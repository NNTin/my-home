import type { Photo, PhotoRequest, PhotoSensors } from '@my-home/shared';
import { Fragment, useEffect, useRef, useState } from 'react';
import type { PhotosApi } from '../api';
import { SakugaProgress } from '../loading/SakugaProgress';
import { poseOf, type Figure } from '../walk/figure';
import {
  prepareImage,
  takenAtOf,
  type CameraHints,
  type PreparedImage,
} from '../walk/prepareImage';
import { attempt } from '../save';
import { onYes } from '../hud/ask';
import { SkButton } from '../hud/SkButton';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkField } from '../hud/SkField';
import { PHOTO_TAGS } from '../photos/tags';
import { ModelPictureStatus } from './ModelPictureStatus';
import { Nudges } from './Nudges';
import type { ModelPictures } from '../walk/useModelPicture';
import { failed, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';

const DISCARD = {
  title: 'Discard this photo?',
  detail: 'It is not saved: once discarded, it is gone.',
  confirm: 'Discard',
  cancel: 'Keep it',
};

const NOT_UPLOADED =
  'The photo was not uploaded. The photo stays here: try again, or save a copy on the phone first.';

type Phase =
  | { step: 'compose' }
  | { step: 'uploading'; progress: number }
  | { step: 'failed'; problem: Problem }
  | { step: 'saved'; photo: Photo; adjusted?: 'saving' | 'saved' | 'failed' };

interface Props {
  file: Blob;
  camera?: CameraHints | undefined;
  homeId: string;
  getFigure(): Figure;
  where: string;
  api: Pick<PhotosApi, 'upload' | 'update'>;
  onNudge(forward: number, right: number): void;
  onLook(dYaw: number, dPitch: number): void;
  getSensors?(): PhotoSensors;
  request?: PhotoRequest | undefined;
  onSaved?(): void;
  model?: Pick<ModelPictures, 'picture' | 'keep'> | undefined;
  draft?: { note: string; tags: string[] } | undefined;
  onDraft?(draft: { note: string; tags: string[] }): void;
  onClose(): void;
}

export function CaptureSheet({
  file,
  camera,
  homeId,
  getFigure,
  where,
  api,
  onNudge,
  onLook,
  getSensors,
  request,
  onSaved,
  model,
  draft,
  onDraft,
  onClose,
}: Props) {
  const [phase, setPhase] = useState<Phase>({ step: 'compose' });
  const [answers, setAnswers] = useState(true);
  const [note, setNoteState] = useState(draft?.note ?? '');
  const [tags, setTagsState] = useState<string[]>(draft?.tags ?? []);
  const setNote = (value: string) => {
    setNoteState(value);
    onDraft?.({ note: value, tags });
  };
  const setTags = (value: string[]) => {
    setTagsState(value);
    onDraft?.({ note, tags: value });
  };
  const preview = useRef<HTMLImageElement>(null);
  const copy = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (preview.current) preview.current.src = url;
    if (copy.current) copy.current.href = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const prepared = useRef<Promise<PreparedImage> | undefined>(undefined);
  prepared.current ??= prepareImage(file, camera);

  const [barShown, setBarShown] = useState(false);
  const save = async () => {
    setBarShown(true);
    setPhase({ step: 'uploading', progress: 0 });
    const { failure } = await attempt(async () => {
      const image = await prepared.current!;
      const figure = getFigure();
      const photo = await api.upload(
        homeId,
        {
          levelId: figure.levelId ?? null,
          pose: poseOf(figure, image.fovH),
          takenAt: takenAtOf(file),
          note,
          tags,
          ...(getSensors && { sensors: getSensors() }),
          ...(request && answers && { requestId: request.id }),
        },
        image.blob,
        (progress) => setPhase({ step: 'uploading', progress }),
      );
      setPhase({ step: 'saved', photo });
      onSaved?.();
      model?.keep(photo);
    });
    if (failure) setPhase({ step: 'failed', problem: failed(NOT_UPLOADED, failure) });
  };

  const updatePose = async (photo: Photo) => {
    setPhase({ step: 'saved', photo, adjusted: 'saving' });
    const { failure } = await attempt(async () => {
      const figure = getFigure();
      const updated = await api.update(photo.id, {
        levelId: figure.levelId ?? null,
        pose: poseOf(figure, photo.pose.fovH),
      });
      setPhase({ step: 'saved', photo: updated, adjusted: 'saved' });
      onSaved?.();
      model?.keep(updated);
    });
    if (failure) setPhase({ step: 'saved', photo, adjusted: 'failed' });
  };

  const busy = phase.step === 'uploading';

  return (
    <section className="capture-sheet" aria-label="New photo">
      <div className="capture-head">
        <img ref={preview} alt="The photo just taken" />
        <div>
          <strong>{phase.step === 'saved' ? 'Photo saved' : 'New photo'}</strong>
          <p className="where">
            {phase.step === 'saved'
              ? (phase.photo.capturedRoomName ?? phase.photo.room?.name ?? 'No room')
              : where}
          </p>
        </div>
      </div>

      {(phase.step === 'uploading' || (phase.step === 'saved' && barShown)) && (
        <div className="capture-progress">
          <SakugaProgress
            value={phase.step === 'uploading' ? Math.min(phase.progress, 0.99) : 1}
            label="Upload progress"
            onEnd={() => setBarShown(false)}
          />
        </div>
      )}

      {phase.step === 'saved' ? (
        <Fragment key="saved">
          <p className="hint">
            Not quite where you stood? Move the figure, then update the pose of this photo.
          </p>
          <Nudges onNudge={onNudge} onLook={onLook} />
          <p role="status" className="hint">
            {phase.adjusted === 'saving' && 'Updating the pose…'}
            {phase.adjusted === 'saved' && 'Pose updated.'}
            {phase.adjusted === 'failed' && 'Could not update the pose. Try again.'}
          </p>
          <ModelPictureStatus model={model} photo={phase.photo} />
          <div className="capture-actions">
            <SkButton
              size="compact"
              variant="secondary"
              onClick={() => void updatePose(phase.photo)}
              disabled={phase.adjusted === 'saving'}
            >
              Update pose
            </SkButton>
            <SkButton size="compact" onClick={onClose}>
              Done
            </SkButton>
          </div>
        </Fragment>
      ) : (
        <Fragment key="compose">
          <label className="capture-note">
            Note
            <SkField size="compact">
              <textarea
                value={note}
                maxLength={2000}
                rows={2}
                placeholder="What does it show?"
                disabled={busy}
                onChange={(e) => setNote(e.target.value)}
              />
            </SkField>
          </label>
          <div className="capture-tags" role="group" aria-label="Tags">
            {PHOTO_TAGS.map((tag) => (
              <SkCheckbox
                key={tag}
                className="chip"
                size="compact"
                checked={tags.includes(tag)}
                disabled={busy}
                onChange={() =>
                  setTags(tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag])
                }
              >
                {tag}
              </SkCheckbox>
            ))}
          </div>
          {request && (
            <SkCheckbox
              className="capture-request"
              size="compact"
              checked={answers}
              disabled={busy}
              onChange={() => setAnswers(!answers)}
            >
              Answers the request: <em>{request.reason}</em>
            </SkCheckbox>
          )}
          <p className="hint">The photo is saved at the figure's position and view. Adjust:</p>
          <Nudges onNudge={onNudge} onLook={onLook} />
          {phase.step === 'failed' && <ProblemNote problem={phase.problem} className="error" />}
          <a
            ref={copy}
            className="capture-copy"
            download={`photo-${takenAtOf(file).replace(/[:.]/g, '-')}.jpg`}
            hidden={phase.step !== 'failed'}
          >
            Save a copy on the phone
          </a>
          <div className="capture-actions">
            <Discard busy={busy} onDiscard={onClose} />
            <SkButton size="compact" onClick={() => void save()} disabled={busy}>
              {phase.step === 'failed' ? 'Try again' : busy ? 'Saving…' : 'Save photo'}
            </SkButton>
          </div>
        </Fragment>
      )}
    </section>
  );
}

function Discard({ busy, onDiscard }: { busy: boolean; onDiscard(): void }) {
  return (
    <SkButton
      size="compact"
      variant="secondary"
      onClick={() => onYes(DISCARD, onDiscard)}
      disabled={busy}
    >
      Discard
    </SkButton>
  );
}
