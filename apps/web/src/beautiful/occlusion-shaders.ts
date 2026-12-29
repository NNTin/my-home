import {
  Matrix4,
  Vector2,
  Vector3,
  Vector4,
  type Camera,
  type DirectionalLight,
  type IUniform,
  type ShaderMaterial,
  type Texture,
} from 'three';
import type { N8AOPass } from 'n8ao';

export const CONTACT_RADIUS = 0.12;
export const CONTACT_STRENGTH = 1.5;
export const CONTACT_FADE_PIXELS: readonly [number, number] = [3, 8];
export const STUDIO_AMBIENT = { up: 1.2422, side: 0.7443, down: 0.4288 } as const;
export const LUMINANCE: readonly [number, number, number] = [0.2126, 0.7152, 0.0722];

const CONTACT_MARK = '#define MY_HOME_CONTACT';
const SUN_SHARE_MARK = '#define MY_HOME_SUN_SHARE';

const OCCLUSION_ANCHORS = {
  uniforms: 'uniform sampler2D bluenoise;',
  main: 'void main() {',
  occlusion:
    'float occ = clamp(1.0 - occluded / (totalWeight == 0.0 ? 1.0 : totalWeight), 0.0, 1.0);',
} as const;

const COMPOSITER_ANCHORS = {
  functions: '#include <dithering_pars_fragment>',
  occlusion: 'float finalAo = pow(texel.r, intensity);',
} as const;

const CONTACT_UNIFORMS = `
uniform vec3 contactSamples[CONTACT_SAMPLES];
uniform float contactRadius;
uniform float contactStrength;
uniform vec2 contactFade;
`;

const CONTACT_FUNCTION = `
float contactOcclusion(vec3 worldPos, float depth, mat3 basis, float start, float bias) {
  #ifdef ORTHO
    float reach = contactRadius * projMat[1][1] * 0.5 * resolution.y;
  #else
    float reach = contactRadius * projMat[1][1] * 0.5 * resolution.y / max(-worldPos.z, near);
  #endif
  float fade = smoothstep(contactFade.x, contactFade.y, reach);
  if (fade <= 0.0) {
    return 1.0;
  }
  float falloff = contactRadius * distanceFalloff * 0.2;
  float occluded = 0.0;
  float total = 0.0;
  float move = start;
  for (int i = 0; i < CONTACT_SAMPLES; i++) {
    vec3 samplePos = worldPos + contactRadius * fract(move) * (basis * contactSamples[i]);
    move += 1.0 / float(CONTACT_SAMPLES);
    vec4 offset = projMat * vec4(samplePos, 1.0);
    offset.xyz /= offset.w;
    offset.xy = offset.xy * 0.5 + 0.5;
    bool inside = all(greaterThan(offset.xy * (1.0 - offset.xy), vec2(0.0)));
    vec2 sampleUv = clamp(offset.xy, 0.0, 1.0);
    float sampleDepth = textureLod(sceneDepth, sampleUv, 0.0).x;
    float distSample = -getWorldPos(sampleDepth, sampleUv).z;
    float distWorld = -samplePos.z;
    float rangeCheck = smoothstep(0.0, 1.0, falloff / abs(distSample - distWorld));
    vec2 diff = gl_FragCoord.xy - floor(sampleUv * resolution);
    occluded += inside ? rangeCheck * float(distSample != distWorld) * float(sampleDepth != depth)
      * step(distSample + bias, distWorld) * step(1.0, dot(diff, diff)) : 0.0;
    total += inside ? 1.0 : 0.0;
  }
  float open = 1.0 - occluded / max(total, 1.0);
  return mix(1.0, pow(open, contactStrength), fade);
}

`;

const CONTACT_APPLIED = `
      occ = max(occ * contactOcclusion(worldPos, depth,
        mat3(tangent, bitangent, normal) * makeRotationZ(noise.b * 6.283185307179586),
        noise.a, bias), 1.0 / 255.0);`;

const SUN_SHARE_FUNCTIONS = `
uniform mat4 aoViewToWorld;
uniform mat4 aoSunMatrix;
uniform highp sampler2DShadow aoSunShadow;
uniform highp sampler2D aoSunDepth;
uniform bool aoSunRaw;
uniform vec3 aoSunDirection;
uniform float aoSunLight;
uniform bool aoSunShadowed;
uniform vec4 aoSunShadowing;
uniform vec2 aoSunShadowTexel;
uniform float aoAmbientLight;
uniform vec3 aoAmbientCurve;

float aoGradientNoise(vec2 position) {
  return fract(52.9829189 * fract(dot(position, vec2(0.06711056, 0.00583715))));
}

vec2 aoVogel(int index, float phi) {
  float r = sqrt((float(index) + 0.5) / 5.0);
  float theta = float(index) * 2.399963229728653 + phi;
  return vec2(cos(theta), sin(theta)) * r;
}

float aoSunLit(vec3 world, vec3 normal) {
  if (!aoSunShadowed) {
    return 1.0;
  }
  vec4 coord = aoSunMatrix * vec4(world + normal * aoSunShadowing.y, 1.0);
  coord.xyz /= coord.w;
  coord.z += aoSunShadowing.x;
  if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0 || coord.z > 1.0) {
    return 1.0;
  }
  vec2 spread = aoSunShadowing.z * aoSunShadowTexel;
  float phi = aoGradientNoise(gl_FragCoord.xy) * 6.283185307179586;
  float lit = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 at = coord.xy + aoVogel(i, phi) * spread;
    lit += aoSunRaw ? step(coord.z, texture(aoSunDepth, at).r) : texture(aoSunShadow, vec3(at, coord.z));
  }
  return mix(1.0, lit * 0.2, aoSunShadowing.w);
}

float aoSunShare(float depth, vec4 texel) {
  if (aoSunLight <= 0.0 || isBackgroundDepth(depth)) {
    return 0.0;
  }
  vec3 encoded = texel.gba * 2.0 - 1.0;
  float size = length(encoded);
  if (size < 0.5) {
    return 0.0;
  }
  vec3 normal = normalize(mat3(aoViewToWorld) * (encoded / size));
  float facing = dot(normal, aoSunDirection);
  if (facing <= 0.0) {
    return 0.0;
  }
  vec3 world = (aoViewToWorld * vec4(getWorldPos(depth, vUv), 1.0)).xyz;
  float direct = aoSunLight * facing * aoSunLit(world, normal);
  float ambient = aoAmbientLight
    * (aoAmbientCurve.x + normal.y * (aoAmbientCurve.y + normal.y * aoAmbientCurve.z));
  return direct / max(direct + ambient, 0.0001);
}
`;

const SUN_SHARE_APPLIED = `
        finalAo = mix(finalAo, 1.0, aoSunShare(depth, texel));`;

function insert(source: string, anchor: string, text: string, place: 'before' | 'after'): string {
  const at = source.indexOf(anchor);
  if (at < 0 || source.includes(anchor, at + anchor.length))
    throw new Error(`n8ao's shader no longer holds exactly one "${anchor}"`);
  const cut = place === 'before' ? at : at + anchor.length;
  return source.slice(0, cut) + text + source.slice(cut);
}

export function withContact(source: string, samples: number): string {
  if (source.includes(CONTACT_MARK)) return source;
  const uniforms = insert(source, OCCLUSION_ANCHORS.uniforms, CONTACT_UNIFORMS, 'after');
  const functions = insert(uniforms, OCCLUSION_ANCHORS.main, CONTACT_FUNCTION, 'before');
  const applied = insert(functions, OCCLUSION_ANCHORS.occlusion, CONTACT_APPLIED, 'after');
  return `${CONTACT_MARK}\n#define CONTACT_SAMPLES ${samples}\n${applied}`;
}

export function withSunShare(source: string): string {
  if (source.includes(SUN_SHARE_MARK)) return source;
  const functions = insert(source, COMPOSITER_ANCHORS.functions, SUN_SHARE_FUNCTIONS, 'after');
  const applied = insert(functions, COMPOSITER_ANCHORS.occlusion, SUN_SHARE_APPLIED, 'after');
  return `${SUN_SHARE_MARK}\n${applied}`;
}

export const ambientCurve = ({ up, side, down } = STUDIO_AMBIENT): Vector3 =>
  new Vector3(side, (up - down) / 2, (up + down) / 2 - side);

export const sunLight = (sun: DirectionalLight): number => {
  if (!sun.visible) return 0;
  const [r, g, b] = LUMINANCE;
  return ((sun.color.r * r + sun.color.g * g + sun.color.b * b) * sun.intensity) / Math.PI;
};

function sunShareUniforms() {
  return {
    aoViewToWorld: { value: new Matrix4() },
    aoSunMatrix: { value: new Matrix4() },
    aoSunShadow: { value: null as Texture | null },
    aoSunDepth: { value: null as Texture | null },
    aoSunRaw: { value: false },
    aoSunDirection: { value: new Vector3(0, 1, 0) },
    aoSunLight: { value: 0 },
    aoSunShadowed: { value: false },
    aoSunShadowing: { value: new Vector4() },
    aoSunShadowTexel: { value: new Vector2(1, 1) },
    aoAmbientLight: { value: 0 },
    aoAmbientCurve: { value: ambientCurve() },
  };
}

export type SunShareUniforms = ReturnType<typeof sunShareUniforms>;

export interface OcclusionLight {
  readonly sun: DirectionalLight | undefined;
  readonly ambient: number;
}

const target = new Vector3();

export function setSunShare(uniforms: SunShareUniforms, camera: Camera, light: OcclusionLight) {
  const { sun, ambient } = light;
  uniforms.aoViewToWorld.value.copy(camera.matrixWorld);
  uniforms.aoAmbientLight.value = ambient;
  uniforms.aoSunLight.value = sun ? sunLight(sun) : 0;
  if (!sun || uniforms.aoSunLight.value === 0) return;
  uniforms.aoSunDirection.value
    .setFromMatrixPosition(sun.matrixWorld)
    .sub(target.setFromMatrixPosition(sun.target.matrixWorld))
    .normalize();
  const { shadow } = sun;
  const map = sun.castShadow ? (shadow.map?.depthTexture ?? null) : null;
  const raw = map !== null && map.compareFunction === null;
  uniforms.aoSunShadow.value = raw ? null : map;
  uniforms.aoSunDepth.value = raw ? map : null;
  uniforms.aoSunRaw.value = raw;
  uniforms.aoSunShadowed.value = map !== null;
  uniforms.aoSunMatrix.value.copy(shadow.matrix);
  uniforms.aoSunShadowing.value.set(
    shadow.bias,
    shadow.normalBias,
    shadow.radius,
    shadow.intensity,
  );
  uniforms.aoSunShadowTexel.value.set(1 / shadow.mapSize.x, 1 / shadow.mapSize.y);
}

function patch(
  material: ShaderMaterial,
  rewrite: (source: string) => string,
  uniforms: Record<string, IUniform>,
) {
  material.fragmentShader = rewrite(material.fragmentShader);
  material.uniforms = { ...material.uniforms, ...uniforms };
}

export interface ContactShading {
  readonly sunShare: SunShareUniforms;
  light(camera: Camera, light: OcclusionLight): void;
}

export function shadeWithContact(pass: N8AOPass, samples: number): ContactShading {
  const contact = {
    contactSamples: { value: pass.generateHemisphereSamples(samples) },
    contactRadius: { value: CONTACT_RADIUS },
    contactStrength: { value: CONTACT_STRENGTH },
    contactFade: { value: new Vector2(...CONTACT_FADE_PIXELS) },
  };
  const sunShare = sunShareUniforms();
  const occlusion = () =>
    patch(pass.effectShaderQuad.material, (source) => withContact(source, samples), contact);
  const compositer = () => patch(pass.standardCompositerMaterial, withSunShare, sunShare);
  const configureOcclusion = pass.configureAOPass.bind(pass);
  pass.configureAOPass = (...args: Parameters<N8AOPass['configureAOPass']>) => {
    configureOcclusion(...args);
    occlusion();
  };
  const configureCompositer = pass.configureEffectCompositer.bind(pass);
  pass.configureEffectCompositer = (...args: Parameters<N8AOPass['configureEffectCompositer']>) => {
    configureCompositer(...args);
    compositer();
  };
  occlusion();
  compositer();
  return { sunShare, light: (camera, light) => setSunShare(sunShare, camera, light) };
}
