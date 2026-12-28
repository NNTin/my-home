import type { RootState } from '@react-three/fiber';
import type { ShownWhy } from '@my-home/shared/locate';
import { WebGLRenderer, WebGLRenderTarget } from 'three';
import { drawsAr } from '../../quality/renderCount';
import { NEAR } from '../../scene/Frame';
import { createScope } from '../../scope/scope';
import type { ArHomeScene } from './ar-home';
import { arRoot } from './ar-root';
import { ArHome, blankFrame } from './ar-scene';

export interface Screen {
  framebuffer: WebGLFramebuffer | null;
  width: number;
  height: number;
}

export type ArDrawn = Extract<ShownWhy, 'drawn' | 'loading' | 'nothing drawn'>;

interface OnFramebuffer {
  setRenderTargetFramebuffer(target: WebGLRenderTarget, framebuffer: WebGLFramebuffer | null): void;
}

const NOTHING_DRAWN_MS = 30_000;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function startArView(
  gl: WebGL2RenderingContext,
  canvas: HTMLCanvasElement,
  home: ArHomeScene,
) {
  const renderer: WebGLRenderer & Partial<OnFramebuffer> = new WebGLRenderer({
    canvas,
    context: gl,
    antialias: false,
  });
  renderer.resetState();
  drawsAr(canvas);
  if (!renderer.setRenderTargetFramebuffer)
    throw new Error('this three.js cannot draw into the session’s framebuffer');
  const onto = renderer.setRenderTargetFramebuffer.bind(renderer);
  const toTarget = renderer.setRenderTarget.bind(renderer);
  let screen: WebGLRenderTarget | null = null;
  renderer.setRenderTarget = (target, face, level) => toTarget(target ?? screen, face, level);
  renderer.info.autoReset = false;
  renderer.forceContextLoss = () => {};
  let broken: string | null = null;
  renderer.debug.onShaderError = () => {
    broken = 'a shader did not compile';
  };
  const frame = blankFrame();
  const root = arRoot(canvas);
  let state: (() => RootState) | null = null;
  let target: WebGLRenderTarget | null = null;
  const life = createScope();
  const reported: string[] = [];
  const unlisten = life.listen(window, 'error', (event) => reported.push(event.message));
  let waitingSince: number | null = null;

  const mount = async () => {
    try {
      await root.configure({
        gl: renderer,
        frameloop: 'never',
        dpr: 1,
        size: { width: 1, height: 1, top: 0, left: 0 },
        shadows: 'percentage',
        camera: { near: NEAR, far: 500 },
      });
      if (life.ended) return;
      state = root.render(<ArHome home={home} frame={frame} />).getState;
    } catch (error) {
      broken = message(error);
    }
  };
  void mount();

  const screenOf = ({ framebuffer, width, height }: Screen, sized: RootState) => {
    if (target?.width !== width || target.height !== height) {
      target?.dispose();
      target = Object.assign(new WebGLRenderTarget(width, height), { isXRRenderTarget: true });
      target.texture.colorSpace = renderer.outputColorSpace;
      sized.setSize(width, height);
    }
    if (!framebuffer) return null;
    onto(target, framebuffer);
    return target;
  };

  return {
    frame,
    settle: () => renderer.resetState(),
    render(time: number, to: Screen): ArDrawn {
      if (broken) throw new Error(broken);
      const mounted = state?.();
      if (!mounted) return 'loading';
      renderer.resetState();
      renderer.info.reset();
      try {
        screen = screenOf(to, mounted);
        mounted.advance(time, true);
      } finally {
        screen = null;
        renderer.resetState();
      }
      if (renderer.info.render.calls > 0) {
        unlisten();
        waitingSince = null;
        return 'drawn';
      }
      if (reported.length) throw new Error(reported.join('; '));
      waitingSince ??= performance.now();
      if (performance.now() - waitingSince > NOTHING_DRAWN_MS)
        throw new Error(
          `nothing drawn in ${NOTHING_DRAWN_MS / 1000} s: ${mounted.scene.children.length} objects in the scene, ${renderer.info.programs?.length ?? 0} shaders, ${renderer.info.memory.textures} textures, frame loop ${JSON.stringify({ ...canvas.dataset })}`,
        );
      return 'nothing drawn';
    },
    dispose() {
      life.end();
      state = null;
      root.unmount();
      target?.dispose();
      target = null;
      renderer.resetState();
    },
  };
}
