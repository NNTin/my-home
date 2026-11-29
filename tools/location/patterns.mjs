const DECIMAL = String.raw`-?\d{1,3}\.\d{4,}`;
const PAIR = new RegExp(
  String.raw`(?<![\w.,-]|[\d.]\s*,\s*|\[\s*\[|\]\s*,\s*\[)(${DECIMAL})\s*,\s*(${DECIMAL})(?!\w|\.\d|\s*,\s*-?\d|\]\s*,\s*\[|\]\s*\])`,
  'g',
);
const KEYED = /\b(?:lat|latitude|lng|lon|long|longitude)["']?\s*[:=]\s*["']?-?\d{1,3}\.\d{3,}/gi;
const DMS = /\b\d{1,3}\s*°\s*\d{1,2}\s*['′]\s*\d{1,2}(?:[.,]\d+)?\s*(?:["″]|'')\s*[NSEW]\b/g;
const MAP_HOST =
  /\b(?:(?:www\.)?google\.[a-z.]{2,6}\/maps|maps\.google\.[a-z.]{2,6}|goo\.gl\/maps|maps\.app\.goo\.gl|(?:www\.)?openstreetmap\.org|osm\.org\/|bing\.com\/maps|maps\.apple\.com|wego\.here\.com|share\.here\.com|mapy\.cz|what3words\.com|w3w\.co\/|earth\.google\.com)/gi;
const GEO_URI = /\bgeo:-?\d/gi;
const TILE = /\/(\d{1,2})\/(\d{1,7})\/(\d{1,7})(?:@\dx)?\.(?:png|jpe?g|webp|pbf|mvt)\b/gi;

const inRange = (lat, lon) =>
  Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (Math.abs(lat) >= 1 || Math.abs(lon) >= 1);

export const findings = (line) => {
  const found = [];
  for (const match of line.matchAll(PAIR))
    if (inRange(Number(match[1]), Number(match[2]))) found.push('a latitude and longitude pair');
  if (KEYED.test(line)) found.push('a latitude or longitude value');
  if (DMS.test(line)) found.push('a coordinate in degrees, minutes and seconds');
  if (MAP_HOST.test(line)) found.push('a map or Street View link');
  if (GEO_URI.test(line)) found.push('a geo: link');
  for (const match of line.matchAll(TILE)) {
    const [z, x, y] = match.slice(1, 4).map(Number);
    if (z <= 22 && x < 2 ** z && y < 2 ** z) found.push('a map tile path');
  }
  for (const pattern of [KEYED, DMS, MAP_HOST, GEO_URI]) pattern.lastIndex = 0;
  return [...new Set(found)];
};
