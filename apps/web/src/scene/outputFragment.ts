import { DataTexture } from 'three';
import { ADAPTATION_PARS } from './adaptation';
import { GRADING_PARS } from './grading';

export const NO_BLOOM = new DataTexture(new Uint8Array(4), 1, 1);
NO_BLOOM.needsUpdate = true;

export const OUTPUT_FRAGMENT = `
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform vec3 backdropTop;
  uniform vec3 backdropBottom;
  uniform sampler2D tBloom;
  uniform float bloomStrength;
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  ${GRADING_PARS}
  ${ADAPTATION_PARS}
  varying vec2 vUv;
  void main() {
    vec4 frame = texture2D(tDiffuse, vUv);
    float coverage = clamp(frame.a, 0.0, 1.0);
    vec3 color = coverage > 0.0 ? frame.rgb / coverage : vec3(0.0);
    color += bloomStrength * texture2D(tBloom, vUv).rgb;
    color *= adaptedGain();
  #if WHITE_BALANCE
    color = whiteBalance * color;
  #endif
    color = toneMapped(color);
    color = sRGBTransferOETF(vec4(color, 1.0)).rgb;
  #if CONTRAST
    color = contrasted(color);
  #endif
    vec3 backdrop = mix(backdropBottom, backdropTop, clamp(vUv.y, 0.0, 1.0));
    vec3 shown = mix(backdrop, color, coverage);
  #if DITHER
    shown += coverage * ditherOffset();
  #endif
    gl_FragColor = vec4(shown, 1.0);
  }`;
