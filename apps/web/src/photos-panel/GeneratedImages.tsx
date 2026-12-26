import { SurfaceHead } from '../hud/SurfaceHead';
import type { GeneratedImage, Photo } from '@my-home/shared';
import { generatedImagesApi } from '../api';
import { SkButton } from '../hud/SkButton';
import { SkCard } from '../hud/SkCard';
import { roomLabel } from '../photos/filters';
import { generatedLabel, kindLabel, madeBy, shortMark } from '../photos/generated';
import type { GeneratedImages } from '../photos/useGeneratedImages';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function GeneratedBadge({ image }: { image: GeneratedImage }) {
  return (
    <span className={`generated-badge ${image.status}`} title={generatedLabel(image)}>
      <b>
        {image.status === 'approved' ? '✓ ' : ''}
        {shortMark(image)}
      </b>
      <span>{kindLabel(image.kind)}</span>
    </span>
  );
}

export function GeneratedThumbnail({
  image,
  selected,
  onClick,
}: {
  image: GeneratedImage;
  selected?: boolean;
  onClick?(): void;
}) {
  const label = `${generatedLabel(image)} · ${when(image.createdAt)}`;
  const content = (
    <>
      <img src={generatedImagesApi.thumbnailUrl(image.id)} alt={label} loading="lazy" />
      <GeneratedBadge image={image} />
    </>
  );
  return onClick ? (
    <SkCard
      className="thumbnail generated"
      label={label}
      selected={selected ?? false}
      onClick={onClick}
    >
      {content}
    </SkCard>
  ) : (
    <span className="thumbnail generated">{content}</span>
  );
}

function Sources({
  image,
  photos,
  images,
  onSelect,
}: {
  image: GeneratedImage;
  photos: Photo[];
  images: GeneratedImage[];
  onSelect(id: string): void;
}) {
  if (image.sources.length === 0) return <p className="note">Made from the model alone.</p>;
  return (
    <ul className="generated-sources" aria-label="Sources">
      {image.sources.map((source) => {
        const photo = source.kind === 'photo' && photos.find((p) => p.id === source.id);
        const other = source.kind === 'generated' && images.find((i) => i.id === source.id);
        const name = photo
          ? `Photo: ${roomLabel(photo).name} · ${when(photo.takenAt)}`
          : other
            ? `${madeBy(other)}: ${kindLabel(other.kind)} · ${when(other.createdAt)}`
            : source.kind === 'photo'
              ? 'A photo'
              : 'A generated image';
        return (
          <li key={`${source.kind}:${source.id}`}>
            {photo || other ? (
              <SkButton size="compact" variant="secondary" onClick={() => onSelect(source.id)}>
                {name}
              </SkButton>
            ) : (
              <span className="warning">
                {name} that is {source.status === 'deleted' ? 'in the trash' : 'no longer stored'}
              </span>
            )}{' '}
            <span className="note">({source.role})</span>
          </li>
        );
      })}
    </ul>
  );
}

export function GeneratedDetail({
  image,
  photos,
  generated,
  onSelect,
  onClose,
}: {
  image: GeneratedImage;
  photos: Photo[];
  generated: GeneratedImages;
  onSelect(id: string): void;
  onClose(): void;
}) {
  const url = generatedImagesApi.imageUrl(image.id);
  return (
    <div
      className="photo-detail generated-detail"
      role="group"
      aria-label="Generated image details"
    >
      <SurfaceHead minor title="Generated image" thing="image details" onClose={onClose} layer />
      <a href={url} target="_blank" rel="noreferrer" title="Open the image">
        <img src={url} alt={generatedLabel(image)} />
      </a>
      {image.kind === 'texture' && (
        <div
          className="texture-tiles"
          role="img"
          aria-label="The texture tiled three by three"
          style={{ backgroundImage: `url("${url}")` }}
        />
      )}
      <p>
        <strong>{madeBy(image)}</strong> · {kindLabel(image.kind)} ·{' '}
        <span className={`generated-status ${image.status}`}>{image.status}</span>
        <br />
        {when(image.createdAt)} · {image.image.width}×{image.image.height}
      </p>
      <p className="note">
        {image.generator === 'codex'
          ? 'Not a photo: it may show things that are not there.'
          : 'A render of the model, stored as the source of a generated image.'}
      </p>
      <Sources image={image} photos={photos} images={generated.images} onSelect={onSelect} />
      <p className="note generated-id">{image.id}</p>
      {(image.template || image.model) && (
        <p className="note">
          {[image.template, image.model, image.generatorVersion].filter(Boolean).join(' · ')}
        </p>
      )}
      {image.note && <p>{image.note}</p>}
      {image.prompt && (
        <details className="generated-prompt">
          <summary>Prompt</summary>
          <p className="note">{image.prompt}</p>
        </details>
      )}
      <div className="buttons">
        {image.status === 'pending' ? (
          <>
            <SkButton size="compact" onClick={() => void generated.setStatus(image, 'approved')}>
              Approve
            </SkButton>
            <SkButton
              size="compact"
              variant="secondary"
              onClick={() => void generated.setStatus(image, 'rejected')}
            >
              Reject
            </SkButton>
          </>
        ) : (
          <SkButton
            size="compact"
            variant="secondary"
            onClick={() => void generated.setStatus(image, 'pending')}
          >
            Back to pending
          </SkButton>
        )}
        <SkButton
          size="compact"
          variant="secondary"
          onClick={() => {
            onClose();
            void generated.remove(image.id);
          }}
        >
          Delete
        </SkButton>
      </div>
    </div>
  );
}

export function GeneratedFromPhoto({
  images,
  onSelect,
}: {
  images: GeneratedImage[];
  onSelect(id: string): void;
}) {
  if (images.length === 0) return null;
  return (
    <div className="generated-from" role="group" aria-label="Generated from this photo">
      <p className="note">Generated from this photo ({images.length})</p>
      <div className="thumbnails">
        {images.map((image) => (
          <GeneratedThumbnail key={image.id} image={image} onClick={() => onSelect(image.id)} />
        ))}
      </div>
    </div>
  );
}
