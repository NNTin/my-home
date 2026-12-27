import { SurfaceHead } from '../hud/SurfaceHead';
import type { GeneratedImage, Photo, PhotoPose, PhotoRequest } from '@my-home/shared';
import { useEffect, useRef, useState } from 'react';
import { photosApi } from '../api';
import { PHOTO_TAGS } from '../photos/tags';
import { filterPhotos, NO_FILTERS, roomLabel, type PhotoFilters } from '../photos/filters';
import { placeOf, poseInWords, reasonParts, thumbnailTimes } from '../photos/words';
import { PhotoFilterFold } from './PhotoFilterFold';
import { filterGenerated, generatedFrom, generatedLabel } from '../photos/generated';
import { GeneratedDetail, GeneratedFromPhoto, GeneratedThumbnail } from './GeneratedImages';
import { PhotoPicture } from './PhotoPicture';
import { PoseEditor } from './PoseEditor';
import { openRequests } from '../photos/requests';
import { NO_GENERATED_IMAGES, type GeneratedImages } from '../photos/useGeneratedImages';
import type { Photos } from '../photos/usePhotos';
import { forGood } from '../hud/ask';
import { SavingTag } from '../hud/SavingTag';
import { SkButton } from '../hud/SkButton';
import { RequestMoves } from './RequestMoves';
import { SkCard } from '../hud/SkCard';
import { SkCheckbox } from '../hud/SkCheckbox';
import { SkField } from '../hud/SkField';
import { SkPanel } from '../hud/SkPanel';
import { SkSlider } from '../hud/SkSlider';
import { SkTabs } from '../hud/SkTabs';
import { chunkLoaded } from '../published/states';
import { ProblemNote } from '../problem/ProblemNote';

chunkLoaded('photos-panel');

export interface OverlaySettings {
  on: boolean;
  opacity: number;
}

interface Props {
  photos: Photos;
  generated?: GeneratedImages;
  levels: { id: string; name: string; elevation?: number }[];
  tab: PhotosTab;
  onTab(tab: PhotosTab): void;
  selectedId: string | undefined;
  onSelect(id: string | undefined): void;
  filters: PhotoFilters;
  onFilters(filters: PhotoFilters): void;
  viewing: boolean;
  onViewFromHere(on: boolean): void;
  overlay: OverlaySettings;
  onOverlay(overlay: OverlaySettings): void;
  onDraftPose?(pose: PhotoPose | undefined): void;
  onClose(): void;
  compact?: boolean;
}

export type PhotosTab = 'photos' | 'requests' | 'trash';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function Thumbnail({
  photo,
  taken,
  selected,
  onClick,
}: {
  photo: Photo;
  taken: string;
  selected?: boolean;
  onClick?(): void;
}) {
  const room = roomLabel(photo).name;
  const image = (
    <img src={photosApi.thumbnailUrl(photo.id)} alt={`${room}, ${taken}`} loading="lazy" />
  );
  return onClick ? (
    <SkCard
      className="thumbnail"
      label={`${room} · ${taken}`}
      selected={selected ?? false}
      onClick={onClick}
      data-photo-id={photo.id}
    >
      {image}
    </SkCard>
  ) : (
    <span className="thumbnail">{image}</span>
  );
}

const signed = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 10) / 10}°`;

export function sensorSummary(photo: Pick<Photo, 'sensors'>): string {
  const s = photo.sensors;
  if (!s) return 'Heading: no sensor data (taken before it was recorded).';
  if (s.source === 'manual') return 'Heading set by hand (compass off).';
  const parts = [
    s.trueBearing === undefined ? undefined : `true bearing ${Math.round(s.trueBearing)}°`,
    s.compassAccuracy === undefined
      ? 'accuracy unknown'
      : s.compassAccuracy < 0
        ? 'compass unreliable'
        : `±${Math.round(s.compassAccuracy)}°`,
    `declination ${signed(s.declination ?? 0)}`,
    `calibration ${signed(s.calibrationOffset ?? 0)}`,
    s.screenAngle ? `screen turned ${s.screenAngle}°` : undefined,
  ];
  return `Heading measured by the phone: ${parts.filter(Boolean).join(' · ')}.`;
}

function RequestReason({ reason }: { reason: string }) {
  const { first, rest } = reasonParts(reason);
  return (
    <p className="request-reason">
      <strong>{first}</strong>
      {rest && <> {rest}</>}
    </p>
  );
}

const requestPlace = (
  request: PhotoRequest,
  levelName: (id: string | null) => string | undefined,
) =>
  [request.roomName ?? request.roomId, levelName(request.levelId)].filter(Boolean).join(' · ') ||
  'Anywhere';

function Detail({
  photo,
  request,
  levelName,
  floor,
  photos,
  viewing,
  onViewFromHere,
  overlay,
  onOverlay,
  onDraftPose,
  onClose,
  generated,
  images,
  onSelect,
}: {
  images: GeneratedImage[];
  photo: Photo;
  request: PhotoRequest | undefined;
  levelName(id: string | null): string | undefined;
  floor: number | undefined;
  onDraftPose(pose: PhotoPose | undefined): void;
  generated: GeneratedImage[];
  onSelect(id: string): void;
} & Pick<Props, 'photos' | 'viewing' | 'onViewFromHere' | 'overlay' | 'onOverlay'> & {
    onClose(back: boolean): void;
  }) {
  const [note, setNote] = useState(photo.note);
  const [newTag, setNewTag] = useState('');
  const room = roomLabel(photo);
  const level = levelName(photo.levelId);
  const where = placeOf(photo, level);
  const head = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const detail = head.current;
    const panel = detail?.closest('.photos-panel');
    if (!detail || !panel) return;
    panel.scrollTop = 0;
    if (panel.contains(document.activeElement)) detail.focus({ preventScroll: true });
  }, []);
  const savingTags = photos.savingTags.has(photo.id);
  const tags = [...new Set([...PHOTO_TAGS, ...photo.tags])];
  const setTags = (next: string[]) => void photos.update(photo.id, { tags: next });

  return (
    <div className="photo-detail" role="group" aria-label="Photo details" tabIndex={-1} ref={head}>
      <SurfaceHead
        minor
        title="Photo details"
        thing="photo details"
        onClose={() => onClose(true)}
        layer
      />
      <PhotoPicture photo={photo} images={images} />
      <p>
        <strong>{room.name}</strong>
        {room.missing && <span className="warning"> (room not in this model)</span>}
        {photo.capturedRoomStatus === 'renamed' && (
          <span className="note"> (was "{photo.capturedRoomName}" when taken)</span>
        )}
        <br />
        {photo.levelId
          ? (level ?? <span className="warning">level not in this model</span>)
          : 'Outside'}{' '}
        · {when(photo.takenAt)}
      </p>
      <p className="note" aria-label="Pose">
        {poseInWords(photo.pose, { where, floor })}
      </p>
      <p className="note" aria-label="Heading source">
        {sensorSummary(photo)}
      </p>
      {request && (
        <p>
          Answers the request: <em>{request.reason}</em>
        </p>
      )}
      <SavingTag way="once" />
      <label className="field">
        Note
        <SkField size="compact">
          <textarea
            value={note}
            rows={2}
            maxLength={2000}
            onChange={(e) => setNote(e.target.value)}
          />
        </SkField>
      </label>
      {note !== photo.note && (
        <div className="buttons">
          <SkButton size="compact" onClick={() => void photos.update(photo.id, { note })}>
            Save note
          </SkButton>
        </div>
      )}
      <div className="chips" role="group" aria-label="Tags">
        {tags.map((tag) => (
          <SkCheckbox
            key={tag}
            className="chip"
            size="compact"
            checked={photo.tags.includes(tag)}
            disabled={savingTags}
            onChange={() =>
              setTags(
                photo.tags.includes(tag)
                  ? photo.tags.filter((t) => t !== tag)
                  : [...photo.tags, tag],
              )
            }
          >
            {tag}
          </SkCheckbox>
        ))}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (savingTags) return;
            const tag = newTag.trim().toLowerCase();
            if (tag && !photo.tags.includes(tag)) setTags([...photo.tags, tag]);
            setNewTag('');
          }}
        >
          <SkField size="compact">
            <input
              type="text"
              className="new-tag"
              value={newTag}
              maxLength={40}
              placeholder="add tag"
              aria-label="New tag"
              disabled={savingTags}
              onChange={(e) => setNewTag(e.target.value)}
            />
          </SkField>
        </form>
      </div>
      {savingTags && <p role="status">Saving tags...</p>}
      <div className="buttons">
        <SkButton pressed={viewing} onClick={() => onViewFromHere(!viewing)}>
          {viewing ? 'Leave this view' : 'View from here'}
        </SkButton>
      </div>
      {viewing && (
        <div className="overlay-settings">
          <SkCheckbox
            size="compact"
            checked={overlay.on}
            onChange={() => onOverlay({ ...overlay, on: !overlay.on })}
          >
            Lay the photo over the 3D view
          </SkCheckbox>
          {overlay.on && (
            <div className="field">
              <span aria-hidden="true">Opacity</span>
              <SkSlider
                label="Opacity"
                unit="%"
                min={10}
                max={100}
                step={5}
                value={Math.round(overlay.opacity * 100)}
                onInput={(v) => onOverlay({ ...overlay, opacity: v / 100 })}
              />
            </div>
          )}
          <PoseEditor photo={photo} photos={photos} onDraft={onDraftPose} />
        </div>
      )}
      <GeneratedFromPhoto images={generated} onSelect={onSelect} />
      <div className="buttons photo-delete">
        <SkButton
          size="compact"
          variant="secondary"
          onClick={() => {
            onViewFromHere(false);
            onClose(false);
            void photos.remove(photo.id);
          }}
        >
          Delete
        </SkButton>
      </div>
    </div>
  );
}

const floorOf = (levels: Props['levels'], photo: Photo) =>
  photo.levelId === null ? undefined : levels.find((l) => l.id === photo.levelId)?.elevation;

function useFocusBack(detailOpen: boolean) {
  const returnToRef = useRef<string | undefined>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = returnToRef.current;
    if (detailOpen || !id) return;
    returnToRef.current = undefined;
    listRef.current?.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(id)}"]`)?.focus();
  }, [detailOpen]);
  return { listRef, returnToRef };
}

const ignore = () => undefined;

export function PhotosPanel({
  photos,
  generated = NO_GENERATED_IMAGES,
  levels,
  tab,
  onTab: setTab,
  selectedId,
  onSelect,
  filters,
  onFilters,
  viewing,
  onViewFromHere,
  overlay,
  onOverlay,
  onDraftPose = ignore,
  onClose,
  compact = false,
}: Props) {
  const levelName = (id: string | null) => levels.find((l) => l.id === id)?.name;
  const shown = filterPhotos(photos.photos, filters);
  const selected = photos.photos.find((p) => p.id === selectedId);
  const shownGenerated = filterGenerated(generated.images, photos.photos, filters);
  const selectedGenerated = generated.images.find((i) => i.id === selectedId);
  const select = (id: string) => {
    onViewFromHere(false);
    onSelect(id);
  };
  const open = openRequests(photos.requests);
  const trash = photos.trash;
  const trashedGenerated = trash?.generatedImages ?? [];
  const trashCount =
    (trash?.photos.length ?? 0) + (trash?.requests.length ?? 0) + trashedGenerated.length;
  const detailOpen = tab === 'photos' && selected !== undefined;
  const times = thumbnailTimes(shown);
  const trashTimes = thumbnailTimes(trash?.photos ?? []);
  const { listRef, returnToRef } = useFocusBack(detailOpen);
  const emptyTrash = async () => {
    await photos.emptyTrash();
    await generated.reload();
  };

  const trashSwitch = (
    <div className="buttons">
      <SkButton
        size="compact"
        variant="secondary"
        pressed={tab === 'trash'}
        onClick={() => setTab(tab === 'trash' ? 'photos' : 'trash')}
      >
        {tab === 'trash' ? '‹ Back to the photos' : `Trash (${trashCount})`}
      </SkButton>
    </div>
  );

  return (
    <SkPanel
      className={`overlay panel panel-right photos-panel${detailOpen ? ' detail-open' : ''}`}
      label="Photos"
      arrive={!compact}
      scrollEffects
    >
      {photos.error && <ProblemNote problem={photos.error} className="error" />}
      {generated.error && <ProblemNote problem={generated.error} className="error" />}
      {detailOpen && (
        <Detail
          key={selected.id}
          photo={selected}
          request={photos.requests.find((r) => r.id === selected.requestId)}
          levelName={levelName}
          floor={floorOf(levels, selected)}
          photos={photos}
          viewing={viewing}
          onViewFromHere={onViewFromHere}
          overlay={overlay}
          onOverlay={onOverlay}
          onDraftPose={onDraftPose}
          onClose={(back) => {
            if (back) returnToRef.current = selected.id;
            onViewFromHere(false);
            onSelect(undefined);
          }}
          generated={filters.ai === 'none' ? [] : generatedFrom(generated.images, selected.id)}
          images={generated.images}
          onSelect={select}
        />
      )}
      <div className="photos-list" ref={listRef} hidden={detailOpen}>
        {compact ? (
          tab === 'trash' && trashSwitch
        ) : (
          <>
            <SurfaceHead title="Photos" thing="Photos" onClose={onClose} />
            <SkTabs
              className="photos-tabs"
              label="Photos, requests and trash"
              tabs={[
                { value: 'photos', label: `Photos (${photos.photos.length})` },
                { value: 'requests', label: `Requests (${open.length})` },
                { value: 'trash', label: `Trash (${trashCount})` },
              ]}
              value={tab}
              onChange={(id) => setTab(id as PhotosTab)}
            />
          </>
        )}
        {tab === 'photos' && (
          <>
            <PhotoFilterFold
              filters={filters}
              onFilters={onFilters}
              levels={levels}
              photos={photos}
              generated={generated}
            />
            {shown.length === 0 ? (
              filters.ai !== 'only' && (
                <p className="note">
                  {photos.photos.length === 0
                    ? 'No photos yet. Walk the figure to where you stand and take one.'
                    : 'No photo matches the filters.'}
                </p>
              )
            ) : (
              <div className="thumbnails">
                {shown.map((photo) => (
                  <Thumbnail
                    key={photo.id}
                    photo={photo}
                    taken={times.get(photo.id) ?? when(photo.takenAt)}
                    selected={photo.id === selectedId}
                    onClick={() => {
                      if (photo.id !== selectedId) onViewFromHere(false);
                      onSelect(photo.id);
                    }}
                  />
                ))}
              </div>
            )}
            {photos.photos.some((p) => p.sensors?.source === 'sensor') && (
              <p className="note">
                In the 3D view, a ring around a camera marks a measured heading.
              </p>
            )}
            {generated.images.length > 0 && filters.ai !== 'none' && (
              <section className="generated-images" aria-label="Generated images">
                <h2>Generated images ({shownGenerated.length})</h2>
                {selectedGenerated && (
                  <GeneratedDetail
                    key={selectedGenerated.id}
                    image={selectedGenerated}
                    photos={photos.photos}
                    generated={generated}
                    onSelect={select}
                    onClose={() => onSelect(undefined)}
                  />
                )}
                {shownGenerated.length === 0 ? (
                  <p className="note">No generated image matches the filters.</p>
                ) : (
                  <div className="thumbnails">
                    {shownGenerated.map((image) => (
                      <GeneratedThumbnail
                        key={image.id}
                        image={image}
                        selected={image.id === selectedId}
                        onClick={() =>
                          image.id === selectedId ? onSelect(undefined) : select(image.id)
                        }
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {tab === 'requests' && (
          <>
            {photos.requests.length === 0 && <p className="note">No photo requests.</p>}
            <ul className="request-list">
              {photos.requests.map((request) => (
                <li key={request.id} className={request.status}>
                  <RequestReason reason={request.reason} />
                  <p className="note">
                    {requestPlace(request, levelName)} · asked by{' '}
                    {request.requester === 'agent' ? 'an agent' : 'you'} · {request.status}
                    {request.photoIds.length > 0 && ` · ${request.photoIds.length} photo(s)`}
                  </p>
                  <div className="buttons">
                    {request.photoIds.length > 0 && (
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() => {
                          onFilters({ ...NO_FILTERS, request: request.id });
                          onSelect(request.photoIds[0]);
                          setTab('photos');
                        }}
                      >
                        Show photos
                      </SkButton>
                    )}
                    <RequestMoves request={request} photos={photos} />
                    <SkButton
                      size="compact"
                      variant="secondary"
                      onClick={() => void photos.removeRequest(request.id)}
                    >
                      Delete
                    </SkButton>
                  </div>
                </li>
              ))}
            </ul>
            <p className="note">
              Open requests show on the phone as a target marker: walk the figure there and take the
              photo.
            </p>
          </>
        )}

        {tab === 'trash' && (
          <>
            <p className="note">
              Deleted photos and requests stay here for {trash?.retentionDays ?? 30} days and can be
              restored. After that they are deleted for good.
            </p>
            {trashCount === 0 && <p className="note">The trash is empty.</p>}
            <ul className="trash-list">
              {trash?.photos.map((photo) => (
                <li key={photo.id}>
                  <Thumbnail
                    photo={photo}
                    taken={trashTimes.get(photo.id) ?? when(photo.takenAt)}
                  />
                  <div>
                    <p>
                      {roomLabel(photo).name} · {when(photo.takenAt)}
                    </p>
                    <p className="note">Deleted for good on {when(photo.purgeAt!)}</p>
                    <div className="buttons">
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() => void photos.restore(photo.id)}
                      >
                        Restore
                      </SkButton>
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() => forGood('this photo', () => photos.purge(photo.id))}
                      >
                        Delete for good
                      </SkButton>
                    </div>
                  </div>
                </li>
              ))}
              {trashedGenerated.map((image) => (
                <li key={image.id}>
                  <GeneratedThumbnail image={image} />
                  <div>
                    <p>
                      {generatedLabel(image)} · {when(image.createdAt)}
                    </p>
                    <p className="note">Deleted for good on {when(image.purgeAt!)}</p>
                    <div className="buttons">
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() => void generated.restore(image.id)}
                      >
                        Restore
                      </SkButton>
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() =>
                          forGood('this generated image', () => generated.purge(image.id))
                        }
                      >
                        Delete for good
                      </SkButton>
                    </div>
                  </div>
                </li>
              ))}
              {trash?.requests.map((request) => (
                <li key={request.id}>
                  <div>
                    <p>Request: {request.reason}</p>
                    <p className="note">Deleted for good on {when(request.purgeAt!)}</p>
                    <div className="buttons">
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() => void photos.restoreRequest(request.id)}
                      >
                        Restore
                      </SkButton>
                      <SkButton
                        size="compact"
                        variant="secondary"
                        onClick={() =>
                          forGood('this request', () => photos.purgeRequest(request.id))
                        }
                      >
                        Delete for good
                      </SkButton>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {trashCount > 0 && (
              <div className="buttons">
                <SkButton
                  size="compact"
                  variant="secondary"
                  onClick={() => forGood('everything in the trash', emptyTrash)}
                >
                  Empty trash
                </SkButton>
              </div>
            )}
          </>
        )}
        {compact && tab !== 'trash' && trashSwitch}
      </div>
    </SkPanel>
  );
}
