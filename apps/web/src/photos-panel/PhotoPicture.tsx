import type { GeneratedImage, Photo } from '@my-home/shared';
import { generatedImagesApi, photosApi } from '../api';
import { roomLabel } from '../photos/filters';
import { modelRenderOf } from '../photos/generated';

export function PhotoPicture({ photo, images }: { photo: Photo; images: GeneratedImage[] }) {
  const room = roomLabel(photo).name;
  const render = modelRenderOf(images, photo);
  const picture = (
    <a href={photosApi.imageUrl(photo.id)} target="_blank" rel="noreferrer" title="Open the photo">
      <img src={photosApi.imageUrl(photo.id)} alt={`Photo taken in ${room}`} />
    </a>
  );
  if (!render) return picture;
  const model = generatedImagesApi.imageUrl(render.image.id);
  return (
    <div className="photo-pair" role="group" aria-label="Photo and model, side by side">
      <figure>
        {picture}
        <figcaption>Photo</figcaption>
      </figure>
      <figure>
        <a href={model} target="_blank" rel="noreferrer" title="Open the model's picture">
          <img src={model} alt={`The 3D model from where the photo was taken in ${room}`} />
        </a>
        <figcaption>
          Model
          {render.commit && ` · ${render.commit.slice(0, 7)}`}
          {!render.current && (
            <span className="warning"> · from the pose before it was changed</span>
          )}
        </figcaption>
      </figure>
    </div>
  );
}
