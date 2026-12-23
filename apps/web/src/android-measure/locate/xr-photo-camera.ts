import { cameraReader } from '../hands/readback';
import { fovOf, photoSize, type ArPhoto } from '../../walk/arPhoto';

export function cameraPhotos(session: XRSession, gl: WebGL2RenderingContext) {
  let binding: XRWebGLBinding | null = null;
  let reader: ((image: WebGLTexture) => ImageData) | null = null;
  return (view: XRView): ArPhoto | null => {
    const camera = view.camera;
    if (!camera || !(session.enabledFeatures ?? []).includes('camera-access')) return null;
    binding ??= new XRWebGLBinding(session, gl);
    const texture = binding.getCameraImage(camera);
    if (!texture) return null;
    if (!reader) {
      const { width, height } = photoSize(camera.width, camera.height);
      reader = cameraReader(gl, width, height);
    }
    return { image: reader(texture), fovH: fovOf(view.projectionMatrix) };
  };
}
