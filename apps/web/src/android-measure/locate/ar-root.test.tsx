import { Mesh, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { createScope } from '../../scope/scope';
import { arRoot } from './ar-root';

const renderer = () => ({
  render: () => {},
  setPixelRatio: () => {},
  setSize: () => {},
  shadowMap: { enabled: false, type: 0, needsUpdate: false },
  xr: { addEventListener: () => {}, removeEventListener: () => {}, enabled: false },
  domElement: document.createElement('canvas'),
});

describe('the root of the home’s view in AR', () => {
  it('mounts three.js elements without a Canvas having registered them', async () => {
    const life = createScope();
    const failures: string[] = [];
    life.listen(window, 'error', (event) => {
      event.preventDefault();
      failures.push(event.message);
    });
    const root = arRoot(document.createElement('canvas'));
    try {
      await root.configure({
        gl: renderer() as never,
        frameloop: 'never',
        size: { width: 1, height: 1, top: 0, left: 0 },
      });
      const { scene } = root.render(<mesh />).getState();
      expect(failures).toEqual([]);
      expect(scene).toBeInstanceOf(Scene);
      expect(scene.children.map((child) => child instanceof Mesh)).toEqual([true]);
    } finally {
      root.unmount();
      life.end();
    }
  });
});
