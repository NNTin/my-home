const XYZ_TO_SRGB = [
  [3.2404542, -1.5371385, -0.4985314],
  [-0.969266, 1.8760108, 0.041556],
  [0.0556434, -0.2040259, 1.0572252],
] as const;

const LUMA = [0.2126, 0.7152, 0.0722] as const;

export function planckianChromaticity(kelvin: number): readonly [number, number] {
  const t = 1000 / kelvin;
  const x =
    kelvin <= 4000
      ? -0.2661239 * t ** 3 - 0.2343589 * t ** 2 + 0.8776956 * t + 0.17991
      : -3.0258469 * t ** 3 + 2.1070379 * t ** 2 + 0.2226347 * t + 0.24039;
  const y =
    kelvin <= 4000
      ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
      : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  return [x, y];
}

const encoded = (linear: number) =>
  linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;

const decoded = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

const hex = (linear: number) =>
  Math.round(encoded(linear) * 255)
    .toString(16)
    .padStart(2, '0');

export function blackBody(kelvin: number): string {
  const [x, y] = planckianChromaticity(kelvin);
  const xyz = [x / y, 1, (1 - x - y) / y] as const;
  const rgb = XYZ_TO_SRGB.map((row) =>
    Math.max(0, row[0] * xyz[0] + row[1] * xyz[1] + row[2] * xyz[2]),
  );
  const brightest = Math.max(...rgb);
  return `#${rgb.map((channel) => hex(channel / brightest)).join('')}`;
}

export const LAMP_ADAPTATION = 0.7;

const DAYLIGHT_MIRED = 1e6 / 6500;

export function seenLamp(kelvin: number): string {
  const mired = DAYLIGHT_MIRED + (1 - LAMP_ADAPTATION) * (1e6 / kelvin - DAYLIGHT_MIRED);
  return blackBody(1e6 / mired);
}

export function luminance(color: string): number {
  const channels = [1, 3, 5].map((at) => decoded(parseInt(color.slice(at, at + 2), 16) / 255));
  return channels.reduce((sum, channel, i) => sum + channel * (LUMA[i] ?? 0), 0);
}
