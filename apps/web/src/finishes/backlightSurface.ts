import { Vector3, type MeshStandardMaterial } from 'three';

export const SURFACE_BACKLIGHT = 'SURFACE_BACKLIGHT';

export const BACKLIGHT_VERTEX_PARS = `
#ifdef ${SURFACE_BACKLIGHT}
attribute float backlight;
varying float vBacklight;
#endif`;

export const BACKLIGHT_VERTEX = `
#ifdef ${SURFACE_BACKLIGHT}
vBacklight = backlight;
#endif`;

export const BACKLIGHT_FRAGMENT_PARS = `
#ifdef ${SURFACE_BACKLIGHT}
uniform vec3 surfaceDaylight;
varying float vBacklight;
#endif`;

export const BACKLIGHT = `
#if defined( ${SURFACE_BACKLIGHT} ) && defined( RE_IndirectDiffuse )
irradiance += vBacklight * surfaceDaylight;
#endif`;

export interface BacklightUniforms {
  surfaceDaylight: { value: Vector3 };
}

export const backlightUniforms: BacklightUniforms = {
  surfaceDaylight: { value: new Vector3() },
};

export function showDaylight(irradiance: number): void {
  backlightUniforms.surfaceDaylight.value.setScalar(irradiance);
}

export function letDaylightThrough(
  material: MeshStandardMaterial,
  backlit: boolean | undefined,
): void {
  if (backlit) material.defines = { ...material.defines, [SURFACE_BACKLIGHT]: '' };
}
