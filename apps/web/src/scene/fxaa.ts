import {
  LinearFilter,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Mesh,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { fullScreenTriangle } from './fullScreen';

export interface PassSize {
  width: number;
  height: number;
}

export class FxaaPass {
  private resolved: WebGLRenderTarget | undefined;
  private readonly source: { value: Texture | null } = { value: null };
  private readonly resolution = { value: new Vector2(1, 1) };
  private readonly material = new ShaderMaterial({
    name: 'my-home fxaa',
    uniforms: { tDiffuse: this.source, resolution: this.resolution },
    vertexShader: FXAAShader.vertexShader,
    fragmentShader: FXAAShader.fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  readonly quad: Mesh = fullScreenTriangle(this.material);

  target({ width, height }: PassSize): WebGLRenderTarget {
    if (!this.resolved) {
      this.resolved = new WebGLRenderTarget(width, height, {
        type: UnsignedByteType,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: false,
      });
    } else if (this.resolved.width !== width || this.resolved.height !== height) {
      this.resolved.setSize(width, height);
    }
    return this.resolved;
  }

  draw(renderer: WebGLRenderer, output: Mesh, camera: Camera, size: PassSize) {
    const resolved = this.target(size);
    renderer.setRenderTarget(resolved);
    renderer.render(output, camera);
    this.source.value = resolved.texture;
    this.resolution.value.set(1 / resolved.width, 1 / resolved.height);
    renderer.setRenderTarget(null);
    renderer.render(this.quad, camera);
  }

  compile(
    renderer: WebGLRenderer,
    output: Mesh,
    camera: Camera,
    size: PassSize,
  ): Promise<unknown>[] {
    renderer.setRenderTarget(this.target(size));
    const resolved = renderer.compileAsync(output, camera);
    renderer.setRenderTarget(null);
    return [resolved, renderer.compileAsync(this.quad, camera)];
  }

  dispose() {
    this.resolved?.dispose();
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
