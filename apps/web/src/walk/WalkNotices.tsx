import { SkButton } from '../hud/SkButton';
import type { ModelPictures } from './useModelPicture';

interface Props {
  lost: boolean;
  inPage: boolean;
  onLost(): void;
  model: ModelPictures;
}

export function WalkNotices({ lost, inPage, onLost, model }: Props) {
  const { picture } = model;
  return (
    <>
      {lost && (
        <div className="walk-notice" role="alert">
          <p>
            The browser reloaded the page while the camera app was open, so that photo did not
            arrive. You are back where you took it: please take it again.
            {inPage && ' The 📷 button now uses the camera inside this page, which avoids this.'}
          </p>
          <SkButton size="compact" variant="secondary" onClick={onLost}>
            OK
          </SkButton>
        </div>
      )}
      {picture?.step === 'failed' && (
        <div className="walk-notice" role="alert">
          <p>
            The model's picture for the last photo was not kept: {picture.message}. The photo is
            saved.
          </p>
          <SkButton size="compact" variant="secondary" onClick={() => model.keep(picture.photo)}>
            Try again
          </SkButton>
          <SkButton size="compact" variant="secondary" onClick={model.dismiss}>
            OK
          </SkButton>
        </div>
      )}
    </>
  );
}
