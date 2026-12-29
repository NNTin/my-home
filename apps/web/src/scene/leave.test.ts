import {
  BoxGeometry,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  Scene,
  ShaderMaterial,
  Texture,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { leave, onLeave, releasedOnLeave, releaseScene } from './leave';

const pagehide = (persisted: boolean) => Object.assign(new Event('pagehide'), { persisted });

function disposed(target: { addEventListener(type: 'dispose', listener: () => void): void }) {
  const heard = vi.fn();
  target.addEventListener('dispose', heard);
  return heard;
}

describe('leaving the page', () => {
  it('releases on a pagehide that unloads the page, and keeps everything for the back-forward cache', () => {
    const target = new EventTarget();
    const release = vi.fn();
    const cancel = onLeave(target, release);
    target.dispatchEvent(pagehide(true));
    expect(release).not.toHaveBeenCalled();
    target.dispatchEvent(pagehide(false));
    expect(release).toHaveBeenCalledOnce();
    cancel();
    target.dispatchEvent(pagehide(false));
    expect(release).toHaveBeenCalledOnce();
  });

  it('frees the geometries, materials, textures and shadow maps of the scene', () => {
    const scene = new Scene();
    const map = new Texture();
    const noise = new Texture();
    const backdrop = new Texture();
    const geometry = new BoxGeometry();
    const standard = new MeshStandardMaterial({ map });
    const shader = new ShaderMaterial({ uniforms: { noise: { value: noise } } });
    scene.add(new Mesh(geometry, standard), new Mesh(geometry, [shader, standard]));
    const sun = new DirectionalLight();
    sun.castShadow = true;
    const shadow = vi.spyOn(sun.shadow, 'dispose');
    scene.add(sun);
    scene.background = backdrop;
    const heard = [geometry, standard, shader, map, noise, backdrop].map(disposed);
    releaseScene(scene);
    for (const each of heard) expect(each).toHaveBeenCalledOnce();
    expect(shadow).toHaveBeenCalledOnce();
  });

  it('frees the owners first, then the scene, the renderer and last the context', () => {
    const order: string[] = [];
    const geometry = new BoxGeometry();
    geometry.addEventListener('dispose', () => order.push('scene'));
    const scene = new Scene().add(new Mesh(geometry, new MeshStandardMaterial()));
    const stop = releasedOnLeave({ dispose: () => order.push('output') });
    leave(scene, {
      dispose: () => order.push('renderer'),
      forceContextLoss: () => order.push('context'),
    });
    expect(order).toEqual(['output', 'scene', 'renderer', 'context']);
    stop();
  });

  it('disposes an owner when it goes, and leaves it out of a later release', () => {
    const owner = { dispose: vi.fn() };
    const stop = releasedOnLeave(owner);
    stop();
    expect(owner.dispose).toHaveBeenCalledOnce();
    leave(new Scene(), { dispose: () => {}, forceContextLoss: () => {} });
    expect(owner.dispose).toHaveBeenCalledOnce();
  });
});
