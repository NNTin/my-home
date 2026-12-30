import { useDrawnInset } from '../cameras/inset';
import { insetChoice } from '../cameras/insetChoice';
import { lookStore } from '../cameras/look';
import { SkClose } from '../hud/SkClose';

export function CameraInset() {
  const drawn = useDrawnInset();
  if (!drawn) return null;
  const { left, top, width, height } = drawn.rect;
  return (
    <div
      className="camera-inset"
      role="group"
      aria-label="Camera picture"
      title="Look through"
      data-testid="camera-inset"
      style={{ left, top, width, height }}
      onClick={() => lookStore.through(drawn.id)}
    >
      <div className="camera-inset-close" onClick={(event) => event.stopPropagation()}>
        <SkClose thing="camera picture" onClose={() => insetChoice.set(false)} />
      </div>
    </div>
  );
}
