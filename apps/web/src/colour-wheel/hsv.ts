export interface Hsv {
  h: number;
  s: number;
  v: number;
}

const unit = (n: number) => Math.min(1, Math.max(0, n));
export const wrapHue = (h: number) => ((h % 360) + 360) % 360;

export function parseHex(text: string): string | undefined {
  const raw = text.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{6}$/.test(raw)) return `#${raw}`;
  if (/^[0-9a-f]{3}$/.test(raw)) return `#${[...raw].map((c) => c + c).join('')}`;
  return undefined;
}

export function hexToHsv(hex: string): Hsv {
  const n = Number.parseInt((parseHex(hex) ?? '#000000').slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => c / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h =
    d === 0
      ? 0
      : max === r
        ? 60 * (((g - b) / d) % 6)
        : max === g
          ? 60 * ((b - r) / d + 2)
          : 60 * ((r - g) / d + 4);
  return { h: wrapHue(h), s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const [hh, ss, vv] = [wrapHue(h), unit(s), unit(v)];
  const f = (k: number) => {
    const at = (k + hh / 60) % 6;
    return vv - vv * ss * Math.max(0, Math.min(at, 4 - at, 1));
  };
  return `#${[f(5), f(3), f(1)]
    .map((c) =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export const sameColour = (a: Hsv, hex: string) => hsvToHex(a) === parseHex(hex);

export function stepHsv(
  hsv: Hsv,
  key: string,
  shift: boolean,
  axis: 'hue' | 'area',
): Hsv | undefined {
  const by = shift ? 10 : 1;
  if (axis === 'hue') {
    const hue = {
      ArrowRight: hsv.h + by,
      ArrowUp: hsv.h + by,
      ArrowLeft: hsv.h - by,
      ArrowDown: hsv.h - by,
      PageUp: hsv.h + 15,
      PageDown: hsv.h - 15,
      Home: 0,
      End: 359,
    }[key];
    return hue === undefined ? undefined : { ...hsv, h: wrapHue(hue) };
  }
  const step = by / 100;
  const next = {
    ArrowRight: { ...hsv, s: unit(hsv.s + step) },
    ArrowLeft: { ...hsv, s: unit(hsv.s - step) },
    ArrowUp: { ...hsv, v: unit(hsv.v + step) },
    ArrowDown: { ...hsv, v: unit(hsv.v - step) },
    PageUp: { ...hsv, v: unit(hsv.v + 0.1) },
    PageDown: { ...hsv, v: unit(hsv.v - 0.1) },
    Home: { ...hsv, s: 0 },
    End: { ...hsv, s: 1 },
  }[key];
  return next;
}

export const percent = (n: number) => Math.round(n * 100);
