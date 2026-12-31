import { Matrix3 } from 'three';
import { WHITE_BALANCE_KELVIN, type GraphicsChoice } from '@my-home/shared';
import { planckianChromaticity } from '../catalog/kelvin';

export type Grading = Pick<
  GraphicsChoice,
  'toneMapping' | 'exposure' | 'whiteBalance' | 'contrast' | 'dither'
>;
export type ToneMapping = Grading['toneMapping'];

export const UNGRADED: Grading = {
  toneMapping: 'neutral',
  exposure: 0,
  whiteBalance: WHITE_BALANCE_KELVIN.neutral,
  contrast: 'off',
  dither: false,
};

export const CONTRAST_AMOUNT: Record<Grading['contrast'], number> = {
  off: 0,
  low: 0.1,
  medium: 0.2,
  high: 0.3,
};

export const NEUTRAL_TOE = 0.01;

export const MID_GREY_GAIN: Record<ToneMapping, number> = {
  neutral: 1,
  agx: 0.7566,
  aces: 0.8403,
};

const TONE_MAPPER: Record<ToneMapping, number> = { neutral: 0, agx: 1, aces: 2 };

export interface GradingDefines {
  TONE_MAPPER: number;
  WHITE_BALANCE: number;
  CONTRAST: number;
  DITHER: number;
}

export const gradingDefines = (grading: Grading): GradingDefines => ({
  TONE_MAPPER: TONE_MAPPER[grading.toneMapping],
  WHITE_BALANCE: grading.whiteBalance === WHITE_BALANCE_KELVIN.neutral ? 0 : 1,
  CONTRAST: CONTRAST_AMOUNT[grading.contrast] > 0 ? 1 : 0,
  DITHER: grading.dither ? 1 : 0,
});

export const sameDefines = (a: GradingDefines, b: GradingDefines): boolean =>
  a.TONE_MAPPER === b.TONE_MAPPER &&
  a.WHITE_BALANCE === b.WHITE_BALANCE &&
  a.CONTRAST === b.CONTRAST &&
  a.DITHER === b.DITHER;

export const toneMappingExposure = (rigExposure: number, grading: Grading): number =>
  rigExposure * 2 ** grading.exposure * MID_GREY_GAIN[grading.toneMapping];

type Rows = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

const BRADFORD: Rows = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296],
];

const SRGB_TO_XYZ: Rows = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];

const LUMA = [0.2126, 0.7152, 0.0722] as const;

const matrixOf = (rows: Rows): Matrix3 => new Matrix3().set(...rows[0], ...rows[1], ...rows[2]);

function coneResponse(kelvin: number): Matrix3 {
  const [x, y] = planckianChromaticity(kelvin);
  const white = [x / y, 1, (1 - x - y) / y] as const;
  const cone = BRADFORD.map((row) => row[0] * white[0] + row[1] * white[1] + row[2] * white[2]);
  return new Matrix3().set(cone[0] ?? 1, 0, 0, 0, cone[1] ?? 1, 0, 0, 0, cone[2] ?? 1);
}

export function whiteBalanceMatrix(kelvin: number): Matrix3 {
  if (kelvin === WHITE_BALANCE_KELVIN.neutral) return new Matrix3();
  const bradford = matrixOf(BRADFORD);
  const toXyz = matrixOf(SRGB_TO_XYZ);
  const gain = coneResponse(WHITE_BALANCE_KELVIN.neutral).multiply(coneResponse(kelvin).invert());
  const adapted = toXyz
    .clone()
    .invert()
    .multiply(bradford.clone().invert())
    .multiply(gain)
    .multiply(bradford)
    .multiply(toXyz);
  const e = adapted.elements;
  const rowSum = (row: number) => (e[row] ?? 0) + (e[row + 3] ?? 0) + (e[row + 6] ?? 0);
  const luma = LUMA[0] * rowSum(0) + LUMA[1] * rowSum(1) + LUMA[2] * rowSum(2);
  return adapted.multiplyScalar(1 / luma);
}

const glslFloat = (value: number) => (Number.isInteger(value) ? `${value}.0` : `${value}`);

export const GRADING_PARS = `
  uniform mat3 whiteBalance;
  uniform float contrastAmount;
  vec3 neutralToneMapped(vec3 color) {
    const float toe = ${glslFloat(NEUTRAL_TOE)};
    const float startCompression = 0.8 - 0.04;
    const float desaturation = 0.15;
    color *= toneMappingExposure;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 2.0 * toe ? x - x * x / (4.0 * toe) : toe;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < startCompression) return color;
    float d = 1.0 - startCompression;
    float newPeak = 1.0 - d * d / (peak + d - startCompression);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), g);
  }
  vec3 toneMapped(vec3 color) {
  #if TONE_MAPPER == 1
    return AgXToneMapping(color);
  #elif TONE_MAPPER == 2
    return ACESFilmicToneMapping(color);
  #else
    return neutralToneMapped(color);
  #endif
  }
  vec3 contrasted(vec3 color) {
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float curved = mix(luma, luma * luma * (3.0 - 2.0 * luma), contrastAmount);
    return luma > 0.0 ? min(color * (curved / luma), vec3(1.0)) : color;
  }
  float ditherOffset() {
    const highp vec2 noiseStep = vec2(0.06711056, 0.00583715);
    const highp float noiseScale = 52.9829189;
    highp float pattern = fract(noiseScale * fract(dot(gl_FragCoord.xy, noiseStep)));
    float centred = pattern * 2.0 - 1.0;
    return sign(centred) * (1.0 - sqrt(1.0 - abs(centred))) / 255.0;
  }`;
