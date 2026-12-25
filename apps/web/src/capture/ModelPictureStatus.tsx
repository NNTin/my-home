import type { Photo } from '@my-home/shared';
import { SkButton } from '../hud/SkButton';
import type { ModelPictures } from '../walk/useModelPicture';
import { ProblemNote } from '../problem/ProblemNote';

interface Props {
  model: Pick<ModelPictures, 'picture' | 'keep'> | undefined;
  photo: Photo;
}

export function ModelPictureStatus({ model, photo }: Props) {
  const picture = model?.picture;
  if (!model || picture?.photo.id !== photo.id) return null;
  if (picture.step === 'failed') {
    return (
      <div role="alert" className="error">
        <ProblemNote problem={picture.problem} role="none" />
        <SkButton size="compact" variant="secondary" onClick={() => model.keep(photo)}>
          Try the model's picture again
        </SkButton>
      </div>
    );
  }
  return (
    <p role="status" className="hint" aria-label="Model picture">
      {picture.step === 'rendering'
        ? "Keeping the model's picture from here…"
        : "The model's picture from here is kept next to the photo."}
    </p>
  );
}
