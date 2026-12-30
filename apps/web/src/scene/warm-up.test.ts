import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Scene,
  Texture,
  WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import { createScope } from '../scope/scope';
import { manualClock } from '../test/manualClock';
import {
  compileSteps,
  drawnByWarmUp,
  paced,
  PARALLEL_COMPILE,
  sceneTextures,
  shadowLights,
  warmedState,
  warmUp,
  type WarmRenderer,
} from './warm-up';

function rig({ parallel, programs }: { parallel: boolean; programs: number }) {
  const log: string[] = [];
  let step = 0;
  const renderer: WarmRenderer = {
    extensions: { has: (name) => parallel && name === PARALLEL_COMPILE },
    info: {
      programs: Array.from({ length: programs }, (_, i) => ({
        getUniforms: () => void log.push(`link ${i} in step ${step}`),
      })),
    },
    initTexture: (texture) => void log.push(`upload ${texture.name} in step ${step}`),
    shadowMap: {
      render: (lights) => {
        log.push(`shadow of ${lights.map((l) => l.name).join()} in step ${step}`);
        for (const light of lights.flatMap(shadowLights)) light.shadow.needsUpdate = false;
      },
    },
  };
  const scope = createScope();
  const steps = {
    next: async () => {
      step += 1;
      await Promise.resolve();
    },
    done: () => void log.push(`done ${step}`),
    ended: () => scope.ended,
  };
  return { renderer, steps, log, end: () => scope.end() };
}

function sceneWith(...maps: Texture[]) {
  const scene = new Scene();
  for (const map of maps) {
    scene.add(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map, normalMap: map })));
  }
  return scene;
}

const named = (name: string) => {
  const texture = Object.assign(new Texture(), { name });
  texture.needsUpdate = true;
  return texture;
};
const camera = new PerspectiveCamera();

describe('the warm-up after a compile', () => {
  it('without parallel compile, waits for one shader link per task, then uploads one texture per task', async () => {
    const { renderer, steps, log } = rig({ parallel: false, programs: 3 });
    await warmUp(renderer, sceneWith(named('oak'), named('tile')), camera, steps, warmedState());
    expect(log).toEqual([
      'link 0 in step 1',
      'done 1',
      'link 1 in step 2',
      'done 2',
      'link 2 in step 3',
      'done 3',
      'upload oak in step 4',
      'done 4',
      'upload tile in step 5',
      'done 5',
    ]);
  });

  it('with parallel compile, leaves the links to compileAsync and only spreads the uploads', async () => {
    const { renderer, steps, log } = rig({ parallel: true, programs: 3 });
    await warmUp(renderer, sceneWith(named('oak')), camera, steps, warmedState());
    expect(log).toEqual(['upload oak in step 1', 'done 1']);
  });

  it('stops at the next task once its compile is over', async () => {
    const { renderer, steps, log, end } = rig({ parallel: false, programs: 3 });
    const done = steps.done;
    steps.done = () => {
      done();
      end();
    };
    await warmUp(renderer, sceneWith(named('oak')), camera, steps, warmedState());
    expect(log).toEqual(['link 0 in step 1', 'done 1']);
  });

  it('draws each shadow-casting lamp alone, after the links and before the uploads', async () => {
    const { renderer, steps, log } = rig({ parallel: false, programs: 1 });
    const scene = sceneWith(named('oak'));
    const lamp = Object.assign(new PointLight(), { name: 'lamp', castShadow: true });
    const second = Object.assign(new PointLight(), { name: 'second', castShadow: true });
    const unlit = Object.assign(new PointLight(), { name: 'unlit', castShadow: false });
    const hidden = Object.assign(new PointLight(), {
      name: 'hidden',
      castShadow: true,
      visible: false,
    });
    scene.add(lamp, second, unlit, hidden);
    await warmUp(renderer, scene, camera, steps, warmedState());
    expect(log).toEqual([
      'link 0 in step 1',
      'done 1',
      'shadow of lamp in step 2',
      'done 2',
      'shadow of second in step 3',
      'done 3',
      'upload oak in step 4',
      'done 4',
    ]);
    expect([lamp, second].map((light) => light.shadow.needsUpdate)).toEqual([true, true]);
  });

  it("never draws the sun's shadow map: the frame draws it after fitting its camera", async () => {
    const { renderer, steps, log } = rig({ parallel: true, programs: 0 });
    const scene = new Scene();
    const sun = Object.assign(new DirectionalLight(), { name: 'sun', castShadow: true });
    const lamp = Object.assign(new PointLight(), { name: 'lamp', castShadow: true });
    scene.add(sun, sun.target, lamp);
    await warmUp(renderer, scene, camera, steps, warmedState());
    expect(log).toEqual(['shadow of lamp in step 1', 'done 1']);
    expect(drawnByWarmUp(sun)).toBe(false);
  });

  it('on a later compile, warms only the new: programs, never-drawn shadows and changed textures', async () => {
    const { renderer, steps, log } = rig({ parallel: false, programs: 2 });
    const oak = named('oak');
    const scene = sceneWith(oak, named('tile'));
    scene.add(Object.assign(new PointLight(), { name: 'lamp', castShadow: true }));
    const warmed = warmedState();
    await warmUp(renderer, scene, camera, steps, warmed);
    for (const light of shadowLights(scene)) light.shadow.map = new WebGLRenderTarget();
    log.length = 0;
    oak.needsUpdate = true;
    const added = { getUniforms: () => void log.push('link new') };
    renderer.info.programs = [...(renderer.info.programs ?? []), added];
    await warmUp(renderer, scene, camera, steps, warmed);
    expect(log).toEqual(['link new', 'done 7', 'upload oak in step 8', 'done 8']);
  });

  it('finds each texture of the visible materials once', () => {
    const oak = named('oak');
    const hidden = new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map: named('hidden') }));
    hidden.visible = false;
    const scene = sceneWith(oak, oak);
    scene.add(hidden, new Mesh(new BoxGeometry(), [new MeshStandardMaterial({ map: named('a') })]));
    expect(sceneTextures(scene).map((t) => t.name)).toEqual(['oak', 'a']);
  });

  it('gives up only after a quiet spell with no finished step, and not after stop', () => {
    const { clock, advance } = manualClock();
    let gaveUp = 0;
    let compiling = true;
    const steps = compileSteps(
      createScope(clock),
      5000,
      () => (gaveUp += 1),
      () => compiling,
    );
    advance(4000);
    steps.done();
    advance(4000);
    steps.done();
    advance(4000);
    expect(gaveUp).toBe(0);
    advance(1000);
    expect(gaveUp).toBe(1);
    expect(steps.ended()).toBe(false);
    compiling = false;
    expect(steps.ended()).toBe(true);

    const stopped = compileSteps(
      createScope(clock),
      5000,
      () => (gaveUp += 1),
      () => true,
    );
    stopped.stop();
    advance(10_000);
    expect(gaveUp).toBe(1);
  });

  it('holds its quiet spell while the warm-up waits for the GPU, and counts again from the next step', () => {
    const { clock, advance } = manualClock();
    let gaveUp = 0;
    const steps = compileSteps(
      createScope(clock),
      5000,
      () => (gaveUp += 1),
      () => true,
    );
    steps.hold();
    advance(20_000);
    expect(gaveUp).toBe(0);
    steps.done();
    advance(4999);
    expect(gaveUp).toBe(0);
    advance(1);
    expect(gaveUp).toBe(1);
  });

  it('paced, waits for the GPU work of the last step before each yield, its quiet spell held, and not once the compile ended', async () => {
    const log: string[] = [];
    let ended = false;
    let idle: () => void = () => undefined;
    const steps = paced(
      {
        next: async () => void log.push('yield'),
        done: () => void log.push('done'),
        hold: () => void log.push('hold'),
        ended: () => ended,
      },
      () => {
        log.push('gpu');
        return new Promise<void>((resolve) => (idle = resolve));
      },
    );
    const first = steps.next();
    await Promise.resolve();
    expect(log).toEqual(['hold', 'gpu']);
    idle();
    await first;
    steps.done();
    ended = true;
    await steps.next();
    expect(log).toEqual(['hold', 'gpu', 'done', 'yield', 'done', 'yield']);
  });
});
