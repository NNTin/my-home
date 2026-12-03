import { z } from 'zod';

export const LIMIT_WORDS = /usage[_ ]limit|rate[_ ]limit|too many requests/i;

export function mentionsLimit(output: string): boolean {
  return LIMIT_WORDS.test(output);
}

export function limitMessage(output: string): string {
  for (const line of output.split('\n')) {
    const match = /[^"]*(usage[_ ]limit|rate[_ ]limit|too many requests)[^"]*/i.exec(line);
    if (match) return match[0].slice(0, 300);
  }
  return '';
}

const UNITS: Record<string, number> = {
  second: 1,
  sec: 1,
  s: 1,
  minute: 60,
  min: 60,
  m: 60,
  hour: 3600,
  hr: 3600,
  h: 3600,
  day: 86400,
  d: 86400,
  week: 604800,
  w: 604800,
};

export function secondsOf(span: string): number | null {
  const parts = [...span.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)];
  if (!parts.length) return null;
  let total = 0;
  for (const [, amount, unit] of parts) {
    const key = (unit ?? '').toLowerCase().replace(/s$/, '');
    const factor = UNITS[key] ?? UNITS[(unit ?? '').toLowerCase()];
    if (factor === undefined) return null;
    total += Number(amount) * factor;
  }
  return total;
}

export function resetFromMessage(output: string, nowSeconds: number): number | null {
  const found = /try again (at|in) ([^.]*)/i.exec(output);
  if (!found?.[1] || found[2] === undefined) return null;
  const spec = found[2].trim();
  let when: number;
  if (found[1].toLowerCase() === 'in') {
    const seconds = secondsOf(spec);
    if (seconds === null) return null;
    when = nowSeconds + Math.round(seconds);
  } else {
    const plain = spec.replace(/(\d)(st|nd|rd|th)/g, '$1');
    const withYear = /\d{4}/.test(plain);
    const today = new Date(nowSeconds * 1000);
    const parsed = Date.parse(withYear ? plain : `${today.toDateString()} ${plain}`);
    if (Number.isNaN(parsed)) return null;
    when = Math.floor(parsed / 1000);
    if (when <= nowSeconds && !withYear) when += 86400;
  }
  return when > nowSeconds ? when : null;
}

export const AccountLimits = z.object({
  ordinaryUsageAllowed: z.boolean().nullable().optional(),
  rateLimits: z
    .object({
      primary: z
        .object({ usedPercent: z.number(), resetsAt: z.number().nullable() })
        .nullable()
        .optional(),
      secondary: z
        .object({ usedPercent: z.number(), resetsAt: z.number().nullable() })
        .nullable()
        .optional(),
      rateLimitReachedType: z.string().nullable().optional(),
    })
    .optional(),
});
export type AccountLimits = z.infer<typeof AccountLimits>;

export function accountAllowed(limits: AccountLimits): boolean {
  return (
    limits.ordinaryUsageAllowed !== false &&
    (limits.rateLimits?.rateLimitReachedType ?? null) === null
  );
}

export function accountReset(limits: AccountLimits): number | null {
  const windows = [limits.rateLimits?.primary, limits.rateLimits?.secondary].filter(
    (window): window is { usedPercent: number; resetsAt: number } =>
      !!window && window.resetsAt !== null && window.resetsAt !== undefined,
  );
  const full = windows
    .filter((window) => window.usedPercent >= 100)
    .map((window) => window.resetsAt);
  if (full.length) return Math.max(...full);
  return windows.length ? Math.min(...windows.map((window) => window.resetsAt)) : null;
}

export function accountLines(limits: AccountLimits): string[] {
  const lines = [
    `Codex account: ${accountAllowed(limits) ? 'usage allowed' : 'usage limit reached'}`,
  ];
  const windows: [string, { usedPercent: number; resetsAt: number | null } | null | undefined][] = [
    ['5-hour window', limits.rateLimits?.primary],
    ['week', limits.rateLimits?.secondary],
  ];
  for (const [name, window] of windows) {
    if (!window) continue;
    const resets =
      window.resetsAt === null
        ? 'null'
        : new Date(window.resetsAt * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    lines.push(`  ${name}: ${window.usedPercent} % used, resets ${resets}`);
  }
  return lines;
}

export function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
