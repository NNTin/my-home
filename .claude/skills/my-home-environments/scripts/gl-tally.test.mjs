import assert from 'node:assert/strict';
import { test } from 'node:test';
import { glTally, readTally } from './gl-tally.mjs';

const TEXTURE_2D = 0x0de1;
const RGBA = 0x1908;
const UNSIGNED_BYTE = 0x1401;
const TRIANGLES = 4;
const METHODS = [
  'linkProgram',
  'bindRenderbuffer',
  'renderbufferStorage',
  'renderbufferStorageMultisample',
  'bindFramebuffer',
  'framebufferRenderbuffer',
  'getExtension',
  'texImage2D',
  'texSubImage2D',
  'drawElements',
  'drawArrays',
  'drawElementsInstanced',
  'drawArraysInstanced',
  'drawRangeElements',
];

const endOfRun = async () => {
  await Promise.resolve();
};

function page(t) {
  class Canvas {
    matches(selector) {
      return selector === 'canvas.scene';
    }
  }
  class Context {
    constructor(canvas) {
      this.canvas = canvas;
    }
  }
  for (const name of METHODS) Context.prototype[name] = () => null;
  const globals = { window: {}, HTMLCanvasElement: Canvas, WebGL2RenderingContext: Context };
  for (const [name, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() =>
      before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name],
    );
  }
  glTally('canvas.scene');
  return { scene: new Context(new Canvas()), other: new Context({ matches: () => true }) };
}

const bitmap = { width: 512, height: 512 };
const upload = (gl, level = 0, image = bitmap) =>
  gl.texSubImage2D(TEXTURE_2D, level, 0, 0, RGBA, UNSIGNED_BYTE, image);

test('counts the images each frame uploads, and apart those uploaded between frames', async (t) => {
  const { scene } = page(t);
  upload(scene);
  upload(scene);
  await endOfRun();
  upload(scene);
  scene.drawElements(TRIANGLES, 6, UNSIGNED_BYTE, 0);
  scene.drawArrays(TRIANGLES, 0, 3);
  await endOfRun();
  scene.drawArrays(TRIANGLES, 0, 3);
  await endOfRun();
  assert.deepEqual(readTally().images, { most: 1, frames: 1, outside: 2 });
  scene.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, bitmap);
  upload(scene);
  scene.drawArrays(TRIANGLES, 0, 3);
  await endOfRun();
  assert.deepEqual(readTally().images, { most: 2, frames: 2, outside: 2 });
});

test('counts no pixel data, no empty allocation, no smaller level and no other canvas as an image', async (t) => {
  const { scene, other } = page(t);
  scene.texSubImage2D(TEXTURE_2D, 0, 0, 0, 1, 1, RGBA, UNSIGNED_BYTE, new Uint8Array(4));
  scene.texImage2D(TEXTURE_2D, 0, RGBA, 512, 512, 0, RGBA, UNSIGNED_BYTE, null);
  upload(scene, 1);
  scene.drawArrays(TRIANGLES, 0, 3);
  upload(other);
  other.drawArrays(TRIANGLES, 0, 3);
  await endOfRun();
  assert.deepEqual(readTally().images, { most: 0, frames: 0, outside: 0 });
  assert.equal(readTally().draws, 1);
});
