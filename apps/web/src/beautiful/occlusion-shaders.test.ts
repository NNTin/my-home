import { N8AOPass } from 'n8ao';
import {
  Color,
  DepthTexture,
  DirectionalLight,
  LessEqualCompare,
  PerspectiveCamera,
  Scene,
  ShaderChunk,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import { describe, expect, it } from 'vitest';
import { studioEquirect } from '../render-mode/studio';
import { glslang, resolvedIncludes } from '../test/glslang';
import { OCCLUSION_INTENSITY } from './render-beautiful';
import {
  ambientCurve,
  CONTACT_RADIUS,
  setSunShare,
  shadeWithContact,
  STUDIO_AMBIENT,
  sunLight,
  withContact,
  withSunShare,
} from './occlusion-shaders';

const count = (text: string, part: string) => text.split(part).length - 1;

function pass() {
  const made = new N8AOPass(new Scene(), new PerspectiveCamera(), 1, 1);
  return { made, shading: shadeWithContact(made, 8) };
}

describe('the contact term in n8ao’s AO pass', () => {
  it('adds its own loop of 8 samples within 0.12 m, multiplied into the AO it writes', () => {
    const { made } = pass();
    const { fragmentShader, uniforms } = made.effectShaderQuad.material;
    expect(fragmentShader).toContain('#define CONTACT_SAMPLES 8');
    expect(count(fragmentShader, 'float contactOcclusion(')).toBe(1);
    expect(count(fragmentShader, 'occ = max(occ * contactOcclusion(')).toBe(1);
    expect(fragmentShader.indexOf('occ = max(occ * contactOcclusion(')).toBeLessThan(
      fragmentShader.indexOf('gl_FragColor = vec4(occ, 0.5 + 0.5 * normal);'),
    );
    expect(uniforms.contactSamples?.value).toHaveLength(8);
    expect(uniforms.contactRadius?.value).toBe(CONTACT_RADIUS);
    expect(uniforms.samples).toBeDefined();
  });

  it('draws its contact lines as dark as when the compositer raised the whole AO to the power 3', () => {
    const { made } = pass();
    const { fragmentShader, uniforms } = made.effectShaderQuad.material;
    expect(count(fragmentShader, 'pow(open, contactStrength)')).toBe(1);
    expect(count(fragmentShader, 'occ = max(occ * contactOcclusion(')).toBe(1);
    expect(count(made.standardCompositerMaterial.fragmentShader, 'pow(texel.r, intensity)')).toBe(
      1,
    );
    const strength = uniforms.contactStrength?.value as number;
    const line = (open: number) => (open ** strength) ** OCCLUSION_INTENSITY;
    const before = (open: number) => (open ** 1.5) ** 3;
    for (const open of [0.25, 0.5, 0.75, 0.9]) expect(line(open)).toBeCloseTo(before(open), 12);
    expect(line(0.5)).toBeLessThan(0.05);
  });

  it('stays when n8ao builds its shaders again, for more samples and for half resolution', () => {
    const { made } = pass();
    made.configuration.aoSamples = 32;
    expect(made.effectShaderQuad.material.fragmentShader).toMatch(/#define SAMPLES 32\b/);
    expect(made.effectShaderQuad.material.fragmentShader).toContain('#define CONTACT_SAMPLES 8');
    made.configuration.halfRes = true;
    const occlusion = made.effectShaderQuad.material.fragmentShader;
    expect(occlusion).toContain('#define HALFRES');
    expect(count(occlusion, 'float contactOcclusion(')).toBe(1);
    expect(made.standardCompositerMaterial.fragmentShader).toContain('#define HALFRES');
    expect(count(made.standardCompositerMaterial.fragmentShader, 'aoSunShare(depth, texel)')).toBe(
      1,
    );
  });

  it('refuses a shader that lost a line it is anchored to, and patches a shader once', () => {
    expect(() => withContact('void main() {}', 8)).toThrow(/bluenoise/);
    expect(() => withSunShare('void main() {}')).toThrow(/dithering/);
    const { made } = pass();
    const once = made.effectShaderQuad.material.fragmentShader;
    expect(withContact(once, 8)).toBe(once);
  });
});

describe('the sun’s share in n8ao’s compositer', () => {
  it('lifts the AO towards 1 where the sun reaches, before the AO darkens the colour', () => {
    const { made } = pass();
    const { fragmentShader, uniforms } = made.standardCompositerMaterial;
    const lifted = fragmentShader.indexOf('finalAo = mix(finalAo, 1.0, aoSunShare(depth, texel));');
    expect(lifted).toBeGreaterThan(
      fragmentShader.indexOf('float finalAo = pow(texel.r, intensity);'),
    );
    expect(lifted).toBeLessThan(fragmentShader.indexOf('vec3 aoApplied'));
    expect(fragmentShader).toContain('uniform highp sampler2DShadow aoSunShadow;');
    expect(uniforms.aoSunShadow).toBeDefined();
    expect(uniforms.sceneDiffuse).toBeDefined();
  });

  it('reads the sun’s direction, light and shadow, and the environment’s light, each frame', () => {
    const { shading } = pass();
    const sun = new DirectionalLight(new Color(1, 1, 1), 1.6);
    sun.position.set(0, 30, 40);
    sun.castShadow = true;
    sun.shadow.bias = -0.002;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.map = new WebGLRenderTarget(2048, 2048);
    sun.shadow.map.depthTexture = new DepthTexture(2048, 2048);
    sun.shadow.map.depthTexture.compareFunction = LessEqualCompare;
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    const camera = new PerspectiveCamera();
    camera.position.set(1, 2, 3);
    camera.updateMatrixWorld();
    shading.light(camera, { sun, ambient: 0.3 });
    const u = shading.sunShare;
    expect(u.aoSunLight.value).toBeCloseTo(1.6 / Math.PI);
    expect(u.aoSunDirection.value.distanceTo(new Vector3(0, 0.6, 0.8))).toBeCloseTo(0);
    expect(u.aoSunShadow.value).toBe(sun.shadow.map.depthTexture);
    expect(u.aoSunDepth.value).toBeNull();
    expect(u.aoSunRaw.value).toBe(false);
    expect(u.aoSunShadowed.value).toBe(true);
    expect(u.aoSunShadowing.value.toArray()).toEqual([-0.002, 0.03, 3, 1]);
    expect(u.aoSunShadowTexel.value.toArray()).toEqual([1 / 2048, 1 / 2048]);
    expect(u.aoAmbientLight.value).toBe(0.3);
    expect(u.aoViewToWorld.value.equals(camera.matrixWorld)).toBe(true);
  });

  it('reads a raw depth map of contact hardening through a plain sampler, so no sampler holds a map of the other kind', () => {
    const { made, shading } = pass();
    expect(made.standardCompositerMaterial.fragmentShader).toContain(
      'uniform highp sampler2D aoSunDepth;',
    );
    const sun = new DirectionalLight(new Color(1, 1, 1), 1.6);
    sun.castShadow = true;
    sun.shadow.map = new WebGLRenderTarget(1024, 1024);
    const raw = new DepthTexture(1024, 1024);
    sun.shadow.map.depthTexture = raw;
    shading.light(new PerspectiveCamera(), { sun, ambient: 0.3 });
    const u = shading.sunShare;
    expect(raw.compareFunction).toBeNull();
    expect(u.aoSunShadow.value).toBeNull();
    expect(u.aoSunDepth.value).toBe(raw);
    expect(u.aoSunRaw.value).toBe(true);
    expect(u.aoSunShadowed.value).toBe(true);
    raw.compareFunction = LessEqualCompare;
    shading.light(new PerspectiveCamera(), { sun, ambient: 0.3 });
    expect(u.aoSunShadow.value).toBe(raw);
    expect(u.aoSunDepth.value).toBeNull();
    expect(u.aoSunRaw.value).toBe(false);
  });

  it('compiles for WebGL 2 with both of the sun’s samplers, checked by glslang', () => {
    const { made } = pass();
    const prefix = [
      '#version 300 es',
      '#define varying in',
      'layout(location = 0) out highp vec4 pc_fragColor;',
      '#define gl_FragColor pc_fragColor',
      '#define texture2D texture',
      '#define average threeAverage',
      'precision highp float;',
      'precision highp int;',
      'precision highp sampler2D;',
      'precision highp sampler2DShadow;',
      'uniform vec3 cameraPosition;',
      'uniform mat4 viewMatrix;',
      'uniform bool isOrthographic;',
      ShaderChunk.colorspace_pars_fragment,
      'vec4 linearToOutputTexel( vec4 value ) { return value; }',
    ].join('\n');
    const source = `${prefix}\n${resolvedIncludes(made.standardCompositerMaterial.fragmentShader)}`;
    const validator = glslang();
    expect(validator.compiles(source, 'compositer.frag')).toBe('');
    const broken = source.replace('aoSunRaw ? step', 'aoSunRawTypo ? step');
    expect(validator.compiles(broken, 'compositer-broken.frag')).toMatch(/undeclared identifier/);
  });

  it('lights everything facing the sun when the sun casts no shadow, and nothing at night', () => {
    const { shading } = pass();
    const sun = new DirectionalLight(new Color(1, 0.5, 0.25), 2);
    shading.light(new PerspectiveCamera(), { sun, ambient: 0.5 });
    expect(shading.sunShare.aoSunShadowed.value).toBe(false);
    expect(sunLight(sun)).toBeCloseTo((0.2126 + 0.7152 * 0.5 + 0.0722 * 0.25) * (2 / Math.PI));
    sun.intensity = 0;
    shading.light(new PerspectiveCamera(), { sun, ambient: 0.5 });
    expect(shading.sunShare.aoSunLight.value).toBe(0);
    setSunShare(shading.sunShare, new PerspectiveCamera(), { sun: undefined, ambient: 0.5 });
    expect(shading.sunShare.aoSunLight.value).toBe(0);
  });

  it('weighs the environment by the normal as the studio’s light, cosine-weighted, falls on it', () => {
    const studio = studioEquirect(256, 128);
    const { data, width, height } = studio.image;
    const radiance = (normal: Vector3) => {
      let sum = 0;
      let weight = 0;
      const direction = new Vector3();
      for (let row = 0; row < height; row++) {
        const latitude = ((row + 0.5) / height - 0.5) * Math.PI;
        for (let column = 0; column < width; column++) {
          const longitude = ((column + 0.5) / width - 0.5) * Math.PI * 2;
          direction.set(
            Math.cos(latitude) * Math.cos(longitude),
            Math.sin(latitude),
            Math.cos(latitude) * Math.sin(longitude),
          );
          const cosine = Math.max(0, direction.dot(normal)) * Math.cos(latitude);
          sum += (data?.[(row * width + column) * 4] ?? 0) * cosine;
          weight += cosine;
        }
      }
      return sum / weight;
    };
    const curve = ambientCurve();
    const at = (y: number) => curve.x + y * (curve.y + y * curve.z);
    expect(at(1)).toBeCloseTo(STUDIO_AMBIENT.up, 6);
    expect(at(0)).toBeCloseTo(STUDIO_AMBIENT.side, 6);
    expect(at(-1)).toBeCloseTo(STUDIO_AMBIENT.down, 6);
    expect(radiance(new Vector3(0, 1, 0)) / STUDIO_AMBIENT.up).toBeCloseTo(1, 1);
    expect(radiance(new Vector3(1, 0, 0)) / STUDIO_AMBIENT.side).toBeCloseTo(1, 1);
    expect(radiance(new Vector3(0, -1, 0)) / STUDIO_AMBIENT.down).toBeCloseTo(1, 1);
  });
});
