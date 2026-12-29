import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { Emitter } from './lamps';

export const HALO_PIXELS = 7;
export const HALO_STRENGTH = 0.6;
const HALO_LIFT = 0.03;

const VERTEX = `
attribute vec3 haloCenter;
attribute vec3 haloColor;
attribute float haloDown;
uniform float haloPixels;
uniform vec2 haloViewport;
varying vec2 vQuad;
varying vec3 vColor;
void main() {
vec4 view = viewMatrix * vec4( haloCenter, 1.0 );
view.xyz += normalize( - view.xyz ) * ${HALO_LIFT};
vec4 clip = projectionMatrix * view;
vec3 toEye = normalize( cameraPosition - haloCenter );
float facing = haloDown > 0.5 ? smoothstep( 0.0, 0.35, - toEye.y ) : 1.0;
clip.xy += position.xy * 2.0 * haloPixels / haloViewport * clip.w;
gl_Position = clip;
vQuad = position.xy * 2.0;
vColor = haloColor * facing;
}`;

const FRAGMENT = `
varying vec2 vQuad;
varying vec3 vColor;
void main() {
float r = length( vQuad );
float glow = exp( - r * r * 6.0 ) * ( 1.0 - smoothstep( 0.8, 1.0, r ) );
gl_FragColor = vec4( vColor * glow, 1.0 );
}`;

export function haloMesh(
  emitters: readonly Emitter[],
): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const plane = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(plane.getIndex());
  geometry.setAttribute('position', plane.getAttribute('position'));
  const centers = emitters.flatMap(({ position }) => position);
  const colors = emitters.flatMap(({ color }) => {
    const { r, g, b } = new Color(color);
    return [r * HALO_STRENGTH, g * HALO_STRENGTH, b * HALO_STRENGTH];
  });
  const down = emitters.map(({ beam }) => (beam ? 1 : 0));
  geometry.setAttribute('haloCenter', new InstancedBufferAttribute(new Float32Array(centers), 3));
  geometry.setAttribute('haloColor', new InstancedBufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('haloDown', new InstancedBufferAttribute(new Float32Array(down), 1));
  geometry.instanceCount = emitters.length;
  const viewport = new Vector2(1, 1);
  const material = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { haloPixels: { value: HALO_PIXELS }, haloViewport: { value: viewport } },
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  mesh.renderOrder = 10;
  mesh.onBeforeRender = (renderer) => void renderer.getDrawingBufferSize(viewport);
  return mesh;
}
