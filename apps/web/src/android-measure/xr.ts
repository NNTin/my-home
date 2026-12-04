import { sakuga } from '../hud/sakuga';
import type { Scope } from '../scope/scope';
import { sessionEnding } from './hands/ending';
import { pixelStats, type XrResult } from './report';

const REQUIRED = ['local-floor'];
const OPTIONAL = ['hit-test', 'anchors', 'dom-overlay', 'camera-access'];
const SAMPLE = 64;
const SAMPLE_EVERY = 30;
const SAMPLES = 3;
const MOST_MS = 30_000;

interface CameraView {
  camera?: { width: number; height: number };
}

interface CameraBinding {
  getCameraImage(camera: object): WebGLTexture | null;
}

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 at;
void main() {
  at = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform sampler2D image;
in vec2 at;
out vec4 colour;
void main() {
  colour = texture(image, at);
}`;

function copier(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const corners = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const target = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, target);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SAMPLE, SAMPLE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const owned = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, owned);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
  const corner = gl.getAttribLocation(program, 'corner');
  return (image: WebGLTexture): Uint8Array => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, owned);
    gl.viewport(0, 0, SAMPLE, SAMPLE);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, image);
    gl.uniform1i(gl.getUniformLocation(program, 'image'), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixels = new Uint8Array(SAMPLE * SAMPLE * 4);
    gl.readPixels(0, 0, SAMPLE, SAMPLE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return pixels;
  };
}

const blank = (error: string | null, supported = false): XrResult => ({
  supported,
  requested: [...REQUIRED, ...OPTIONAL],
  granted: [],
  overlay: null,
  frames: 0,
  medianFrameMs: null,
  emulatedFrames: 0,
  poseFrames: 0,
  cameraViews: 0,
  camera: null,
  pixels: [],
  overlayTaps: 0,
  selectsThroughOverlay: 0,
  sakugaFrames: null,
  seconds: 0,
  endedBy: 'never started',
  error,
});

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export async function xrSupported(): Promise<boolean> {
  try {
    return (await navigator.xr?.isSessionSupported('immersive-ar')) ?? false;
  } catch {
    return false;
  }
}

export async function measureXr(
  overlay: HTMLElement,
  end: HTMLElement,
  scope: Scope,
): Promise<XrResult> {
  if (!navigator.xr) return blank('this browser has no WebXR');
  let session: XRSession;
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: REQUIRED,
      optionalFeatures: OPTIONAL,
      domOverlay: { root: overlay },
    });
  } catch (error) {
    return blank(message(error), await xrSupported());
  }
  const result = blank(null, true);
  const canvas = document.createElement('canvas');
  const effects = document.querySelector<HTMLCanvasElement>('canvas.sakuga-fx');
  const effectsHome = effects?.parentElement;
  const before = sakuga()?.stats.frames;
  const started = performance.now();
  const times: number[] = [];
  const ending = sessionEnding(session, end, scope);
  let failedBy: string | null = null;
  const finished = new Promise<void>((resolve) => session.addEventListener('end', () => resolve()));
  try {
    const gl = canvas.getContext('webgl2', { xrCompatible: true });
    if (!gl) throw new Error('no WebGL2 context');
    await gl.makeXRCompatible();
    const layer = new XRWebGLLayer(session, gl);
    await session.updateRenderState({ baseLayer: layer });
    const space = await session.requestReferenceSpace('local-floor');
    const binding = new XRWebGLBinding(session, gl) as unknown as CameraBinding;
    const copy = copier(gl);
    result.granted = [...(session.enabledFeatures ?? [])];
    result.overlay = session.domOverlayState?.type ?? null;
    if (effects) overlay.append(effects);
    let tapAt = -Infinity;
    overlay.addEventListener('beforexrselect', (event) => {
      event.preventDefault();
      result.overlayTaps++;
      tapAt = performance.now();
      const fx = sakuga();
      if (fx && !fx.calm)
        fx.burst(innerWidth / 2, innerHeight / 2, { r: 60, spikes: 12, life: 0.4 });
    });
    session.addEventListener('select', () => {
      if (performance.now() - tapAt < 300) result.selectsThroughOverlay++;
    });
    const limit = scope.after(MOST_MS, () => void ending.stop(`the ${MOST_MS / 1000} s limit`));
    session.addEventListener('end', limit);
    const onFrame = (time: number, frame: XRFrame) => {
      session.requestAnimationFrame(onFrame);
      times.push(time);
      result.frames++;
      const pose = frame.getViewerPose(space);
      if (pose) {
        result.poseFrames++;
        if (pose.emulatedPosition) result.emulatedFrames++;
        for (const view of pose.views) {
          const camera = (view as unknown as CameraView).camera;
          if (!camera) continue;
          result.cameraViews++;
          result.camera = { widthPx: camera.width, heightPx: camera.height };
          if (result.pixels.length < SAMPLES && result.cameraViews % SAMPLE_EVERY === 0) {
            const image = binding.getCameraImage(camera);
            if (image) result.pixels.push(pixelStats(copy(image), SAMPLE, SAMPLE));
          }
        }
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    session.requestAnimationFrame(onFrame);
    await finished;
  } catch (error) {
    result.error = message(error);
    failedBy = 'an error';
    try {
      await session.end();
    } catch {
      failedBy = 'an error, after the session had ended';
    }
  } finally {
    ending.detach();
    if (effects && effectsHome) effectsHome.append(effects);
  }
  const after = sakuga()?.stats.frames;
  const gaps = times
    .slice(1)
    .map((time, index) => time - times[index]!)
    .sort((a, b) => a - b);
  result.medianFrameMs = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)]! : null;
  result.sakugaFrames = before !== undefined && after !== undefined ? after - before : null;
  result.seconds = (performance.now() - started) / 1000;
  result.endedBy = failedBy ?? ending.endedBy();
  return result;
}
