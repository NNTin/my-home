import { advance, createRoot, flushSync } from '@react-three/fiber';
import { PCFShadowMap, WebGLRenderer, WebGLRenderTarget } from 'three';
import { NEAR } from '../../scene/Frame';
import { presentTo } from '../../scene/output';
import type { ArHomeScene } from './ar-home';
import { ArHome, blankFrame } from './ar-scene';

export interface Screen {
  framebuffer: WebGLFramebuffer | null;
  width: number;
  height: number;
}

interface OnFramebuffer {
  setRenderTargetFramebuffer(target: WebGLRenderTarget, framebuffer: WebGLFramebuffer | null): void;
}

export async function startArView(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  home: ArHomeScene,
) {
  const renderer: WebGLRenderer & Partial<OnFramebuffer> = new WebGLRenderer({
    canvas,
    context: gl,
    antialias: false,
  });
  if (!renderer.setRenderTargetFramebuffer)
    throw new Error('this three.js cannot draw into the session’s framebuffer');
  const onto = renderer.setRenderTargetFramebuffer.bind(renderer);
  renderer.info.autoReset = false;
  renderer.forceContextLoss = () => {};
  let broken: string | null = null;
  renderer.debug.onShaderError = () => {
    broken = 'a shader did not compile';
  };
  renderer.resetState();
  const frame = blankFrame();
  const root = createRoot(canvas);
  await root.configure({
    gl: renderer,
    frameloop: 'never',
    dpr: 1,
    size: { width: 1, height: 1, top: 0, left: 0 },
    shadows: { type: PCFShadowMap },
    camera: { near: NEAR, far: 500 },
  });
  renderer.resetState();
  const store = flushSync(() => root.render(<ArHome home={home} frame={frame} />));
  renderer.resetState();
  let target: WebGLRenderTarget | null = null;

  const screenOf = ({ framebuffer, width, height }: Screen) => {
    if (target?.width !== width || target.height !== height) {
      target?.dispose();
      target = Object.assign(new WebGLRenderTarget(width, height), { isXRRenderTarget: true });
      target.texture.colorSpace = renderer.outputColorSpace;
      store.getState().setSize(width, height);
    }
    onto(target, framebuffer);
    return target;
  };

  return {
    frame,
    render(time: number, screen: Screen): boolean {
      if (broken) throw new Error(broken);
      renderer.resetState();
      presentTo(renderer, screenOf(screen));
      renderer.info.reset();
      try {
        advance(time, true, store.getState());
      } finally {
        renderer.resetState();
      }
      return renderer.info.render.calls > 0;
    },
    dispose() {
      renderer.resetState();
      presentTo(renderer, null);
      flushSync(() => root.unmount());
      target?.dispose();
      target = null;
      renderer.resetState();
    },
  };
}
