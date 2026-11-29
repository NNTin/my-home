import { useEffect, useRef, useState, type ReactNode } from 'react';
import { inScope } from '../scope/scope';
import { jpegIsPortrait, type CameraHints } from './prepareImage';
import { SkButton } from '../hud/SkButton';

export function hasInPageCamera(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    window.isSecureContext !== false
  );
}

export const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  audio: false,
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 4032 },
    height: { ideal: 3024 },
  },
};

interface ImageCaptureLike {
  takePhoto(): Promise<Blob>;
}
type ImageCaptureConstructor = new (track: MediaStreamTrack) => ImageCaptureLike;

async function frameOf(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context || canvas.width === 0 || canvas.height === 0) throw new Error('no picture yet');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92),
  );
  if (!blob) throw new Error('the picture could not be encoded');
  return blob;
}

export async function grabPhoto(video: HTMLVideoElement, track?: MediaStreamTrack): Promise<Blob> {
  const Capture = (window as unknown as { ImageCapture?: ImageCaptureConstructor }).ImageCapture;
  if (Capture && track) {
    try {
      const photo = await new Capture(track).takePhoto();
      const portrait = jpegIsPortrait(await photo.slice(0, 256 * 1024).arrayBuffer());
      if (photo.size > 0 && portrait === video.videoHeight > video.videoWidth) return photo;
    } catch {
      return frameOf(video);
    }
  }
  return frameOf(video);
}

export function cameraHints(video: HTMLVideoElement, track?: MediaStreamTrack): CameraHints {
  const settings = (track?.getSettings?.() ?? {}) as MediaTrackSettings & { zoom?: number };
  return {
    source: 'in-page',
    width: video.videoWidth,
    height: video.videoHeight,
    ...(typeof settings.zoom === 'number' && settings.zoom > 0 && { zoom: settings.zoom }),
  };
}

function cameraError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The camera is not allowed for this site. Allow it in the browser settings, or use the camera app below.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera found. Use the camera app or pick a photo below.';
  }
  if (name === 'NotReadableError') {
    return 'The camera is busy in another app. Close it and try again, or use the camera app below.';
  }
  return 'The camera could not start. Use the camera app or pick a photo below.';
}

type State = 'starting' | 'live' | 'taking' | { error: string };

interface Props {
  onShutter(): void;
  onPhoto(photo: Blob, camera: CameraHints): void;
  onClose(): void;
  suspended?: boolean;
  children?: ReactNode;
}

export function CameraView({ onShutter, onPhoto, onClose, suspended = false, children }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | undefined>(undefined);
  const [state, setState] = useState<State>('starting');
  const [missed, setMissed] = useState<string>();

  useEffect(() => {
    if (suspended) return;
    return inScope(async (scope) => {
      scope.onEnd(() => {
        stream.current?.getTracks().forEach((t) => t.stop());
        stream.current = undefined;
        setState('starting');
      });
      const asked = navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
      let media: MediaStream;
      try {
        media = await asked;
      } catch (error) {
        if (!scope.ended) setState({ error: cameraError(error) });
        return;
      }
      if (scope.ended) return media.getTracks().forEach((t) => t.stop());
      stream.current = media;
      const element = video.current;
      if (!element) return;
      const ready = () => {
        if (!scope.ended && element.videoWidth > 0) setState('live');
      };
      element.addEventListener('loadedmetadata', ready, { once: true });
      element.srcObject = media;
      const playing = element.play();
      try {
        await playing;
      } catch {
        return;
      }
      ready();
    });
  }, [suspended]);

  const shoot = async () => {
    const element = video.current;
    if (!element || state !== 'live') return;
    onShutter();
    setState('taking');
    setMissed(undefined);
    try {
      const track = stream.current?.getVideoTracks()[0];
      const photo = await grabPhoto(element, track);
      onPhoto(photo, cameraHints(element, track));
    } catch (error) {
      setMissed(`The photo could not be taken (${(error as Error).message}). Try again.`);
      setState('live');
    }
  };

  const failed = typeof state === 'object';
  return (
    <section className="camera-view" aria-label="Camera">
      <video ref={video} autoPlay playsInline muted aria-label="Camera view" />
      {state === 'starting' && (
        <p className="camera-status" role="status">
          Starting the camera…
        </p>
      )}
      {(failed || missed) && (
        <p className="camera-status error" role="alert">
          {failed ? state.error : missed}
        </p>
      )}
      <div className="camera-actions">
        <SkButton size="compact" variant="secondary" onClick={onClose}>
          ✕ Close
        </SkButton>
        <button
          type="button"
          className="camera-shutter"
          aria-label="Take the photo"
          onClick={() => void shoot()}
          disabled={state !== 'live'}
        />
        <div className="camera-more">{children}</div>
      </div>
    </section>
  );
}
