const LEAKS: readonly (readonly [string, RegExp])[] = [
  ['a URL', /\b[a-z][a-z0-9+.-]*:\/\/|\bmailto:/i],
  [
    'an IP address',
    /\b(?:\d{1,3}\.){3}\d{1,3}\b|\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b|[0-9a-f]*::[0-9a-f]+/i,
  ],
  [
    'a host-like name',
    /\blocalhost\b|\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.[a-z]{2,}\b/i,
  ],
  ['a token-like string', /\b(?:gh[pousr]_|github_pat_|sk-|xox[abpr]-|eyJ)[A-Za-z0-9_-]{8,}/],
  ['a token-like string', /\bbearer\s+\S|\b[0-9a-f]{32,}\b/i],
  ['a token-like string', /(?=[\w+/=-]*[A-Z])(?=[\w+/=-]*[a-z])(?=[\w+/=-]*[0-9])[\w+/=-]{20,}/],
];

const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)]);
};

export function privateLeak(value: unknown): string | undefined {
  for (const text of strings(value))
    for (const [what, pattern] of LEAKS) if (pattern.test(text)) return `${what} in "${text}"`;
  return undefined;
}
