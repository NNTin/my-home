import { SkClose } from '../hud/SkClose';
import { SavingTag } from '../hud/SavingTag';
import { subjectOf, type Photo, type PhotoRequest, type Subject } from '@my-home/shared';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { inScope } from '../scope/scope';
import { photosApi } from '../api';
import { attempt } from '../save';
import { roomLabel } from '../photos/filters';
import { href, Link } from '../routing';
import { openRequests } from '../photos/requests';
import { SkButton } from '../hud/SkButton';
import { SkCard } from '../hud/SkCard';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkPanel } from '../hud/SkPanel';
import { failed, type Problem } from '../problem/problem';
import { ProblemNote } from '../problem/ProblemNote';
import { useEditMode } from '../editMode/editMode';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const photoName = (photo: Photo) => `${roomLabel(photo).name}, ${when(photo.takenAt)}`;

function PhotoStrip({
  photos,
  label,
  onOpen,
}: {
  photos: Photo[];
  label: string;
  onOpen(photo: Photo): void;
}) {
  return (
    <ul className="photo-strip" aria-label={label}>
      {photos.map((photo) => (
        <li key={photo.id}>
          <SkCard className="thumbnail" label={photoName(photo)} onClick={() => onOpen(photo)}>
            <img src={photosApi.thumbnailUrl(photo.id)} alt={photoName(photo)} loading="lazy" />
          </SkCard>
        </li>
      ))}
    </ul>
  );
}

export function PhotoViewer({ photo, onClose }: { photo: Photo; onClose(): void }) {
  const close = useRef<HTMLSpanElement>(null);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === 'Escape') onClose();
  });
  useEffect(() => {
    close.current?.querySelector<HTMLElement>('sakuga-icon-button, button')?.focus();
    return inScope((scope) => void scope.listen(window, 'keydown', (e) => onKey(e)));
  }, [photo.id]);
  const room = roomLabel(photo);
  return (
    <SkPanel className="photo-viewer" kind="dialog" label={`Photo: ${photoName(photo)}`}>
      <span ref={close} className="photo-viewer-close">
        <SkClose thing="the photo" onClose={onClose} />
      </span>
      <a href={photosApi.imageUrl(photo.id)} target="_blank" rel="noreferrer">
        <img src={photosApi.imageUrl(photo.id)} alt={`Photo taken in ${room.name}`} />
      </a>
      <p>
        <strong>{room.name}</strong> · {when(photo.takenAt)}
      </p>
      {photo.note && <p className="piece-note">{photo.note}</p>}
      {photo.subjects.length > 0 && (
        <p className="piece-note">
          Shows:{' '}
          {photo.subjects
            .map((s) => `${s.name ?? s.id}${s.status === 'missing' ? ' (gone)' : ''}`)
            .join(', ')}
        </p>
      )}
      <div className="buttons">
        <SkButton
          size="compact"
          variant="secondary"
          href={href({ page: 'viewer' }, { home: photo.homeId, panel: 'photos' })}
        >
          Open in the gallery
        </SkButton>
      </div>
    </SkPanel>
  );
}

export function PhotoList({ photos, label }: { photos: Photo[]; label: string }) {
  const [open, setOpen] = useState<Photo>();
  if (photos.length === 0) return <p className="piece-note">No photos yet.</p>;
  return (
    <>
      <PhotoStrip photos={photos} label={label} onOpen={setOpen} />
      {open && <PhotoViewer photo={open} onClose={() => setOpen(undefined)} />}
    </>
  );
}

const asSubjects = (photo: Photo) => photo.subjects.map(({ kind, id }) => subjectOf(kind, id));

export function SubjectPhotos({
  homeId,
  subject,
  name,
  roomIds = [],
  photos,
  requests,
  roomName,
  onChanged,
}: {
  homeId: string;
  subject: Subject;
  name: string;
  roomIds?: string[];
  photos: Photo[];
  requests: PhotoRequest[];
  roomName?(id: string): string | undefined;
  onChanged(): Promise<unknown>;
}) {
  const [editing] = useEditMode();
  const [picking, setPicking] = useState(false);
  const [onlyRoom, setOnlyRoom] = useState(roomIds.length > 0);
  const [error, setError] = useState<Problem>();
  const matches = (s: Subject) => s.kind === subject.kind && s.id === subject.id;
  const linked = photos.filter((p) => p.subjects.some(matches));
  const open = openRequests(requests).filter((r) => r.subject && matches(r.subject));
  const rooms = new Set(roomIds);
  const candidates = photos.filter(
    (p) =>
      !linked.includes(p) &&
      (!onlyRoom || rooms.has(p.room?.id ?? '') || rooms.has(p.capturedRoomId ?? '')),
  );

  const patch = async (photo: Photo, subjects: Subject[]) => {
    const { failure } = await attempt(async () => {
      await photosApi.update(photo.id, { subjects });
      setError(undefined);
      await onChanged();
    });
    if (failure) setError(failed('The photo link could not be changed.', failure));
  };
  const link = (photo: Photo) => patch(photo, [...asSubjects(photo), subject]);
  const unlink = (photo: Photo) =>
    patch(
      photo,
      asSubjects(photo).filter((s) => !matches(s)),
    );
  const [viewing, setViewing] = useState<Photo>();

  return (
    <div className="use-photos" role="group" aria-label="Photos">
      <h4>Photos</h4>
      {editing && <SavingTag way="once" />}
      {linked.length === 0 ? (
        <p className="piece-note">No photos linked yet.</p>
      ) : (
        <ul className="photo-strip" aria-label={`Photos of ${name}`}>
          {linked.map((photo) => (
            <li key={photo.id}>
              <SkCard
                className="thumbnail"
                label={photoName(photo)}
                onClick={() => setViewing(photo)}
              >
                <img src={photosApi.thumbnailUrl(photo.id)} alt={photoName(photo)} loading="lazy" />
              </SkCard>
              {editing && (
                <SkButton
                  size="compact"
                  variant="secondary"
                  className="link-button"
                  aria-label={`Unlink ${photoName(photo)}`}
                  onClick={() => void unlink(photo)}
                >
                  Unlink
                </SkButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {viewing && <PhotoViewer photo={viewing} onClose={() => setViewing(undefined)} />}
      {error && <ProblemNote problem={error} className="error" />}
      {!editing ? (
        <p className="piece-note">Press Edit to link a photo.</p>
      ) : (
        <SkButton
          size="compact"
          variant="secondary"
          expanded={picking}
          onClick={() => setPicking((p) => !p)}
        >
          Link a photo…
        </SkButton>
      )}
      {editing && picking && (
        <div className="photo-picker" role="group" aria-label="Link a photo">
          {roomIds.length > 0 && (
            <SkCheckbox
              className="piece-toggle"
              size="compact"
              checked={onlyRoom}
              onChange={setOnlyRoom}
            >
              Only photos in {roomIds.map((id) => roomName?.(id) ?? id).join(' or ')}
            </SkCheckbox>
          )}
          {candidates.length === 0 ? (
            <p className="piece-note">No other photos{onlyRoom ? ' in this room' : ''}.</p>
          ) : (
            <ul className="photo-strip" aria-label="Photos to link">
              {candidates.map((photo) => (
                <li key={photo.id}>
                  <SkCard
                    className="thumbnail"
                    label={`Link ${photoName(photo)}`}
                    onClick={() => void link(photo)}
                  >
                    <img src={photosApi.thumbnailUrl(photo.id)} alt="" loading="lazy" />
                  </SkCard>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {open.length > 0 && (
        <ul className="use-requests" aria-label="Photo requests">
          {open.map((r) => (
            <li key={r.id}>
              Requested by {r.requester === 'agent' ? 'agent' : 'you'}: <em>{r.reason}</em>{' '}
              <Link to={href({ page: 'viewer' }, { home: homeId, walk: 'first' })}>
                Open in walk mode
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
